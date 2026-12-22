// Encode two synchronised appearances into a single T3 Code background.
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { settler } from "./settle.mjs";

export const SECONDS = 36;
export const FPS = 30;
export const FRAMES = SECONDS * FPS;
const base = fileURLToPath(new URL("./", import.meta.url));
const ffmpeg = ["-hide_banner", "-loglevel", "error", "-f", "rawvideo", "-pixel_format", "rgb24"];
// Writes the gallery poster and, for a scene that keeps its stills in a folder, a lossless WebP.
export function poster(id, mode, frame, W, H, still) {
  const args = [...ffmpeg, "-video_size", W + "x" + H, "-i", "pipe:0"];
  if (still) {
    args.push("-frames:v", "1", "-c:v", "libwebp", "-lossless", "1", "-quality", "75");
    args.push("-compression_level", "6", "-pix_fmt", "bgra", "-f", "webp", "pipe:1");
  }
  args.push("-frames:v", "1", "-y", base + "assets/scenes/" + id + "-" + mode + ".png");
  const result = spawnSync("ffmpeg", args, { input: frame });
  if (result.status !== 0) throw result.error || Error(result.stderr.toString());
  if (still) writeFileSync(still, result.stdout);
}

function joinScenes(day, night, W, H) {
  const stride = W * 3;
  const frame = Buffer.allocUnsafe(2 * stride * H);
  for (let i = 0; i < stride * H; i += stride) {
    frame.set(day.subarray(i, i + stride), i * 2);
    frame.set(night.subarray(i, i + stride), i * 2 + stride);
  }
  return frame;
}

// Leave a pixel alone until its color moves by a visible amount. The film spends
// its bytes on movement and never strays more than four levels from the artwork.
function settle(frame, shown) {
  for (let i = 0; i < frame.length; i += 3) {
    if (
      Math.abs(frame[i] - shown[i]) > 4 ||
      Math.abs(frame[i + 1] - shown[i + 1]) > 4 ||
      Math.abs(frame[i + 2] - shown[i + 2]) > 4
    ) {
      shown[i] = frame[i];
      shown[i + 1] = frame[i + 1];
      shown[i + 2] = frame[i + 2];
    }
  }
}

const crowded = {
  "pixel-horizons-tempest-run": { threshold: 32, strong: 128, colors: 128 },
  "pixel-horizons-christmas-village": { threshold: 9, strong: 40 },
};

// FFmpeg rounds a fractional final frame duration to an integer millisecond.
// Put that millisecond back so repeated loops stay on the same clock.
function alignLoop(film) {
  let last = 0,
    duration = 0;
  for (let i = 12; i < film.length;) {
    const size = film.readUInt32LE(i + 4);
    if (film.toString("ascii", i, i + 4) === "ANMF") {
      last = i + 20;
      duration += film.readUIntLE(last, 3);
    }
    i += 8 + size + (size % 2);
  }
  const delta = SECONDS * 1000 - duration;
  if (!last || Math.abs(delta) > 1) throw Error("Unexpected loop length: " + duration);
  film.writeUIntLE(film.readUIntLE(last, 3) + delta, last, 3);
}

export async function encode({ id, width: W, height: H, fps = FPS, render, still }) {
  const frames = fps * SECONDS;
  let shown;
  if (still) {
    mkdirSync(new URL(".", still), { recursive: true });
    for (const mode of ["light", "dark"]) {
      poster(id, mode, render(mode, 0), W, H, new URL(still.href + "-" + mode + ".webp"));
    }
  }
  if (process.argv.includes("--stills")) return;
  const views =
    crowded[id] &&
    (await Promise.all(
      ["light", "dark"].map((mode) => settler((t) => render(mode, t), W, H, crowded[id])),
    ));
  const args = [
    ...ffmpeg,
    "-video_size",
    W * 2 + "x" + H,
    "-framerate",
    String(fps),
    "-i",
    "pipe:0",
    "-pix_fmt",
    "bgra",
    "-c:v",
    "libwebp_anim",
    "-lossless",
    "1",
    "-compression_level",
    "4",
    "-loop",
    "0",
    "-f",
    "webp",
    "pipe:1",
  ];
  const child = spawn("ffmpeg", args, { stdio: ["pipe", "pipe", "inherit"] });
  const result = once(child, "close");
  const chunks = [];
  child.stdout.on("data", (chunk) => chunks.push(chunk));
  for (let i = 0; i < frames; i++) {
    const t = i / frames;
    const [day, night] = ["light", "dark"].map((mode, k) => (views ? views[k](render(mode, t), i) : render(mode, t)));
    const frame = joinScenes(day, night, W, H);
    if (shown && !views) settle(frame, shown);
    else shown = frame;
    if (!child.stdin.write(Buffer.from(shown))) await once(child.stdin, "drain");
  }
  child.stdin.end();
  const [code] = await result;
  const film = Buffer.concat(chunks);
  if (code || film.length > 16 * 1024 ** 2 || film.toString("ascii", 8, 12) !== "WEBP")
    throw Error("Cannot publish " + id + " (" + film.length + " bytes, FFmpeg " + code + ")");
  alignLoop(film);
  writeFileSync(base + "themes/" + id + ".webp", film);
  console.log(id, film.length, "bytes");
}
