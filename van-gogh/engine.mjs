// Shared painting tools for the Van Gogh scenes. Native Node and FFmpeg only.
//
// The painting is an immutable texture. Every moving thing is a function of the loop phase t in
// [0, 1): whole-cycle waves, or events that are invisible when they wrap. render(mode, 1) is
// therefore byte-identical to render(mode, 0).
//
// Coordinates are output pixels with pixel centres on integers.

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const TAU = Math.PI * 2;
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const frac = (v) => v - Math.floor(v);
export const wave = (t, cycles, phase = 0) => Math.sin(TAU * (cycles * t + phase));
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
// 0 at both ends of the window, 1 in the middle.
export const swell = (a, b, v) => (v <= a || v >= b ? 0 : Math.sin((Math.PI * (v - a)) / (b - a)) ** 2);

export function hash(x, y = 0, s = 0) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ---------------------------------------------------------------- colour (OKLab)

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const encoded = (v) => (v <= 0 ? 0 : v >= 1 ? 255 : 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));

export function toLab(r, g, b, out) {
  const R = LINEAR[r];
  const G = LINEAR[g];
  const B = LINEAR[b];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  out[0] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  out[1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  out[2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}

export function fromLab(c, out, o) {
  const l = (c[0] + 0.3963377774 * c[1] + 0.2158037573 * c[2]) ** 3;
  const m = (c[0] - 0.1055613458 * c[1] - 0.0638541728 * c[2]) ** 3;
  const s = (c[0] - 0.0894841775 * c[1] - 1.291485548 * c[2]) ** 3;
  out[o] = encoded(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  out[o + 1] = encoded(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  out[o + 2] = encoded(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
}

// ---------------------------------------------------------------- the canvas on the easel

// Loads a painting at twice the output size. `crop` is in source pixels: [x, y, width, height].
export function easel(name, W, H, crop) {
  const file = fileURLToPath(new URL("./sources/" + name + ".jpg", import.meta.url));
  const scale = `scale=${2 * W}:${2 * H}:flags=lanczos+accurate_rnd+full_chroma_int`;
  const filter = crop ? `crop=${crop[2]}:${crop[3]}:${crop[0]}:${crop[1]},${scale}` : scale;
  const args = ["-v", "error", "-i", file, "-vf", filter, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"];
  const run = spawnSync("ffmpeg", args, { maxBuffer: 2 ** 27 });
  if (run.status !== 0) throw run.error || Error(run.stderr.toString());
  if (run.stdout.length !== 12 * W * H) throw Error("Unexpected texture size for " + name);
  const lab = new Float32Array(run.stdout.length);
  const c = [0, 0, 0];
  for (let i = 0; i < lab.length; i += 3) {
    toLab(run.stdout[i], run.stdout[i + 1], run.stdout[i + 2], c);
    lab.set(c, i);
  }
  // Lightness and colour at output size, for masks and brush directions.
  const small = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      for (let k = 0; k < 3; k++) {
        const i = (4 * y * W + 2 * x) * 3 + k;
        small[(y * W + x) * 3 + k] = (lab[i] + lab[i + 3] + lab[i + 6 * W] + lab[i + 6 * W + 3]) / 4;
      }
  return { W, H, lab, small };
}

// Relights the painting. `light(c, x, y, i)` edits one OKLab colour in place.
export function relight({ W, H, lab }, light) {
  const texture = new Uint8ClampedArray(lab.length);
  const c = [0, 0, 0];
  for (let Y = 0; Y < 2 * H; Y++)
    for (let X = 0; X < 2 * W; X++) {
      const i = (Y * 2 * W + X) * 3;
      c[0] = lab[i];
      c[1] = lab[i + 1];
      c[2] = lab[i + 2];
      light(c, X / 2 - 0.25, Y / 2 - 0.25, (Y >> 1) * W + (X >> 1));
      fromLab(c, texture, i);
    }
  const tone = { W, H, texture, plate: new Float32Array(W * H * 3) };
  const rgb = [0, 0, 0];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      sample(tone, x, y, rgb);
      tone.plate.set(rgb, (y * W + x) * 3);
    }
  return tone;
}

// Box-filtered lookup. Sharpness stays constant at every sub-pixel offset, so slow warps do not shimmer.
export function sample({ W, H, texture }, x, y, out) {
  const X = clamp(2 * x, 0, 2 * W - 3);
  const Y = clamp(2 * y, 0, 2 * H - 3);
  const x0 = Math.floor(X);
  const y0 = Math.floor(Y);
  const fx = X - x0;
  const fy = Y - y0;
  const row = 6 * W;
  const i = y0 * row + x0 * 3;
  for (let k = 0; k < 3; k++) {
    const a = i + k;
    const b = a + row;
    const c = b + row;
    const p = texture[a] * (1 - fx) + texture[a + 3] + texture[a + 6] * fx;
    const q = texture[b] * (1 - fx) + texture[b + 3] + texture[b + 6] * fx;
    const r = texture[c] * (1 - fx) + texture[c + 3] + texture[c + 6] * fx;
    out[k] = (p * (1 - fy) + q + r * fy) / 4;
  }
}

// ---------------------------------------------------------------- masks

export function blur(src, W, H, radius) {
  let a = src;
  for (let pass = 0; pass < 2; pass++)
    for (const [n, m, step, line] of [
      [W, H, 1, W],
      [H, W, W, 1],
    ]) {
      const b = new Float32Array(a.length);
      for (let j = 0; j < m; j++) {
        const at = (i) => a[j * line + clamp(i, 0, n - 1) * step];
        let sum = 0;
        for (let i = -radius; i <= radius; i++) sum += at(i);
        for (let i = 0; i < n; i++) {
          b[j * line + i * step] = sum / (2 * radius + 1);
          sum += at(i + radius + 1) - at(i - radius);
        }
      }
      a = b;
    }
  return a;
}

// Filled polygon from a flat [x, y, x, y, ...] list, softened by `feather` pixels.
export function shape(W, H, points, feather = 0) {
  const mask = new Float32Array(W * H);
  const n = points.length;
  for (let y = 0; y < H; y++) {
    const cuts = [];
    for (let i = 0; i < n; i += 2) {
      const [x0, y0, x1, y1] = [points[i], points[i + 1], points[(i + 2) % n], points[(i + 3) % n]];
      if (y0 <= y !== y1 <= y) cuts.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0));
    }
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2)
      for (let x = Math.max(0, Math.ceil(cuts[i])); x <= Math.min(W - 1, cuts[i + 1]); x++) mask[y * W + x] = 1;
  }
  return feather ? blur(mask, W, H, feather) : mask;
}

export const masked = (W, H, fn) => {
  const mask = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) mask[y * W + x] = clamp(fn(x, y, y * W + x));
  return mask;
};

// ---------------------------------------------------------------- brush directions

// Reads the direction of the real brushwork (structure tensor). `guide(x, y)` only decides which way
// along the stroke the paint travels, and takes over where the paint has no clear direction.
export function brushwork({ W, H, small }, guide, radius = 2) {
  const N = W * H;
  const L = (x, y) => small[(clamp(y, 0, H - 1) * W + clamp(x, 0, W - 1)) * 3];
  let xx = new Float32Array(N);
  let xy = new Float32Array(N);
  let yy = new Float32Array(N);
  for (let y = 0, i = 0; y < H; y++)
    for (let x = 0; x < W; x++, i++) {
      const gx = L(x + 1, y) - L(x - 1, y);
      const gy = L(x, y + 1) - L(x, y - 1);
      xx[i] = gx * gx;
      xy[i] = gx * gy;
      yy[i] = gy * gy;
    }
  xx = blur(xx, W, H, radius);
  xy = blur(xy, W, H, radius);
  yy = blur(yy, W, H, radius);
  const field = { W, H, u: new Float32Array(N), v: new Float32Array(N) };
  for (let y = 0, i = 0; y < H; y++)
    for (let x = 0; x < W; x++, i++) {
      const angle = 0.5 * Math.atan2(2 * xy[i], xx[i] - yy[i]) + Math.PI / 2;
      const sure = Math.hypot(xx[i] - yy[i], 2 * xy[i]) / (xx[i] + yy[i] + 1e-5);
      const [gx, gy, trust = 0.35] = guide(x, y);
      const g = Math.hypot(gx, gy) || 1;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const side = Math.sign(cos * gx + sin * gy) * Math.max(0, sure - trust * 0.3);
      const rest = trust * (1 - sure) * 0.5;
      const u = side * cos + (rest * gx) / g;
      const v = side * sin + (rest * gy) / g;
      const m = Math.hypot(u, v) || 1;
      field.u[i] = u / m;
      field.v[i] = v / m;
    }
  field.u = blur(field.u, W, H, radius);
  field.v = blur(field.v, W, H, radius);
  return field;
}

// Follows the brushwork from a seed point. Stops at the edge of the mask.
export function follow({ W, H, u, v }, x, y, length, inside) {
  const path = [x, y];
  let last = 0;
  for (let s = 0; s < length; s++) {
    const i = Math.round(y) * W + Math.round(x);
    const m = Math.hypot(u[i], v[i]);
    const angle = Math.atan2(v[i], u[i]);
    // Where currents collide the direction is not real brushwork, so the stroke ends there.
    if (m < 0.55 || (s && Math.cos(angle - last) < 0.93)) break;
    last = angle;
    x += u[i] / m;
    y += v[i] / m;
    if (x < 1 || y < 1 || x > W - 2 || y > H - 2 || inside[Math.round(y) * W + Math.round(x)] < 0.5) break;
    path.push(x, y);
  }
  return path;
}

// Evenly scattered seed points (R2 sequence) weighted by a mask.
export function scatter(count, W, H, inside, seed = 0) {
  const seeds = [];
  for (let i = 1; seeds.length < count && i < count * 60; i++) {
    const x = 2 + frac(seed * 0.137 + i * 0.7548776662466927) * (W - 5);
    const y = 2 + frac(seed * 0.391 + i * 0.5698402909980532) * (H - 5);
    if (inside[Math.round(y) * W + Math.round(x)] > hash(i, 3, seed) * 0.5 + 0.5 - 1e-6) seeds.push([x, y]);
  }
  return seeds;
}

// ---------------------------------------------------------------- living brushstrokes

// Finds a paint colour that is already on the canvas next to the path: the lightest or the darkest.
export function pick({ W, H, plate }, path, dark, inside, reach = 4) {
  let best = 0;
  let score = Infinity;
  for (let p = 0; p < path.length; p += 6)
    for (let j = -reach; j <= reach; j += 2)
      for (let i = -reach; i <= reach; i += 2) {
        const at = clamp(Math.round(path[p + 1]) + j, 0, H - 1) * W + clamp(Math.round(path[p]) + i, 0, W - 1);
        if (inside[at] < 0.9 && (i || j)) continue;
        const o = at * 3;
        const light = plate[o] * 0.3 + plate[o + 1] * 0.59 + plate[o + 2] * 0.11;
        const s = dark ? light : -light;
        if (s < score) {
          score = s;
          best = o;
        }
      }
  return [plate[best], plate[best + 1], plate[best + 2]];
}

// Strokes that creep along fixed paths. Colour belongs to the path, not to the moving stroke, so
// only the wet tip and the drying tail change from one frame to the next. That keeps hundreds of
// strokes affordable in a lossless film.
//
// Each stroke: { path, width, trail, cycles, phase, color: { light, dark }, alpha }.
// Strokes are painted on twos like a hand-made film: `steps` poses per loop, staggered so that only
// a share of them moves in any one frame.
export function strokes({ W, H }, list, inside, steps = 144) {
  const index = [];
  const along = [];
  const across = [];
  const grain = [];
  const items = [];
  const near = new Map();
  list.forEach((stroke, k) => {
    const { path, width } = stroke;
    near.clear();
    let s = 0;
    for (let p = 0; p < path.length; p += 2) {
      const [px, py] = [path[p], path[p + 1]];
      if (p) s += Math.hypot(px - path[p - 2], py - path[p - 1]);
      const r = Math.ceil(width + 1);
      for (let y = Math.max(0, Math.round(py) - r); y <= Math.min(H - 1, Math.round(py) + r); y++)
        for (let x = Math.max(0, Math.round(px) - r); x <= Math.min(W - 1, Math.round(px) + r); x++) {
          const i = y * W + x;
          const d = Math.hypot(x - px, y - py);
          if (d > width + 0.6 || (inside && inside[i] < 0.4)) continue;
          const old = near.get(i);
          if (!old || d < old[1]) near.set(i, [s, d]);
        }
    }
    const from = index.length;
    for (const [i, [a, d]] of near) {
      index.push(i);
      along.push(a);
      across.push(d);
      grain.push((hash(i, k, 11) - 0.5) * 16 - d * 5); // bristle marks, and a darker rim of paint
    }
    items.push({ ...stroke, length: s, from, to: index.length });
  });
  const [I, S, D, G] = [Int32Array.from(index), Float32Array.from(along), Float32Array.from(across), Float32Array.from(grain)];
  // `gate(stroke, t)` scales one stroke between hidden (0) and full (1).
  return (frame, mode, t, gate) => {
    for (const k of items) {
      const now = Math.floor(steps * t + (k.from % 12) / 12 + 1e-6) / steps;
      const u = frac(k.cycles * now + k.phase);
      const soft = 2.5;
      const head = u * (k.length + k.trail + 2 * soft);
      const tail = head - k.trail - 2 * soft;
      const open = gate ? gate(k, now) : 1;
      if (open <= 0.02) continue;
      const [r, g, b] = k.color[mode];
      const w = k.width * open;
      const cover = k.alpha ?? 0.94;
      for (let n = k.from; n < k.to; n++) {
        const s = S[n];
        if (s >= head || s <= tail) continue;
        const end = Math.min(1, (head - s) / soft, (s - tail) / (2 * soft));
        const a = Math.min(1, w * Math.sqrt(end) - D[n] + 0.5) * cover;
        if (a <= 0.03) continue;
        const o = I[n] * 3;
        const q = G[n];
        frame[o] += (r + q - frame[o]) * a;
        frame[o + 1] += (g + q - frame[o + 1]) * a;
        frame[o + 2] += (b + q - frame[o + 2]) * a;
      }
    }
  };
}

// Strokes seeded across a mask, following the brushwork and wearing the paint found beside them.
export function currents(tones, field, inside, options) {
  const { count, steps, seed = 1, length = [26, 60], width = [0.7, 1.25], trail = [8, 20], speed = 9, shadow = 0.25, soften = [0, 0.3], tint } = options;
  const list = [];
  scatter(count, field.W, field.H, inside, seed).forEach(([x, y], k) => {
    const h = (n) => hash(k, n, seed);
    const path = follow(field, x, y, lerp(...length, h(1)), inside);
    if (path.length < 16) return;
    const tail = lerp(...trail, h(2));
    const dark = h(4) < shadow;
    const color = {};
    for (const mode of ["light", "dark"]) {
      const mid = (Math.round(path[2 * (path.length >> 2) + 1]) * field.W + Math.round(path[2 * (path.length >> 2)])) * 3;
      color[mode] = mix(pick(tones[mode], path, dark, inside), tones[mode].plate.subarray(mid, mid + 3), soften[+dark]);
      if (tint) color[mode] = tint(color[mode], mode, h(6), dark, x, y);
    }
    list.push({
      path,
      x,
      y,
      width: lerp(...width, h(3)),
      trail: tail,
      cycles: Math.max(1, Math.round((24 * speed * lerp(0.75, 1.3, h(7))) / (path.length / 2 + tail + 7))),
      phase: h(5),
      color,
    });
  });
  return strokes(field, list, inside, steps);
}

// Short petals of paint that turn around small stars. `color(star, fade)` gives { light, dark };
// fade falls from 1 at the star to 0 at the rim. Each stroke carries its star index for gating.
export function haloes(size, stars, inside, { spread = 2.1, density = 0.9, alpha = 0.9, color }) {
  const list = [];
  stars.forEach(([sx, sy, r], star) => {
    for (let n = 0; n < Math.round(5 + r * density); n++) {
      const h = (k) => hash(n, star, k + 20);
      const reach = r * lerp(0.95, spread, h(1)) + 1.2;
      const from = h(2) * TAU;
      const path = [];
      for (let q = 0; q <= Math.min(10 + reach, 4 * reach); q++) path.push(sx + Math.cos(from + q / reach) * reach, sy + Math.sin(from + q / reach) * reach);
      if (path.some((v, p) => v < 1 || v > (p % 2 ? size.H : size.W) - 2)) continue;
      const fade = clamp(1.15 - reach / (r * (spread + 0.5) + 2), 0.25, 0.85);
      list.push({ path, width: lerp(0.6, 1.05, h(3)), trail: lerp(4, 8, h(4)), cycles: Math.round(lerp(3, 6, h(5))), phase: h(6), alpha, star, color: color(star, fade) });
    }
  });
  return strokes(size, list, inside);
}

// ---------------------------------------------------------------- moving the paint itself

// Re-samples the canvas where `inside` > 0. `move(x, y, t, out)` writes how far the paint has shifted.
// `patches` lets broad areas move in slanted tufts, a third of them per frame, instead of all at once.
export function sway({ W, H }, inside, move, steps = 144, patches = false) {
  const spots = [];
  for (let i = 0; i < W * H; i++) if (inside[i] > 0.01) spots.push(i);
  const shift = [0, 0];
  const rgb = [0, 0, 0];
  return (frame, tone, now) => {
    const poses = [0, 1, 2].map((n) => Math.floor(steps * now + (patches ? n / 3 : 0) + 1e-6) / steps);
    for (const i of spots) {
      const x = i % W;
      const y = (i - x) / W;
      move(x, y, poses[patches ? ((x + 2 * y) >> 4) % 3 : 0], shift);
      const dx = shift[0] * inside[i];
      const dy = shift[1] * inside[i];
      if (dx * dx + dy * dy < 0.0016) continue;
      sample(tone, x - dx, y - dy, rgb);
      frame[i * 3] = rgb[0];
      frame[i * 3 + 1] = rgb[1];
      frame[i * 3 + 2] = rgb[2];
    }
  };
}

// ---------------------------------------------------------------- small brushes

// One tapered dab of paint from (x0, y0) to (x1, y1).
export function dab(frame, W, H, x0, y0, x1, y1, r0, r1, color, alpha = 1) {
  const r = Math.max(r0, r1) + 1;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const m = dx * dx + dy * dy || 1e-6;
  const [X0, X1] = [Math.max(0, Math.ceil(Math.min(x0, x1) - r)), Math.min(W - 1, Math.floor(Math.max(x0, x1) + r))];
  const [Y0, Y1] = [Math.max(0, Math.ceil(Math.min(y0, y1) - r)), Math.min(H - 1, Math.floor(Math.max(y0, y1) + r))];
  for (let y = Y0; y <= Y1; y++)
    for (let x = X0; x <= X1; x++) {
      const s = clamp(((x - x0) * dx + (y - y0) * dy) / m);
      const a = clamp(lerp(r0, r1, s) + 0.5 - Math.hypot(x - x0 - dx * s, y - y0 - dy * s)) * alpha;
      if (a <= 0) continue;
      const o = (y * W + x) * 3;
      frame[o] += (color[0] - frame[o]) * a;
      frame[o + 1] += (color[1] - frame[o + 1]) * a;
      frame[o + 2] += (color[2] - frame[o + 2]) * a;
    }
}

// A pool of light. It brightens the paint that is there, so the brushwork stays visible inside it.
export function glow(frame, W, H, x, y, radius, color, strength, squash = 1) {
  if (strength <= 0.01) return;
  const X0 = Math.max(0, Math.ceil(x - radius));
  const X1 = Math.min(W - 1, Math.floor(x + radius));
  const Y0 = Math.max(0, Math.ceil(y - radius * squash));
  const Y1 = Math.min(H - 1, Math.floor(y + radius * squash));
  for (let j = Y0; j <= Y1; j++)
    for (let i = X0; i <= X1; i++) {
      const d = 1 - Math.hypot(i - x, (j - y) / squash) / radius;
      if (d <= 0) continue;
      const a = d * d * strength;
      const o = (j * W + i) * 3;
      for (let k = 0; k < 3; k++) frame[o + k] += color[k] * a * (0.35 + frame[o + k] / 255);
    }
}

// ---------------------------------------------------------------- small lives

// A swallow in three brushstrokes. (ux, uy) is its heading, flap runs from -1 to 1.
export function swallow(frame, W, H, x, y, ux, uy, flap, size, ink, belly) {
  const open = 0.42 + 0.58 * Math.abs(uy); // wings are foreshortened when it flies across the picture
  for (const side of [1, -1]) {
    const [lx, ly] = [-uy * side * open, ux * side * open * 0.55];
    const lift = flap * (side > 0 ? 0.9 : 1);
    const elbow = [x + (lx * 0.5 + ux * 0.22) * size, y + (ly * 0.5 + uy * 0.22 - lift * 0.42) * size];
    const tip = [x + (lx - ux * 0.62) * size, y + (ly - uy * 0.62 - lift * 0.86) * size];
    dab(frame, W, H, x + ux * size * 0.12, y + uy * size * 0.12, ...elbow, size * 0.13, size * 0.13, ink);
    dab(frame, W, H, ...elbow, ...tip, size * 0.13, 0.12, ink);
  }
  const tail = [x - ux * size * 0.42, y - uy * size * 0.42];
  for (const side of [1, -1])
    dab(frame, W, H, ...tail, tail[0] - (ux + uy * side * 0.42) * size * 0.5, tail[1] - (uy - ux * side * 0.42) * size * 0.5, 0.35, 0.1, ink);
  dab(frame, W, H, ...tail, x + ux * size * 0.42, y + uy * size * 0.42, size * 0.08, size * 0.17, ink);
  if (belly) dab(frame, W, H, x - ux * size * 0.1, y - uy * size * 0.1 + size * 0.09, x + ux * size * 0.25, y + uy * size * 0.25 + size * 0.09, 0.2, size * 0.08, belly, 0.9);
}

// Fireflies drift on closed loops and blink on their own clocks.
export function fireflies(frame, W, H, t, list, color = [214, 206, 74]) {
  for (const [x0, y0, rx, ry, n, reach = 9] of list) {
    const x = x0 + rx * wave(t, 1 + (n % 2), n * 0.31) + rx * 0.3 * wave(t, 5, n * 0.7);
    const y = y0 + ry * wave(t, 2 - (n % 2), n * 0.53) + ry * 0.35 * wave(t, 4, n * 0.17);
    const lit = swell(0.08, 0.72, frac((3 + (n % 3)) * t + n * 0.381966));
    if (lit < 0.03) continue;
    glow(frame, W, H, x, y, reach, color, lit * 1.05);
    dab(frame, W, H, x, y, x + 0.8, y - 0.4, 0.9 * lit, 0.6 * lit, [255, 246, 168]);
  }
}

// A honeybee painted with ochre, umber and pale blue wings. `up` is the side its back is on.
export function bee(frame, W, H, x, y, angle, size, beat, folded, dim = 0) {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const up = c >= 0 ? 1 : -1; // never upside down
  const at = (f, r) => [x + (c * f + s * r * up) * size, y + (s * f - c * r * up) * size];
  const paint = (rgb) => mix(rgb, [30, 34, 62], dim);
  const [umber, ochre, gold, wing] = [[52, 30, 22], [226, 150, 22], [246, 196, 74], [226, 238, 240]].map(paint);
  // A dark contour first, like his outlines.
  dab(frame, W, H, ...at(-0.72, -0.06), ...at(0.5, 0), size * 0.2, size * 0.3, umber, 0.9);
  for (const [f, r, color] of [[-0.62, 0.13, umber], [-0.47, 0.2, ochre], [-0.32, 0.23, umber], [-0.17, 0.24, ochre], [-0.03, 0.2, umber]])
    dab(frame, W, H, ...at(f, -r * 0.8 - 0.02), ...at(f + 0.03, r * 0.8), size * 0.07, size * 0.07, color);
  dab(frame, W, H, ...at(0.14, 0.02), ...at(0.26, 0.03), size * 0.2, size * 0.18, gold);
  dab(frame, W, H, ...at(0.16, 0.12), ...at(0.28, 0.12), size * 0.07, size * 0.06, paint([255, 226, 140]));
  dab(frame, W, H, ...at(0.5, -0.02), ...at(0.54, -0.04), size * 0.13, size * 0.11, umber);
  dab(frame, W, H, ...at(0.6, 0.06), ...at(0.8, 0.16), 0.3, 0.2, umber, 0.8);
  for (const f of [-0.15, 0.05, 0.24]) dab(frame, W, H, ...at(f, -0.2), ...at(f - 0.08, -0.42), 0.3, 0.2, umber, 0.8);
  const spread = folded ? 0.16 : 0.62 + 0.3 * beat;
  for (const [f, k] of [[0.12, 1], [0.02, 0.74]])
    dab(frame, W, H, ...at(f, 0.2), ...at(f - (folded ? 0.75 : 0.42) * k, 0.2 + spread * k), size * 0.08, size * 0.18 * k, wing, 0.66);
}

// Two pale wings and a small body.
export function moth(frame, W, H, x, y, tilt, open, size, wing, body) {
  for (const side of [-1, 1]) {
    const reach = side * size * (0.25 + 0.75 * open);
    dab(frame, W, H, x, y, x + reach, y - size * 0.55 + tilt * reach, size * 0.16, size * 0.34, wing, 0.92);
    dab(frame, W, H, x, y + size * 0.15, x + reach * 0.7, y + size * 0.45 + tilt * reach, size * 0.14, size * 0.24, wing, 0.8);
  }
  dab(frame, W, H, x - tilt, y - size * 0.35, x + tilt, y + size * 0.45, 0.6, 0.35, body);
}

// Curling smoke or steam, built from rising strokes.
export function plume(x, y, { height, lean = 0.4, curl = 2, count = 6, cycles = 4, width = [0.6, 1.1], color, seed = 0, alpha = 0.5 }) {
  return Array.from({ length: count }, (_, q) => {
    const path = [];
    for (let s = 0; s < height; s++)
      path.push(
        x + s * lean + curl * (0.3 + s / height) * Math.sin(s * 0.19 + q * 0.6 + seed) + ((q % 3) - 1) * (0.4 + (s / height) * 1.6),
        y - s * 0.92,
      );
    return { path, width: lerp(...width, hash(q, seed, 61)), trail: height * 0.3, cycles, phase: q / count + seed * 0.13, color, alpha: alpha * lerp(0.7, 1.2, hash(q, seed, 62)) };
  });
}

// RGB565 steps are invisible in oil paint, and they save about a fifth of the film.
export function finish(frame) {
  const out = Buffer.allocUnsafe(frame.length);
  for (let i = 0; i < frame.length; i += 3) {
    out[i] = clamp(frame[i] + 4, 0, 255) & 248;
    out[i + 1] = clamp(frame[i + 1] + 2, 0, 255) & 252;
    out[i + 2] = clamp(frame[i + 2] + 4, 0, 255) & 248;
  }
  return out;
}
