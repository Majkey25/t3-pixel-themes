// Encode two synchronised appearances into a single T3 Code background.
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SECONDS = 24;
const base = fileURLToPath(new URL("./", import.meta.url));
const ffmpeg = ["-hide_banner", "-loglevel", "error", "-f", "rawvideo", "-pixel_format", "rgb24"];
function poster(id, mode, frame, W, H, still, lossless) {
  const args = [
    ...ffmpeg,
    "-video_size",
    W + "x" + H,
    "-i",
    "pipe:0",
    "-frames:v",
    "1",
    "-c:v",
    "libwebp",
    "-lossless",
    lossless ? "1" : "0",
    "-quality",
    lossless ? "75" : "62",
    "-compression_level",
    "6",
    "-pix_fmt",
    "bgra",
    "-f",
    "webp",
    "pipe:1",
    "-frames:v",
    "1",
    "-y",
    base + "assets/scenes/" + id + "-" + mode + ".png",
  ];
  // Keep the full-size PNG for the gallery. T3 embeds both static views in
  // one 100,000-character stylesheet, so fit their size independently.
  if (!lossless) {
    const scale = Math.min(1, Math.sqrt(124000 / (W * H)));
    args.splice(
      args.indexOf("-c:v"),
      0,
      "-vf",
      "scale=" + Math.round(W * scale) + ":" + Math.round(H * scale) + ":flags=lanczos",
    );
  }
  let result;
  for (const q of lossless ? [75] : [78, 70, 62, 54, 46, 38, 30, 22]) {
    args[args.indexOf("-quality") + 1] = String(q);
    result = spawnSync("ffmpeg", args, { input: frame });
    if (result.status !== 0 || lossless || result.stdout.length <= 25700) break;
  }
  if (result.status !== 0) throw result.error || Error(result.stderr.toString());
  writeFileSync(still, result.stdout);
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

export async function encode({ id, width: W, height: H, fps, render, still, lossless = false }) {
  const frames = fps * SECONDS;
  if (still) {
    mkdirSync(new URL(".", still), { recursive: true });
    for (const mode of ["light", "dark"]) {
      poster(id, mode, render(mode, 0), W, H, new URL(still.href + "-" + mode + ".webp"), lossless);
    }
  }
  if (process.argv.includes("--stills")) return;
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
    const frame = joinScenes(render("light", t), render("dark", t), W, H);
    if (!child.stdin.write(frame)) await once(child.stdin, "drain");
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
