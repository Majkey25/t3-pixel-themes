// Two crowded scenes need fewer bytes to fit 30 fps into the 16 MiB that T3 Code accepts.
import { createRequire } from "node:module";
import { resolve } from "node:path";

const CALM = 12; // frames without a change before a pixel counts as resting
const SAMPLES = 18;

const channels = (rgb, i) => (rgb[i] << 16) | (rgb[i + 1] << 8) | rgb[i + 2];
const distance = (a, b) => 2 * (a[0] - b[0]) ** 2 + 4 * (a[1] - b[1]) ** 2 + 3 * (a[2] - b[2]) ** 2;
const apart = (a, b, i) =>
  Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));

function copy(from, to, i) {
  to[i] = from[i];
  to[i + 1] = from[i + 1];
  to[i + 2] = from[i + 2];
}

// Returns a function that writes the closest scene color to a pixel.
async function sceneColors(view, width, height, size) {
  const sharp = createRequire(resolve("package.json"))("sharp");
  const film = Buffer.concat(Array.from({ length: SAMPLES }, (_, i) => Buffer.from(view(i / SAMPLES))));
  // sharp rounds any palette below 256 colors down to 16, so merge the closest pairs here.
  const png = await sharp(film, { raw: { width, height: height * SAMPLES, channels: 3 } })
    .png({ palette: true, colours: 256, dither: 0, effort: 7 })
    .toBuffer();
  const pixels = await sharp(png).removeAlpha().raw().toBuffer();
  const count = new Map();
  for (let i = 0; i < pixels.length; i += 3) {
    const key = channels(pixels, i);
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  const palette = [...count].map(([key, n]) => ({ rgb: [key >> 16, (key >> 8) & 255, key & 255], weight: Math.sqrt(n) }));
  while (palette.length > size) {
    let best = Infinity;
    let pair;
    for (let i = 0; i < palette.length; i++)
      for (let j = i + 1; j < palette.length; j++) {
        const [a, b] = [palette[i], palette[j]];
        const cost = ((a.weight * b.weight) / (a.weight + b.weight)) * distance(a.rgb, b.rgb);
        if (cost < best) [best, pair] = [cost, [i, j]];
      }
    const [a, b] = pair.map((i) => palette[i]);
    const weight = a.weight + b.weight;
    palette[pair[0]] = { rgb: a.rgb.map((v, k) => (v * a.weight + b.rgb[k] * b.weight) / weight), weight };
    palette.splice(pair[1], 1);
  }
  const colors = palette.map(({ rgb }) => rgb.map(Math.round));
  const nearest = new Map();
  return (from, to, i) => {
    const key = channels(from, i);
    let color = nearest.get(key);
    if (!color) {
      const rgb = [from[i], from[i + 1], from[i + 2]];
      let best = Infinity;
      for (const c of colors) {
        const d = distance(c, rgb);
        if (d < best) [best, color] = [d, c];
      }
      nearest.set(key, color);
    }
    [to[i], to[i + 1], to[i + 2]] = color;
  };
}

// Returns a function that turns the ideal frames of one view into the frames to encode.
// A resting pixel always shows its exact color, so nothing leaves a trail. Strong changes
// appear at once. Faint ones, such as spray and falling snow, wait for every second frame.
export async function settler(view, width, height, { threshold, strong, colors }) {
  const paint = colors ? await sceneColors(view, width, height, colors) : copy;
  const calm = new Uint8Array(width * height);
  let shown, last, rest;
  return (ideal, index) => {
    const frame = Buffer.from(ideal);
    if (!shown) {
      shown = Buffer.from(frame);
      rest = Buffer.from(frame);
    } else {
      for (let p = 0, i = 0; p < calm.length; p++, i += 3) {
        calm[p] = apart(frame, last, i) < 3 ? Math.min(255, calm[p] + 1) : 0;
        if (calm[p] === CALM) copy(frame, rest, i);
        const error = apart(frame, shown, i);
        if (apart(frame, rest, i) < 3) {
          if (error > 5) copy(rest, shown, i);
        } else if (error > threshold && (error > strong || index % 2 === 0)) paint(frame, shown, i);
      }
    }
    last = frame;
    return shown;
  };
}
