// Fill in the frames between two drawings of an original film.
// FFmpeg follows the motion. Each new pixel then takes the closest color from
// the two drawings around it, so outlines stay as crisp as the source.
import { spawn } from "node:child_process";
import { once } from "node:events";

const PAD = 16; // source frames before and after each part, a whole number of new frames

// Calls save(frame, index) for each finished frame. The buffer is reused.
export async function tween(film, { width, height, pages, count, from = 0, to = pages }, save) {
  const size = width * height * 3;
  const step = count / pages;
  if (!Number.isInteger(PAD * step)) throw Error("Uneven frame rates " + pages + " and " + count);
  const at = (i) => film.subarray(((i + pages) % pages) * size, (((i + pages) % pages) + 1) * size);
  const search = "minterpolate=fps=" + 30 + ":mi_mode=mci:mc_mode=aobmc:me_mode=bidir:me=epzs:mb_size=8:search_param=24:vsbmc=1:scd=none";
  const child = spawn("ffmpeg", [
    "-v", "error", "-threads", "2", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", width + "x" + height, "-r", 30 / step + "", "-i", "-",
    "-vf", "format=yuv444p," + search, "-pix_fmt", "rgb24", "-f", "rawvideo", "-",
  ], { stdio: ["pipe", "pipe", "inherit"] });
  const closed = once(child, "close");
  const first = Math.round(from * step);
  const last = Math.round(to * step);
  const out = Buffer.allocUnsafe(size);
  let rest = [];
  let held = 0;
  let index = 0;
  let written = 0;
  child.stdout.on("data", (chunk) => {
    rest.push(chunk);
    held += chunk.length;
    if (held < size) return;
    let all = Buffer.concat(rest);
    while (all.length >= size) {
      const i = index++ - PAD * step;
      if (i >= 0 && i < last - first) {
        const t = (first + i) / step;
        snap(all.subarray(0, size), at(Math.floor(t)), at(Math.ceil(t)), out, width, height, t % 1);
        save(out, i);
        written++;
      }
      all = all.subarray(size);
    }
    rest = [all];
    held = all.length;
  });
  for (let i = from - PAD; i <= to + PAD; i++) if (!child.stdin.write(at(i))) await once(child.stdin, "drain");
  child.stdin.end();
  const [code] = await closed;
  if (code || written !== last - first) throw Error("Tween failed: FFmpeg " + code + ", " + written + " frames");
}

// Nearest places first, so the search can stop once distance alone costs more.
const NEAR = [];
for (let v = -3; v <= 3; v++) for (let u = -3; u <= 3; u++) NEAR.push([u, v, (u * u + v * v) * 6]);
NEAR.sort((a, b) => a[2] - b[2]);

function snap(guess, a, b, out, width, height, t) {
  if (t === 0) return a.copy(out);
  const half = width / 2;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const k = (y * width + x) * 3;
      let from = a;
      let j = k;
      if (a[k] !== b[k] || a[k + 1] !== b[k + 1] || a[k + 2] !== b[k + 2]) {
        const left = x < half ? 0 : half; // day and night sit side by side
        const [r, g, l] = [guess[k], guess[k + 1], guess[k + 2]];
        let best = Infinity;
        for (const [du, dv, far] of NEAR) {
          if (far >= best) break;
          const u = x + du;
          const v = y + dv;
          if (u < left || u >= left + half || v < 0 || v >= height) continue;
          const n = (v * width + u) * 3;
          const ea = far + (a[n] - r) ** 2 + (a[n + 1] - g) ** 2 + (a[n + 2] - l) ** 2;
          const eb = far + (b[n] - r) ** 2 + (b[n + 1] - g) ** 2 + (b[n + 2] - l) ** 2;
          if (ea < best || eb < best) {
            best = Math.min(ea, eb);
            from = ea <= eb ? a : b;
            j = n;
          }
        }
      }
      out[k] = from[j];
      out[k + 1] = from[j + 1];
      out[k + 2] = from[j + 2];
    }
}
