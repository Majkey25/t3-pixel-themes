// Hand-painted layers for five Pixel Horizons films: a 36 second story on top of each frame.
//
// Everything is a pure function of (slug, mode, t). Moving parts use whole cycles, wrapped events
// or paths that start and end off screen, so t = 1 draws exactly what t = 0 draws. Scenery that
// never moves is painted once per slug and mode, then stamped onto every frame.
import { canvas, mix, phase, sine } from "./pixel.mjs";

const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, v) => {
  const k = clamp((v - a) / (b - a));
  return k * k * (3 - 2 * k);
};
const ramp = (s) => s.split(" ").map((c) => parseInt(c, 16));
// 1 between a and b, with soft shoulders, on the loop clock.
const during = (t, a, b, soft = 0.01) => smooth(a, a + soft, t) * (1 - smooth(b - soft, b, t));
// Progress through a wrapped event that starts at a and lasts d; -1 while it is not running.
const event = (t, a, d) => {
  const k = phase(t, 1, -a) / d;
  return k < 1 ? k : -1;
};
// Follow [time, value] knots with eased moves.
const track = (t, knots) => {
  for (let i = 1; i < knots.length; i++)
    if (t <= knots[i][0]) return lerp(knots[i - 1][1], knots[i][1], smooth(knots[i - 1][0], knots[i][0], t));
  return knots.at(-1)[1];
};
// A boat trip: sail out a..b, turn b..c, sail home c..d. Gives the way covered, the heading from 1 to -1, and the speed.
const trip = (t, a, b, c, d) => {
  const left = t < (b + c) / 2 ? clamp((b - t) / (b - a)) : clamp((t - c) / (d - c));
  return [left > 0.35 ? (1 - left) / 0.825 : 1 - left * left / 0.5775, Math.cos(Math.PI * clamp((t - b) / (c - b))), Math.min(1, left / 0.35)];
};
const poly = (knots) => (x) => {
  if (x <= knots[0][0]) return knots[0][1];
  for (let i = 1; i < knots.length; i++)
    if (x <= knots[i][0])
      return lerp(knots[i - 1][1], knots[i][1], (x - knots[i - 1][0]) / (knots[i][0] - knots[i - 1][0]));
  return knots.at(-1)[1];
};

function hash(x, y, s) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x, y, s) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = smooth(0, 1, x - ix), fy = smooth(0, 1, y - iy);
  return lerp(
    lerp(hash(ix, iy, s), hash(ix + 1, iy, s), fx),
    lerp(hash(ix, iy + 1, s), hash(ix + 1, iy + 1, s), fx), fy);
}
const fbm = (x, y, s) => noise(x, y, s) * 0.55 + noise(x * 2.1, y * 2.1, s + 1) * 0.3 + noise(x * 4.3, y * 4.3, s + 2) * 0.15;
// Nearest cell and distance to its border: flat facets with cracks between them.
function facet(x, y, s) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let d1 = 9, d2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const dx = ix + i + hash(ix + i, iy + j, s) - x, dy = iy + j + hash(ix + i, iy + j, s + 1) - y;
    const d = dx * dx + dy * dy;
    if (d < d1) { d2 = d1; d1 = d; id = hash(ix + i, iy + j, s + 2); } else if (d < d2) d2 = d;
  }
  return [id, Math.sqrt(d2) - Math.sqrt(d1)];
}
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bayer = (x, y) => (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
// Pick from a dark-to-light ramp, with a thin dithered edge between tones.
const shade = (r, v, x, y, dither = 0.35) =>
  r[clamp(Math.floor(v * r.length + (bayer(x, y) - 0.5) * dither), 0, r.length - 1)];

// Static scenery. Pixels left at KEY stay transparent, so paint with opaque colors only.
const KEY = 0x010203;
const cache = new Map();
function still(c, key, paint) {
  let list = cache.get(key);
  if (!list) {
    const rgb = new Uint8Array(c.width * c.height * 3);
    const layer = canvas(rgb, c.width, c.height);
    layer.rect(0, 0, c.width, c.height, KEY);
    paint(layer);
    list = [];
    const covers = new Uint8Array(c.width * c.height);
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      const color = layer.get(x, y);
      if (color !== KEY) { list.push(x, y, color); covers[y * c.width + x] = 1; }
    }
    list.has = (x, y) => x >= 0 && y >= 0 && x < c.width && covers[y * c.width + x] === 1;
    cache.set(key, list);
  }
  for (let i = 0; i < list.length; i += 3) c.set(list[i], list[i + 1], list[i + 2]);
  return list.has;
}

// Paint a w x h craft on its own sheet and lay it down at x, y, foreshortened while it turns. face 1 keeps the
// drawn heading, -1 mirrors it. A boat seen end-on is still as wide as its beam.
function turned(c, x, y, w, h, face, paint) {
  const l = canvas(new Uint8Array(w * h * 3), w, h), wide = Math.round(w * Math.max(0.3, Math.abs(face))), left = Math.round(x + (w - wide) / 2);
  l.rect(0, 0, w, h, KEY);
  paint(l);
  for (let j = 0; j < h; j++) for (let i = 0; i < wide; i++) {
    const s = Math.floor((i + 0.5) * w / wide), color = l.get(face < 0 ? w - 1 - s : s, j);
    if (color !== KEY) c.set(left + i, y + j, color);
  }
}

// ---- hand tools: drawn curves, brushed snow and crooked carpentry in place of ruled edges

// Smooth height of a hand-placed curve at x.
const bend = (knots) => (x) => {
  let i = 1;
  while (i < knots.length - 1 && x > knots[i][0]) i++;
  const at = (j) => knots[clamp(j, 0, knots.length - 1)], [a, b, e, f] = [at(i - 2), at(i - 1), at(i), at(i + 1)];
  const h = e[0] - b[0] || 1, k = clamp((x - b[0]) / h), m0 = (e[1] - a[1]) / (e[0] - a[0] || 1) * h, m1 = (f[1] - b[1]) / (f[0] - b[0] || 1) * h;
  return b[1] * (2 * k ** 3 - 3 * k * k + 1) + m0 * (k ** 3 - 2 * k * k + k) + e[1] * (3 * k * k - 2 * k ** 3) + m1 * (k ** 3 - k * k);
};
// Sample a curve through [x, y] points, for use as part of an outline.
const drawn = (points, n = 5) => Array.from({ length: (points.length - 1) * n + 1 }, (_, i) => glide(points, i / ((points.length - 1) * n)));
// Pull a round brush along [x, y, radius] points. color may be a function of x, y.
function stroke(l, path, color, dx = 0, dy = 0, scale = 1) {
  let long = 0;
  for (let i = 1; i < path.length; i++) long += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  const steps = Math.max(1, Math.ceil(long * 1.7));
  for (let s = 0; s <= steps; s++) {
    const [px, py, r = 0.5] = glide(path, s / steps), R = r * scale, x = Math.round(px + dx), y = Math.round(py + dy);
    for (let j = -Math.ceil(R); j <= R; j++) for (let i = -Math.ceil(R); i <= R; i++)
      if (i * i + j * j <= R * R + 0.2) l.set(x + i, y + j, typeof color === "function" ? color(x + i, y + j) : color);
  }
}
// Settled snow: blue belly, soft body, lit crown. s is a six-tone ramp, dark to light.
function snowbank(l, path, s, belly = 1.7) {
  stroke(l, path, s[0], 0.4, belly + 0.8, 0.96);
  stroke(l, path, s[1], 0.3, belly);
  stroke(l, path, s[2], 0.2, belly * 0.5);
  stroke(l, path, s[4]);
  stroke(l, path, s[5], -0.5, -0.9, 0.62);
}
// Icicles as [x, y, length, width]: no two alike.
function icicles(l, list, ice) {
  for (const [x, y, long, wide] of list) for (let j = 0; j < long; j++) {
    const w = Math.max(1, Math.round(wide * (1 - j / long)));
    for (let i = 0; i < w; i++) l.set(x - (w >> 1) + i, y + j, ice[j > long - 3 ? 2 : i === 0 ? 2 : i === w - 1 ? 0 : 1]);
  }
}
// Upright boards. Each seam is [x at the top, x at the bottom, bow]; tones pick from the wood ramp.
function planks(l, outline, y0, y1, seams, tones, wood, seed) {
  const seam = (i, v) => lerp(seams[i][0], seams[i][1], v) + seams[i][2] * Math.sin(Math.PI * clamp(v));
  shape(l, outline, (x, y) => {
    const v = (y - y0) / (y1 - y0);
    let i = 0;
    while (i < seams.length - 1 && x >= seam(i + 1, v)) i++;
    const left = x - seam(i, v), right = i < seams.length - 1 ? seam(i + 1, v) - x : 9, grain = noise(x * 0.9 + i * 17, y / 8 + i * 5, seed);
    if (left < 0.9) return wood[0];
    return wood[clamp(Math.round(tones[i % tones.length] + (left < 2 ? 0.9 : 0) - (right < 1.6 ? 0.6 : 0) + (grain > 0.74 ? -1 : grain < 0.22 ? 0.7 : 0)), 0, wood.length - 1)];
  });
}
// Stacked logs or lap boards between drawn seams, rounded by light from above.
function logs(l, outline, seams, tones, wood, seed) {
  shape(l, outline, (x, y) => {
    let i = 0;
    while (i < seams.length - 2 && y >= seams[i + 1](x)) i++;
    const top = seams[i](x), v = (y - top) / (seams[i + 1](x) - top), grain = noise(x / 9 + i * 7, y * 0.8, seed);
    return wood[clamp(Math.round(tones[i % tones.length] + (v < 0.2 ? 1.1 : v < 0.55 ? 0.35 : v < 0.8 ? -0.35 : -1.9) + (grain > 0.76 ? -0.9 : grain < 0.2 ? 0.6 : 0)), 0, wood.length - 1)];
  });
}
// A window nobody measured twice: lean and tilt skew it, arch lifts its head, bars bend a little.
function casement(l, { x, y, w, h, lean = 0, tilt = 0, arch = 0, cols = [0], rows = [0], frame, glass, thick = 2 }) {
  for (let py = Math.floor(y - h * (0.5 + arch) - 3); py <= y + h / 2 + 3; py++) for (let px = Math.floor(x - w / 2 - 4); px <= x + w / 2 + 4; px++) {
    const v = (py - y - tilt * (px - x) / w) / h, u = (px - x - lean * v) / w + 0.006 * Math.sin(v * 7 + x), head = -0.5 - arch * (1 - 4 * u * u);
    if (Math.abs(u) > 0.5 || v > 0.5 || v < head) continue;
    const eu = (0.5 - Math.abs(u)) * w, ev = Math.min(v - head, 0.5 - v) * h;
    if (eu < thick || ev < thick) { l.set(px, py, frame[eu < 1 || ev < 1 ? 1 : u < -0.3 || v < -0.3 ? 3 : 2]); continue; }
    if (cols.some((q, i) => Math.abs(u - q - 0.014 * Math.sin(v * 5 + i * 2)) * w < 0.62) || rows.some((q, i) => Math.abs(v - q - 0.012 * Math.sin(u * 6 + i)) * h < 0.6)) { l.set(px, py, frame[2]); continue; }
    const drape = 0.5 - Math.abs(u) < 0.17 + 0.045 * Math.sin(v * 11 + (u > 0 ? 2 : 0)) - 0.06 * clamp(v);
    l.set(px, py, glass[drape ? (v < -0.1 ? 0 : 1) : clamp(Math.floor(1.6 + (v + 0.5) * 2.7 + 0.5 * Math.sin(px * 0.8)), 1, 4)]);
  }
}
// Plank shutter hanging from one hinge more than the other, with a cut-out heart.
function shutter(l, x, y, w, h, lean, tone, heart) {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const px = x + i + lean * j / h, edge = i === 0 || i === w - 1 || j === 0 || j === h - 1, rail = j === 3 || j === h - 4;
    l.set(px, y + j + Math.round(i * 0.12 * Math.sign(lean)), tone[edge ? 0 : rail ? 3 : i % 3 === 2 ? 1 : 2]);
  }
  if (heart) { const hx = x + (w >> 1) + lean * heart / h; l.rect(hx - 1, y + heart, 1, 1, tone[4]); l.rect(hx + 1, y + heart, 1, 1, tone[4]); l.rect(hx - 1, y + heart + 1, 3, 1, tone[4]); l.set(hx, y + heart + 2, tone[4]); }
}
// Foreground that stays in front of a repaint: run lengths over a box, in base 61, transparent run first.
const RUNS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
function matte(x, y, w, h, text) {
  const bits = new Uint8Array(w * h);
  let at = 0, on = 0;
  for (const run of text) { const n = RUNS.indexOf(run); if (on) bits.fill(1, at, at + n); at += n; on ^= 1; }
  return (px, py) => px >= x && py >= y && px < x + w && py < y + h && bits[(py - y) * w + px - x] === 1;
}

// ================================================================ aurora watch

const AUR = {
  light: {
    sky: ramp("6f88cf 7f8ccc 8e90ca 9c95c7 a89bc4 b2a0c3 c3a4c0 d4a8bd e4adba f5b1b7 ffb6b6 ffbcb5 ffc2b4 ffc8b3 ffceb2 ffd3b1 ffd9b0 ffdfaf ffe5ae ffe9b8 ffe9b8"),
    haze: 0xf3c3b4,
    snow: ramp("5164a4 6b7dba 8b9ad0 b0b7e0 dccfe4 f9e2dc fff6ea"),
    rock: ramp("323c6c 454c80 5d5d92 7f73a2 a78fae"),
    wood: ramp("26305c 34406f 4a5a88 7c8cb4"),
  },
  dark: {
    sky: ramp("080d1e 080e20 091021 0a1123 0a1224 0b1426 0b1527 0c1629 0c172a 0c172a 0d182b 0d182c 0e192d 0e1a2e 0f1b2f 0f1c31 101d32 101e33 111f35 111f35 111f35"),
    haze: 0x16304a,
    snow: ramp("16283f 203a55 2d506b 40708a 5b93a4 82b7ba b4dcd2"),
    rock: ramp("0c1629 121f36 1a2b45 263d57 38566c"),
    wood: ramp("08111f 0d192b 15283c 2b485a"),
  },
};

function auroraTerrain(l, dark) {
  const p = AUR[dark ? "dark" : "light"];
  const CX = 214, HZ = 160, F = 300, EYE = 9;
  // [screen x, summit row, distance, half width, seed]
  const peaks = [
    [47, 86, 520, 80, 1], [2, 108, 570, 70, 2], [94, 114, 650, 66, 3], [140, 130, 780, 60, 4],
    [184, 134, 1050, 50, 5], [232, 126, 1050, 60, 6], [268, 133, 920, 46, 7],
    [304, 119, 720, 60, 8], [346, 92, 540, 84, 9], [388, 104, 570, 66, 10],
  ].map(([sx, top, z, w, s]) => ({ X: (sx - CX) * z / F, z, h: (HZ - top) * z / F + EYE, r: w * z / F, s }));
  const height = (X, z) => {
    let h = 0;
    const wx = X + 22 * (fbm(X / 50, z / 50, 31) - 0.5), wz = z + 30 * (fbm(X / 60, z / 60, 41) - 0.5);
    for (const q of peaks) {
      const dx = wx - q.X, dz = (wz - q.z) * 0.8, d = Math.hypot(dx, dz) / q.r;
      if (d >= 1.05) continue;
      // Spurs and gullies radiate from each summit.
      const a = Math.atan2(dz, dx) * 2.6 + q.s * 3 + 0.8 * noise(d * 5, q.s, 51);
      const spur = Math.abs(2 * noise(a, q.s, 61) - 1) * 0.65 + Math.abs(2 * noise(a * 2.3, d * 3, 62) - 1) * 0.35;
      h = Math.max(h, q.h * Math.pow(Math.max(0, 1 - d * (0.86 + 0.42 * spur * smooth(0, 0.35, d))), 1.18));
    }
    const rough = Math.abs(2 * noise(X / 13, z / 13, 9) - 1) + 0.5 * Math.abs(2 * noise(X / 5.5, z / 5.5, 10) - 1);
    return h - clamp(h / 30) * rough * 7 - 3;
  };
  const L = [-0.7, 0.55, -0.42];
  const wood = [];
  for (let x = 0; x < 384; x++) {
    let top = HZ + 1;
    for (let z = 330; z < 1150; z += 1.6) {
      const X = (x + 0.5 - CX) * z / F, h = height(X, z);
      const y = Math.round(HZ - F * (h - EYE) / z - 3);
      if (y >= top || h < 0.5) continue;
      const e = 2.4;
      let nx = height(X - e, z) - height(X + e, z), nz = height(X, z - e) - height(X, z + e), ny = 2 * e;
      const n = Math.hypot(nx, ny, nz); nx /= n; ny /= n; nz /= n;
      const lit = clamp((nx * L[0] + ny * L[1] + nz * L[2]) * 0.78 + 0.26 - 0.2 * smooth(290, 350, x));
      const far = smooth(470, 1080, z) * (dark ? 0.55 : 0.62);
      for (let yy = Math.max(0, y); yy < top; yy++) {
        const cover = ny * 1.25 + 0.34 * noise(x / 2.4, yy / 4, 71) + smooth(8, 50, HZ - yy) * 0.34;
        const color = cover > 0.86 ? shade(p.snow, lit, x, yy, 0.45) : shade(p.rock, lit * 1.15, x, yy, 0.45);
        l.set(x, yy, mix(color, p.haze, far));
        if (z < 660 && HZ - yy < 6 + 13 * noise(x / 11, 3, 81)) wood.push([x, yy]);
      }
      top = y;
    }
  }
  // Spruce on the lower slopes, back row first, each with snow on its lit side.
  wood.sort((a, b) => a[1] - b[1]);
  for (const [x, y] of wood) {
    if (hash(x, y, 5) > 0.15) continue;
    const tall = 6 + Math.floor(4 * hash(x, y, 6)), near = clamp((y - 142) / 18);
    for (let j = 0; j < tall; j++) {
      const w = Math.floor(j * 0.36 + (j % 2) * 0.6);
      for (let i = -w; i <= w; i++)
        l.set(x + i, y - tall + j + 1, p.wood[i === -w && j % 2 ? 3 : i < 0 ? 2 : hash(x, j, 7) > 0.6 ? 1 : 0]);
    }
    l.set(x, y - tall, mix(p.wood[3], p.wood[1], near));
  }
  // Frosty shoreline.
  for (let x = 0; x < 384; x++) if (l.get(x, HZ - 1) !== KEY) {
    l.set(x, HZ, p.snow[noise(x / 4, 1, 83) > 0.45 ? 4 : 2]);
    l.set(x, HZ + 1, p.wood[0]);
  }
}

// The film's curtain lives on a 2 px grid. Lift it off the sky, comb it into fine rays and lay it
// back over a dithered gradient.
const auroraRay = Array.from({ length: 384 }, (_, x) => [
  9 * (noise(x / 5, 0, 3) - 0.5) + 7 * (noise(x / 1.4, 0, 4) - 0.5),
  0.8 + 0.42 * (0.45 * noise(x / 3.1, 0, 6) + 0.55 * hash(x, 0, 7)),
  hash(x, 0, 8),
]);
const auroraOldRidge = poly([[0, 130], [30, 126], [45, 121], [60, 126], [76, 138], [98, 139], [122, 149], [165, 146], [205, 133], [222, 130], [240, 139], [262, 147], [285, 138], [312, 134], [326, 120], [350, 118], [372, 115], [384, 118]]);
function auroraSky(c, dark) {
  const p = AUR[dark ? "dark" : "light"], GW = 192, GH = 74;
  const grid = new Float32Array(GW * GH * 3);
  for (let j = 0; j < GH; j++) {
    const base = dark ? mix(p.sky[j >> 2], p.sky[(j >> 2) + 1], (j & 3) / 4) : p.sky[j >> 2];
    for (let i = 0; i < GW; i++) {
      const o = 3 * (j * GW + i);
      if (2 * j > auroraOldRidge(2 * i) - 6) continue;
      // Of the four pixels, keep the one closest to its neighbours: that drops the painted stars.
      let best = 1e9, keep = 0;
      for (let k = 0; k < 4; k++) {
        const v = c.get(2 * i + (k & 1), 2 * j + (k >> 1));
        const r = (v >> 16) - (base >> 16), g = ((v >> 8) & 255) - ((base >> 8) & 255), b = (v & 255) - (base & 255);
        const l = i ? o - 3 : o, u = j ? o - 3 * GW : l;
        const d = Math.abs(2 * r - grid[l] - grid[u]) + Math.abs(2 * g - grid[l + 1] - grid[u + 1]) + Math.abs(2 * b - grid[l + 2] - grid[u + 2]);
        if (d < best) { best = d; keep = [r, g, b]; }
      }
      grid.set(keep, o);
    }
  }
  // Drop the lone 2 px sparks as well.
  for (let j = 1; j < GH - 1; j++) for (let i = 1; i < GW - 1; i++) {
    const o = 3 * (j * GW + i), off = (p1, p2) => Math.abs(grid[p1] - grid[p2]) + Math.abs(grid[p1 + 1] - grid[p2 + 1]) + Math.abs(grid[p1 + 2] - grid[p2 + 2]);
    if (off(o, o - 3) > 70 && off(o, o + 3) > 70 && off(o, o - 3 * GW) > 70 && off(o, o + 3 * GW) > 70)
      for (let k = 0; k < 3; k++) grid[o + k] = (grid[o - 3 + k] + grid[o + 3 + k]) / 2;
  }
  const q = dark ? 9 : 13;
  for (let y = 0; y < 146; y++) for (let x = 0; x < 384; x++) {
    const band = y / 8 - 0.5 + (bayer(x, y) - 0.5) * 0.5, b0 = Math.max(0, Math.floor(band * 2) / 2);
    const sky = mix(p.sky[Math.floor(b0)], p.sky[Math.floor(b0) + 1], b0 % 1);
    const [lift, gain, comb] = auroraRay[x];
    const gx = clamp(x / 2 - 0.25, 0, GW - 1.01), gy = clamp((y + lift) / 2, 0, GH - 1.01);
    const i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j, o = 3 * (j * GW + i), o2 = o + 3 * GW;
    let out = 0;
    for (let k = 0; k < 3; k++) {
      let v = (grid[o + k] * (1 - fx) + grid[o + 3 + k] * fx) * (1 - fy) + (grid[o2 + k] * (1 - fx) + grid[o2 + 3 + k] * fx) * fy;
      v = Math.floor(v * gain / q + 0.2 + 0.6 * comb) * q;
      out = (out << 8) | clamp(((sky >> (16 - 8 * k)) & 255) + v, 0, 255);
    }
    c.set(x, y, out);
  }
}

// ---- shared rock and snow painter: everything below top(x), lit from the upper left
function crag(l, x0, x1, bottom, top, rock, snow, seed, { deep = 7, ledge = 0.42, cell = 9 } = {}) {
  for (let x = x0; x < x1; x++) {
    const y0 = Math.round(top(x)), slope = top(x + 2) - top(x - 2);
    const cap = deep * (0.55 + 0.8 * noise(x / 6, 0, seed)) * clamp(1.15 - Math.abs(slope) * 0.09, 0.35, 1);
    for (let y = y0; y < bottom; y++) {
      const d = y - y0;
      if (d < cap) {
        const v = 0.98 - d / cap * 0.62 - clamp(slope * 0.1, 0, 0.3) + 0.24 * (noise(x / 7, y / 2.5, seed + 1) - 0.5);
        l.set(x, y, d === 0 && slope < 3 ? snow.at(-1) : shade(snow, v, x, y, 0.5));
        continue;
      }
      const [id, edge] = facet(x / cell + y / 40, y / (cell * 0.72), seed + 2);
      const [, up] = facet((x - 1) / cell + (y - 1) / 40, (y - 1) / (cell * 0.72), seed + 2);
      let v = 0.12 + id * 0.55 + (up < edge ? 0.12 : -0.08) - clamp((y - y0) / 90, 0, 0.3);
      if (edge < 0.09) v = 0;
      // Snow rests on slanted ledges: bright lip, blue underside.
      const slant = y + x * 0.22 + 5 * noise(x / 9, 0, seed + 4), row = Math.floor(slant / 13), into = slant - row * 13;
      const rest = 5.5 * (noise(x / 15 + row * 7, row, seed + 3) - ledge) / (1 - ledge) + 1.2 * noise(x / 2.5, row, seed + 5);
      if (into < rest && rest > 1.2 && d > cap + 2) {
        l.set(x, y, shade(snow, 0.95 - 0.6 * into / rest - 0.15 * noise(x / 5, y / 2, seed + 6), x, y, 0.4));
      } else l.set(x, y, d < cap + 1.6 ? rock[0] : shade(rock, v, x, y, 0.4));
    }
  }
}
const tint = (ink, color, amount) => Object.fromEntries(Object.entries(ink).map(([k, v]) => [k, mix(v, color, amount)]));
// Warm light pooled on whatever is already there.
function glow(c, x, y, rx, ry, color, power, steps = 5) {
  for (let j = -Math.ceil(ry); j <= ry; j++) for (let i = -Math.ceil(rx); i <= rx; i++) {
    const d = Math.hypot(i / rx, j / ry);
    if (d < 1) c.set(x + i, y + j, color, power * Math.ceil((1 - d) * (1 - d) * steps + bayer(x + i, y + j) * 0.6 - 0.3) / steps);
  }
}
// Same as sprite, with a soft dark rim so small actors read against busy scenery.
function rimmed(c, x, y, rows, ink, flip, rim, alpha = 0.5) {
  const on = (i, j) => ink[rows[j]?.[flip ? rows[j].length - 1 - i : i]] != null, wide = Math.max(...rows.map((r) => r.length));
  for (let j = -1; j <= rows.length; j++) for (let i = -1; i <= wide; i++)
    if (!on(i, j) && (on(i - 1, j) || on(i + 1, j) || on(i, j - 1) || on(i, j + 1))) c.set(x + i, y + j, rim, alpha);
  c.sprite(x, y, rows, ink, flip);
}
// Rising smoke: n soft puffs that grow, drift and thin out over a whole number of cycles.
function smoke(c, t, x, y, { n = 9, cycles = 3, rise = 26, drift = 12, size = 3.6, color, alpha = 0.5, sway = 2 }) {
  for (let i = 0; i < n; i++) {
    const k = phase(t, cycles, i / n), r = 0.8 + size * Math.sqrt(k);
    const px = x + drift * k * k + sway * Math.sin(TAU * (k * 1.2 + i * 0.37)) * k, py = y - rise * k;
    const a = Math.ceil(alpha * smooth(0, 0.08, k) * (1 - k) * 12) / 12;
    c.disk(px, py, r, color, a);
    c.disk(px - r * 0.3, py - r * 0.35, r * 0.5, mix(color, 0xffffff, 0.35), a * 0.6);
  }
}

const REINDEER = {
  up: [
    "..a...a.................", "a.a..a..a...............", "a.aa.a.aa...............", ".a.aaa.a................",
    "..aa.aa.................", "...aab..................", "....bbbl................", "..bbbbb.................",
    ".bbkbbb.................", "kbbbbmww................", ".bb..mwww...............", ".....mwwwbbbbbbbb.......",
    "......wwbblllllbbbw.....", "......mbbbbbbbbbbbww....", "......mbbbbbbbbbbbbw....", ".......mmbbbbbbmbbb.....",
    ".......mm.wwww..mbb.....", ".......m.m......m.b.....", ".......m.m......m.b.....", ".......m.m......m.m.....", ".......h.h......h.h.....",
  ],
  down: [
    "", "", "", "", "", "", "", "", "", "", "", ".........bbbbbbbb.......",
    ".......wbblllllbbbw.....", "a.a...wmbbbbbbbbbbww....", "a.aa.wwmbbbbbbbbbbbw....", ".aaawwwmmbbbbbbmbbb.....",
    "..abbbbmm.wwww..mbb.....", ".bbbbb.m.m......m.b.....", "kbkbb..m.m......m.b.....", ".bb....m.m......m.m.....", ".......h.h......h.h.....",
  ],
};
const DEER_INK = { a: 0x9c7a5e, b: 0x7d5c4c, l: 0x9d7a62, m: 0x523c3c, w: 0xeadfd2, k: 0x1c1720, h: 0x2a2028 };

function auroraShore(l, dark) {
  const p = AUR[dark ? "dark" : "light"];
  const snow = p.snow.slice(1), rock = dark ? ramp("070e1b 0d1829 16263c 21384f 32516a") : ramp("28315f 36427a 4a5890 6573a8 8791bd");
  const wood = dark ? ramp("0b111d 17202e 263240 3a4852 58696f") : ramp("35233b 5a3540 85503f b27650 dba673");
  const red = dark ? ramp("1a1220 33191f 4d2528 6b3431 87483d") : ramp("4a1f35 7a2a35 a53a38 c9503f e2735a");
  const trim = dark ? ramp("4f6b7c 86a9b2 b9d6d3") : ramp("a9a4cc e8dbe4 fffaf0");
  const line = dark ? 0x060a13 : 0x261b38;
  crag(l, 0, 188, 216, poly([[0, 171], [12, 169], [64, 170], [80, 173], [100, 175], [118, 180], [134, 188], [148, 194], [160, 203], [174, 209], [188, 216]]), rock, snow, 101);

  // Pier: driftwood posts that have shifted with the ice, planks cut from whatever washed up.
  const deck = bend([[113, 184.6], [124, 184], [137, 185.2], [150, 183.9], [162, 185.3], [174, 184]]);
  for (const [x, foot, lean, r] of [[125.6, 199, -1.4, 1.5], [137, 201, 1.2, 1.1], [147.6, 200, -0.8, 1.7], [159.4, 202, 1.6, 1.2], [169.6, 200, -0.6, 1.6]]) {
    stroke(l, [[x, 186, r], [x + lean * 0.7, 192, r - 0.2], [x + lean, foot, r]], wood[1]); stroke(l, [[x - 0.7, 187, 0.5], [x + lean - 0.7, foot - 1, 0.5]], wood[3]);
    l.rect(x + lean - 2, foot, 5, 1, p.snow[4]); l.set(x + lean + 3, foot + 1, p.snow[3]); if (r > 1.4) { l.rect(x + lean * 0.4 - 2, 189, 4, 1, trim[0]); l.rect(x + lean * 0.4 - 2, 191, 4, 1, trim[0]); }
  }
  stroke(l, [[126, 197, 0.6], [131, 194, 0.7], [137, 188, 0.6]], wood[1]); stroke(l, [[148, 190, 0.6], [153, 195, 0.7], [160, 197, 0.6]], wood[2]);
  for (let x = 113, i = 0; x < 174; i++) {
    const wide = 3 + Math.floor(3.4 * hash(i, 0, 19)), lift = Math.round(1.4 * hash(i, 1, 19) - 0.5), thick = 3 + Math.floor(2 * hash(i, 2, 19)), tone = 2 + Math.floor(2 * hash(i, 3, 19));
    for (let q = 0; q < wide && x + q < 175; q++) { const y = Math.round(deck(x + q)) - (q === wide - 1 ? 0 : lift > 0 ? 1 : 0); for (let j = 0; j < thick + 1; j++) l.set(x + q, y + j, j === 0 ? wood[4] : j === thick ? wood[0] : q === 0 ? wood[1] : wood[j === 1 ? tone : tone - 1]); }
    x += wide + (hash(i, 4, 19) > 0.72 ? 1 : 0);
  }
  for (const path of [[[133, 184, 0.7], [138, 183.4, 1.3], [143, 183.6, 0.7]], [[153, 183.4, 0.6], [157, 183, 1.1], [161, 184, 0.6]]]) stroke(l, path, p.snow[5]);
  stroke(l, [[170.4, 186, 1.5], [169.6, 180, 1.3], [170.6, 172, 1.2]], wood[1]); stroke(l, [[169.6, 184, 0.5], [169.8, 173, 0.5]], wood[3]); stroke(l, [[171, 172, 0.8], [168, 170.6, 0.7], [165, 171.6, 0.6]], wood[2]); snowbank(l, [[168, 170, 0.6], [171, 169.6, 1.2]], snow, 0.4);

  // Fish rack: crooked birch poles, lashed where they cross.
  for (const [foot, head, r] of [[[66.4, 176], [71.6, 157], 0.9], [[74.6, 177], [70, 157.6], 0.8], [[82.6, 177], [87, 156.6], 0.8], [[91.4, 176.4], [85.4, 158], 1]]) { stroke(l, [[...foot, r], [(foot[0] + head[0]) / 2 + 0.8, 167, r * 0.8], [...head, r * 0.7]], wood[1]); stroke(l, [[foot[0] - 0.5, foot[1] - 1, 0.4], [head[0] - 0.5, head[1] + 2, 0.4]], wood[3]); }
  const pole = [[65, 159.6, 0.7], [72, 159.4, 0.9], [79, 160.8, 0.7], [86, 160, 0.9], [94, 158.8, 0.6]];
  stroke(l, pole, wood[1], 0, 0.7); stroke(l, pole, wood[3]); for (const x of [70.6, 86.4]) { l.rect(x - 1, 158, 3, 4, trim[0]); l.set(x, 159, trim[1]); }
  for (const path of [[[74, 158.6, 0.5], [77, 158.8, 0.9], [80, 159.4, 0.5]], [[88, 158.4, 0.5], [91, 157.6, 0.9]]]) stroke(l, path, p.snow[5]);

  // The cabin: a century of frost heave under it, and a ridge that has given up being level.
  const ink = [line, ...red], bark = [line, ...wood], frame = [wood[0], trim[0], trim[1], trim[2]];
  const glass = dark ? ramp("a8521f e08a35 ffb84f ffcf72 ffe7a1") : ramp("4e7ea6 6fa2c4 9cc4cf f7cf94 fff1c4");
  planks(l, [[32, 148], [67, 149], [66.4, 160], [67.4, 171], [33, 171]], 148, 171, [[32, 33, 0], [36.4, 36, 0.5], [40, 41, 0], [47, 46.6, -0.4], [51, 51.6, 0.6], [55.6, 55, -0.5], [60, 60.8, 0.6], [63.4, 63, 0]], [2.4, 3, 2, 2.6, 3, 2.2, 2.8, 2], ink, 21);
  for (let x = 33; x < 67; x++) for (let j = 0; j < 4; j++) if (l.get(x, 150 + j) !== KEY) l.set(x, 150 + j, ink[j < 2 ? 0 : 1]);
  planks(l, [[21.6, 132], [28, 141], [33.6, 148], [34.4, 160], [33.4, 171], [12.4, 171], [11.6, 159], [12.8, 149], [16.6, 141]], 132, 171, [[8, 11, 0], [15, 14.6, 0.5], [18, 18.8, -0.5], [22.4, 22, 0.6], [26, 26.6, -0.6], [30, 29.4, 0.4]], [3.6, 3, 4, 3.2, 3.8, 2.8], ink, 22);
  for (const [x, y] of [[16, 164], [27, 150], [24, 146], [62, 157], [49, 166]]) { l.set(x, y, ink[1]); l.set(x + 1, y, ink[2]); }
  // Footing stones, no two alike.
  for (const [x, y, w, h, v] of [[10, 168, 8, 5, 2], [18, 169, 6, 4, 3], [24, 168, 9, 5, 2], [33, 169, 5, 4, 1], [50, 168, 7, 5, 2], [57, 169, 5, 4, 3], [62, 168, 7, 5, 1]]) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (((i - (w - 1) / 2) / (w / 2)) ** 4 + ((j - (h - 1) / 2) / (h / 2)) ** 4 <= 1.05) l.set(x + i, y + j, rock[clamp(v + (j < 1 ? 1 : 0) - (j > h - 2 ? 1 : 0), 0, 4)]);
  stroke(l, [[11.8, 168, 0.8], [11.4, 158, 0.6], [12.6, 150, 0.8]], trim[1]); stroke(l, [[33.4, 168, 0.8], [34, 159, 0.7], [33.2, 151, 0.8]], trim[2]); stroke(l, [[66.6, 168, 0.7], [66, 159, 0.6], [66.6, 153, 0.7]], trim[0]);
  // Roof under deep snow; the warm patch by the chimney shows birch shingles.
  const ridge = [[20, 130.6], [29, 132], [39, 134], [49, 132.4], [59, 129.4]], verge = [[59, 129.4], [62.6, 136], [67.6, 141.6], [70, 146.6], [75, 151]], eave = [[75, 151], [66, 151.6], [57, 150], [47, 152], [35, 152.4]];
  shape(l, [...drawn(ridge), ...drawn(verge), ...drawn(eave), [30, 143]], (x, y) => { const lap = (y + 1.8 * Math.sin(x * 0.17) - 130) / 6.5; return shade(p.snow.slice(1), 0.84 - 0.02 * (y - 130) - 0.24 * smooth(0.62, 1, lap % 1) + 0.12 * Math.sin(x * 0.2 + Math.floor(lap) * 2), x, y, 0.5); });
  shape(l, drawn([[53, 135], [59, 134.4], [63.6, 139], [62, 143.6], [56, 143], [52, 139.4], [53, 135]], 3), (x, y) => { const row = Math.floor((y + x * 0.1) / 2.6), k = Math.floor((x + (row & 1) * 2) / 4); return (y + x * 0.1) / 2.6 - row < 0.3 ? bark[0] : wood[1 + Math.floor(3 * hash(k, row, 23))]; });
  for (const [x, y] of [[53, 134], [55, 133], [58, 133], [61, 135], [63, 138]]) l.rect(x, y, 2, 1, p.snow[6]);
  // Gable boards, and the drift that rides on them.
  stroke(l, [[24, 129.4, 0.8], [18, 139, 1], [12, 147, 1], [5.6, 152.6, 1.2]], bark[1], 0, 2.2); stroke(l, [[19.6, 129.4, 0.8], [26, 138.6, 1], [31.4, 146, 1], [37, 152.4, 1.1]], bark[1], 0, 2.2);
  stroke(l, [[24, 130.4, 0.5], [18, 139.8, 0.5], [6, 153, 0.5]], trim[1], 1, 2.6); stroke(l, [[25, 138, 0.5], [31, 146.4, 0.5], [36, 152, 0.5]], trim[0], -1, 2.4);
  snowbank(l, [[25, 131, 1.2], [28, 136, 1.9], [31, 140.6, 1.2], [34.6, 146, 2], [38, 151, 1.4]], snow, 1);
  snowbank(l, [[3.6, 150.4, 1.5], [7.4, 148, 2.5], [11, 144, 1.5], [14, 139.4, 2.4], [17.4, 134.6, 1.5], [20.6, 130, 2.3], [23, 129.4, 1.2]], snow, 1);
  snowbank(l, [[24, 130.4, 1.3], [30, 130.8, 2.3], [36, 132.8, 1.5], [43, 133, 2.4]], snow, 1.4); snowbank(l, [[52, 130.4, 1.6], [57, 128.6, 2.4], [61, 132, 1.3]], snow, 1.4);
  snowbank(l, [[37, 151.4, 1.6], [43, 150.6, 2.6], [49, 150.8, 1.6], [55, 149, 2.7], [61, 149.6, 1.7], [68, 149.8, 2.5], [75, 150.4, 1.5]], snow, 1.3);
  icicles(l, [[40, 153, 5, 2], [44, 154, 8, 2], [47, 153, 3, 1], [54, 152, 6, 2], [58, 152, 4, 1], [66, 152, 7, 2], [71, 152, 4, 1], [7, 151, 5, 1]], [p.snow[3], p.snow[4], p.snow[6]]);
  // Chimney of beach stones, leaning into the wind.
  shape(l, drawn([[44, 136], [43.6, 129], [44.6, 120.6], [51, 120], [51.4, 128], [52.6, 136]], 3), (x, y) => { const [id, edge] = facet(x / 3.2, y / 2.7, 24); return edge < 0.13 ? rock[0] : rock[clamp(1 + Math.floor(id * 3) + (x < 47 ? 1 : 0) - (x > 50 ? 1 : 0), 0, 4)]; });
  stroke(l, [[43, 120.8, 0.9], [48, 119.8, 1], [52.6, 120.6, 0.8]], rock[1]); snowbank(l, [[43, 119, 0.9], [46, 117.6, 1.6], [50, 118, 1.3], [53, 119.4, 0.7]], snow, 0.7); snowbank(l, [[43, 135.6, 1], [48, 136.6, 1.6], [54, 135, 1]], snow, 0.8);
  // Windows, a round loft light, and a door that has been planed to fit more than once.
  casement(l, { x: 22.6, y: 157.4, w: 11, h: 12, lean: 0.7, tilt: -0.8, arch: 0.1, cols: [0.06], rows: [-0.06], frame, glass, thick: 1 });
  casement(l, { x: 57.4, y: 160, w: 13, h: 11, lean: -0.8, tilt: 0.9, arch: 0.08, cols: [0.08], rows: [-0.06], frame, glass, thick: 1 });
  shutter(l, 14, 152, 3, 11, -0.6, [ink[1], ...wood], 0); shutter(l, 65, 155, 2, 9, 0.4, [ink[1], ...wood], 0);
  for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) { const d = Math.hypot(i, j * 1.1); if (d < 3.2) l.set(22 + i, 143 + j, d > 2.1 ? trim[1] : i === 0 || j === 0 ? trim[0] : glass[3]); }
  stroke(l, [[38, 170, 0.6], [37.4, 160, 0.6], [39, 155.4, 0.6], [42.6, 153.8, 0.7], [46.4, 155.2, 0.6], [47.2, 160, 0.6], [46.8, 170, 0.6]], trim[1]);
  planks(l, [...drawn([[38.6, 170], [38, 160], [39.6, 156], [42.6, 154.6], [45.6, 156], [46.4, 161], [46, 170]], 3)], 155, 170, [[37, 37.6, 0], [41, 40.6, 0.4], [43.6, 44, -0.4]], [2.4, 3, 2.2], wood, 25);
  shape(l, drawn([[40, 160.6], [40.4, 157.6], [42.8, 156.6], [45, 158], [45, 160.6], [40, 160.6]], 2), glass[3]); l.line(42, 157, 42, 160, wood[0]); l.set(45, 164, 0xe9c46a); l.rect(39, 162, 3, 1, bark[0]); l.rect(39, 167, 3, 1, bark[0]);
  for (const [x, y, w, v] of [[36, 170, 13, 3], [34, 172, 17, 2]]) for (let i = 0; i < w; i++) { const d = Math.round(0.7 * Math.sin(i * 0.5 + y)); l.rect(x + i, y + d, 1, 2, wood[i % 6 === 5 ? 1 : v]); if (i > 1 && i < 6) l.set(x + i, y + d, p.snow[5]); }
  for (const path of [[[15, 164.4, 0.6], [20, 163.6, 1.2], [25, 164, 0.7], [29, 163.4, 1]], [[50, 166.4, 0.6], [55, 166.6, 1.2], [60, 166, 0.7], [64, 167, 1]]]) snowbank(l, path, snow, 0.5);
  // Firewood split by hand and stacked in a hurry; skis against the wall.
  shape(l, [[-1, 160], [9, 159.6], [12, 166], [11, 172], [-1, 172]], bark[0]);
  for (const [i, [x, y, r]] of [[1, 169, 2], [5.4, 169.6, 1.7], [9, 168.8, 1.9], [2.6, 165.6, 1.8], [6.8, 166, 2], [10, 165.4, 1.4], [1, 162.6, 1.6], [4.6, 162.4, 1.9], [8.4, 162.6, 1.6], [3, 159.6, 1.5], [6.6, 159.4, 1.7]].entries()) { l.disk(x, y, r, wood[1]); l.disk(x, y, r - 0.8, wood[i % 3 ? 3 : 4]); l.set(x + (i % 2), y, wood[2]); }
  snowbank(l, [[-1, 157.6, 1], [3, 156.6, 1.8], [7, 157, 1.3], [10, 159, 0.8]], snow, 0.7);
  stroke(l, [[28.6, 170, 0.5], [30, 158, 0.5], [30.6, 147, 0.5], [29.6, 145, 0.4]], dark ? 0x3d6d7c : 0x3f8fa8); stroke(l, [[31.6, 170, 0.5], [32, 158, 0.5], [32.6, 148, 0.5], [34, 146, 0.4]], dark ? 0x7e5b34 : 0xe8b04f);
  for (const path of [[[8, 172, 1.2], [16, 171, 2.2], [24, 172, 1.4], [32, 171.6, 1.8]], [[51, 172, 1.4], [57, 171, 2.1], [64, 172, 1.4], [70, 171.4, 1.8], [75, 173, 1]]]) snowbank(l, path, snow, 0.6);

  // Right bank and its spruces.
  crag(l, 280, 384, 216, poly([[280, 216], [292, 210], [306, 206], [320, 200], [336, 197], [352, 190], [368, 187], [384, 183]]), rock, snow, 131, { deep: 9 });
  spruce(l, 371, 192, 86, 19, p, 201);
  spruce(l, 351, 194, 52, 12, p, 202);
}

// A snow-laden spruce: stacked boughs, each with a lit shelf of snow over dark needles.
function spruce(l, x, y, h, w, p, seed) {
  l.rect(x - 1, y - 6, 3, 8, p.wood[0]);
  const tiers = Math.round(h / 6.5);
  for (let i = tiers; i >= 0; i--) {
    const k = i / tiers, cy = y - 4 - h * (1 - k) * 0.93, half = 1.5 + w * Math.pow(k, 0.86) * (0.86 + 0.24 * hash(i, 1, seed));
    const lean = (hash(i, 2, seed) - 0.5) * 2;
    for (let q = -Math.ceil(half); q <= half; q++) {
      const u = Math.abs(q) / half, droop = u * u * (3 + 4 * k), thick = (1 - u * 0.8) * (4 + 4 * k);
      const px = x + q + lean;
      for (let j = 0; j < thick + 2; j++) {
        const n = hash(px, i * 16 + j, seed + 1), yy = cy + droop + j - 3;
        if (j > thick && n > 0.5) continue;
        const cap = 1.6 + 1.9 * noise(px / 2.6, i, seed + 2) - (q > half * 0.5 ? 1 : 0);
        l.set(px, yy, j < cap
          ? p.snow[clamp(Math.round(6 - j * 1.2 - (q > 0 ? 1.4 : 0) - n * 0.8), 2, 6)]
          : p.wood[j > thick ? 0 : n > 0.78 ? 2 : n > 0.3 ? 1 : 0]);
      }
    }
  }
  l.line(x, y - h - 4, x, y - h, p.snow[5]);
}

function auroraWater(c, dark, t) {
  const HZ = 162, W = 384;
  // The sea of the film is one flat color per row plus moving glints: keep the glints, repaint the sea.
  const tone = dark ? ramp("21485a 1a3a4c 14303f 102735 0c1f2c 091823 07131d") : ramp("86b5c6 5f9dbb 4a8ab0 3d78a4 336696 2b5587 234677");
  const erased = [[0, 82, 0, 190], [94, 134, 178, 190], [258, 330, 192, 203]];
  for (let y = HZ; y < 216; y++) {
    const count = new Map();
    let base = 0, most = 0;
    for (let x = 180; x < W; x += 2) {
      const v = c.get(x, y), k = (count.get(v) || 0) + 1;
      count.set(v, k);
      if (k > most) { most = k; base = v; }
    }
    const d = (y - HZ) / (216 - HZ), len = 3 + d * 11, sea = d * 6.2;
    for (let x = 0; x < W; x++) {
      const cell = Math.floor((x + hash(y, 0, 21) * 40) / len), n = hash(cell, y, 22);
      // Broken mirror: each short dash looks up into the mountains and the curtain above them.
      const up = 160 - (y - 160) * 2.35 + (n - 0.5) * (5 + 16 * d), side = x + (hash(cell, y, 23) - 0.5) * (2 + 5 * d);
      const water = tone[clamp(Math.floor(sea + (n - 0.5) * 1.5), 0, 6)];
      const image = c.get(clamp(side, 0, W - 1), Math.max(2, up)) & (dark ? 0xf0f0f0 : 0xe8e8e8);
      let v = mix(water, image, (dark ? 0.42 : 0.34) * (1 - d * 0.45) * (n > 0.24 ? 1 : 0.35));
      const old = c.get(x, y);
      if (old !== base && !erased.some(([a, b, e, f]) => x >= a && x < b && y >= e && y < f)) {
        const k = 0.72, ch = (s) => clamp(((v >> s) & 255) + k * (((old >> s) & 255) - ((base >> s) & 255)), 0, 255) | 0;
        v = (ch(16) << 16) | (ch(8) << 8) | ch(0);
      }
      seaRow[x] = v;
    }
    for (let x = 0; x < W; x++) c.set(x, y, seaRow[x]);
  }
}
const seaRow = new Uint32Array(384);

// ---- the people, animals and machines around the fjord
const GEESE = [["w...w", ".wbw."], ["wwbww"], [".wbw.", "w...w"], ["wwbww"]];
function bird(c, x, y, beat, color, glide = false) {
  const rows = GEESE[glide ? 1 : beat & 3];
  c.sprite(x, y - (rows.length > 1 && rows[0][0] === "w" ? 1 : 0), rows, { w: color, b: mix(color, 0, 0.35) });
}
const BOAT = [
  "...........n..............", "..........yn..............", "...........n..............", "...........nn.............",
  ".........wwwwwww..........", ".........wgwgwgw....n.....", ".........wgwgwgw....n.....", "..r......wwwwwww....n....r",
  "..rr.....sssssss..o.n...rr", "..rrrbbbbbbbbbbbbbbbbbbrrr", "...wwwwwwwwwwwwwwwwwwwwww.", "...rrrrrrrrrrrrrrrrrrrrr..",
  "....rrrrrrrrrrrrrrrrrrr...", ".....kkkkkkkkkkkkkkkkk....",
];
const FLUKE = [
  ".kk.............kk.", "kmmkk.........kkmmk", ".kmmmkk.....kkmmmk.", "..kmmmmkk.kkmmmmk..", "...kkwmmmkmmmwkk...",
  ".....kkmmmmmkk.....", ".......kmmmk.......", ".......kmmmk.......", "......kkmmmkk......", "......kmmmmmk......", ".....kkmmmmmkk.....",
];
const WATCHER = [
  "..rrr....", ".rrrrr...", ".wwwww...", "..ssss...", "..sss....", ".jjjjy...", "jjjjjj...", "jjjjjjjo.", "jjjjj.oo.", "ppppppp..", "ppppppp..", ".....pp..", "....bbb..",
];
const DOG = ["...k.k", "...ggg", "...gwkk", "..gwww.", ".ggww..", ".gggw..", "ggggw..", "gg.gg..", "gggww.."];
const SEAL = [["......kk.", ".....gggk", "....gggg.", ".ggggggg.", "ggggggwg.", "k.ggggg.."], [".........", ".......kk", "....ggggk", ".ggggggg.", "ggggggwg.", "k.ggggg.."]];
const FLAMES = [
  ["...o...", "..oo...", "..oyo..", ".oyyo..", ".oyyyo.", "oyywyyo", ".oywyo."],
  ["..o....", "..oo...", ".oyo.o.", ".oyyoo.", "oyyyyo.", "oywwyyo", ".oywyo."],
  ["....o..", "...oo..", "..oyo..", ".ooyyo.", ".oyyyyo", "oyywwyo", ".oywyo."],
  [".......", "...o...", "..oyo..", ".oyyoo.", "ooyyyo.", "oyywwyo", ".oywyo."],
];

function auroraVillage(l, dark) {
  const p = AUR[dark ? "dark" : "light"], pane = dark ? 0xffcf77 : 0xfbe3b0, line = dark ? 0x0b1626 : 0x4a4a7c, snow = dark ? 0xb4dcd2 : 0xfff6ea, shadow = dark ? 0x5b93a4 : 0xb0b7e0;
  const lit = (x, y) => { l.set(x, y, pane); if (dark) l.set(x, y + 1, mix(pane, 0xd06a30, 0.5)); };
  // Waterline of the far shore: snow tongues, boulders and small coves instead of a drawn rule.
  for (let x = 62; x < 384; x++) {
    const deep = Math.round(3.4 * noise(x / 9, 0, 41) * noise(x / 3.1, 1, 41) * 1.6), skip = noise(x / 14, 2, 41) > 0.72;
    for (let j = 0; j < deep; j++) l.set(x, 161 + j, j === deep - 1 ? p.rock[1] : p.snow[j ? 3 : 5]);
    if (!deep && skip) l.set(x, 161, p.rock[0]);
  }
  for (const [x, w, h] of [[112, 5, 3], [121, 3, 2], [146, 7, 3], [158, 4, 2], [181, 6, 3], [282, 5, 2], [291, 8, 3], [312, 4, 2], [326, 6, 3], [340, 4, 2]]) for (let j = 0; j < h; j++) for (let i = 0; i < w - j; i++) l.set(x + i + (j >> 1), 163 - h + j + 1, j === 0 ? p.snow[5] : p.rock[i < w / 3 ? 2 : 1]);
  // Fishermen's houses on stilts: [x, eave, width, ridge x, ridge height, lean, wall, side roof].
  const walls = dark ? ramp("6a3236 7c6238 8b9aa2 743438 5a6f80 7c6238 6a3236") : ramp("c04a40 e0a552 f4ece2 b8443c 88a7bd e8b863 c04a40");
  [[213, 157, 6, 0.36, 5, -0.6, 0, 0], [220.6, 155, 8, 0.66, 4, 0.6, 7, 1], [230, 156, 6, 0.5, 6, 0.4, 0, 2], [237.4, 156, 8, 0.3, 4, -0.5, 5, 3], [246.4, 153, 7, 0.58, 5, 0.7, 0, 4], [255, 156, 7, 0.4, 4, -0.4, 4, 5], [264, 157.6, 6, 0.6, 5, 0.8, 0, 6]].forEach(([x, y, w, at, rise, lean, side, i]) => {
    for (let q = 0; q <= w; q += 2 + (i % 2)) stroke(l, [[x + q, 160, 0.5], [x + q + lean * 0.8, 164 + hash(q, i, 42) * 1.6, 0.4]], line);
    shape(l, [[x + lean, y], [x + w + lean, y + 0.4], [x + w, 161.4], [x, 161.4]], (px, py) => (px > x + w - 2.4 ? mix(walls[i], line, 0.38) : (px + i) % 3 === 0 ? mix(walls[i], line, 0.14) : walls[i]));
    const px = x + lean + w * at, roof = [...drawn([[x + lean - 1.6, y + 0.8], [lerp(x + lean, px, 0.5), y - rise * 0.38], [px, y - rise]], 2), ...(side ? drawn([[px, y - rise], [px + side * 0.6, y - rise + 1], [x + w + lean + 1, y - rise * 0.7]], 2) : []), ...drawn([[side ? x + w + lean + 1 : px, side ? y - rise * 0.7 : y - rise], [lerp(px, x + w + lean, 0.6), y - rise * 0.42 + (side ? 0.6 : 0)], [x + w + lean + 2, y + 1]], 2)];
    shape(l, roof, (qx, qy) => (qy > y - 0.6 || qx > px + 1.6 ? shadow : snow));
    lit(Math.round(x + lean + 1.4), y + 2); if (w > 5) lit(Math.round(x + lean + w - 3.4), y + 2 + (i % 2)); if (i % 2 === 0) { l.rect(x + lean + w - 2, y - rise + 1, 1, 3, line); l.set(x + lean + w - 2, y - rise, snow); }
  });
  // Boardwalk between them, one plank at a time.
  for (let x = 210; x < 273; x++) if (hash(x >> 1, 0, 43) > 0.12) { const y = 161 + (noise(x / 6, 0, 43) > 0.58 ? 1 : 0); l.set(x, y, hash(x >> 2, 1, 43) > 0.4 ? snow : shadow); l.set(x, y + 1, line); }
  // The church has settled toward the sea; its spire was bent true again by a shipwright.
  const white = dark ? 0x8fa6ae : 0xfaf1e6, shade2 = mix(white, line, 0.3), slate = dark ? 0x1d3448 : 0x5a5688;
  shape(l, [[200, 153], [209.4, 153.6], [209, 162], [200, 162]], (x) => (x > 206 ? shade2 : white)); shape(l, [...drawn([[199, 154], [202.6, 150.6], [207, 149.4], [209, 151.6], [211, 155]], 3)], (x, y) => (y > 152.6 ? shadow : snow));
  shape(l, [[194.4, 149], [199.6, 148.6], [200.4, 162], [194.8, 162]], (x) => (x > 198 ? shade2 : white));
  shape(l, drawn([[193, 150], [195.4, 146.4], [196.2, 142], [197.4, 137.4], [198, 142.4], [199, 146], [201.6, 149.6]], 3), (x) => (x < 197 ? mix(slate, snow, 0.35) : slate)); stroke(l, [[193, 149.6, 0.5], [197, 149, 0.6], [201, 149.4, 0.5]], snow); l.set(197, 136, 0xe9c46a);
  lit(197, 152); lit(203, 156); lit(206, 157); l.rect(197, 158, 1, 4, line);
  for (let x = 190; x < 213; x++) l.rect(x, 161 + (noise(x / 4, 5, 43) > 0.55 ? 1 : 0), 1, 2, p.snow[noise(x / 3, 6, 43) > 0.5 ? 5 : 3]);
}

function auroraFar(c, dark, t) {
  // Two cable cars pass each other between the harbour station and the summit.
  const A = [298, 151], B = [341, 96], cable = dark ? 0x4f7384 : 0x5c5f8f;
  for (let i = 0; i <= 60; i++) {
    const k = i / 60;
    c.set(lerp(A[0], B[0], k), lerp(A[1], B[1], k) + 5 * Math.sin(Math.PI * k), cable, 0.8);
  }
  const body = dark ? ramp("7d2f35 ffd37c d9efe6") : ramp("c4453f fbe6b8 fff6ea");
  const hut = dark ? 0x2a4159 : 0x6a5a83, cap = dark ? 0xb4dcd2 : 0xfff6ea;
  shape(c, [[338, 91], [347, 90], [347.6, 96], [337.4, 97]], hut); shape(c, drawn([[335.6, 91.4], [338, 88.6], [343, 87.4], [346.6, 88.4], [349.4, 91.6], [343, 91], [335.6, 91.4]], 2), cap); c.rect(339, 85, 1, 3, hut);
  for (const x of [339, 342, 345]) c.set(x, 93, body[1]);
  shape(c, [[293.6, 147.6], [302, 148.4], [302.4, 155], [292.6, 155]], hut); shape(c, drawn([[290.6, 149], [294, 145.6], [299, 144.6], [304.6, 149], [298, 147.8], [290.6, 149]], 2), cap); c.rect(295, 150, 4, 2, body[1]);
  const run = track(t, [[0, 0], [0.04, 0], [0.46, 1], [0.54, 1], [0.96, 0], [1, 0]]);
  for (const k of [0.07 + 0.86 * run, 0.93 - 0.86 * run]) {
    const x = Math.round(lerp(A[0], B[0], k)), y = Math.round(lerp(A[1], B[1], k) + 5 * Math.sin(Math.PI * k));
    c.line(x, y, x, y + 2, cable);
    c.rect(x - 2, y + 3, 5, 5, body[0]); c.rect(x - 2, y + 4, 5, 2, body[1]); c.set(x, y + 4, body[0]); c.set(x, y + 5, body[0]); c.rect(x - 2, y + 2, 5, 1, body[2]);
  }
  // Three skiers carve one long line down the big peak; the tracks drift over later.
  const path = (k) => [46 + 40 * k + 5 * Math.sin(k * 26) * (0.4 + k), 93 + 46 * k + 1.4 * Math.cos(k * 26)];
  for (let i = 0; i < 3; i++) {
    const go = clamp((t - 0.08 - i * 0.035) / 0.4), fade = 1 - smooth(0.7, 0.92, t);
    if (!go || !fade) continue;
    for (let k = 0; k < go; k += 0.012) {
      const [x, y] = path(k);
      c.set(x + i * 2, y, dark ? 0xd3eee2 : 0x5a6cb0, 0.42 * fade);
    }
    if (go < 1) {
      const [x, y] = path(go), [nx] = path(go + 0.01), dir = nx > x ? 1 : -1;
      c.set(x + i * 2, y - 1, dark ? 0xe8683c : [0xe0482f, 0xf2a32c, 0x2a8f95][i]); c.set(x + i * 2, y - 2, 0x2b2744); c.set(x + i * 2, y, 0x2b2744);
      c.set(x + i * 2 - dir, y, 0xffffff, 0.8); c.set(x + i * 2 - 2 * dir, y - 1, 0xffffff, 0.5);
      if (dark) for (let q = 1; q < 6; q++) for (let j = -q >> 1; j <= q >> 1; j++) c.set(x + i * 2 + dir * q, y - 1 + j, 0xffe3a0, 0.5 - q * 0.07);
    }
  }
}

function auroraActors(c, dark, t) {
  const p = AUR[dark ? "dark" : "light"], foam = p.snow[6], night = 0x12263a;
  const ring = (x, y, r, a) => {
    for (let q = 0; q < TAU; q += 0.8 / (r + 1)) if (Math.sin(q * 3 + r) > -0.5) c.set(x + r * Math.cos(q), y + r * 0.26 * Math.sin(q), foam, a);
  };
  // Fishing boat: out from behind the spruces, a slow turn beside the ice, and home the same way.
  {
    const [go, face, way] = trip(t, 0.01, 0.47, 0.56, 0.99), x = Math.round(362 - 66 * go), y = 163 + Math.round(0.6 * sine(t, 9));
    const mid = x + 13, astern = Math.sign(face), half = 10 * Math.max(0.3, Math.abs(face));
    const ink = { r: 0xc8443c, w: 0xf6efe4, s: 0xb9b7d0, g: 0x5c86a4, b: 0x3a3050, n: 0x5b4152, k: 0x1f2c52, y: 0xffe08a, o: 0xe88a35 };
    if (go) turned(c, x, y, 26, 14, face, (l) => l.sprite(0, 0, BOAT, dark ? { ...tint(ink, night, 0.5), g: 0xffcd74, y: 0xfff2b8 } : ink));
    for (let j = 0; j < 5; j++) for (let i = 3; i < 23; i++) if (Math.abs(i - 13) <= half && hash(i >> 2, j, 33) > 0.3) c.set(x + i, y + 14 + j, dark ? 0x3a1f2a : 0x8b3a4a, 0.42 - j * 0.07);
    if (dark) for (let j = 0; j < 9; j++) if (j % 3) c.rect(mid - 1 - Math.round(2 * face) + (j & 1), y + 15 + j, 3, 1, 0xffcd74, 0.6 - j * 0.05);
    for (let i = 0; i < 15; i++) {
      const w = i * 2.4, j = Math.floor(w * 0.16);
      if (hash(i, Math.floor(t * 72) % 12, 34) > 0.2) { c.rect(mid - 1 + astern * (11 + w), y + 13 + j, 3, 1, foam, way * (0.75 - i * 0.045)); c.rect(mid - 1 + astern * (8 + w), y + 12, 2, 1, foam, way * (0.5 - i * 0.03)); }
    }
    c.rect(mid - 1 - astern * 11, y + 13, 3, 1, foam, way); c.rect(mid - 2 - astern * 12 + Math.floor(t * 48) % 2, y + 14, 4, 1, foam, 0.6 * way);
    // Gulls follow the catch.
    for (let i = 0; i < 4; i++) bird(c, mid - 2 + face * (13 + i * 6) + 3 * sine(t, 3 + i, i * 0.3), y - 3 - (i % 2) * 5 + 3 * sine(t, 4 + i, i * 0.4), Math.floor(t * 144 + i), dark ? 0x9cc3c9 : 0xfffaf0, phase(t, 6, i * 0.23) > 0.55);
  }
  // A humpback rolls, lifts its fluke and is gone.
  {
    const k = event(t, 0.12, 0.27), x = 226, y = 188;
    const skin = dark ? { k: 0x0d1c30, m: 0x3d6478, w: 0xb4dcd2 } : { k: 0x27315e, m: 0x4a5c92, w: 0xf9e2dc };
    if (k >= 0) {
      const back = Math.sin(Math.PI * clamp(k / 0.34)) * 5;
      for (let i = -11; i <= 11; i++) {
        const h = Math.floor(back * Math.sqrt(1 - (i / 11.5) ** 2));
        for (let j = 0; j < h; j++) c.set(x - 14 + 30 * k + i, y - j, j === h - 1 ? skin.m : skin.k);
      }
      if (back > 4) c.set(x - 10 + 30 * k, y - 5, skin.k);
      const blow = clamp((k - 0.03) / 0.22);
      if (blow > 0 && blow < 1) for (let i = 0; i < 16; i++) c.set(x - 7 + (hash(i, 1, 35) - 0.5) * 9 * blow, y - 5 - 13 * blow * hash(i, 2, 35), foam, 0.85 * (1 - blow));
      const up = track(k, [[0.24, 0], [0.42, 11], [0.6, 11], [0.8, 0]]), n = Math.round(up);
      c.sprite(x - 1, y - n + 1, FLUKE.slice(0, n), skin);
      if (k > 0.36 && k < 0.78) for (let i = 0; i < 9; i++) {
        const q = phase(k * 9 + hash(i, 3, 35));
        c.set(x + 1 + i * 2, y - n + 4 + q * (n - 2), foam, 0.8 * (1 - q));
      }
      if (k > 0.22) for (let i = 0; i < 3; i++) { const q = k - 0.22 - i * 0.12; if (q > 0) ring(x + 9, y + 1, 5 + 34 * q, 0.8 * (1 - k)); }
    }
  }
  // Orca family, three fins in step.
  {
    const k = event(t, 0.5, 0.44);
    if (k >= 0) [[0, 0, 7], [13, 5, 5], [22, -2, 4]].forEach(([dx, dy, tall], i) => {
      const x = 298 - 62 * k + dx, y = 201 + dy, rise = Math.max(0, Math.sin(TAU * (k * 3 - i * 0.14))) * smooth(0, 0.06, k) * (1 - smooth(0.93, 1, k)), h = Math.round(tall * rise);
      if (h < 1) return;
      const dark0 = dark ? 0x050a14 : 0x1a2148, dark1 = dark ? 0x1b3146 : 0x3b4a82;
      for (let j = 0; j < h; j++) c.rect(x + j * 0.35, y - 2 - j, Math.max(1, 3 - j * 0.45), 1, j === h - 1 ? dark1 : dark0);
      for (let q = -7; q <= 6; q++) { const b = Math.round(2.6 * rise * Math.sqrt(1 - (q / 7.2) ** 2)); for (let j = 0; j < b; j++) c.set(x + q, y - j, j === b - 1 ? dark1 : dark0); }
      c.rect(x - 6, y - 1, 2, 1, foam);
      c.rect(x - 9, y + 1, 5, 1, foam, 0.8); c.rect(x + 1, y + 1, 9, 1, foam, 0.55); c.rect(x + 7, y + 2, 7, 1, foam, 0.3);
    });
  }
  // Drift ice with a seal that keeps an eye on the boat.
  {
    const x = Math.round(256 + 7 * sine(t)), y = 180 + Math.round(0.6 * sine(t, 5));
    const ice = dark ? ramp("1f4a5e 3f8595 82b7ba c8ece2") : ramp("4f9fc0 93cfe0 d3ecf2 fffaf0");
    for (let i = 0; i < 28; i++) {
      const top = Math.round(1.6 * noise(i / 4, 0, 36) + (i < 3 || i > 24 ? 2 : 0)), low = 3 + Math.round(2.4 * noise(i / 3.4, 1, 36)) - (i < 2 || i > 25 ? 2 : 0);
      for (let j = top; j <= low; j++) c.set(x + i, y + j, ice[j === top ? 3 : j === top + 1 ? 2 : 1]);
      c.set(x + i, y + low + 1, ice[0]); if (i % 3) c.set(x + i, y + low + 3, ice[1], 0.4);
    }
    const look = t > 0.3 && t < 0.62 ? 0 : t > 0.8 && t < 0.9 ? 0 : 1, fur = { k: 0x232a45, g: 0x7d87a8, w: 0xc9cfe2 };
    c.sprite(x + 9, y - 5, SEAL[look], dark ? tint(fur, night, 0.35) : fur);
    const x2 = Math.round(212 - 5 * sine(t, 1, 0.2)), y2 = 206;
    for (let i = 0; i < 17; i++) { c.set(x2 + i, y2 + (i < 2 || i > 14), ice[3]); c.set(x2 + i, y2 + 1 + (i < 2 || i > 14), ice[2]); if (i > 1 && i < 15) { c.set(x2 + i, y2 + 2, ice[1]); c.set(x2 + i, y2 + 3, ice[0]); } }
    // Two little auks: one hops to the other and back.
    const hop = track(t, [[0.2, 0], [0.26, 5], [0.68, 5], [0.74, 0]]), air = (t > 0.2 && t < 0.26) || (t > 0.68 && t < 0.74) ? Math.floor(t * 120) & 1 : 0;
    for (const [ax, ay] of [[x2 + 3 + hop, y2 - 4 - air], [x2 + 12, y2 - 4]]) { c.rect(ax, ay, 2, 4, dark ? 0x35536e : 0x2a2f58); c.rect(ax, ay + 2, 1, 2, foam); c.set(ax - 1, ay, 0xe9a24c); }
  }
}

function auroraNear(c, dark, t) {
  const p = AUR[dark ? "dark" : "light"], foam = p.snow[6], night = 0x12263a;
  const wood = dark ? ramp("0b111d 263240 58696f") : ramp("35233b 85503f dba673");
  // Cod on the drying rack.
  for (let i = 0; i < 6; i++) {
    const x = 71 + i * 4 - (i > 2 ? 1 : 0), long = 7 + (i % 3), s = sine(t, 6, i * 0.13);
    for (let j = 0; j < long; j++) {
      const dx = Math.round(s * j / long);
      c.rect(x + dx, 162 + j, j > 1 && j < long - 2 ? 2 : 1, 1, j === long - 1 ? wood[0] : dark ? 0x6f8b93 : j % 3 ? 0xd9c0a8 : 0xb1907f);
    }
  }
  // Rowboat on its line, lantern on the pier.
  {
    const y = 191 + Math.round(0.7 * sine(t, 4)), x = 178 + Math.round(1.4 * sine(t, 2, 0.2));
    c.line(171, 186, x + 1, y - 1, dark ? 0x7d8f92 : 0xe8d9c4, 0.8);
    c.sprite(x, y - 3, ["k.....................kk", "krr.................rrrk", ".krrwwwwwwwwwwwwwwwwrrk.", "..krrrrrrrrrrrrrrrrrrk..", "...kkkkkkkkkkkkkkkkkk..."],
      dark ? { k: 0x0a1220, r: 0x3f5d6b, w: 0x7f9ea3 } : { k: 0x2c2748, r: 0x3f7f98, w: 0xf6e7d2 });
    c.line(x + 6, y - 2, x + 15, y - 4, wood[2]);
    for (let i = 0; i < 18; i++) if (hash(i >> 1, 0, 37) > 0.35) c.set(x + 3 + i, y + 3 + (i & 1), wood[0], 0.4);
    const s = Math.round(sine(t, 5)), lx = 165 + s;
    if (dark) { glow(c, lx, 177, 17, 14, 0xffb35c, 0.42); for (let j = 0; j < 12; j++) if (j % 4) c.rect(163 + (j * 7) % 4, 193 + j, 4 - (j >> 2), 1, 0xffb35c, 0.55 - j * 0.04); }
    c.set(165, 173, wood[0]); c.rect(lx - 1, 174, 3, 1, wood[0]); c.rect(lx - 1, 175, 3, 3, dark ? 0xffd98a : 0xffe9b0); c.set(lx, 176, dark ? 0xfffbe0 : 0xf5a640); c.rect(lx - 1, 178, 3, 1, wood[0]);
  }
  // Cabin light, chimney smoke, a pennant on the gable.
  if (dark) { glow(c, 22, 172, 14, 6, 0xffa94f, 0.55); glow(c, 56, 173, 15, 6, 0xffa94f, 0.5); glow(c, 42, 171, 8, 4, 0xffa94f, 0.4); }
  smoke(c, t, 47, 118, { n: 9, cycles: 4, rise: 30, drift: 20, size: 3.4, color: dark ? 0x7f9fb0 : 0xf6e9ee, alpha: dark ? 0.45 : 0.85 });
  // Someone boils coffee and watches the lights; the dog watches the water.
  {
    const fx = 110, fy = 171, beat = Math.floor(t * 144) & 3;
    glow(c, fx + 3, fy + 5, dark ? 26 : 13, dark ? 12 : 6, 0xff9a3c, (dark ? 0.6 : 0.35) + (beat & 1) * 0.04);
    c.rect(94, 175, 13, 3, wood[1]); c.rect(94, 175, 13, 1, wood[2]); c.set(106, 176, wood[2]);
    const ink = { r: 0xd1453b, w: 0xfff3e2, s: 0xf0b98f, j: 0x2f7f86, y: 0xf0b13c, p: 0x3a3358, b: 0x2a2036, o: 0xf6efe4 };
    const sip = during(t, 0.28, 0.36) + during(t, 0.72, 0.8) > 0.5;
    c.sprite(95, sip ? 163 : 163, sip ? [...WATCHER.slice(0, 4), "..ssoo...", ".jjjjo...", "jjjjjj...", "jjjjj....", ...WATCHER.slice(8).map((r, i) => (i ? r : "jjjjj...."))] : WATCHER, dark ? tint(ink, night, 0.28) : ink);
    if (!sip) smoke(c, t, 102, 169, { n: 3, cycles: 12, rise: 7, drift: 1, size: 0.6, color: 0xffffff, alpha: 0.6, sway: 1 });
    c.line(fx - 1, fy + 8, fx + 7, fy + 6, wood[0]); c.line(fx - 1, fy + 6, fx + 7, fy + 8, wood[1]);
    c.sprite(fx, fy, FLAMES[beat], { o: 0xf0702c, y: 0xffc04a, w: 0xfff4c4 });
    for (let i = 0; i < 6; i++) { const k = phase(t, 9 + (i % 3), hash(i, 0, 38)); c.set(fx + 3 + 5 * k * Math.sin(k * 7 + i * 2), fy - 15 * k, 0xffb347, 1 - k); }
    const fur = { k: 0x20243c, g: 0x6d7591, w: 0xf4f1ee }, wag = Math.floor(t * 120) % 4;
    c.sprite(125, 175, DOG, dark ? tint(fur, night, 0.3) : fur);
    c.line(125, 183, 122 + (wag === 1 || wag === 3 ? 1 : 0), 181 - (wag === 2 ? 2 : wag === 0 ? 0 : 1), dark ? 0x9fb0b6 : 0xf4f1ee);
  }
  // Reindeer dig for lichen under the spruces.
  {
    const ink = dark ? tint(DEER_INK, night, 0.4) : DEER_INK;
    const pose = (x, y, windows, seed) => {
      const down = windows.reduce((m, [a, b]) => Math.max(m, during(t, a, b, 0.022)), 0);
      if (down > 0.75) c.sprite(x, y, REINDEER.down, ink);
      else if (down > 0.2) { c.sprite(x, y, REINDEER.down.map((r, i) => (i > 10 ? "....." + r.slice(5) : "")), ink); c.sprite(x - 1, y + 5, REINDEER.up.slice(0, 11), ink); }
      else {
        c.sprite(x, y, REINDEER.up, ink);
        const k = phase(t, 8, seed);
        if (k < 0.5) c.disk(x - 2 - 6 * k, y + 9 - 3 * k, 0.6 + 2 * k, 0xffffff, 0.5 - k);
      }
      if (phase(t, 5, seed) < 0.06) c.set(x + 19, y + 12, ink.w);
    };
    pose(294, 188, [[0.1, 0.34], [0.62, 0.8]], 0.1);
    pose(321, 179, [[0.3, 0.7], [0.86, 0.97]], 0.6);
  }
}

function auroraHeavens(c, dark, t) {
  const n = dark ? 120 : 34;
  for (let i = 0; i < n; i++) {
    const x = Math.floor(384 * hash(i, 0, 24)), y = Math.floor((dark ? 122 : 58) * Math.pow(hash(i, 1, 24), 1.25)), big = i % 11 === 0;
    const twinkle = i % 3 ? 1 : 0.7 + 0.3 * Math.round(sine(t, 2 + (i % 5), hash(i, 2, 24)));
    const color = [0xd9f3ec, 0xbfd4ff, 0xffe3c2][i % 3], a = (dark ? 0.35 + 0.6 * hash(i, 3, 24) : 0.3 + 0.35 * hash(i, 3, 24)) * twinkle;
    c.set(x, y, color, a);
    if (big) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) c.set(x + dx, y + dy, color, a * 0.45);
  }
  // Meteors keep the line of the original one.
  for (const [a, x, y, long] of [[0.06, 292, 9, 84], [0.4, 150, 12, 60], [0.66, 300, 6, 74]]) {
    const k = event(t, a, 0.05);
    if (k < 0) continue;
    const go = smooth(0, 1, k);
    for (let q = 0; q < 26; q++) c.set(x + long * go - q, y + (long * go - q) * 0.4, q < 2 ? 0xffffff : dark ? 0xaef3e0 : 0xffffff, Math.sin(Math.PI * k) * (1 - q / 26));
  }
}
function auroraFlyers(c, dark, t) {
  const k = event(t, 0.14, 0.8), color = dark ? 0xa9cdd4 : 0x3a3c70;
  if (k >= 0) for (let i = 0; i < 11; i++) {
    const side = i % 2 ? 1 : -1, row = (i + 1) >> 1;
    bird(c, -20 + 500 * k - row * 8, 104 - 34 * k + side * row * 3.4 + 1.5 * sine(t, 5, i * 0.17), Math.floor(t * 144 + row), color);
  }
  if (!dark) {
    // Sea eagle riding the lift in front of the massif.
    const a = TAU * phase(t, 2), x = Math.round(300 + 26 * Math.cos(a)), y = Math.round(106 + 7 * Math.sin(a) - 3 * sine(t));
    c.sprite(x - 5, y, Math.sin(a) > 0 ? ["bb.......bb", ".bbbbkbbbb.", "....bbb....", ".....w....."] : [".bb.....bb.", "..bbbkbbb..", ".....b.....", ".....w....."], { b: 0x54415f, k: 0xe9d3b8, w: 0xffffff });
  }
}

function aurora(c, dark, t) {
  auroraSky(c, dark);
  auroraHeavens(c, dark, t);
  auroraFlyers(c, dark, t);
  still(c, "aurora-land" + dark, (l) => auroraTerrain(l, dark));
  auroraFar(c, dark, t);
  auroraWater(c, dark, t);
  still(c, "aurora-village" + dark, (l) => auroraVillage(l, dark));
  auroraActors(c, dark, t);
  still(c, "aurora-shore" + dark, (l) => auroraShore(l, dark));
  auroraNear(c, dark, t);
}

// ============================================================ christmas village

// Draw, then put back the pixels that belong in front: keep(color, x, y) decides on the old picture.
function behind(c, x, y, w, h, keep, draw) {
  const old = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const v = c.get(x + i, y + j);
    if (v >= 0 && keep(v, x + i, y + j)) old.push(x + i, y + j, v);
  }
  draw();
  for (let i = 0; i < old.length; i += 3) c.set(old[i], old[i + 1], old[i + 2]);
}
const luma = (v) => ((v >> 16) * 0.3 + ((v >> 8) & 255) * 0.59 + (v & 255) * 0.11) / 255;

const SINGER = [
  ".....w.....", "....www....", "...hhhhh...", "..hhhhhhh..", "..hhhhhhh..", ".wwwwwwwww.", ".asssssssa.", ".ssksssks..", ".asksssksa.",
  ".arsssssra.", "..sssssss..", ".fffffffff.", ".cfffffffc.", ".ccccccffc.", "cccccccffcc", "cbbbbvbbbbc", "sbbbbvbbbbs", ".bbbbvbbbb.", ".ccccccccc.", ".ccccccccc.", ".ccccccccc.",
  "..kkk.kkk..", "..kkk.kkk..",
];
const ELF = [
  "......w..", "....ggg..", "...ggggg.", "..rrrrrr.", "..asssss.", "...skssk.", "...srsss.", "....sss..",
  "...ggrgg.", "..gggggg.", "..ggyggs.", "...ggggg.", "...gg.gg.", "...rr.rr.", "...rw.rw.", "..kkk.kkk",
];
const SQUIRREL = [
  ["..tt.........", ".tttt........", "tttttt...e...", "ttuttt..ebe..", "tuutt..bbbbb.", "tuut...bkbbbn", "tuut...bbbww.", ".tuut..bbww..", ".tuut.bbbwo..", "..tuubbbbwoo.", "..ttubbbbww..", "...tbbbbbww..", "....bbbbbbb..", "....bbb.bbbb."],
  ["...tt........", "..tttt.......", ".ttttt...e...", ".tuttt..ebe..", ".tuutt.bbbbb.", "tuut...bkbbbn", "tuut...bbbww.", "tuut...bbwwo.", ".tuut.bbbwoo.", ".tuuubbbbww..", "..ttubbbbww..", "...tbbbbbww..", "....bbbbbbb..", "....bbb.bbbb."],
];
const REDBIRD = [
  ["......c....", ".....ccc...", "....cccck..", "....cckkoo.", "...ccckko..", "..ccccccc..", ".ddccccccc.", "ddddcccccc.", "ddddccccc..", ".ddd.ccc...", "ddd..k.k..."],
  ["...........", "......c....", ".....ccc...", "....cccck..", "...cccckoo.", "..ccccckko.", ".ddcccccc..", "ddddcccccc.", "ddddccccc..", ".ddd.ccc...", "ddd..k.k..."],
];
const PUP = [
  ["..........kk.", ".b.......bbb.", ".bb......bkbn", "..bbbbbbbbbbb", "..bbwwbbbbww.", "..bbbbbbbww..", ".bb.b...b.b..", "b...b....b.b."],
  [".............", "b.........kk.", ".b.......bbb.", ".bbbbbbbbbkbn", "..bwwbbbbbbbb", "..bbbbbbbwww.", "...bb..bb....", "..b.b..b.b..."],
];

// One spruce bough: a drooping stem, needle sprays that shorten toward the tip, snow along the top.
function bough(l, x, y, angle, long, wide, dark, seed, flip) {
  const green = dark ? ramp("0a1626 0f2a33 1a4542 2b6655 4a8a6c") : ramp("26243c 163f45 24604c 468a62 86b07c");
  const snow = dark ? ramp("4a68a8 7f9cd6 c8dcf5") : ramp("8297c4 b9cbe8 fff3e4");
  const dot = (px, py, color) => l.set(flip ? 479 - px : px, py, color);
  const at = (s) => { const k = s / long; return [x + Math.cos(angle) * s, y + Math.sin(angle) * s + 9 * k * k]; };
  for (let twig = 0; twig < long; twig += 2.6) {
    const k = twig / long, [px, py] = at(twig);
    for (const side of [1, -1]) {
      const n = wide * (1 - k * 0.7) * (0.75 + 0.45 * hash(twig * 9, side, seed)), dir = angle + side * (0.85 - 0.4 * k);
      for (let q = 0; q < n; q++) {
        const u = q / n, nx = px + Math.cos(dir) * q, ny = py + Math.sin(dir) * q + 2.4 * u * u;
        for (const f of [-1, 1]) for (let e = 0; e < 2.6 * (1.1 - u); e++)
          dot(nx + e * 0.9, ny + f * e, green[clamp(Math.floor(1.2 + 2.6 * u - e * 0.5 + (f < 0 ? 0.7 : -0.5) + (hash(nx, ny, seed + 1) - 0.5)), 0, 4)]);
      }
    }
  }
  for (let q = 0; q < long; q += 0.7) {
    const [px, py] = at(q), deep = 4.2 * (1 - 0.5 * q / long) * smooth(0.34, 0.62, noise(q / 6, 0, seed + 2)) + 1.2 * (noise(q / 1.7, 1, seed + 2) - 0.5);
    dot(px, py + 1, dark ? 0x2a2230 : 0x553344);
    for (let e = 0; e < deep; e++) dot(px, py - e, snow[e > deep - 1.3 ? 2 : e > 0.6 ? 1 : 0]);
  }
}
function cone(l, x, y, dark) {
  const w = dark ? ramp("2c1c22 5b3a2e 8a5f42") : ramp("4a2a33 8a5236 c08a58");
  for (let j = 0; j < 10; j++) {
    const r = [1, 2, 3, 3, 3, 3, 2, 2, 1, 0][j];
    for (let i = -r; i <= r; i++) l.set(x + i, y + j, w[(i + j * 2 + 8) % 3 === 0 ? 0 : i < 0 ? 2 : 1]);
  }
  l.rect(x - 2, y - 1, 5, 1, dark ? 0xc8dcf5 : 0xfff3e4);
}
function holly(l, x, y, dark) {
  const g = dark ? ramp("1d5a45 3d8a60") : ramp("1f6b47 58a765"), r = dark ? ramp("a02c3a f06a5e") : ramp("c22f38 ff8b73");
  for (const s of [1, -1]) l.sprite(x + (s > 0 ? 2 : -8), y - 2, [".aa.a.", "abbbaa", ".abbbb", "aa.aa."], { a: g[0], b: g[1] }, s < 0);
  for (const [i, j] of [[-1, 0], [2, -1], [0, 2]]) { l.disk(x + i, y + j, 1.5, r[0]); l.set(x + i, y + j - 1, r[1]); }
}

const LODGE = {
  light: {
    wood: ramp("3f2430 6b3230 8a412f a85434 bf6c40 d68a54 e8a76c"), wall: ramp("33202e 5a2c30 743a30 8c4a34 a65e3c c07a4a d8965a"), timber: ramp("231b33 34294a 4d3a50 735058 9a705e"),
    snow: ramp("7387b8 94a8d0 b4c2de dcd6de f8e6d6 fffaf0"), roof: ramp("7f91c0 94a5cd a4b1d4 b1bad8 c3cbe2 dfe0ea"), shingle: ramp("463450 63485c 7c5f68 98767a b89490"),
    glass: ramp("d95628 f08a34 ffb450 ffd274 fff0b4"), ice: ramp("8fa6cc c6d8ec f4fbff"), brick: ramp("4a2832 6e3834 96493a b8624a d0866a"), paint: ramp("1f4a4a 2f6a62 40857a 59a08e f8e6d6"), door: ramp("5a1f28 7f2428 a3302c c0443a f0b050"), stone: ramp("3a3450 5c5468 80748a a899a4 cfc0bc"),
  },
  dark: {
    wood: ramp("1d1322 3a2028 562a2a 703630 874634 a05c3a bd7a48"), wall: ramp("171020 301c26 48262a 5e322e 784232 94583a b07446"), timber: ramp("0c1020 191a2e 2c2438 463442 6a4c48"),
    snow: ramp("29487e 456aa4 6a90c8 8fb4e0 b4d2f2 dcefff"), roof: ramp("304c82 3d5c92 48699b 547aac 6b90c0 94b6de"), shingle: ramp("161a38 262848 38385c 4e4c72 6c688c"),
    glass: ramp("d85a24 f28a30 ffac4a ffc868 ffe6a0"), ice: ramp("42649c 84a8d8 d4ecff"), brick: ramp("1c1424 3c2028 5e302e 7c4234 986048"), paint: ramp("0e2436 173a48 22525a 34706e b4d2f2"), door: ramp("3a1420 5e1c24 862a2a a43c34 ffb044"), stone: ramp("161a30 2a2c48 444462 625f80 8a88a4"),
  },
};
const LODGE_FRONT = matte(0, 54, 168, 153, "z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0l7z0z0bBz0z0YDz0z0XDz0z0WFz0z0VFz0z0UHz0z0THz0z0THz0z0THz0z0UFz0z0VFz0z0WDz0z0YBz0z0a9z0z0c7z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0xEz0z0WFz0z0VFz0z0VFz0z0VEz0z0WEF2S2z0kEF2S2z0kFE322J213z0kFEAA227z0lHDB323217z0mHE227221Cz0kKII22z0lLL42413z0pLK52223z0qJN1z0z03Jz0z0RJz0z0RJz0z0U31CNCz0u31DM426z0u31JF616z0u32IE726z0t32JDFc3z0E32JDFb3z0F32GH41323d2823131w32GHDa3A2z0532HGD12S12bk32HA1211I11P11A1Rk32H411V11D51116954Bp32z002HA55DtX294W856GrSLS11757IqM13O14FF48KpM11X21423G29MoKm1H18N23jKz0518OnLz0DOnF24z0CP33hOz09P25gG1151z09P17fH61z09YeH43z09ZdI15z0AZcOz0AabOz0AbaP31z06bZP31z07bYP31z08bXJ211142z08bWJ211142z09D3FbK111142z0B95FbL2142z0PFbM1142z0PFbO42z0PFbQ22z0PFbQ22z0PFbR12z0PFbR12z0PFbU67z0CFbK285324z0BFbK22244515z0AFbK31423625z09FbL21423454z09FbL273454z09FbU3373z09FbU3373z09FbU3454z09FbV2625z09FbP11133Bz0AFbR1259z0BFbU67z0CGaUz0PGaP32z0PGaQ22z0PGaR1212z0MGaXz0MGaYz0LGaYz0LGaZz0KGaZz0KGaZz0KGaWz0NGaQ14z0OGaQ23z0OGaQ24z0NGaXVz0z0GUz0z0ISz0z0ISz0h");
const TOWN_FRONT = matte(134, 78, 205, 69, "z0z0A55Gz0z0t75Gz0z0t84Fz0a4z0G84Fz0Z5z0G84Fj3l6z0G84Gh4k8z0E93Hg5k8z0EA2If5k8z0EA2If5j9z0EA2If5j9z0D61Of5jAz0D51Pf4k8z0D63Oe4l8z0C63Pd4l8z0CYd4A7S118z0BZd48BQ11116z0AJ1Gc57DR117z09I3Eb77DN3112115z07J3Db86FK817z07K2Bc96FK728z06Yb95HKGz06aYA5HKGz08ZXA5HKGz08aW1185HKFz09aY3146FLGX2XbX4236FLG23R5UbXA7DMH14P7TaXB8BMNP7SbWC99NOP751LcUDA7NM1261GHId84IDeN56EHIe66HDeO46EHIe67GDdP48CHKc66ICcQ48C11FKe38JAcR2118CENe28M7cdBHKf28F248eA1RAIHh28E519ecAJFj19CGS74d9KDl19BHS74d8LDj1CAHS73e8LDg3DAHS73f7JFg3EAGS72h6LDj1DB11238S72i4OAxJ8S72i4P8z00H117S75z0A7z00G127S71z0F6z02911427S71z0F6z029FSz0N7z007IQF2B1v7T481J5KQ913295g1B9T754I2MQIBh19415U654H3MQIB84M127A315V644I1NQIB66786AC323WChQIC48676BH3W9kQIP111B3CH5E2E9kT31Bt925868CAkT31Az0131773C9CkT31Az07573E5EkT329z07573XkT338f1R563XkT365f1R563WlT3z0U3WH3RT3q1c3VI111A2FT3q1c3VB1H3GT3z0U3VB1H4FT3z0U3VT3GT3z0U3WQ4H");
const COTTAGE_FRONT = matte(366, 68, 80, 120, "z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0V2z0F3z0E6z0C7z0B8z09Az08Bz06Dz06Dz06Dz05Ez05Ez04Fz04Fz04Fz04Fz04Fz04Fz04Fz03Gz03Gz02Hz02Iz0212Fz0141Bz0521Dy32GU1O1251HT1O12OS2K42OT21112814WS81224152RTB1A4RS21H571KU3141692111NX3J11Oq31PoVS243722W11Q2437eO87eP3246hK5263jJ6253jIF1lH513151fO41215533XN427BXM617434X1112I616173Z1212912z0852121z0911221H2m1F22Cl212AIl831221FlA221JA1Zc411111Xc12111111Za1142bZjZkS32lRrRpSqToWA1bN724121eN22332213eL32414112f14G4141tF3321uF4131uF81tOuOtOsQ2231lQ1232lS31sK11wG22z00F31z00Ez05Ez05Ez03Gw1212Gx111z0H2z0H2z0I1z0z0z0z0z0z0z0z0iz0J");
// Take the foreground back out of a painted layer.
function carve(l, front, x, y, w, h) {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (front(i, j)) l.set(i, j, KEY);
}

// The bakery: a long left slope that kicks up at the eave, a short one that slumps, and a sagging ridge.
function bakery(l, dark) {
  const m = LODGE[dark ? "dark" : "light"], { wood, wall, timber, snow, roof, shingle, glass, ice, brick, paint, door, stone } = m;
  const ridge = [[40, 60], [47, 61], [54, 58], [61, 61], [68, 60], [76, 56], [84, 55], [93, 56], [100, 57]];
  const verge = [[100, 57], [106, 68], [112, 77], [116, 87], [123, 95], [128, 105], [135, 114], [138, 121], [145, 126]];
  const eave = [[145, 128], [138, 130], [131, 134], [123, 135], [116, 139], [107, 140], [100, 142], [92, 141]];
  shape(l, [...drawn(ridge), ...drawn(verge), ...drawn(eave), [84, 124], [69, 104], [54, 83], [40, 62]], (x, y) => {
    const course = (y + x * 0.2 - 72) / 13, lap = course - Math.floor(course), swell = 0.5 + 0.5 * Math.sin(x * 0.11 + Math.floor(course) * 2.1);
    return shade(roof, 0.4 + 0.22 * swell * (1 - lap) - 0.16 * smooth(0.72, 1, lap) + (y < 66 ? 0.22 : 0), x, y, 0.5);
  });
  // Where the wind has scoured the roof, hand-split shingles show through.
  for (const [i, patch] of [
    [[97, 66], [105, 72], [109, 81], [114, 88], [108, 92], [101, 88], [97, 79], [94, 71]],
    [[62, 77], [71, 74], [78, 79], [76, 86], [80, 93], [72, 97], [66, 90], [61, 84]],
    [[109, 114], [119, 109], [127, 113], [133, 120], [124, 124], [115, 127], [108, 122]],
  ].entries()) {
    const edge = drawn([...patch, patch[0]], 4);
    shape(l, edge.map(([x, y]) => [x + 0.6, y + 1.8]), roof[0]);
    shape(l, edge, (x, y) => {
      const s = y + x * 0.2 + 1.1 * Math.sin(x * 0.35 + i), row = Math.floor(s / 4.3), into = s - row * 4.3, slate = Math.floor((x + row * 3.3 + 1.4 * hash(row, 0, 641)) / 5.6), side = (x + row * 3.3 + 1.4 * hash(row, 0, 641)) / 5.6 - slate;
      if (into > 3.2 + hash(slate, row, 642) || side < 0.14) return shingle[0];
      return shingle[clamp(1 + Math.floor(3 * hash(slate, row, 643)) + (into < 1 ? 1 : 0), 1, 4)];
    });
    for (const [q, [x, y]] of edge.entries()) if (q % 3 && y < edge.reduce((a, b) => a + b[1], 0) / edge.length) { l.set(x, y, snow[5]); l.set(x, y - 1, snow[4]); }
  }
  // Long drifts that follow the fall of the roof.
  for (const path of [
    [[55, 68, 0.8], [66, 69, 1.5], [78, 66, 1.1], [84, 67, 0.5]], [[70, 104, 0.6], [81, 101, 1.6], [93, 103, 1.2], [104, 99, 0.5]], [[84, 117, 0.6], [96, 119, 1.8], [106, 114, 0.8]],
    [[84, 90, 0.5], [91, 88, 1.1], [97, 94, 0.6]], [[116, 100, 0.5], [122, 104, 1.3], [128, 111, 0.6]], [[92, 129, 0.7], [104, 130, 1.4], [113, 128, 0.6]],
  ]) { stroke(l, path, roof[1], 0.6, 1.9); stroke(l, path, roof[4]); stroke(l, path, roof[5], -0.5, -0.8, 0.5); }

  // Side wall of split boards, drawn toward the river.
  const lap = Array.from({ length: 12 }, (_, i) => { const u = i / 11, b = [0, 1, -1, 1.4, 0.4, -1.2, 0.8, 1.2, -0.6, 1, -0.8, 0][i]; return bend([[86, lerp(134, 207, u)], [100, lerp(135, 203, u) + b], [116, lerp(132, 197, u) - b * 0.6], [130, lerp(130, 190, u) + b * 0.5], [143, lerp(127, 184, u)]]); });
  const flank = [[87, 136], [100, 138], [122, 133], [141, 128], [142, 146], [140.5, 165], [142, 184], [128, 190], [112, 198], [98, 202], [88, 207]];
  logs(l, flank, lap, [2, 3, 2, 2.6, 1.8, 3, 2.2, 2.8, 2, 2.6, 2.2], wall, 651);
  for (const [x, row, long] of [[94, 1, 5], [108, 2, 6], [137, 2, 4], [98, 4, 6], [134, 5, 6], [104, 6, 6], [92, 8, 6], [111, 8, 5], [136, 8, 4], [99, 9, 5], [124, 10, 5]]) { const y = lap[row](x) + 1; l.line(x, y, x + (long > 5 ? 1 : 0), lap[row + 1](x) - 1, wall[0]); l.set(x + 2, y + 1, wall[5]); }
  shape(l, [[137, 129], [142, 128], [142.5, 150], [141, 168], [143, 184], [138, 186], [138.5, 160]], (x, y) => timber[x < 139.5 ? 2 : (y + x) % 9 === 0 ? 0 : 1]);
  // Gable boards, bowed by a century of winters.
  planks(l, [[39, 64], [47, 76], [58, 92], [70, 110], [80, 126], [90, 141], [0, 141], [-2, 108], [12, 99], [24, 84]], 66, 141,
    [[-3, -3, 0], [3, 3, 0.6], [9, 8, 0.8], [14, 15, -0.7], [20, 19, 0.9], [25, 26, 0.6], [31, 30, -0.9], [37, 38, 0.7], [43, 42, 0.5], [48, 50, -0.8], [54, 55, 1], [60, 60, -0.6], [66, 68, 0.8], [73, 73, -0.8], [79, 81, 0.6], [86, 87, 0]], [3, 2, 3.4, 2.4, 3, 2, 3.4, 2.6, 2, 3.2, 2.4, 3, 2.2, 3], wood, 661);
  for (const [x, y] of [[17, 121], [29, 88], [46, 91], [57, 117], [63, 126], [71, 132], [22, 134], [52, 97]]) { l.set(x, y, wood[0]); l.set(x + 1, y, wood[1]); l.set(x, y + 1, wood[1]); l.set(x - 1, y, wood[5]); }
  // Log front with a wandering ground line.
  const course = [[139, 141, 140], [148, 149.5, 148], [156, 155, 157], [163, 165, 163.5], [171, 170.5, 172], [179, 180.5, 178], [186, 186, 187.5], [194, 195.5, 193.5], [201, 200, 201.5], [209, 208, 209]].map(([a, b, d]) => bend([[12, a], [48, b], [90, d]]));
  logs(l, [[14, 140], [88, 140], [89, 160], [87, 180], [88, 206], [14, 206]], course, [3.4, 2.8, 3.6, 3, 2.6, 3.4, 2.8, 3.2, 2.6], wood, 671);
  for (const [i, x, r] of [[0, 86, 3.4], [1, 87.4, 3], [2, 86, 3.6], [3, 87, 3.2], [4, 85.6, 3.4], [5, 87.6, 3], [6, 86, 3.5], [7, 87, 3.2]]) {
    const y = (course[i](88) + course[i + 1](88)) / 2 + 0.4;
    for (let j = -4; j <= 4; j++) for (let q = -4; q <= 4; q++) { const d = Math.hypot(q, j * 0.98); if (d <= r) l.set(x + q, y + j, wood[d > r - 1 ? 1 : d > r - 2 ? 5 : d > 1 ? 4 : 2]); }
  }
  // Field stones along the foot of the wall.
  for (const [x, y, w, h, v] of [[51, 199, 8, 7, 2], [59, 201, 5, 5, 3], [77, 200, 6, 6, 2], [83, 201, 6, 6, 1]]) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const d = ((i - (w - 1) / 2) / (w / 2)) ** 4 + ((j - (h - 1) / 2) / (h / 2)) ** 4; if (d <= 1.05) l.set(x + i, y + j, stone[clamp(v + (j < 2 ? 1 : 0) - (d > 0.55 && j > 2 ? 2 : 0), 0, 4)]); }
  casement(l, { x: 69, y: 202, w: 13, h: 7, tilt: 0.8, cols: [0.06], rows: [], frame: timber, glass: [stone[1], stone[2], stone[1], stone[2], stone[3]], thick: 1.2 });

  // Windows and shutters, none quite square.
  casement(l, { x: 38.6, y: 113.6, w: 21, h: 18, lean: 1.2, tilt: -1.2, arch: 0.14, cols: [-0.17, 0.19], rows: [-0.04], frame: wood, glass });
  shutter(l, 21, 105, 6, 17, 1.4, paint, 6); shutter(l, 50, 104, 6, 17, -1.6, paint, 5);
  casement(l, { x: 66.4, y: 171.4, w: 22, h: 29, lean: -1.1, tilt: 1.2, arch: 0.07, cols: [-0.18, 0.17], rows: [-0.13], frame: wood, glass });
  shutter(l, 77, 157, 6, 28, 1.6, paint, 9);
  casement(l, { x: 95.5, y: 160, w: 17, h: 28, lean: 0.8, tilt: -2.6, arch: 0.06, cols: [0.06], rows: [-0.12], frame: wall, glass });
  casement(l, { x: 128, y: 153, w: 13, h: 27, lean: -0.8, tilt: -2.2, arch: 0.08, cols: [0.04], rows: [-0.1], frame: wall, glass });
  shutter(l, 135, 140, 4, 24, -0.8, paint, 0);
  // Door: arched head, strap hinges, boards that have shrunk apart.
  stroke(l, [[29.4, 206, 1.4], [28.4, 184, 1.5], [29.2, 165, 1.4], [32, 159.6, 1.6], [39.5, 157.4, 1.8], [46.6, 159, 1.6], [49.6, 165, 1.5], [49, 184, 1.4], [50.4, 206, 1.5]], (x, y) => timber[(x + y * 2) % 11 === 0 ? 3 : x < 30 || y < 159 ? 2 : 1]);
  planks(l, [...drawn([[31, 206], [30.4, 182], [31, 166], [34, 161], [39.5, 159.6], [45, 160.6], [47.8, 166], [47.4, 184], [48.6, 206]], 3)], 160, 206, [[30, 30, 0], [35, 34, 0.5], [39.6, 40, -0.5], [44, 44, 0.6]], [2, 2.5, 1.9, 2.3], door, 681);
  casement(l, { x: 39.4, y: 168, w: 15, h: 12, lean: 0.5, tilt: 0.6, arch: 0.22, cols: [0.02], rows: [], frame: door, glass: [glass[2], glass[2], glass[2], glass[3], glass[3]], thick: 1.1 });
  for (const y of [178, 197]) { stroke(l, [[31, y, 0.6], [36, y + 0.6, 0.6], [40, y - 0.4, 0.4]], timber[0]); l.set(32, y - 1, timber[3]); }
  l.rect(45, 193, 2, 3, door[4]);

  // Exposed frame: king post, curved braces, a tie beam that has settled in the middle.
  for (const path of [[[39, 68, 1.7], [38.4, 84, 1.4], [39.2, 97, 1.7]], [[20, 101, 1.5], [30, 95.6, 1.7], [39, 94.6, 1.9], [49, 96.4, 1.7], [60, 101, 1.5]], [[27, 94, 1], [33, 88, 1.2], [37.6, 79, 1]], [[52, 95, 1], [45, 88, 1.2], [40.4, 80, 1]]]) { stroke(l, path, timber[0], 0.3, 0.9); stroke(l, path, timber[2]); stroke(l, path, timber[3], -0.4, -0.7, 0.4); }
  const tie = [[6, 138, 2.4], [22, 139.4, 2.8], [44, 141.4, 3], [64, 140.8, 2.6], [80, 139, 2.9], [92, 138.6, 2.5]];
  stroke(l, tie, timber[0], 0, 1.2); stroke(l, tie, (x, y) => timber[(x * 3 + y) % 23 < 2 ? 0 : 1]); stroke(l, tie, (x) => timber[(x * 7) % 19 < 13 ? 2 : 3], 0, -1.6, 0.3);
  for (const x of [15, 27, 57, 75]) { stroke(l, [[x, 143, 1.4], [x + 0.6, 146, 1.7], [x + 1.4, 149, 0.8]], timber[1]); l.set(x - 1, 144, timber[3]); }

  // Barge boards with carved toes, then the snow that has crept over them.
  const left = [[38.4, 66, 1.6], [31.4, 77.4, 1.8], [25, 87.6, 1.7], [17.6, 97, 2], [9.4, 104.6, 1.8], [-2, 109.4, 2.3]], right = [[40, 66, 1.6], [46, 78, 1.8], [52.6, 90, 1.7], [59.6, 102, 2], [67, 113.4, 1.8], [74.6, 124.6, 2], [82, 132.4, 1.8], [91, 138.6, 2.3]];
  for (const path of [left, right]) { stroke(l, path, timber[0], path === left ? 1.6 : -1.6, 1.4); stroke(l, path, timber[1]); stroke(l, path, timber[3], path === left ? 0.9 : -0.9, 0.7, 0.42); }
  snowbank(l, [[93, 135, 2.4], [87, 130, 3.8], [81, 124.4, 2.2], [75, 117, 3.3], [70.4, 109.4, 2], [66, 102, 3.9], [60, 93.6, 2.1], [54.4, 83.6, 3.6], [48.4, 74, 2.3], [43.4, 65.4, 3.7], [38.6, 59.4, 3.3]], snow);
  stroke(l, [[13, 92.6, 2.4], [18, 86.4, 2.6], [22, 81, 2.4]], (x, y) => shingle[(x * 2 + y * 3) % 7 < 2 ? 0 : 1 + ((x + y) >> 2) % 3]); stroke(l, [[12, 91, 0.7], [17, 84.6, 0.7], [21, 79, 0.7]], shingle[4]);
  snowbank(l, [[-5, 104, 3.4], [1, 102, 4.6], [7, 97.4, 3.3], [11.4, 92.4, 1.6]], snow);
  snowbank(l, [[20.6, 80.6, 1.4], [23.6, 77, 3], [28, 70.6, 4.2], [31.6, 65.6, 2.6], [36, 60.6, 3.8], [40.6, 56.4, 3.2], [44.4, 56.6, 1.9], [46.4, 58.6, 0.9]], snow);
  // Ridge drift, blown against the chimney; a cornice hangs off the river side.
  snowbank(l, [[44, 63, 1.6], [50, 61.6, 2.8], [55, 61, 3.4], [61, 63.6, 2.2], [67, 62.6, 2.8], [74, 59.6, 3.6], [80, 57.6, 4]], snow, 2.4);
  snowbank(l, [[94, 57.6, 2.8], [99.6, 59, 3], [104, 66, 2.2], [109, 74, 3.2], [113, 81.6, 2.1]], snow, 1.4);
  snowbank(l, [[119, 91, 1.8], [124, 97.6, 3.1], [128, 105.6, 2.1], [133, 112, 3.3], [137.4, 119.6, 2.4], [142, 125, 3.2]], snow, 1.4);
  for (const [x, y] of [[115, 85], [116, 87], [117, 88]]) { l.rect(x, y, 3, 2, shingle[1]); l.set(x + 2, y + 1, shingle[0]); }
  // The eave slumps where the elf has been sweeping.
  stroke(l, [[92, 141.6, 1.9], [104, 141.8, 1.6], [116, 139.4, 1.9], [130, 134, 1.6], [142, 130, 1.9]], timber[0], 0, 1.4);
  snowbank(l, [[91, 137, 3.4], [97, 138.6, 4.2], [103, 136, 2.8], [109, 137.4, 3.8], [115, 135.4, 4.4], [121, 131.6, 2.7], [127, 131.4, 3.8], [133, 128.6, 2.8], [139, 127.8, 3.8], [144, 126, 2.4]], snow, 2);
  icicles(l, [[94, 142, 6, 2], [98, 144, 11, 3], [101, 143, 4, 1], [106, 141, 8, 2], [111, 142, 13, 3], [114, 142, 6, 2], [118, 140, 4, 1], [124, 137, 7, 2], [128, 136, 10, 2], [135, 133, 5, 1], [139, 133, 8, 2]], ice);
  // Chimney: river stone below, brick above, and it leans.
  shape(l, drawn([[81, 81], [80, 70], [81, 60], [79.4, 52], [92.6, 51], [92, 60], [93.4, 70], [94, 79]], 3).concat([[88, 82]]), (x, y) => {
    const row = Math.floor((y + (x - 86) * 0.08) / 4.2), into = (y + (x - 86) * 0.08) / 4.2 - row, slate = Math.floor((x + (row & 1) * 2.6 + hash(row, 0, 691) * 1.6) / 5), side = (x + (row & 1) * 2.6 + hash(row, 0, 691) * 1.6) / 5 - slate;
    if (into < 0.2 || side < 0.16) return brick[0];
    return (hash(slate, row, 692) > 0.8 ? stone : brick)[clamp(1 + Math.floor(3 * hash(slate, row, 693)) + (x < 84 ? 1 : 0) - (x > 90 ? 1 : 0), 1, 4)];
  });
  stroke(l, [[78.6, 51.4, 1.7], [85.6, 50.4, 1.9], [94, 51.6, 1.6]], timber[1]); stroke(l, [[79, 50, 0.6], [86, 49, 0.6], [93, 50, 0.6]], brick[3]);
  snowbank(l, [[78.4, 48.4, 1.8], [82, 46, 2.8], [87, 45.4, 3.2], [91.6, 47.4, 2.2], [94.4, 49.4, 1.3]], snow, 1.2);
  snowbank(l, [[78, 80.4, 1.2], [84, 82.4, 2.1], [91, 81, 1.8], [96, 79.4, 1]], snow, 1);

  // Sills carry their own small drifts.
  for (const [a, b, y, fall] of [[25, 52, 123, -0.8], [54, 79, 186.6, 0.8], [86, 104, 174.6, -2.6], [121, 135, 167, -1.8]]) {
    stroke(l, [[a, y - fall / 2, 1], [b, y + fall / 2, 1]], timber[1], 0, 0.8);
    snowbank(l, [[a, y - fall / 2 - 0.6, 0.9], [lerp(a, b, 0.3), y - fall / 5 - 1, 1.6], [lerp(a, b, 0.62), y + fall / 9 - 0.5, 0.9], [lerp(a, b, 0.84), y + fall / 3 - 1.1, 1.7], [b, y + fall / 2 - 0.4, 0.9]], snow, 0.8);
  }
  snowbank(l, [[33, 157.2, 0.8], [38, 155.4, 1.6], [44, 156, 1.4], [48, 158.6, 0.8]], snow, 0.7);
  // Lamp and window light warms the boards around it.
  for (let y = 128; y < 207; y++) for (let x = 14; x < 144; x++) {
    const v = l.get(x, y), d = Math.min(Math.hypot((x - 123) / 27, (y - 176) / 29), dark ? Math.hypot((x - 40) / 46, (y - 210) / 26) : 9);
    if (v !== KEY && d < 1) l.set(x, y, mix(v, dark ? 0xff9a3c : 0xe8a050, Math.ceil((1 - d) * 5) / 5 * (dark ? 0.42 : 0.3)));
  }
  // Wire for the lights, looped from peg to peg.
  for (const [i, [x, y]] of BAKERY_LIGHTS.entries()) { const [nx, ny] = BAKERY_LIGHTS[i + 1] ?? [x, y]; if (Math.hypot(nx - x, ny - y) < 16) for (let q = 0; q <= 8; q++) { const u = q / 8; l.set(lerp(x, nx, u), lerp(y, ny, u) - 2 + 1.6 * Math.sin(Math.PI * u), timber[0]); } }
  carve(l, LODGE_FRONT, 0, 54, 168, 153);
}
const BAKERY_LIGHTS = [[39, 72], [33, 82], [28, 89], [21, 98], [15, 104], [7, 110], [45, 82], [50, 92], [56, 101], [62, 110], [69, 120], [76, 129], [84, 136]];

// The post house across the water: steep, narrow, clad in fish-scale shingles, leaning on its neighbour.
function posthouse(l, dark) {
  const { wood, wall, timber, snow, roof, shingle, glass, ice, paint, door, stone } = LODGE[dark ? "dark" : "light"];
  shape(l, [...drawn([[412, 74], [419, 76], [427, 74], [436, 76], [445, 73]]), [446, 110], [434, 110], [427, 94], [418, 82]], (x, y) => shade(roof, 0.55 + 0.2 * Math.sin((y + x * 0.3) * 0.5) - (y - 74) * 0.012, x, y, 0.5));
  for (const [x, y] of [[431, 84], [436, 85], [433, 88], [439, 89], [429, 88]]) { l.rect(x, y, 5, 3, shingle[2]); l.rect(x, y + 2, 5, 1, shingle[0]); l.set(x, y + 1, shingle[0]); }
  // Gable: scales in rows that dip toward the middle.
  shape(l, [[412, 78], [420, 88], [428, 101], [436, 112], [440, 132], [378, 133], [377, 124], [387, 112], [397, 97], [405, 85]], (x, y) => {
    const s = y - 0.0045 * (x - 408) ** 2 + 0.5 * Math.sin(x * 0.4), row = Math.floor(s / 4), into = s - row * 4, a = x + (row & 1) * 2.6 + 0.8 * hash(row, 0, 701), k = Math.floor(a / 5.2), q = a / 5.2 - k - 0.5;
    if (into > 2 + 1.9 * Math.sqrt(1 - 3.6 * q * q || 0) || Math.abs(q) > 0.44) return wood[0];
    return wood[clamp(Math.round(2.6 + 1.9 * hash(k, row, 702) - (into < 0.8 ? 1 : 0) - (q > 0.2 ? 0.8 : 0)), 1, 5)];
  });
  // Ground floor: stout boards, none the same width.
  planks(l, [[380, 134], [436, 134], [436, 178], [384, 178]], 134, 178, [[378, 379, 0], [385, 384, 0.7], [390, 391, -0.6], [398, 397, 0.6], [404, 405, -0.8], [421, 420, 0.8], [427, 428, 0]], [3, 2.4, 3.4, 2.6, 3, 2.2], wood, 711);
  for (const [x, y, w, h, v] of [[384, 171, 8, 6, 2], [392, 172, 6, 5, 3], [397, 171, 7, 6, 1]]) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (((i - (w - 1) / 2) / (w / 2)) ** 4 + ((j - (h - 1) / 2) / (h / 2)) ** 4 <= 1.05) l.set(x + i, y + j, stone[clamp(v + (j < 2 ? 1 : 0) - (j > h - 3 ? 1 : 0), 0, 4)]);
  casement(l, { x: 411.4, y: 109.6, w: 18, h: 15, lean: -1, tilt: 1.4, arch: 0.2, cols: [-0.15, 0.18], rows: [0.02], frame: wood, glass });
  shutter(l, 397, 102, 5, 14, -1.2, paint, 5); shutter(l, 421, 103, 5, 14, 1.6, paint, 4);
  l.disk(411, 91, 2.4, timber[0]); l.disk(411, 91, 1.4, glass[2]); l.rect(411, 89, 1, 5, timber[1]);
  casement(l, { x: 392.6, y: 154.6, w: 18, h: 23, lean: 1, tilt: -1, arch: 0.08, cols: [0.16], rows: [-0.08], frame: wood, glass });
  stroke(l, [[404, 178, 1.3], [403.4, 160, 1.4], [404.6, 148, 1.3], [408, 143.4, 1.5], [413, 142.6, 1.5], [418, 144.4, 1.4], [421, 150, 1.3], [421, 178, 1.4]], (x) => timber[x < 406 ? 2 : 1]);
  planks(l, [...drawn([[405.6, 177], [405, 160], [406.4, 149], [412, 144.4], [418, 147], [420, 152], [420, 177]], 3)], 144, 178, [[404, 404, 0], [409, 408, 0.4], [413.6, 414, -0.5]], [2, 2.6, 2], door, 721);
  casement(l, { x: 412.6, y: 152.6, w: 12, h: 11, lean: 0.4, tilt: -0.6, arch: 0.2, cols: [0], rows: [], frame: door, glass: [glass[2], glass[2], glass[2], glass[3], glass[3]], thick: 1.1 });
  for (const path of [[[411.6, 80, 1.1], [411, 87, 1.2]], [[388, 121, 1.2], [397, 118.4, 1.4], [411, 119, 1.5], [425, 118, 1.4], [434, 121, 1.2]]]) { stroke(l, path, timber[0], 0.2, 0.9); stroke(l, path, timber[2]); stroke(l, path, timber[3], 0, -0.7, 0.4); }
  const tie = [[376, 131, 2], [390, 132.4, 2.6], [405, 133.4, 2.4], [420, 132, 2.7], [438, 132.6, 2.2]];
  stroke(l, tie, timber[0], 0, 1.1); stroke(l, tie, timber[1]); stroke(l, tie, (x) => timber[(x * 5) % 17 < 11 ? 2 : 3], 0, -1.4, 0.3);
  const left = [[411.4, 80, 1.3], [405, 89, 1.5], [398.6, 98.4, 1.4], [393, 107.6, 1.6], [386.6, 115.6, 1.5], [378, 122, 1.7], [370, 125, 1.6]], right = [[412.6, 80, 1.3], [419, 88, 1.5], [424, 97, 1.4], [430.6, 105.6, 1.6], [438, 112, 1.6]];
  for (const path of [left, right]) { stroke(l, path, timber[0], path === left ? 1.4 : -1.4, 1.2); stroke(l, path, timber[1]); stroke(l, path, timber[3], path === left ? 0.8 : -0.8, 0.6, 0.4); }
  snowbank(l, [[417, 79.6, 1.3], [421, 84.4, 2.7], [425.4, 91, 1.8], [429.6, 97.4, 3], [435, 103.6, 2.2], [440, 107.4, 2.8]], snow);
  snowbank(l, [[366, 119.6, 2.4], [372, 117.8, 3.6], [378, 113.6, 2.6], [382.4, 108.4, 3.6], [387, 102, 2.2], [391.4, 95.4, 3.4], [395, 90, 1.5]], snow);
  stroke(l, [[396, 90, 2], [400, 84.6, 2]], (x, y) => shingle[(x + y * 2) % 5 < 2 ? 0 : 2]);
  snowbank(l, [[399.6, 84, 1.4], [403, 80, 3], [407, 75, 2.4], [411, 71.4, 3.5], [414.6, 71, 2.2], [416.6, 73, 1]], snow);
  snowbank(l, [[418, 77, 1.6], [424, 76.4, 2.8], [431, 77.6, 2], [438, 75.6, 3], [446, 75, 2.2]], snow);
  icicles(l, [[373, 122, 6, 2], [379, 119, 4, 1], [384, 113, 5, 1], [423, 91, 4, 1], [432, 104, 5, 2]], ice);
  for (const [a, b, y] of [[400, 423, 117.2], [386, 403, 166.4]]) { stroke(l, [[a, y, 1], [b, y + 0.6, 1]], timber[1], 0, 0.8); snowbank(l, [[a, y - 0.8, 0.9], [lerp(a, b, 0.25), y - 1.2, 1.7], [lerp(a, b, 0.6), y - 0.4, 0.9], [lerp(a, b, 0.86), y - 0.9, 1.5], [b, y, 0.8]], snow, 0.8); }
  snowbank(l, [[406, 142.6, 0.8], [411, 141, 1.5], [417, 142, 1.1]], snow, 0.7);
  for (let y = 136; y < 180; y++) for (let x = 380; x < 424; x++) { const v = l.get(x, y), d = Math.hypot((x - 402) / 26, (y - 182) / 26); if (dark && v !== KEY && d < 1) l.set(x, y, mix(v, 0xff9a3c, Math.ceil((1 - d) * 5) / 5 * 0.4)); }
  for (const [i, [x, y]] of POST_LIGHTS.entries()) { const [nx, ny] = POST_LIGHTS[i + 1] ?? [x, y]; if (Math.hypot(nx - x, ny - y) < 14) for (let q = 0; q <= 8; q++) l.set(lerp(x, nx, q / 8), lerp(y, ny, q / 8) - 2 + 1.5 * Math.sin(Math.PI * q / 8), timber[0]); }
  carve(l, COTTAGE_FRONT, 366, 68, 80, 120);
}
const POST_LIGHTS = [[412, 85], [406, 92], [401, 100], [395, 108], [388, 116], [380, 122], [417, 90], [423, 99], [428, 107]];

// The clocktower: a witch's-hat spire, corbels that never matched, quoins laid by eye.
function belfry(l, dark) {
  const { wood, wall, timber, snow, roof, shingle, stone, ice } = LODGE[dark ? "dark" : "light"], tile = dark ? ramp("0c152c 182546 273968 35508a 4c6ea8") : ramp("2e2a48 4c5288 6678ac 7f92c0 a0b2d6");
  shape(l, [...drawn([[136.6, 91], [137.4, 104], [136.4, 116], [137.6, 128], [136.8, 142]], 3), ...drawn([[159.4, 142], [158.4, 128], [159.8, 116], [158.6, 104], [159.4, 91]], 3)], (x, y) => {
    const row = Math.floor((y + 0.06 * (x - 148)) / 4.6), into = (y + 0.06 * (x - 148)) / 4.6 - row, k = Math.floor((x + (row & 1) * 3 + 2 * hash(row, 0, 731)) / 6.4), side = (x + (row & 1) * 3 + 2 * hash(row, 0, 731)) / 6.4 - k;
    const base = x < 151 ? 2 : 1;
    return into < 0.2 || side < 0.13 ? wall[0] : wall[clamp(Math.round(base + 1.4 * hash(k, row, 732) - 0.3), 0, 4)];
  });
  for (const [x, y, w] of [[136, 93, 5], [137, 101, 4], [136, 117, 4], [137, 125, 3], [136, 133, 5], [155, 96, 5], [156, 104, 4], [156, 119, 4], [156, 128, 3], [155, 135, 5]]) { l.rect(x, y, w, 4, stone[2]); l.rect(x, y, w, 1, stone[3]); l.rect(x, y + 3, w, 1, stone[0]); l.set(x + w - 1, y, stone[1]); }
  // Louvres keep their old openings; only the stone around them has moved.
  for (const [x, lift] of [[140, 0], [146, -1], [152, 0]]) { stroke(l, [[x - 1, 126, 0.6], [x - 1, 116, 0.6], [x + 1, 113 + lift, 0.8], [x + 3, 116, 0.6], [x + 3, 126, 0.6]], stone[1]); for (let y = 115; y < 126; y++) l.rect(x, y, 3, 1, y < 120 ? 0xfff8bc : 0xffae43); l.set(x, 115, stone[1]); l.set(x + 2, 115, stone[1]); }
  stroke(l, [[133, 111.4, 1.2], [140, 112.4, 1.6], [148, 111.8, 1.3], [156, 112.6, 1.6], [162, 111, 1.2]], timber[1]); snowbank(l, [[132, 109.6, 1], [138, 109.8, 1.8], [145, 110.8, 1], [152, 110, 1.7], [162, 109.4, 1.2]], snow, 0.9);
  // Spire, swept like a hat brim; slates in curved courses, one patch lost to the wind.
  const edgeL = bend([[45, 147], [54, 145], [63, 142.4], [71, 139.4], [78, 135.4], [84, 130]]), edgeR = bend([[45, 149], [54, 150.6], [63, 153.6], [71, 157], [78, 161.6], [84, 167]]);
  for (let y = 45; y < 87; y++) for (let x = Math.round(edgeL(Math.min(y, 84))); x <= edgeR(Math.min(y, 84)); x++) {
    const u = (x - edgeL(Math.min(y, 84))) / (edgeR(Math.min(y, 84)) - edgeL(Math.min(y, 84)) || 1), s = y - 3 * Math.sin(Math.PI * u), row = Math.floor(s / 4), k = Math.floor((u * (6 + (y - 45) * 0.14)) + (row & 1) * 0.5);
    l.set(x, y, tile[s - row * 4 < 0.9 ? 0 : clamp(Math.round((u < 0.5 ? 2.4 : u < 0.62 ? 1 : 0.4) + 1.2 * hash(k, row, 741)), 0, 4)]);
  }
  snowbank(l, [[150, 53, 0.9], [152.4, 59, 1.5], [154.6, 64.6, 1], [157, 70, 1.9], [160, 75.6, 1.2], [164, 80.6, 2], [168.4, 84, 1.4]], snow, 1.1);
  for (const path of [[[143, 66, 0.7], [147, 67.6, 1.2], [151, 66.6, 0.6]], [[139, 76, 0.7], [145, 78, 1.4], [150, 77, 0.8]]]) snowbank(l, path, snow, 0.9);
  snowbank(l, [[128.6, 84.4, 1.4], [133, 84.8, 2.4], [139, 86, 1.7], [146, 85, 2.5], [153, 86.2, 1.8], [160, 84.8, 2.6], [167.4, 84.8, 1.7]], snow, 1.6);
  stroke(l, [[132, 88.8, 1.2], [140, 90, 1.6], [148, 89.4, 1.4], [157, 90, 1.6], [164, 88.6, 1.2]], timber[1]);
  for (const x of [135, 140, 145.6, 151, 156, 160]) stroke(l, [[x, 91, 1.1], [x + (x < 148 ? 0.5 : -0.5), 93.4, 0.8]], wall[4]);
  icicles(l, [[131, 87, 5, 1], [137, 88, 3, 1], [161, 87, 6, 2], [165, 87, 3, 1]], ice);
  carve(l, LODGE_FRONT, 130, 90, 34, 24); carve(l, TOWN_FRONT, 134, 114, 34, 32);
}

// One old-town house: gable to the left, long roof to the right, and its own idea of upright.
function townhouse(l, m, { x, w, base, eave, apex, ridge, drop, chimney, windows, wood, brace, thick = 1.5 }) {
  const { timber, snow, roof, glass, shingle } = m, [ax, ay] = apex, [rx, ry] = ridge, [dx, dy] = drop, x1 = x + w;
  shape(l, [[x1 - 1, eave], [dx, dy], [dx - 1, base], [x1 - 1, base]], (px, py) => wood[(px * 5 + (py >> 2)) % 7 < 1 ? 0 : (py - eave) % 5 === 4 ? 1 : 2]);
  shape(l, [...drawn([[ax, ay], [(ax + rx) / 2, (ay + ry) / 2 + 1.6], [rx, ry]], 4), ...drawn([[rx, ry], [(rx + dx) / 2 + 0.8, (ry + dy) / 2], [dx, dy]], 3), ...drawn([[dx, dy], [(dx + x1) / 2, (dy + eave) / 2 + 1.4], [x1, eave]], 3)], (px, py) => roof[clamp(Math.floor(1.2 + (dy - py) * 0.2 + (hash(px >> 2, py >> 1, 751) > 0.76 ? -1 : 0)), 0, 5)]);
  if (thick < 1.6) for (let i = 0; i < 4; i++) { const px = Math.round(lerp(ax, dx, 0.5) + i * 2 - (i >> 1) * 3), py = Math.round(lerp(ay, dy, 0.55) + (i >> 1) * 2); l.rect(px, py, 2, 1, shingle[1 + (i % 3)]); }
  shape(l, [[ax, ay], [x1 + 0.6, eave], [x1, base], [x + 0.6, base], [x, eave + 0.6]], (px, py) => wood[(px - x) % 4 === 3 ? 2 : hash(px, py >> 2, 752) > 0.8 ? 4 : 3]);
  if (brace) for (const [a, b, d, e] of brace) stroke(l, [[a, b, 0.5], [d, e, 0.5]], timber[1]);
  // Thin snow at this distance: a bright line of uneven weight with one cool pixel under it.
  const dust = (path) => { stroke(l, path, snow[1], 0.2, 1); stroke(l, path, snow[4]); stroke(l, path, snow[5], -0.3, -0.4, 0.45); }, r = thick * 0.62;
  dust([[rx, ry, r], [lerp(rx, ax, 0.35), lerp(ry, ay, 0.35) + 1.3, r * 0.5], [lerp(rx, ax, 0.72), lerp(ry, ay, 0.72) + 0.7, r], [ax, ay - 0.2, r * 0.7]]);
  dust([[dx, dy, r * 0.9], [lerp(dx, x1, 0.4), lerp(dy, eave, 0.4) + 1.1, r * 0.4], [x1 + 1, eave, r * 0.8]]);
  dust([[x - 1.8, eave + 1.4, r], [lerp(x, ax, 0.45), lerp(eave, ay, 0.45) + 1, r * 0.4], [ax - 0.4, ay - 0.6, r * 1.2]]);
  dust([[ax, ay - 0.4, r], [lerp(ax, x1, 0.5), lerp(ay, eave, 0.5) + 1, r * 0.4], [x1 + 1.6, eave + 1.2, r]]);
  if (chimney) { const [cx, cy, long, lean] = chimney; stroke(l, [[cx, cy + long, 1.3], [cx + lean, cy, 1.1]], wood[0]); stroke(l, [[cx - 0.6, cy + long, 0.5], [cx + lean - 0.6, cy, 0.5]], wood[2]); l.rect(cx + lean - 2, cy - 2, 4, 1, snow[4]); l.rect(cx + lean - 1, cy - 3, 3, 1, snow[5]); }
  for (const [px, py, pw, ph] of windows) { l.rect(px - 1, py - 1, pw + 2, ph + 1, wood[1]); for (let j = 0; j < ph; j++) for (let i = 0; i < pw; i++) l.set(px + i, py + j, glass[j < 1 ? 2 : 3]); l.rect(px - 1, py + ph, pw + 1, 1, snow[4]); }
}

function oldTown(l, dark) {
  const m = LODGE[dark ? "dark" : "light"], { wood, wall } = m, warm = [...wood.slice(1), wood[6]], red = dark ? ramp("1c1220 361c26 552430 6e3036 84403c 9c5044") : ramp("3a1e2c 5e2a34 803640 98464a b05a50 c67258");
  const home = (spec) => townhouse(l, m, spec);
  // Back row, from the belfry eastward.
  home({ x: 163, w: 12, base: 113, eave: 104, apex: [168, 94], ridge: [181, 95], drop: [186, 106], wood: warm, thick: 1.4, chimney: [161.6, 95, 7, -1], windows: [[167, 99, 2, 3], [165, 107, 2, 3], [170, 106, 2, 4]] });
  home({ x: 191, w: 11, base: 105, eave: 97, apex: [195, 89], ridge: [206, 90], drop: [210, 99], wood: warm, thick: 1.3, windows: [[193, 98, 2, 4], [198, 98, 2, 3], [204, 100, 2, 2]], brace: [[196, 92, 196, 96]] });
  home({ x: 228, w: 12, base: 105, eave: 98, apex: [235, 90], ridge: [244, 92], drop: [247, 100], wood: red, thick: 1.5, windows: [[231, 99, 2, 3], [236, 98, 2, 4]] });
  home({ x: 243, w: 14, base: 105, eave: 98, apex: [253, 91], ridge: [260, 92], drop: [262, 100], wood: warm, thick: 1.3, windows: [[245, 99, 2, 3], [251, 99, 3, 3]], chimney: [248, 92, 4, 1] });
  // The tall house in the middle has a jettied top floor and a chimney like an elbow.
  home({ x: 209, w: 11, base: 106, eave: 92, apex: [213, 81], ridge: [227, 82], drop: [232, 95], wood: red, thick: 1.8, chimney: [223, 78, 6, 1.6], windows: [[213, 87, 2, 3], [212, 95, 2, 4], [212, 102, 3, 2], [223, 97, 2, 3]], brace: [[210, 93, 220, 94]] });
  // Middle row, half hidden by the firs.
  home({ x: 157, w: 14, base: 128, eave: 115, apex: [163, 106], ridge: [171, 108], drop: [174, 117], wood: red, thick: 1.5, windows: [[163, 111, 2, 3], [165, 117, 2, 4], [170, 117, 2, 3], [160, 119, 2, 3]], brace: [[158, 116, 171, 116.6]] });
  home({ x: 207, w: 10, base: 124, eave: 113, apex: [210, 104], ridge: [224, 106], drop: [228, 114], wood: warm, thick: 1.6, chimney: [222.6, 101, 5, -1.2], windows: [[208, 110, 2, 3], [216, 115, 3, 3]] });
  home({ x: 238, w: 9, base: 119, eave: 112, apex: [242, 105], ridge: [258, 102], drop: [262, 112], wood: wall, thick: 1.8, chimney: [250, 98, 5, 1], windows: [[241, 112, 2, 3], [246, 112, 2, 3], [251, 111, 2, 4], [256, 112, 2, 3]] });
  home({ x: 294, w: 18, base: 111, eave: 103, apex: [299, 92], ridge: [316, 93], drop: [320, 104], wood: warm, thick: 2, chimney: [306, 88, 6, 1.4], windows: [[307, 105, 2, 3], [300, 100, 2, 3]] });
  home({ x: 315, w: 13, base: 112, eave: 103, apex: [323, 93], ridge: [331, 94], drop: [335, 104], wood: red, thick: 1.5, windows: [[322, 97, 2, 3], [319, 103, 3, 4], [325, 102, 2, 4]] });
  home({ x: 310, w: 12, base: 128, eave: 117, apex: [313, 109], ridge: [324, 107], drop: [330, 118], wood: warm, thick: 1.6, chimney: [317, 103, 5, -1.4], windows: [[317, 121, 3, 3], [312, 116, 2, 2]] });
  // Market cottages along the quay, shoulder to shoulder.
  home({ x: 177, w: 10, base: 144, eave: 137, apex: [181, 128], ridge: [190, 128], drop: [194, 136], wood: red, thick: 1.6, windows: [[179, 138, 2, 3], [184, 137, 2, 4]] });
  home({ x: 191, w: 11, base: 144, eave: 138, apex: [197, 131], ridge: [205, 132], drop: [207, 139], wood: warm, thick: 1.3, chimney: [203, 128, 4, 1], windows: [[193, 139, 3, 3], [199, 139, 2, 3]] });
  home({ x: 204, w: 10, base: 144, eave: 139, apex: [207, 133], ridge: [217, 133], drop: [220, 140], wood: warm, thick: 1.5, windows: [[206, 140, 2, 3], [211, 139, 2, 4]] });
  home({ x: 219, w: 12, base: 144, eave: 137, apex: [225, 129], ridge: [234, 131], drop: [236, 138], wood: red, thick: 1.7, chimney: [231, 127, 4, -1], windows: [[221, 138, 3, 3], [227, 138, 2, 4]] });
  home({ x: 234, w: 9, base: 144, eave: 140, apex: [237, 134], ridge: [245, 134], drop: [248, 140], wood: warm, thick: 1.3, windows: [[235, 140, 3, 3], [241, 141, 2, 2]] });
  carve(l, TOWN_FRONT, 134, 78, 205, 69);
}

// Everything rough-hewn in the foreground: bridge rail, fences, their snow.
function christmasFences(l, dark) {
  const { wood, timber, snow, brick } = LODGE[dark ? "dark" : "light"];
  for (const [x, y, lean] of [[163.6, 149, -0.6], [180, 147.6, 0.4], [196, 147, -0.3], [212, 146.8, 0.6], [228, 147, -0.4], [243.6, 148, 0.5], [259, 149.6, 0.8]]) { stroke(l, [[x, y, 1.6], [x + lean, y + 4.6, 1.5]], timber[1]); stroke(l, [[x - 0.8, y, 0.5], [x + lean - 0.8, y + 4, 0.5]], brick[2]); }
  const rail = [[139, 152.4, 1.1], [150, 151, 1.5], [163, 148.4, 1.2], [177, 147, 1.6], [190, 145.4, 1.3], [204, 146, 1.6], [219, 145, 1.3], [235, 146.2, 1.6], [250, 147, 1.2], [264, 149.6, 1.6], [278, 151.6, 1.2], [291, 153, 1.1]];
  stroke(l, rail, brick[0], 0, 0.9); stroke(l, rail, (x, y) => brick[(x * 3 + y) % 13 < 2 ? 1 : 2]); stroke(l, rail, brick[4], 0, -1, 0.35);
  for (const path of [[[147, 149, 0.7], [152, 148.4, 1.2], [157, 148, 0.6]], [[184, 144.6, 0.6], [190, 143.4, 1.3], [197, 143.6, 0.8]], [[222, 143.4, 0.8], [228, 143.6, 1.2], [233, 144.4, 0.6]], [[254, 146, 0.6], [260, 146.8, 1.1], [266, 148, 0.6]]]) snowbank(l, path, snow, 0.6);
  const run = (posts, rails) => {
    for (const path of rails) { stroke(l, path, timber[0], 0, 1); stroke(l, path, (x, y) => wood[(x + y * 3) % 11 < 2 ? 1 : 2]); stroke(l, path, wood[4], 0, -0.8, 0.35); }
    for (const [x, top, foot, lean, r] of posts) {
      stroke(l, [[x, foot, r + 0.2], [x + lean * 0.4, (top + foot) / 2, r], [x + lean, top + 1, r - 0.1]], (px) => (px < x + lean * 0.4 - 0.5 ? timber[1] : px < x + lean * 0.4 + 1.2 ? wood[3] : wood[2]));
      l.set(x, (top + foot) / 2 + 2, timber[0]); l.set(x + 1, (top + foot) / 2 - 3, wood[1]);
      snowbank(l, [[x + lean - 1.4, top + 0.6, 1.1], [x + lean + 1, top, 1.7]], snow, 0.7);
      snowbank(l, [[x - 3, foot + 1.4, 0.7], [x + 1, foot + 0.8, 1.3], [x + 4, foot + 1.6, 0.6]], snow, 0.4);
    }
  };
  run([[54.6, 237, 246, -0.8, 2.1], [70.6, 234, 247, 0.9, 2.2], [87, 231, 250, -0.9, 2.3], [104, 228, 247, 1.1, 2.1], [135.6, 222, 241, 1, 2.3]],
    [[[53, 241, 1.1], [70, 238.6, 1.4], [87, 236.4, 1.1], [104, 231.6, 1.4], [120, 229.6, 1.2], [135, 226.6, 1.3]], [[57, 247.6, 1], [71, 245.6, 1.3], [87, 242, 1.1], [104, 240.4, 1.3], [120, 237, 1.1], [135, 235, 1.2]]]);
  run([[366.8, 227, 246, -0.9, 2.2], [383.6, 222.6, 242, 0.8, 2.3], [401.4, 218.4, 237, -0.7, 2.1], [418.6, 213.6, 233, 1, 2.3], [436.6, 208.8, 228, -0.8, 2.2]],
    [[[366, 230.4, 1.1], [383, 227, 1.4], [401, 221.8, 1.2], [418, 217.6, 1.4], [436, 212.4, 1.1], [452, 208.4, 1.3]], [[367, 239.6, 1.1], [383, 235.4, 1.4], [401, 231.6, 1.1], [418, 226.6, 1.4], [436, 222.4, 1.2], [450, 218.6, 1.1]]]);
  carve(l, FENCE_FRONT, 360, 219, 62, 18);
}
const FENCE_FRONT = matte(360, 219, 62, 18, "s291a2B2m2A1o191k25323Y1A45314X3A27222Z44211s214k26323X2A37222Z391o1222211r323s314z0z0z0l");
// The film's bridge walkers, by rows: [first row, last row, left, right] around the leader's start.
const WALKERS = [[121, 131, 33, 46], [132, 136, 26, 47], [137, 143, 27, 49], [133, 146, 10, 24], [133, 137, 66, 77], [138, 145, 57, 82]];
const isWalker = (x, y, t) => {
  const shift = Math.round(304 * (t > 0.6 ? t - 1 : t)) + 158;
  return WALKERS.some(([a, b, p, q]) => { const drop = Math.round((((p + q) / 2 + shift - 212) / 30) ** 2); return y >= a + drop - 1 && y <= b + drop && x >= p + shift && x <= q + shift; });
};
// Warm bulbs: every one breathes on its own clock.
function bulbs(c, list, t, dark, seed) {
  for (const [i, [x, y]] of list.entries()) {
    const on = 0.5 + 0.25 * Math.round(2 * sine(t, 3 + (i * 5 + seed) % 5, hash(i, 0, seed)));
    if (dark) glow(c, x, y, 5, 5, 0xffa640, 0.55 * on); else glow(c, x, y, 3, 3, 0xffc060, 0.4 * on);
    c.rect(x, y - 1, 1, 1, 0x3a3044); c.set(x, y, mix(0xe89038, 0xfff4c0, on)); c.set(x, y + 1, mix(0xd87a30, 0xffe08a, on));
  }
}
// Flakes for the repainted walls and roofs, matched to the film's own fall.
function snowfall(c, painted, t, dark) {
  for (let i = 0; i < 460; i++) {
    const big = i % 5 < 2, y = Math.floor(290 * phase(t, big ? 3 : i % 5 === 2 ? 2 : 1.0, hash(i, 0, 761))) - 10, x = Math.floor(500 * hash(i, 1, 761) + y * (big ? 0.42 : 0.24)) % 500 - 10, tone = dark ? [0xdcecff, 0xb8cdf0][i % 2] : [0xffffff, 0xe8ecf4][i % 2];
    for (let j = 0; j <= +big; j++) for (let q = 0; q <= +big; q++) if (painted(x + q, y + j)) c.set(x + q, y + j, tone, big ? 0.95 : 0.8);
  }
}

function christmasStill(l, dark) {
  // Foreground boughs over the old hedge, corner to corner.
  for (const flip of [false, true]) {
    [[-10, 231, 0.36, 44, 10], [-12, 240, 0.28, 74, 12], [-12, 252, 0.17, 104, 13], [-12, 268, 0.03, 128, 13], [-14, 284, -0.13, 142, 13], [-10, 292, -0.24, 96, 12]]
      .forEach(([x, y, a, n, w], i) => bough(l, x, y, a, flip ? n - 6 : n, w, dark, 300 + i * 7 + flip * 40, flip));
  }
  cone(l, 38, 254, dark); cone(l, 88, 261, dark); cone(l, 441, 256, dark); cone(l, 396, 262, dark);
  holly(l, 17, 250, dark); holly(l, 64, 262, dark); holly(l, 463, 246, dark); holly(l, 418, 262, dark);
  // Rails for the toy train.
  for (let a = -0.12; a < Math.PI + 0.12; a += 0.02) {
    const x = 354 + 32 * Math.cos(a), y = 211 + 11 * Math.sin(a);
    if (Math.floor(a * 14) % 2 === 0) l.rect(x, y, 1, 3, dark ? 0x4a3340 : 0x9a5f45);
    l.set(x, y, dark ? 0xc4a25e : 0xd99b4e); l.set(x, y + 2, dark ? 0x8a6f4c : 0xb87c42);
  }
  // Snow angel beside the shore: blue fans pressed into the snow.
  const dent = dark ? ramp("5f7fc4 7f9cd6") : ramp("a3bbdf c9d3e8");
  for (const s of [1, -1]) for (let a = -0.75; a < 0.62; a += 0.05) for (let r = 4; r < 13; r += 0.6) l.set(341 + s * Math.cos(a) * r, 240 + Math.sin(a) * r, dent[(r > 11) | 0]);
  for (let a = 0.95; a < 2.2; a += 0.05) for (let r = 5; r < 15; r += 0.6) l.set(341 + Math.cos(a) * r, 243 + Math.sin(a) * r * 0.86, dent[(r > 13) | 0]);
}

function christmas(c, dark, t) {
  const night = 0x243a7a, dim = (ink, k = 0.3) => (dark ? tint(ink, night, k) : ink);
  const snow = dark ? 0xc8dcf5 : 0xfff6ea;
  let built;
  behind(c, 130, 119, 140, 30, (v, x, y) => isWalker(x, y, t), () => { built = still(c, "lodges" + dark, (l) => { oldTown(l, dark); belfry(l, dark); bakery(l, dark); posthouse(l, dark); }); });
  snowfall(c, built, t, dark);
  still(c, "xmas" + dark, (l) => { christmasFences(l, dark); christmasStill(l, dark); });
  bulbs(c, BAKERY_LIGHTS, t, dark, 771); bulbs(c, POST_LIGHTS, t, dark, 772);

  // Smoke from the chimneys of the old town.
  for (const [x, y, s] of [[224, 82, 0], [299, 87, 0.3], [163, 95, 0.6]])
    smoke(c, t + s, x, y, { n: 6, cycles: 4, rise: 15, drift: 7, size: 1.6, color: dark ? 0x9db0dc : 0xffffff, alpha: 0.42, sway: 1 });
  smoke(c, t, 86, 44, { n: 8, cycles: 4, rise: 26, drift: 13, size: 3.2, color: dark ? 0x8ea3d4 : 0xfff6f0, alpha: 0.45 });

  // Orloj procession: carved figures glide past the lit belfry windows.
  for (let i = 0; i < 6; i++) {
    const x = 136 + 24 * phase(t, 2, i / 6);
    for (let q = -1; q <= 1; q++) {
      const px = Math.round(x + q);
      if (!((px >= 140 && px <= 142) || (px >= 146 && px <= 148) || (px >= 152 && px <= 154))) continue;
      c.rect(px, 120, 1, 6, [0x6a2230, 0x24406a, 0x3a5a34][i % 3]);
      if (!q) c.rect(px, 117, 1, 3, 0x4a2530);
      if (q === 1) c.rect(px, 118, 1, 8, 0x7a4a24);
    }
  }

  // Hot-air balloon with a cargo of parcels, tethered to nothing but the breeze.
  {
    const x = Math.round(311 + 9 * sine(t)), y = Math.round(56 + 4 * sine(t, 2, 0.2));
    const stripe = dark ? ramp("8e2f3c d9cfd8 5d2136 a8a3bf") : ramp("d8433f fff3e2 a92f3b e3cdbf");
    for (let j = -10; j <= 11; j++) {
      const w = j < 3 ? Math.sqrt(100 - j * j) : Math.sqrt(91) * (1 - (j - 3) / 13);
      for (let i = -Math.floor(w); i <= w; i++) {
        const u = Math.asin(clamp(i / (w + 0.5), -1, 1)) / 0.52, s = Math.floor(u + 0.5) & 1;
        c.set(x + i, y + j, i < -w * 0.62 && !s ? mix(stripe[0], 0xffffff, 0.22) : stripe[s + (i > w * 0.45 ? 2 : 0)]);
      }
    }
    c.rect(x - 9, y + 2, 19, 1, 0xe9b44c); c.rect(x - 3, y + 12, 7, 1, stripe[2]);
    for (const s of [-3, 3]) c.line(x + s, y + 12, x + s * 0.8, y + 17, dark ? 0x3a2c4c : 0x7a5a55);
    if (phase(t, 6) < 0.4) { c.rect(x, y + 13, 1, 3, 0xffd36a); c.set(x, y + 12, 0xfff6c8); if (dark) glow(c, x, y + 6, 9, 9, 0xff9a4a, 0.4); }
    c.rect(x - 3, y + 17, 7, 5, dark ? 0x5b3a34 : 0xa8693c); c.rect(x - 3, y + 17, 7, 1, dark ? 0x9a6a48 : 0xe0a55c); c.rect(x - 3, y + 19, 7, 1, dark ? 0x3d2730 : 0x7d4a33);
    c.rect(x + 1, y + 14, 3, 3, 0x2f8a5c); c.set(x + 2, y + 14, 0xffd36a);
    c.rect(x - 2, y + 14, 2, 1, 0xd8433f); c.rect(x - 2, y + 15, 2, 2, 0xf0bd98);
    if (phase(t, 12) < 0.5) c.set(x - 4, y + 14, 0xf0bd98); else c.set(x - 4, y + 16, 0xf0bd98);
  }

  // An elf sweeps the big roof. Each stroke lets a small slab of snow go over the eave.
  {
    const step = track(t, [[0.05, 0], [0.4, 1], [0.55, 1], [0.92, 0]]), left = t > 0.55 && t < 0.92, x = Math.round(80 + 30 * step), y = Math.round(80 + 17 * step);
    const stroke = Math.floor(t * 72) % 4, ink = dim({ w: 0xffffff, g: 0x2f8a4e, r: 0xd13c3c, a: 0x8a4f34, s: 0xf3c19c, k: 0x33263a, y: 0xf5c752 }, 0.22);
    c.line(88, 78, x + 4, y + 10, dark ? 0x6a5a6a : 0x9a7a68, 0.8);
    c.sprite(x, y, ELF, ink, left);
    const dir = left ? -1 : 1, hx = x + (left ? 1 : 7), reach = [2, 4, 5, 4][stroke];
    c.line(hx, y + 9, hx + dir * reach, y + 15, dark ? 0x8a6a4c : 0xb87c42); c.rect(hx + dir * reach - 1, y + 15, 3, 2, 0xe0b04c);
    for (let i = 0; i < 3; i++) if (stroke > 1) c.set(hx + dir * (reach + 1 + i), y + 15 - i % 2 - (stroke === 3 ? 1 : 0), snow);
    for (let i = 0; i < 3; i++) {
      const k = event(t, 0.14 + i * 0.27, 0.1);
      if (k < 0) continue;
      const sx = 108 + i * 8, slide = Math.min(1, k * 2.2), fall = Math.max(0, k - 0.45) / 0.55;
      const px = sx + 7 * slide, py = 104 + 22 * slide + 72 * fall * fall;
      c.rect(px, py, 6 - 3 * fall, 2, snow); c.rect(px + 1, py - 1, 3, 1, snow); if (fall) { c.set(px - 2, py - 4, snow); c.set(px + 6, py - 6, snow); }
    }
  }

  // The shop cat keeps the window seat.
  {
    const tail = Math.round(1.6 * sine(t, 5)), turn = during(t, 0.35, 0.62) > 0.5 ? 1 : 0, k = 0x3a2230;
    c.disk(66, 181, 3, k); c.rect(63, 180, 7, 5, k); c.disk(66 + turn, 175, 2.3, k); c.set(64 + turn, 172, k); c.set(68 + turn, 172, k);
    c.line(63, 184, 60, 182, k); c.line(60, 182, 60 - (tail > 0 ? 1 : 0), 179 - tail, k);
    if (phase(t, 6) > 0.05) { c.set(65 + turn, 175, 0xffe27a); c.set(67 + turn, 175, 0xffe27a); }
  }

  // Three carolers by the lamp, and the notes that carry over the water.
  {
    if (dark) glow(c, 101, 221, 22, 7, 0xffb35c, 0.35);
    const coats = [[0x2f6f9f, 0xc93b40, 0x7a4630], [0xb8393f, 0xe9b44c, 0x4a3038], [0x3d7d52, 0xf3ede2, 0xc98a48]];
    coats.forEach(([coat, hat, hair], i) => {
      const beat = Math.floor(t * 48 + i * 1.4), x = 85 + i * 11, y = 203 - (beat % 4 === 0 ? 1 : 0) + (i === 1 ? 2 : 0);
      c.sprite(x, y, SINGER, dim({ w: 0xfff8ee, h: hat, a: hair, s: 0xf6c8a4, k: 0x33263a, r: 0xe98a78, c: coat, f: hat, b: 0xfff3d8, v: 0xb0875a }, 0.08));
      if (beat % 4 < 2) c.rect(x + 4, y + 9, 3, 2, 0x8a2f3a); else c.rect(x + 4, y + 10, 3, 1, 0xc0605a);
    });
    for (let i = 0; i < 5; i++) {
      const k = phase(t, 3, i / 5), x = 104 + 44 * k + 3 * Math.sin(k * 9 + i), y = 200 - 34 * k - 4 * Math.sin(k * 7), a = smooth(0, 0.12, k) * (1 - smooth(0.7, 1, k));
      const ink = { n: [0xffd36a, 0xff8f7a, 0x8fd8c8][i % 3] };
      c.sprite(x, y, i % 2 ? [".nnnn", ".n..n", ".n..n", "nn.nn"] : [".nn", ".n.n", ".n..", "nn.."], ink, false, a);
    }
  }

  // Letters to Santa: the mailbox gives a shake and the post flies itself.
  for (let i = 0; i < 2; i++) {
    const k = event(t, 0.06 + i * 0.48, 0.44);
    if (k < 0) continue;
    const e = lerp(k, smooth(0, 1, k), 0.5), x = Math.round(76 + 190 * Math.pow(e, 1.5) + 26 * Math.sin(Math.PI * k)), y = Math.round(204 - 190 * Math.pow(e, 0.82) + 7 * Math.sin(k * 15)), flap = Math.floor(t * 144) % 3, a = 1 - smooth(0.86, 1, k);
    c.sprite(x - 4, y - 3, ["eeeeeeeee", "erpppppre", "eprpppppe", "eppprpppe", "eeeeeeeee"], { e: dark ? 0xcfd8f0 : 0xd9b99a, p: 0xfffaf0, r: 0xd13c3c }, false, a);
    const lift = [-4, 0, 3][flap];
    for (const s of [-1, 1]) for (let q = 0; q < 5; q++) c.rect(x + s * (4 + q), y - 1 + Math.round(lift * q / 5) - (lift < 0 ? 1 : 0), 1, 3 - (q >> 1), 0xffffff, a);
    for (let q = 1; q < 5; q++) if ((q + flap) % 2) c.set(x - q * 4, y + 3 + q, 0xffe08a, a * 0.7);
  }

  // Toy train: in front of the parcels, then out of sight behind them.
  {
    const cars = [[0xc93b40, 0], [0x2f7d56, 1], [0xe0a13c, 1], [0x3a6fa8, 1]];
    for (const [i, [color, wagon]] of cars.entries()) {
      const a = TAU * phase(t, 2, 0.9) - i * 0.3, sn = Math.sin(a), x = Math.round(354 - 32 * Math.cos(a)), y = Math.round(211 + 11 * sn) - 6;
      if (sn < 0.02) continue;
      const near = dark ? 0.15 : 0, body = mix(color, night, near);
      if (wagon) {
        c.rect(x - 3, y + 2, 7, 4, body); c.rect(x - 3, y + 2, 7, 1, mix(color, 0xffffff, 0.35));
        c.rect(x - 2, y, 5, 2, [0, 0xf6e3c0, 0xc93b40, 0x7ab87e][i]); c.set(x, y, 0xffd36a); c.set(x, y + 1, 0xffd36a);
      } else {
        c.rect(x - 4, y + 1, 9, 5, body); c.rect(x - 4, y - 2, 4, 4, mix(body, 0, 0.15)); c.rect(x - 5, y - 3, 6, 1, 0x3a2a44); c.rect(x - 3, y - 1, 2, 2, 0xffd36a);
        c.rect(x + 2, y - 2, 2, 3, 0x3a2a44); c.rect(x - 4, y + 3, 9, 1, 0xf5c752); c.set(x + 5, y + 4, 0x3a2a44); c.set(x + 5, y + 2, 0xfff2b0);
        if (dark) glow(c, x + 7, y + 4, 7, 4, 0xffd98a, 0.5);
      }
      const spin = Math.floor(t * 144) & 1;
      c.set(x - 2, y + 6, spin ? 0x2a2036 : 0x6a5a6a); c.set(x + 2, y + 6, spin ? 0x6a5a6a : 0x2a2036); c.rect(x - 1, y + 6, 3, 1, 0x2a2036);
    }
    for (let i = 0; i < 7; i++) {
      // Puffs stay where the engine left them.
      const slot = Math.floor(t * 72) - i, a = TAU * phase((slot + 0.5) / 72, 2, 0.9), k = (t * 72 - slot) / 7;
      if (Math.sin(a) > 0.3 && k < 1) c.disk(354 - 32 * Math.cos(a) + 3, 211 + 11 * Math.sin(a) - 10 - 7 * k, 0.8 + 1.6 * k, 0xffffff, 0.65 * (1 - k));
    }
  }

  // Snow tunnels swallow the train at both ends of the visible track.
  for (const x of [321, 387]) {
    const s = dark ? ramp("5f7fc4 7f9cd6 a9c4ea d6e6fa") : ramp("8fa8d4 b9cbe8 e9e2e6 fffaf0");
    for (let j = 0; j < 13; j++) {
      const w = Math.round(6.5 * Math.sqrt(1 - ((12.5 - j) / 13) ** 2));
      for (let i = -w; i <= w; i++) c.set(x + i, 203 + j, s[clamp(Math.round(3 - j * 0.12 - (i + 4) * 0.16 * (x > 350 ? -1 : 1) + bayer(x + i, j) - 0.5), 0, 3)]);
    }
    const m = x < 350 ? 1 : -1;
    for (let j = 0; j < 8; j++) c.rect(x + (m > 0 ? 1 : -4), 208 + j, 4 - (j === 0), 1, dark ? 0x16204a : 0x4a5688);
  }

  // Someone small lives under the snowman's hat.
  {
    const up = Math.round(5 * during(t, 0.22, 0.42, 0.02) + 5 * during(t, 0.7, 0.82, 0.02));
    if (up) {
      const hat = [];
      for (let j = 180; j < 192; j++) for (let i = 395; i < 415; i++) {
        const v = c.get(i, j);
        if ((i > 398 && i < 411 && j > 180) || j > 188) hat.push(i, j, v);
      }
      c.rect(398, 189, 13, 3, dark ? 0xb8cdea : 0xffffff);
      for (let q = 0; q < hat.length; q += 3) c.set(hat[q], hat[q + 1] - up, hat[q + 2]);
      if (up > 3) {
        const look = phase(t, 8) < 0.5 ? 0 : 1;
        c.rect(402, 187, 6, 4, 0x9a8a92); c.rect(401, 186, 2, 2, 0xe8a8a0); c.rect(407, 186, 2, 2, 0xe8a8a0);
        c.set(403 + look, 188, 0x2a2036); c.set(405 + look, 188, 0x2a2036); c.set(404 + look, 190, 0xf08a80);
      }
    }
  }

  // Snow angel in the making, and a pup that will not wait.
  {
    const sw = 0.5 + 0.5 * sine(t, 8), ink = dim({ c: 0xe0a13c, p: 0x3a4a7a, s: 0xf6c8a4, h: 0x2f7f86, w: 0xfff8ee, k: 0x33263a }, 0.12);
    for (const s of [1, -1]) {
      const a = lerp(-0.7, 0.5, sw), b = lerp(0.12, 0.5, sw);
      for (let q = 0; q < 10; q++) { c.rect(341 + s * (3 + Math.cos(a) * q), 239 + Math.sin(a) * q, 2, 2, q > 7 ? ink.h : ink.c); }
      for (let q = 0; q < 11; q++) c.rect(341 + s * (1.4 + Math.sin(b) * q), 246 + Math.cos(b) * q * 0.86, 2, 2, q > 8 ? ink.k : ink.p);
    }
    c.rect(338, 237, 8, 10, ink.c); c.rect(341, 238, 1, 8, mix(ink.c, 0, 0.25)); c.set(342, 240, ink.k); c.set(342, 243, ink.k);
    c.disk(341.5, 232, 4, ink.s); c.rect(338, 228, 8, 2, ink.w); c.rect(338, 225, 8, 3, ink.h); c.rect(340, 223, 4, 2, ink.h); c.rect(341, 221, 2, 2, ink.w);
    c.set(340, 232, ink.k); c.set(343, 232, ink.k); c.rect(341, 234, 2, 1, 0xb8504a); c.set(339, 233, 0xe98a78); c.set(344, 233, 0xe98a78);

    const a = TAU * phase(t, 4), x = Math.round(362 + 9 * Math.cos(a)), y = Math.round(246 + 4 * Math.sin(a)), hop = Math.abs(Math.sin(a * 6)) * 2.4;
    c.rect(x + 2, y + 8, 9, 1, dark ? 0x4a68a8 : 0x9db4dc, 0.7);
    c.sprite(x, y - hop, PUP[Math.floor(t * 96) & 1], dim({ b: 0xb8703c, w: 0xfff3e2, k: 0x4a2a30, n: 0x2a2036 }, 0.2), Math.sin(a) > 0);
  }

  // Otter: a drowsy raft by day, a face at the ice hole by night.
  if (dark) {
    const x = 303, y = 236, up = Math.round(7 * (during(t, 0.08, 0.3, 0.02) + during(t, 0.5, 0.86, 0.02)));
    for (let j = -3; j <= 4; j++) for (let i = -10; i <= 10; i++) { const d = (i / 10) ** 2 + (j / 4) ** 2; if (d <= 1) c.set(x + i, y + j, d > 0.72 ? 0xe4f3ff : j < 0 ? 0x142a55 : 0x1d3d72); }
    if (up) {
      const look = phase(t, 6) < 0.6 ? 0 : 1, rows = ["..bbbb..", ".bbbbbb.", "bbkbbkbb", "bwwnnwwb", ".wwwwww.", ".bwwwwb.", ".bbwwbb.", ".bbwwbb."];
      c.sprite(x - 4 + look, y - up + 1, rows.slice(0, up), dim({ b: 0x7a5142, w: 0xe9d2b8, k: 0x1f1828, n: 0x33202c }, 0.15));
      if (t > 0.6 && t < 0.82) c.sprite(x - 1 + look, y - up + 6, ["fffff.f", ".fffff.", "fffff.f"], { f: 0x9fd0e0 });
      c.rect(x - 6, y + 2, 13, 1, 0x8ec4ee, 0.6);
    }
  } else {
    const x = Math.round(284 + 6 * sine(t)), y = 229 + Math.round(0.7 * sine(t, 5));
    c.sprite(x, y, ["..bbb...............", ".bbbbb..............", ".kbkbb.bb.........bb", ".wnwwbbwwwwwwwwwwbbb", "..wwwbbbwwwwwwwwbbb.", "...bbbbbbbbbbbbbb..."], { b: 0x7a5142, w: 0xd9b899, k: 0x1f1828, n: 0x33202c });
    c.rect(x + 9, y, 6, 4, 0xd13c3c); c.rect(x + 11, y, 2, 4, 0xffd36a); c.rect(x + 9, y, 6, 1, 0xf07a62); c.set(x + 10, y - 1, 0xffd36a); c.set(x + 13, y - 1, 0xffd36a);
    const r = phase(t, 8);
    for (const s of [-1, 1]) c.rect(x + 9 + s * (11 + 5 * r) - 1, y + 5, 3, 1, 0xe8f4ee, 0.7 * (1 - r));
    for (let i = 1; i < 18; i += 2) c.set(x + i, y + 6 + (i >> 1) % 2, 0x3a4a5c, 0.5);
  }

  // Foreground birds and the acorn inspector.
  {
    const nod = phase(t, 7) < 0.18 || (t > 0.4 && t < 0.44) ? 1 : 0;
    c.sprite(46, 238, REDBIRD[nod], dim({ c: 0xd8363a, d: 0x9a2638, k: 0x2a2036, o: 0xf5a13c }, 0.18));
    c.sprite(420, 238, SQUIRREL[phase(t, 24) < 0.5 && phase(t, 3) > 0.35 ? 1 : 0], dim({ t: 0xc8763c, u: 0xeaa860, b: 0xa8592f, w: 0xf8dfc0, k: 0x2a2036, n: 0x33202c, e: 0x8a4530, o: 0xd9a04c }, 0.25), true);
    // A robin tries every fence post in turn.
    const posts = [[366, 226], [383, 221], [401, 217], [418, 212], [401, 217], [383, 221], [366, 226]], u = t * 6, i = Math.floor(u), k = clamp((u - i - 0.72) / 0.28);
    const [ax, ay] = posts[i], [bx, by] = posts[i + 1] || posts[0], x = Math.round(lerp(ax, bx, k)), y = Math.round(lerp(ay, by, k) - 9 * Math.sin(Math.PI * k)), wing = k > 0 && k < 1 && Math.floor(t * 288) & 1;
    c.sprite(x - 3, y - 6, ["..bbb..", ".bbkbo.", ".brrr..", "bbrrr..", ".bwww..", "..k.k.."], dim({ b: 0x7a5a4c, r: 0xe8642f, w: 0xfff3e2, k: 0x2a2036, o: 0xf5a13c }, 0.18), i >= 3);
    if (wing) c.rect(x - 2, y - 8, 3, 3, dark ? 0x6a5a6a : 0x7a5a4c);
  }
}

// ================================================================ bookshop rain

const MOUSE = {
  walk: [
    ["..............", "......ee......", ".....eepe.....", ".....eebbb....", "..vvvbbbkbb...", ".vvvvvbbbbbn..", ".vvvvvvwww....", ".bbvvvwww.....", ".b..b.b.b....."],
    ["......ee......", ".....eepe.....", ".....eebbb....", "..vvvbbbkbb...", ".vvvvvbbbbbn..", ".vvvvvvwww....", ".bbvvvwww.....", "..bb..bb......"],
  ],
  climb: [
    ["..ee.ee..", "..epepe..", "...bbb...", "b.bbbbb..", ".bvvvvvb.", "..vvvvv.b", "..vvvvv..", "..vvvvv..", ".bbb.bb..", ".b....b..", "......bb."],
    ["..ee.ee..", "..epepe..", "...bbb...", "..bbbbb.b", ".bvvvvvb.", "b.vvvvv..", "..vvvvv..", "..vvvvv..", "..bb.bbb.", "..b....b.", ".bb......"],
  ],
  read: ["..ee..ee.", "..epbbpe.", "..bkbbkb.", "..bbnnbb.", "...wwww..", ".vvvwwvv.", "bcccccccb", "bcpppppcb", ".vcccccv.", ".bbb.bbb."],
};
const MOUSE_INK = { b: 0x9d8a86, e: 0x8a7674, p: 0xe8a39a, v: 0x3f7f78, w: 0xe9dcc8, k: 0x1c1420, n: 0xd9776f, c: 0xb23a3a };
const CRANE = [
  [".......w.......", "......ww..s....", "......www.ss...", "n.....wwwsss...", "nn....wwwsss..t", ".nn...wwwsss.tt", "..nn.wwwwsstt..", "...nnwwwwstt...", ".....mmmmm.....", "......mmm......"],
  ["", "", "", "nn...........t.", ".nn.........tt.", "wwnnwwwwwwsttss", ".wwnnwwwwsttss.", "...wnwwwwtss...", ".....mmmmm.....", "......mmm......"],
  ["", "", "", "nn...........t.", ".nn.........tt.", "..nnmmmmmmttt..", "...nwwwwwstt...", "....wwwwwsss...", "....wwwwsss....", ".....wwwss.....", ".....wws.......", "......w........"],
];
const DANCER = [
  ["....hh.....", "....hhh....", "....ssh....", "....ss.....", "s....s....s", ".ss.ppp.ss.", "...sppps...", "....ppp....", "....qpq....", "..qpppppq..", ".qpppppppq.", "qqpqpqpqpqq", ".....s.....", ".....ss....", ".....s.....", ".....s.....", ".....s.....", ".....p....."],
  ["....hh.....", "....hhh....", "....ssh....", "....ss..s..", ".....s.s...", "...spps....", "..s.ppp....", "..s.ppp....", "....qpq....", "..qppppq...", ".qppppppq..", ".qqpqpqpqq.", "....ss.....", "....ss.....", ".....s.....", ".....s.....", ".....s.....", ".....p....."],
  [".....h.....", "....hhh....", "....hhh.s..", "....hhh.s..", ".....ss.s..", "....qpps...", "....qpp....", "....qpp....", "....qpq....", "...qpppq...", "..qpppppq..", "..qpqpqpq..", ".....s.....", ".....sss...", ".....s.ss..", ".....s.....", ".....s.....", ".....p....."],
  [".....hh....", "....hhh....", "....hss....", "..s..ss....", "...s.s.....", "....spps...", "....ppp.s..", "....ppp.s..", "....qpq....", "...qppppq..", "..qppppppq.", ".qqpqpqpqq.", ".....ss....", ".....ss....", ".....s.....", ".....s.....", ".....s.....", ".....p....."],
];

// The shop itself, drawn as a carpenter with a good eye and no level would have built it.
const SHOP = {
  light: {
    gloom: ramp("150c1a 20111f 2b1624 3a2029 4c2b2c"), wood: ramp("24121c 47222a 6d392b 8e4b33 a85c36 c88348 e6ab66"), brick: ramp("4a2a30 7c3a30 934632 a75939 bb6c42 d28a54"),
    leaf: ramp("1c3432 28564a 47743f 7c9040 b6b050"), rose: ramp("a8443c d9604c f08a64 ffd0a0"), roof: ramp("3c4250 4e5458 67695c 85805f b59a62"), haze: 0xe8b46e, gilt: 0xd9a04c,
    cloth: [0x4c3b62, 0x2f4450, 0x7a2733, 0x1f5460, 0x5f2f4c, 0x8a4a2a, 0x4f5a48, 0xa3562f, 0x34406a, 0x6b2630],
  },
  dark: {
    gloom: ramp("0c0716 130a1e 1a0f25 241628 32202c"), wood: ramp("160c1c 2c1828 452530 5e3032 743d34 935c3e b98150"), brick: ramp("241527 41202e 542a30 6c362f 844530 a05e3c"),
    leaf: ramp("0f2228 173a38 2c5038 526634 82803c"), rose: ramp("6a2c38 9a4440 bb6a50 e0a880"), roof: ramp("1e2246 282e56 343c68 4a5688 6c7eb4"), haze: 0x9a6040, gilt: 0xa87a40,
    cloth: [0x2c2446, 0x1c2c40, 0x4c1a2c, 0x143848, 0x3a1e3a, 0x56302a, 0x303a38, 0x693a2c, 0x202a50, 0x421a2a],
  },
};
const SHOP_LEFT = matte(45, 0, 112, 204, "z0z0z0z0z0z0z0z0z0z0S2z0m3z0z0z0z0z0z0z0z0z0z0y1z0o1z0z0z0z0z0z0z0z0z0z0z001z0o1z0z0z0z0z0z0z0z0z0z0z001z0o1z0z0z0g1z0z0z0z0z0z0z0I1z0o1z0z0z0z0z0z0z0z0z0z0z001z0o1z0z0z0z0z0z0z0FCz0dCz0dCz0dCz0dCz0aIz0XIz0WKz0UMz0SOz0QQz0OSz0MUz0KWz0IYz0Gaz0Ecz0Cez0Agz08iz06kz04mz02oz00qxsvutwswswswu14i43s16i52s16i43s17g53s18e63t18c73t1BWA3t1EQD3t1JGI3t1r3s3q3t1r3t1r3z0m3z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0p3z0l4z0l5z0j6z0j6z0j6z0j6z0j6z0j6z0j6z0k5z0fEz0bEz0bEz0bEz0O2CCz0O4BCz0N6ACz0N6ACz0N6ACz0N6ACz0N6ACz0N6ACz0N6ACz0N6ACz0N6ACz0O4BCz0JE6Cz0JE6Cz0JE6Cz0JE6Cz0LA8Cz0LA8Cz0LA8Cz0LA8Cz0LA8Cz0LA8Cz0LA8Cz0LA8Cz0LA8Cz0Gcz0Dcu99cu99cu99cu99cu99cu99cu");
const SHOP_RIGHT = matte(360, 0, 152, 204, "O3z0z0U1z0z0z0z0z0z0z0z0z0z0z0z0O3z0z0R3z0z0z0z0z0z0z0z0z0z0z0z0z0z0t3z0z0R3z0z0z0z0z0z0z0z0z0z0z0z0z0z0t3z0z0R3z0z0z0z0z0z0z0z0z0z0z0z0z0z0t3z0z0R3z0z0z0z0z0z0z0z0z0z0z0z0z0z0t3z0z0R3z0z0z0z0z0z0z0z0z0z0z0z0z0z0t3z0z0R3z0z0z0z0z0z0z0z0z0z0z0z0S1z0z0Q4z0z0R111z0z0z0z0z0z0z0z0z0z0z0z0z0z0t1z0z0T1z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0r8z0z0M8z0z0M8z0z0M8z0z0JEz0z0FGz0z0DIz0z0BKz0z09Mz0z07Oz0z05Qz0z03Sz0z01Uz0yWz0wYz0uaz0scz0qez0ogz0miz0kkz0jkz0jkz0jkz0j33Y41z0k33Y41z0k34W42z0k35U51z0l37Q72z0k3AKA2z0k3I4I2z0k3e3z0j3e111z0j3e111z0j111z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0z0l2z0z0R4z0z0Q4z0z0P6z0z0O6z0z0O6z0z0O6z0z0O6z0z0O6z0z0O6z0z0O6z0z0P4z0z0LDz0z0HDz0z0HDz0z0HDC2z0z04CB4z0z03CB4z0z03CA6z0z02CA6z0z02CA6z0z02CA6z0z02CA6z0z02CA6z0z02CA62bz0OCA62bz0OCB43bz0OC6nz0OC6nz0OC6nz0OC6nz0OC6n");
const RIBBON = matte(222, 256, 18, 32, "75C5D5D5C5D5D5C5D5D5D4E4E4E4E5D5D5E4E4E4E4E4E4z0z0n");

// Roofs across the river, each with its own slouch.
function bookCity(l, dark) {
  const { roof, haze, wood, leaf, rose } = SHOP[dark ? "dark" : "light"], lamp = dark ? 0xffb45c : 0xfff0c0;
  const house = (left, apex, right, tip, dormer, stack) => {
    const [lx, ly] = left, [ax, ay] = apex, [rx, ry] = right, air = (x) => clamp(dark ? Math.max(0.42 - Math.abs(x - 118) / 90, 0.42 - Math.abs(x - 392) / 80) : 0.52 - (x - 110) / 420, 0.06, 0.5);
    if (stack) { const [sx, sy, long, lean] = stack; stroke(l, [[sx, sy + long, 1.8], [sx + lean, sy, 1.5]], mix(wood[2], haze, air(sx))); l.rect(sx + lean - 2, sy - 2, 5, 2, mix(wood[3], haze, air(sx))); l.rect(sx + lean - 1, sy - 4, 1, 2, mix(wood[1], haze, air(sx))); l.rect(sx + lean + 1, sy - 4, 1, 2, mix(wood[1], haze, air(sx))); }
    const outline = [...drawn([[lx - 1, ly], [lerp(lx, ax, 0.3) - 1.6, lerp(ly, ay, 0.34) - 0.6], [lerp(lx, ax, 0.72) - 1.2, lerp(ly, ay, 0.7) - 1], [ax + tip, ay - 3]], 4), ...drawn([[ax + tip, ay - 3], [ax + 1.4, ay + 0.6], [lerp(ax, rx, 0.34) + 1.8, lerp(ay, ry, 0.32)], [lerp(ax, rx, 0.72) + 1.2, lerp(ay, ry, 0.68)], [rx + 1, ry]], 4), ...drawn([[rx + 1, ry], [lerp(rx, lx, 0.35), (ly + ry) / 2 + 1.4], [lerp(rx, lx, 0.7), (ly + ry) / 2 - 0.4], [lx - 1, ly]], 3)];
    shape(l, outline, (x, y) => {
      const s = y + 1.4 * Math.sin(x * 0.42 + ax), row = Math.floor(s / 3.4), into = s - row * 3.4, k = Math.floor((x + (row & 1) * 2) / 4), side = (x - lx) / (rx - lx);
      return mix(roof[clamp(Math.round((side < 0.42 ? 2.5 : 1.1) + 1.2 * hash(k, row, 801) - (into < 0.9 ? 1.2 : 0)), 0, 3)], haze, air(x) * 0.8);
    });
    stroke(l, [[lx - 1, ly, 0.6], [lerp(lx, ax, 0.3) - 1.6, lerp(ly, ay, 0.34) - 0.6, 0.5], [lerp(lx, ax, 0.72) - 1.2, lerp(ly, ay, 0.7) - 1, 0.6], [ax + tip, ay - 3, 0.4]], mix(roof[4], haze, air(ax)));
    if (dormer) { const [dx, dy] = dormer; l.rect(dx - 2, dy, 5, 4, mix(wood[1], haze, air(dx))); l.rect(dx - 1, dy + 1, 3, 3, lamp); l.set(dx, dy + 1, wood[1]); stroke(l, [[dx - 3, dy + 0.6, 0.6], [dx + 0.6, dy - 2, 0.7], [dx + 4, dy + 1, 0.6]], mix(roof[0], haze, air(dx))); }
  };
  house([127, 111.6], [141, 84], [152.6, 112], 1.6, [142, 100], [149, 88, 9, 1.4]);
  house([152, 109], [162, 90], [177.6, 107.4], -1, null, [174, 91, 8, -1]);
  house([194, 124], [205, 111], [217, 123.4], -1.4, null, null);
  house([174, 125], [186.6, 97], [196, 124.4], 1.4, [186, 113], [180, 100, 8, -1.6]);
  house([213, 125.6], [227.6, 104], [240.6, 126], 2, [228, 115], [219, 107, 7, 1]);
  house([311.6, 130], [327.4, 98], [339, 129], -1.8, [328, 114], [317, 101, 10, -1]);
  house([338, 115], [351, 88], [363, 116], 1.6, null, [358.6, 92, 8, 1.6]);
  house([360, 120], [374.6, 92], [387, 119.4], -1.6, [375, 107], [364.6, 97, 8, -1.2]);
  house([386, 107], [402, 92], [408, 106], 0.6, null, [391, 92, 8, 1]);
  // Lived-in facades: shutters left at different angles, boxes of geraniums, an awning, Monday's washing.
  const near = (v, x, k = 0.34) => mix(v, haze, clamp(dark ? k + 0.1 : k + (256 - x) / 900, 0.1, 0.6)), paints = [0x3f7f74, 0x7a3a3c, 0x4a6a94, 0xb8823e];
  for (const [i, [x, y, open, kind]] of [[108, 97, 2, 1], [114, 97, 1, 0], [120, 97, 2, 2], [108, 108, 1, 2], [120, 108, 2, 1], [114, 118, 2, 1], [129, 114, 2, 2], [135, 114, 1, 1], [141, 114, 2, 0], [154, 109, 2, 1], [160, 109, 1, 2], [340, 118, 1, 1], [389, 109, 2, 1], [395, 109, 1, 2], [389, 120, 2, 2], [396, 120, 2, 0], [366, 118, 2, 1], [377, 118, 1, 2]].entries()) {
    const tone = near(paints[(i * 3 + kind) % 4], x), slip = hash(i, 1, 881) > 0.6 ? 1 : 0;
    l.rect(x - open, y + slip, open, 5, tone); l.rect(x + 4, y, 3 - open, 5 - slip, tone); l.set(x - open, y + slip, near(wood[1], x)); l.set(x + 4, y + 3, near(wood[1], x));
    if (kind === 1) { l.rect(x - 1, y + 6, 6, 1, near(wood[2], x)); for (let q = 0; q < 6; q++) l.rect(x - 1 + q, y + 5 - (hash(q, i, 882) > 0.6 ? 1 : 0), 1, 1 + (hash(q, i, 882) > 0.6 ? 1 : 0), near(hash(q, i, 883) > 0.55 ? rose[1] : leaf[2], x)); if (i % 2) l.rect(x + 1, y + 7, 1, 2, near(leaf[1], x)); }
    if (kind === 2) for (let q = -2; q < 7; q++) l.rect(x + q, y - 2 + Math.round(0.6 * Math.sin(q)), 1, 2, near((q + 8) % 4 < 2 ? 0xc94f44 : 0xf6e2c0, x));
  }
  const line = [[123, 106], [131, 110.6], [142, 111.4], [154, 107]];
  for (let q = 0; q <= 30; q++) { const [x, y] = glide(line, q / 30); l.set(x, y, near(wood[1], x)); if (q % 5 === 2) { const h = 3 + (q % 3); for (let j = 1; j <= h; j++) l.rect(x, y + j, 3 - (j === h && q % 2 ? 1 : 0), 1, near([0xf6ecd8, 0xc94f44, 0x5f8fb0, 0xe8b85c][(q / 5 | 0) % 4], x)); } }
}
// Rain over the new roofs, at the film's own slant and pace.
function rainfall(c, painted, t, dark) {
  for (let i = 0; i < 90; i++) {
    const y = Math.floor(150 * phase(t, 9 + (i % 4), hash(i, 0, 811))) - 8, x = Math.floor(100 + 312 * hash(i, 1, 811) - y * 0.16);
    for (let q = 0; q < 4 + (i % 3); q++) if (painted(x - Math.round(q * 0.2), y + q)) c.set(x - Math.round(q * 0.2), y + q, dark ? 0xb8c8f0 : 0xfff4d0, 0.5);
  }
}

function shopfit(l, dark) {
  const { gloom, wood, brick, leaf, rose, cloth, gilt } = SHOP[dark ? "dark" : "light"];
  const toward = (x) => clamp(x < 256 ? x / 92 : (512 - x) / 92);
  // Bricks laid by hand: courses wander, corners are knocked off, a few faces have spalled.
  const beds = [[-4, -3, -5], [6, 7.6, 5.4], [16, 15, 17], [28.4, 29.6, 27.6], [38, 37, 39.4], [50.6, 51.6, 49], [60, 59, 61.4], [73, 74.4, 72], [83, 82, 84], [96, 97.4, 95], [106, 105, 107], [119, 120, 118]].map(([a, b, d]) => bend([[90, a], [150, b], [206, d], [306, d + 0.6], [360, a - 0.8], [416, b]]));
  const arch = (x, y) => Math.hypot((x - 256) / 157.5, (y - 118) / 118.5);
  for (let y = 0; y < 120; y++) for (let x = 96; x < 416; x++) {
    if (y < 118 && arch(x, y) < 0.985) continue;
    if (y >= 106) continue;
    let row = 0; while (row < beds.length - 2 && y >= beds[row + 1](x)) row++;
    const top = beds[row](x), tall = beds[row + 1](x) - top, start = 90 - 23 * hash(row, 0, 821);
    let at = start, k = 0, wide = 0; for (;; k++) { wide = 17 + 17 * hash(k, row, 822); if (x < at + wide) break; at += wide; }
    const skew = (hash(k, row, 823) - 0.5) * 1.6, u = x - at - skew * (y - top) / tall, v = y - top - (hash(k, row, 824) - 0.4) * 1.3, w = wide - 1.6, h = tall - 1.6;
    const corner = (cx, cy, r) => Math.hypot(Math.max(0, r - Math.abs(u - cx)), Math.max(0, r - Math.abs(v - cy))) > r + 0.2;
    const chipped = [[0, 0, 1], [w, 0, 2], [0, h, 3], [w, h, 4]].some(([cx, cy, q]) => corner(cx, cy, 1.4 + 4.6 * Math.max(0, hash(k, row, 824 + q) - 0.62) * 2.6));
    if (u < 0.4 || v < 0.4 || u > w || v > h || chipped) { l.set(x, y, noise(x / 2, y / 2, 829) > 0.62 ? brick[1] : brick[0]); continue; }
    const face = hash(k, row, 830), spall = face > 0.86 && Math.hypot((u - w * 0.6) / w, (v - h * 0.5) / h) < 0.3 + 0.1 * Math.sin(u), grit = noise(x / 2.3, y / 1.4, 831);
    const lamp = clamp(1 - Math.min(Math.hypot(x - 123, y - 62) / 62, Math.hypot(x - 385, y - 78) / 62)) * 1.2, edge = v < 1.6 ? 0.9 : v > h - 1.6 ? -0.9 : 0;
    l.set(x, y, brick[clamp(Math.round(1.7 + 1.5 * face + lamp + edge + (grit > 0.74 ? -0.8 : grit < 0.2 ? 0.5 : 0) - (spall ? 1.3 : 0)), 0, 5)]);
  }

  // Bookcases: every board has settled under what it carries.
  const BOARDS = [[12, 14.4, 12.6], [57, 60, 58], [104, 106.8, 103.6], [151, 153.4, 151.4], [202, 202, 202]];
  const board = [0, 1].map((side) => BOARDS.map(([a, b, d]) => (side ? bend([[427, d], [470, b + 0.4], [512, a + 0.6]]) : bend([[0, a], [40, b], [87, d]]))));
  for (const side of [0, 1]) for (let y = 0; y < 202; y++) for (let x = side ? 427 : 0; x < (side ? 512 : 87); x++) {
    let row = 0; while (row < 4 && y >= board[side][row](x)) row++;
    const roofY = row ? board[side][row - 1](x) + 5 : -30, d = clamp((y - roofY) / 34);
    l.set(x, y, gloom[clamp(Math.floor(0.6 + 1.5 * d + 1.7 * toward(x) + (bayer(x, y) - 0.5) * 0.7), 0, 4)]);
  }
  // [x, width, height, cloth, lean, binding]: 0 plain, 1 gilt bands, 2 ribs and label, 3 star, 4 torn jacket.
  const tome = (side, row, [x, w, h, dye, lean, style]) => {
    const foot = board[side][row](x + w / 2), hue = mix(cloth[dye], gloom[1], 0.5 * (1 - toward(x)));
    for (let j = 0; j < h; j++) {
      const worn = j > h - 3 ? (h - j < 2 ? 1 : 0) : 0, off = lean * j / h;
      for (let i = worn; i < w - (j > h - 2 && dye % 2 ? 2 : worn); i++) {
        const u = i / Math.max(1, w - 1), light = u < 0.16 ? -0.1 : u < 0.42 ? 0.26 : u < 0.72 ? 0 : -0.42, scuff = hash(x + i, j >> 1, 841) > 0.93 ? 0.2 : 0;
        let v = light + scuff > 0 ? mix(hue, wood[6], light + scuff) : mix(hue, gloom[0], -(light + scuff));
        const band = (a) => j === a || (style === 2 && j === a + 1);
        if (style === 1 && (band(3) || band(5) || band(h - 5) || band(h - 7))) v = mix(gilt, hue, 0.25 + 0.4 * u);
        if (style === 2 && (band(4) || band(Math.round(h * 0.42)) || band(h - 7))) v = mix(hue, gloom[0], 0.55);
        if (style === 2 && j > h * 0.52 && j < h * 0.78 && i > 0 && i < w - 1) v = (j & 1) && i > 1 && i < w - 2 ? mix(gilt, gloom[0], 0.2) : mix(wood[1], gloom[0], 0.3);
        if (style === 3 && (band(2) || band(h - 4))) v = mix(gilt, hue, 0.35);
        if (style === 3 && w > 4 && Math.abs(i - (w >> 1)) + Math.abs(j - (h * 0.32 | 0)) < 2) v = gilt;
        if (style === 4 && j > h * 0.7 - 2 * Math.sin(i * 1.7)) v = mix(wood[6], gloom[1], 0.35 + 0.35 * u);
        l.set(x + i + off, foot - 1 - j, v);
      }
    }
    if (lean) l.rect(x + (lean > 0 ? w : -1), foot - 2, 1, 2, gloom[0]);
  };
  const pile = (side, row, x, list) => {
    let y = board[side][row](x + 8);
    for (const [dx, w, h, dye] of list) { y -= h; const hue = mix(cloth[dye], gloom[1], 0.4 * (1 - toward(x))); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) l.set(x + dx + i, y + j + (i > w - 4 && dye % 2 ? 1 : 0), i > 2 && i < w - 1 && j > 0 && j < h - 1 ? mix(wood[6], hue, 0.25 + 0.3 * (j % 2)) : j ? hue : mix(hue, wood[6], 0.2)); }
    return y;
  };
  const ROWS = [
    [0, 0, [[0, 6, 16, 2, 0, 1], [7, 5, 14, 0, 0, 0], [13, 8, 17, 7, 0, 2], [22, 6, 13, 3, 0, 1], [29, 7, 16, 8, 0, 3], [38, 8, 15, 4, 0, 1], [47, 6, 17, 6, 0, 0], [55, 8, 14, 2, 0, 2], [65, 6, 16, 1, 0, 1], [73, 9, 15, 5, 0, 3]]],
    [0, 1, [[0, 5, 27, 0, 0, 1], [6, 6, 34, 1, 0, 2], [12.4, 4, 23, 5, 0, 0], [17, 9, 37, 2, 0, 2], [27, 5, 28, 3, 0, 1], [33, 6, 30, 6, 5, 0], [45, 8, 34, 4, 0, 1], [54, 5, 26, 7, 0, 3], [60, 7, 36, 8, 0, 2], [72, 6, 29, 9, -4, 1], [79, 7, 33, 1, 0, 0]]],
    [0, 2, [[0, 7, 24, 9, 0, 3], [8, 5, 33, 2, 0, 1], [13.6, 7, 25, 3, 0, 2], [21, 6, 37, 5, 0, 0], [28, 4, 31, 9, 4, 1], [38, 8, 28, 6, 0, 4], [66, 6, 32, 4, 0, 1], [73, 8, 26, 6, 0, 2], [82, 4, 34, 2, 0, 0]]],
    [0, 3, [[0, 6, 31, 4, 0, 1], [7, 5, 36, 0, 0, 0], [12.6, 4, 27, 1, 0, 1], [17, 5, 33, 5, 0, 0], [23, 6, 38, 8, 0, 2], [30, 6, 29, 9, 0, 1], [60, 5, 34, 0, 0, 0], [66, 8, 27, 3, 0, 4], [75, 5, 24, 7, 3.4, 1], [82, 4, 30, 2, 0, 0]]],
    [0, 4, [[0, 7, 26, 3, 0, 1], [8, 6, 33, 0, 0, 0], [15, 8, 29, 1, 0, 2], [24, 7, 35, 4, 0, 1], [32, 6, 27, 3, 0, 0], [39, 5, 31, 8, 0, 1], [45, 6, 34, 0, 0, 1], [52, 8, 30, 7, 0, 2], [61, 6, 38, 2, 0, 1], [70, 5, 25, 5, 0, 0], [79, 6, 31, 9, 2, 1]]],
    [1, 0, [[428, 6, 15, 9, 0, 0], [435, 8, 17, 3, 0, 1], [444, 6, 13, 2, 0, 0], [451, 8, 16, 0, 0, 3], [460, 6, 14, 5, 0, 1], [467, 9, 17, 2, 0, 2], [477, 7, 13, 6, 0, 1], [485, 6, 16, 1, 0, 0], [492, 9, 17, 4, 0, 3], [502, 6, 14, 7, 0, 1]]],
    [1, 1, [[428, 7, 25, 4, 0, 1], [436, 5, 33, 1, 0, 0], [442, 8, 29, 7, 0, 2], [451, 6, 36, 3, 0, 1], [462, 5, 27, 9, -4, 0], [470, 8, 26, 2, 0, 1], [479, 6, 32, 5, 0, 2], [486, 9, 38, 0, 0, 3], [496, 6, 30, 8, 0, 1], [503, 8, 35, 7, 0, 0]]],
    [1, 2, [[428, 8, 32, 6, 0, 3], [437, 5, 26, 3, 0, 1], [443, 6, 36, 1, 0, 0], [450, 9, 28, 5, 0, 2], [460, 5, 34, 0, 0, 1], [470, 5, 31, 6, -4, 0], [477, 7, 27, 4, 0, 1], [485, 8, 37, 5, 0, 2], [494, 5, 25, 3, 0, 1], [505, 6, 33, 1, 0, 1]]],
    [1, 3, [[428, 6, 24, 2, 0, 1], [435, 8, 30, 3, 0, 2], [449, 9, 27, 6, 0, 1], [459, 5, 33, 9, 0, 0], [465, 9, 35, 7, 0, 2], [475, 6, 26, 3, 0, 1], [482, 7, 31, 8, 0, 1], [490, 7, 24, 4, 0, 4], [498, 6, 37, 5, 0, 0], [505, 7, 32, 0, 0, 1]]],
    [1, 4, [[428, 6, 27, 3, 0, 1], [435, 8, 34, 6, 0, 3], [458, 6, 31, 3, 0, 1], [477, 7, 28, 7, 0, 2], [485, 6, 35, 4, 0, 0], [492, 8, 30, 2, 0, 1], [501, 5, 26, 8, 0, 1]]],
  ];
  for (const [side, row, books] of ROWS) for (const book of books) tome(side, row, book);
  // A slim red volume the librarian knows by heart.
  tome(1, 3, [444, 4, 30, 2, 0, 1]);
  // Odds and ends between the books: a lying stack with a brass globe, a jar of brushes, a little clock.
  { const y = pile(0, 2, 47, [[0, 18, 4, 5], [1, 16, 3, 3], [-0.6, 17, 4, 9], [2, 13, 3, 0]]); l.disk(56, y - 5, 4, mix(cloth[3], wood[6], 0.2)); stroke(l, [[52, y - 8, 0.4], [51, y - 4, 0.5], [54, y - 0.6, 0.5], [58, y - 0.6, 0.5]], gilt); l.rect(55, y - 7, 3, 2, leaf[3]); l.rect(57, y - 4, 2, 2, leaf[2]); l.set(54, y - 7, wood[6]); }
  { const y = board[1][2](499) - 1; shape(l, [[498, y - 8], [505, y - 8], [504, y], [499, y]], cloth[3]); for (const [dx, h] of [[0, 9], [2, 13], [4, 10]]) { stroke(l, [[500 + dx * 0.7, y - 7, 0.4], [499 + dx * 1.5, y - 7 - h, 0.4]], wood[5]); l.rect(498 + Math.round(dx * 1.5), y - 9 - h, 2, 3, [wood[6], rose[2], wood[3]][dx >> 1]); } l.rect(499, y - 7, 1, 5, mix(cloth[3], wood[6], 0.4)); }
  // Boards last, so their chipped front edges overlap the feet of the books.
  for (const side of [0, 1]) for (const [i, edge] of board[side].entries()) for (let x = side ? 427 : 0; x < (side ? 512 : 87); x++) {
    const y = Math.round(edge(x)), chip = noise(x / 3.4, i, 851 + side) > 0.8 ? 1 : 0, deep = 5 + (noise(x / 11, i, 853) > 0.55 ? 1 : 0), far = toward(x) < 0.4 ? 1 : 0;
    for (let j = chip; j < deep; j++) l.set(x, y + j, wood[clamp((j === chip ? 5 : j < 3 ? 3 : j < deep - 1 ? 2 : 0) - far - (noise(x / 7, j * 1.7 + i * 9, 855) > 0.7 ? 1 : 0), 0, 6)]);
    if (hash(x >> 2, i, 857) > 0.95) l.rect(x, y + 1, 2, 1, wood[1]);
    l.set(x, y + deep, gloom[0]); l.set(x, y + deep + 1, gloom[1]);
  }
  // Fluted pilasters: the gouge wandered, the capitals are rubbed smooth on the side people pass.
  for (const [x0, turn] of [[86, 1], [413, -1]]) {
    const sway = bend([[0, 0], [30, 0.8], [62, -0.7], [90, 0.5], [130, -0.8], [165, 0.7], [204, 0]]);
    for (let y = 0; y < 204; y++) for (let i = -1; i < 14; i++) {
      const u = (turn > 0 ? i : 12 - i) + sway(y), flute = ((u + 0.4 * Math.sin(y / 19 + i)) % 4 + 4) % 4, nick = noise(i * 3, y / 6, 861) > 0.84;
      l.set(x0 + i, y, wood[clamp(Math.round((flute < 1 ? 1 : flute < 2 ? 4.4 : flute < 3 ? 3.2 : 2) - (u < 2 ? 1.5 : 0) + (u > 11 ? 0.6 : 0) - (nick ? 1.4 : 0)), 0, 6)]);
    }
    for (const [y, tall] of [[11, 6], [107, 6]]) for (let j = 0; j < tall; j++) for (let i = -3; i < 16; i++) { const rise = Math.round(0.8 * Math.sin(i * 0.5 + y)); if (Math.abs(i - 6) < 9.4 - (j === 0 || j === tall - 1 ? 1.4 : 0)) l.set(x0 + i, y + j + rise, wood[j === 0 ? 6 : j < 3 ? 4 : j < tall - 1 ? 3 : 1]); }
    for (const y of [20, 116]) for (let j = 0; j < 7; j++) for (let i = -2; i <= 2; i++) if (Math.abs(i) <= 2.4 - Math.abs(j - 2.4) * 0.6) l.set(x0 + 6 + i, y + j, wood[i < 0 ? 5 : i ? 2 : 6]);
  }

  // Arched frame: one long bent timber, knotted, notched and wider where it was scarfed together.
  const heft = bend([[-1.6, 0], [-1.3, 1.2], [-1.05, -0.4], [-0.8, 1.6], [-0.52, 0.2], [-0.25, 1.2], [0, 0], [0.3, 1.5], [0.55, 0.3], [0.78, 1.7], [1.05, 0], [1.3, 1.4], [1.6, 0]]);
  for (let y = 0; y < 206; y++) for (let x = 92; x < 420; x++) {
    const low = y > 118, dx = x - 256, dy = low ? 0 : y - 118, a = Math.atan2(dx / 157.5, -dy / 118.5 || 1e-6), e = Math.hypot(dx / 157.5, dy / 118.5);
    const reach = low ? 7.4 : lerp(7.4, 13.8, 1 - Math.abs(Math.sin(a)) ** 3), span = low ? Math.abs(dx) - 157.5 : (e - 1) * lerp(157.5, 118.5, 1 - Math.abs(Math.sin(a)));
    const h = heft(low ? Math.sign(dx) * (1.57 + (y % 23) / 700) : a), s = span + reach;            // 0 at the glass, reach at the wall
    if (s < -0.8 * Math.max(0, h) || span > 0.6 + Math.max(0, h)) continue;
    if (low && y > 197) continue;
    const q = clamp(s / reach), along = (low ? y : a * 140) + 0.0, grain = noise(along / 13, q * 7, 871), knot = Math.hypot(((along + 700) % 61 - 30) / 5, (q - 0.52) * 5) < 1;
    const groove = q < 0.14 ? 0 : q < 0.24 ? 4.6 : q < 0.44 ? 2.8 : q < 0.52 ? 5.2 : q < 0.6 ? 1 : q < 0.82 ? 3.4 : q < 0.92 ? 1.6 : 0;
    l.set(x, y, wood[clamp(Math.round(groove - (grain > 0.68 ? 1 : grain < 0.2 ? -0.7 : 0) - (knot ? 1.6 : 0)), 0, 6)]);
  }
  for (const a of [-1.18, -0.62, 0.42, 0.94]) for (let q = 1; q < 13; q += 1) { const r = 1 - q / 130; l.set(256 + 157.5 * r * Math.sin(a) + (q % 3 ? 0 : 1), 118 - 118.5 * r * Math.cos(a), wood[0]); if (q % 4 === 2) l.set(257 + 157.5 * r * Math.sin(a), 118 - 118.5 * r * Math.cos(a), gilt); }
  // Glazing bars: turned posts with unequal collars and a truss that has relaxed into a curve.
  const truss = [[139, 65, 2.2], [156, 56, 2.6], [176, 48.6, 2], [198, 42, 2.7], [222, 37.4, 2.1], [240, 34.6, 2.6], [256, 33.8, 2.1], [274, 34.8, 2.7], [292, 37, 2], [314, 41.8, 2.6], [336, 48, 2.1], [356, 56, 2.7], [374, 65, 2.2]];
  stroke(l, truss, wood[0], 0, 0.4); stroke(l, truss, wood[1], 0, -0.7, 0.55); for (const x of [150, 187, 230, 283, 325, 362]) { const [, y] = truss.reduce((a, b) => (Math.abs(b[0] - x) < Math.abs(a[0] - x) ? b : a)); l.disk(x, y + (x - truss.find((p) => p[1] === y)[0]) * (x < 256 ? -0.36 : 0.36), 1.2, wood[3]); }
  stroke(l, [[210, 18, 1.1], [209.4, 28, 0.9], [210.6, 39, 1.2]], wood[0]); stroke(l, [[302, 18, 1.1], [302.8, 28, 0.9], [301.6, 39, 1.2]], wood[0]);
  for (const [x, seed] of [[165.4, 1], [346.4, 2]]) {
    const girth = bend([[28, 4.3], [48, 4.1], [66, 4.9], [78, 4.2], [98, 4.4], [118, 5.2], [140, 4.3], [160, 4.1], [178, 4.6], [206, 4.4]].map(([y, r], i) => [y, r + (seed === 2 ? [0.4, 0.2, -0.4, 0.5, 0.3, -0.7, 0.6, 0.2, -0.2, 0.3][i] : 0)])), lean = bend([[28, 0], [70, 0.7], [120, -0.6], [160, 0.6], [206, 0]]);
    for (let y = seed === 1 ? 33 : 34; y < 206; y++) { const r = girth(y), cx = x + lean(y); for (let i = Math.round(cx - r); i <= cx + r; i++) { const u = (i - cx + r) / (2 * r); l.set(i, y, wood[clamp(Math.round((u < 0.14 ? 0 : u < 0.34 ? 2 : u < 0.62 ? 4 : u < 0.8 ? 5.4 : u < 0.9 ? 2 : 0) - (noise(i / 2, y / 9, 881 + seed) > 0.7 ? 1 : 0)), 0, 6)]); } }
    for (const [y, r, tall] of seed === 1 ? [[81, 7.6, 5], [118, 6.4, 3], [182, 8, 5]] : [[82, 8, 4], [112, 6.2, 3], [181, 7.4, 6]]) for (let j = 0; j < tall; j++) { const w = r - (j === 0 || j === tall - 1 ? 1.4 : 0) + 0.5 * Math.sin(y); l.rect(Math.round(x - w), y + j, Math.round(2 * w), 1, wood[j === 0 ? 5 : j < tall - 1 ? 3 : 0]); l.set(x - 2, y + j, wood[6]); }
  }
  // Lamp chains: hand-closed links, no two hanging the same way.
  for (const [x, foot] of [[123, 45], [385, 64]]) for (let y = -2, i = 0; y < foot; i++) { const long = 3 + (hash(i, x, 891) > 0.6 ? 1 : 0), dx = Math.round(0.8 * Math.sin(i * 1.9 + x)); if (i % 2) l.rect(x + dx, y, 1, long, wood[6]); else { l.rect(x + dx - 1, y, 3, long, wood[1]); l.rect(x + dx, y + 1, 1, long - 2, gilt); l.set(x + dx - 1, y, wood[5]); } y += long; }
  // The diamond keeps its place; its lead has been mended more than once.
  for (const [r, v] of [[1.9, 0], [0.7, 6]]) stroke(l, [[256, 17, r], [251, 25.4, r * 0.8], [246, 34.4, r], [250.6, 43, r * 0.8], [256, 52, r], [261.8, 43.6, r * 0.8], [266.6, 34, r], [261, 26, r * 0.8], [256, 17, r]], wood[v]);

  // Ivy, hung strand by strand. Each strand is [x, y] points; leaves alternate and shrink toward the tip.
  const vine = (path, seed, big = 1, thickly = 2.7) => {
    stroke(l, path.map(([x, y]) => [x, y, 0.5]), wood[1]);
    const n = Math.round(path.length * thickly);
    for (let i = 0; i <= n; i++) {
      const [x, y] = glide(path, i / n), s = i % 2 ? 1 : -1, size = big * (5.6 - 2.2 * i / n + 1.2 * hash(i, 1, seed)), drop = 0.35 + 0.5 * hash(i, 2, seed);
      // A leaf: pointed lobe hanging from its stalk, lit along the upper edge, one pale vein.
      for (let q = 0; q <= size; q++) {
        const u = q / size, w = size * 0.52 * Math.sin(Math.PI * Math.min(1, u * 0.86 + 0.14)) ** 0.8, cx = x + s * (1 + q * 0.92), cy = y + q * drop + (u > 0.7 ? 1 : 0);
        for (let j = -Math.round(w); j <= Math.round(w); j++) l.set(cx, cy + j, leaf[j === -Math.round(w) ? 4 : j < 0 ? 3 : j === 0 && u < 0.8 ? 2 : j < w - 0.6 ? (hash(i, 3, seed) > 0.5 ? 2 : 1) : 0]);
      }
    }
  };
  [[[58, -2], [50, 9], [44, 22], [35, 34], [32, 48], [36, 62], [33, 78], [38, 91], [35, 103]], [[64, -2], [62, 12], [56, 26], [59, 41], [53, 56]], [[70, -2], [77, 10], [80, 24], [78, 40], [84, 55], [89, 70], [86, 86], [92, 99], [90, 113], [95, 124]], [[56, 0], [42, 4], [31, 12], [25, 24], [27, 38]]].forEach((v, i) => vine(v, 900 + i));
  [[[450, -2], [447, 12], [440, 26], [438, 42], [431, 56], [434, 71], [428, 86], [432, 97]], [[456, -2], [458, 16], [451, 34], [455, 52], [447, 70], [450, 88], [444, 108]], [[464, -2], [473, 9], [476, 24], [471, 40], [477, 57], [473, 74], [480, 90], [477, 106], [483, 118]], [[458, 0], [471, 3], [483, 9], [492, 19], [494, 31]]].forEach((v, i) => vine(v, 920 + i));
  // A cutting has found its own way round the arch.
  vine([[98, 30], [106, 34], [111, 43], [104, 52], [101, 60]], 941, 0.7); vine([[414, 40], [406, 47], [408, 58], [402, 66]], 942, 0.7);

  // Two old roses in their pots, leggy and leaning to the light.
  const bush = (x, y, stems, seed) => {
    for (const [i, path] of stems.entries()) vine(path.map(([a, b]) => [x + a, y + b]), seed + i, 0.74, 2.2);
    for (const [i, path] of stems.entries()) { const [a, b] = path.at(-1), px = Math.round(x + a), py = Math.round(y + b); for (const [q, j, v] of [[0, 0, 3], [-1, 0, 2], [1, 0, 1], [0, -1, 2], [0, 1, 1], [-2, 0, 1], [2, 0, 0], [-1, -1, 2], [1, -1, 1], [-1, 1, 1], [1, 1, 0], [0, -2, 1], [0, 2, 0]]) l.set(px + q, py + j, rose[clamp(v + (i % 3 === 1 ? 1 : 0), 0, 3)]); }
  };
  bush(30, 200, [[[0, 0], [-4, -14], [-12, -26], [-18, -40]], [[-2, 0], [-7, -18], [-9, -36], [-14, -52]], [[0, 0], [0, -20], [3, -38], [1, -56]], [[2, 0], [7, -16], [13, -30], [15, -47]], [[3, 0], [11, -11], [19, -20], [24, -33]], [[0, 0], [-9, -8], [-19, -14], [-24, -26]], [[2, 0], [9, -22], [20, -36], [29, -44]]], 950);
  bush(494, 198, [[[0, 0], [-5, -16], [-12, -29], [-22, -40]], [[-1, 0], [-9, -11], [-20, -19], [-28, -31]], [[0, 0], [-3, -22], [-2, -40], [-7, -57]], [[1, 0], [5, -18], [6, -36], [11, -52]], [[2, 0], [9, -12], [13, -26], [16, -38]], [[-2, 0], [-12, -22], [-20, -44], [-27, -58]]], 960);
  carve(l, SHOP_LEFT, 45, 0, 112, 204); carve(l, SHOP_RIGHT, 360, 0, 152, 204);
  carve(l, (x, y) => (x <= 53 && y >= 198) || (x > 436 && y > 200) || (x > 340 && x < 413 && y > 183), 0, 180, 512, 30);

  // Three old folios under the candles: warped boards, wavy leaves.
  const folio = (left, right, top, bottom, dye, dents) => {
    for (let x = left; x < right; x++) {
      const u = (x - left) / (right - left), a = top + dents[0] * Math.sin(Math.PI * u) + dents[1] * Math.sin(5 * u), b = bottom + dents[2] * Math.sin(Math.PI * u), spine = x < left + 6;
      for (let y = Math.round(a); y <= b; y++) {
        const v = (y - a) / (b - a), wave = 0.05 * Math.sin(x * 0.23 + left), cover = v < 0.24 + wave || v > 0.84 + wave;
        l.set(x, y, spine ? mix(cloth[dye], x < left + 1 ? gloom[0] : wood[6], x === left + 3 ? 0.35 : x < left + 1 ? 0.7 : 0.08) : cover ? (y === Math.round(a) ? mix(cloth[dye], wood[6], 0.45) : cloth[dye]) : (x - left < 9 || Math.floor(y + 1.6 * Math.sin(x * 0.07 + left)) % 3 === 0) ? (dark ? 0xa87642 : 0xdca45c) : dark ? 0xcf9e5e : 0xf6d08a);
      }
      l.set(x, Math.round(b) + 1, gloom[0]);
    }
  };
  folio(43, 121, 229.6, 243, 4, [0.8, 0.4, 0.8]); folio(54, 121, 217, 228, 3, [-0.7, 0.5, 0.6]); folio(47, 126, 199.4, 215, 5, [0.9, -0.5, 0.7]);
  carve(l, (x, y) => ((x - 129) / 10.5) ** 2 + ((y - 222) / 10.6) ** 2 <= 1 || (y >= 233 && x > 141 - (y - 232) * 9) || (y <= 199 && x > 60 && x < 102) || (x < 53 && y < 226), 43, 196, 76, 50);

  // Table edge, planed once and used for a hundred years; drawers that no longer line up.
  const lip = bend([[0, 262], [22, 263.2], [52, 261.6], [84, 263], [118, 261.8], [150, 263.6], [184, 262], [216, 263.4], [250, 261.8], [288, 262.4], [430, 262.6], [448, 263.4], [470, 261.8], [492, 263.2], [512, 262]]);
  for (let x = 0; x < 512; x++) {
    const y0 = Math.round(lip(x)), dent = noise(x / 4.2, 0, 971) > 0.8 ? 1 : 0;
    for (let y = 260; y < 288; y++) {
      const j = y - y0 - dent, grain = noise(x / 12, y * 0.9, 972);
      l.set(x, y, j < 0 ? wood[grain > 0.6 ? 2 : grain > 0.24 ? 3 : 1] : j < 1 ? wood[5] : j < 4 ? wood[clamp(4 - (grain > 0.66 ? 1 : 0) - (hash(x >> 1, j, 973) > 0.94 ? 2 : 0), 0, 6)] : j < 5 ? wood[2] : j < 7 ? gloom[0] : gloom[1]);
    }
  }
  for (const [x, w, drop, skew, pull] of [[9, 83, 0, 1, 0], [96, 81, 1.4, -1.2, 1], [181, 81, -0.4, 0.8, 0], [434, 77, 0.6, -1, 1]]) {
    for (let y = 268; y < 288; y++) for (let i = 0; i < w; i++) {
      const top = 270 + drop + skew * i / w + 0.6 * Math.sin(i * 0.09 + x), j = y - top, side = Math.min(i, w - 1 - i) + 0.5 * Math.sin(y * 0.7);
      if (j < 0) continue;
      const grain = noise((x + i) / 14, y * 0.7, 981 + x);
      l.set(x + i, y, side < 1 ? gloom[0] : j < 1 ? wood[5] : j < 3 ? wood[3] : side < 3.4 ? wood[2] : j < 4.2 ? gloom[0] : wood[clamp(1 + (grain > 0.72 ? -1 : grain < 0.3 ? 0.6 : 0) + (j > 9 && j < 10 ? 0.6 : 0), 0, 6) | 0]);
    }
    const kx = x + Math.round(w / 2) + (pull ? -2 : 1), ky = 280 + Math.round(drop);
    if (pull) { l.rect(kx - 5, ky - 2, 11, 2, gilt); l.rect(kx - 5, ky - 2, 11, 1, wood[6]); stroke(l, [[kx - 4, ky, 0.6], [kx - 3.4, ky + 4, 0.7], [kx + 0.6, ky + 5.4, 0.8], [kx + 4, ky + 3.6, 0.7], [kx + 4.4, ky, 0.6]], gilt); }
    else { l.disk(kx, ky + 1, 5, gloom[0]); l.disk(kx, ky, 3.6, wood[4]); l.disk(kx - 1, ky - 1, 1.8, wood[6]); }
    l.rect(kx, ky - 7, 1, 3, gloom[0]);
  }
  // Someone shut a letter in the second drawer.
  shape(l, [[150, 268], [166, 266], [168, 272], [152, 273]], dark ? 0x9a8a8a : 0xf2dcb4); l.line(151, 269, 166, 267, dark ? 0x6a5a64 : 0xc9a27a); l.rect(162, 268, 3, 3, rose[1]);
  carve(l, RIBBON, 222, 256, 18, 32); carve(l, (x) => x >= 283 && x < 434, 283, 258, 151, 30);
}

function bookStill(l, dark) {
  const dusk = dark ? 0x2a1838 : 0, k = dark ? 0.32 : 0, tone = (v) => (dark ? mix(v, dusk, k) : v);
  // Book nook: a lane of lit shopfronts folded into the shelf between two spines.
  l.rect(37, 112, 23, 39, tone(0x3a1f2a)); l.rect(38, 113, 21, 37, tone(0xb9723c)); l.rect(39, 114, 19, 36, 0x171631);
  for (let y = 115; y < 150; y++) for (let x = 40; x < 57; x++) {
    const dx = x - 48.5, side = dx < 0 ? -1 : 1, depth = Math.abs(dx) / 8.5, roof = 121 - depth * 6, street = 133 + depth * 15;
    let v = mix(0x27305c, 0xf0a860, clamp(1 - Math.abs(y - 128) / 11) * 0.7);
    if (depth > 0.24) {
      if (y > roof && y < street) {
        const row = Math.floor((y - roof) / (2 + depth * 3)), col = Math.floor(9 / (depth + 0.35));
        v = side < 0 ? (depth > 0.62 ? 0x7d4a4f : 0x5f3b52) : depth > 0.62 ? 0x9a6246 : 0x6d4550;
        if (row > 0 && row < 5 && (row + col) % 2 && depth < 0.93) v = hash(row, col * side, 401) > 0.25 ? 0xffc864 : 0x3a2a48;
        if (y > street - 2) v = 0x3a2a40;
      } else if (y <= roof && y > roof - 3 + depth) v = 0x3d2c4c;
    }
    if (y >= street || (depth <= 0.24 && y > 134)) v = (x + y) % 3 ? mix(0x8a5a4c, 0xf0a860, clamp(1 - (y - 133) / 14) * 0.6) : 0x5d3f48;
    l.set(x, y, v);
  }
  l.rect(43, 128, 2, 2, 0xc93b40); l.rect(53, 130, 3, 1, 0x3f8f80); l.rect(40, 136, 3, 1, 0xc93b40);
  l.set(39, 114, tone(0xb9723c)); l.set(57, 114, tone(0xb9723c));
  for (let x = 38; x < 59; x++) l.set(x, 113, tone(x % 4 ? 0xd98f4e : 0x8a5230));

  // Library ladder on a brass rail.
  l.line(428, 114, 470, 114, tone(0xc08a3e)); l.line(428, 115, 470, 115, tone(0x6b4028));
  for (const s of [0, 7]) { l.line(434 + s, 114, 431 + s, 150, tone(0xc9854a)); l.line(435 + s, 114, 432 + s, 150, tone(0x7a4630)); }
  for (let j = 0; j < 7; j++) l.line(434 - j * 0.4, 119 + j * 5, 441 - j * 0.4, 119 + j * 5, tone(0xe0a35e));

  // On the desk: inkwell, postcards, spectacles, a few postcards.
  const shade2 = dark ? 0x23122a : 0x3a1a26;
  l.rect(151, 258, 17, 2, shade2); l.rect(154, 249, 11, 9, tone(0x2d4a78)); l.rect(155, 249, 2, 8, tone(0x7fa8d4)); l.rect(163, 250, 2, 8, tone(0x1a2b50)); l.rect(156, 246, 7, 3, tone(0x3e6296)); l.rect(155, 245, 9, 1, tone(0xe0b15c)); l.rect(157, 246, 5, 1, 0x120d1e);
  for (const [x, y, a, b] of [[62, 251, 0xe8cfa2, 0x6fa5a8], [66, 249, 0xf6e2b8, 0xd9774e]]) {
    if (y > 250) l.rect(x, y + 9, 27, 1, shade2);
    for (let j = 0; j < 9; j++) l.rect(x - (j >> 2), y + j, 22, 1, tone(j === 0 || j === 8 ? mix(a, 0xffffff, 0.3) : a));
    l.rect(x + 1, y + 2, 9, 4, tone(b)); l.rect(x + 1, y + 5, 9, 1, tone(0x4c6b52)); l.set(x + 7, y + 3, 0xffe7a8);
    l.rect(x + 16, y + 1, 4, 4, tone(0xb8393f)); for (let j = 0; j < 2; j++) l.rect(x + 12, y + 4 + j * 2, 8 - j * 2, 1, tone(0xa8805c));
  }
  for (const x of [262, 272]) { for (let a = 0; a < TAU; a += 0.2) l.set(x + 4 * Math.cos(a), 258 + 2.6 * Math.sin(a), tone(0xd9a04c)); l.set(x - 1, 257, tone(0xfff0c8)); }
  l.line(266, 257, 268, 257, tone(0xd9a04c)); l.line(276, 257, 283, 254, tone(0x9a6a38));

  // Snow globe: turned base, brass band, a cottage under glass.
  l.rect(17, 256, 27, 2, shade2); l.rect(21, 251, 19, 6, tone(0x6b3428)); l.rect(22, 251, 17, 1, tone(0xe0a35e)); l.rect(20, 255, 21, 2, tone(0x8a4a34)); l.rect(23, 253, 5, 1, tone(0xc9854a));
  for (let j = -11; j <= 11; j++) for (let i = -11; i <= 11; i++) {
    const d = Math.hypot(i, j); if (d > 11.3 || j > 9) continue;
    l.set(30 + i, 241 + j, d > 10.2 ? (dark ? 0x7d8fc0 : 0xcfe4ea) : j > 4 + 1.5 * Math.cos(i / 4) ? (i > 3 ? 0xb8cbe8 : 0xf3f6ff) : mix(dark ? 0x1c2a58 : 0x5c8fb8, dark ? 0x3b5490 : 0xa9d2dc, clamp((j + 10) / 14)));
  }
  l.rect(26, 241, 7, 5, 0xa8453c); for (let j = 0; j < 4; j++) l.rect(25 + j, 240 - j, 9 - 2 * j, 1, 0xf3f6ff); l.rect(28, 242, 2, 2, 0xffd36a); l.rect(31, 243, 1, 3, 0x4a2430);
  for (let j = 0; j < 7; j++) l.rect(36 - (j >> 1), 238 + j, 1 + (j >> 1) * 2, 1, j % 3 === 2 ? 0xe4ecfa : 0x2f6d5c);

  // Music box: walnut drum with a brass band, mirror stage on top.
  l.rect(472, 260, 32, 2, shade2);
  for (let j = 0; j < 9; j++) {
    const w = j > 6 ? 13 : 11;
    for (let i = -w; i <= w; i++) l.set(487 + i, 251 + j, tone(j === 3 ? (i % 4 ? 0xe0a94f : 0xffe0a0) : mix([0xc98350, 0xb06a42, 0x9d5838, 0, 0x8f4e35, 0x844530, 0x7a3d2c, 0xd08c55, 0x7a3d2c][j], i > 5 ? 0x3a1a26 : i < -8 ? 0xffd09a : 0xb06a42, i > 5 ? 0.45 : 0.2)));
    l.set(487 - w - 1, 251 + j, shade2); l.set(487 + w + 1, 251 + j, shade2);
  }
  const plate = (rx, ry, paint) => { for (let j = -4; j <= 4; j++) for (let i = -13; i <= 13; i++) if ((i / rx) ** 2 + (j / ry) ** 2 < 1) l.set(487 + i, 250 + j, tone(paint(i, j))); };
  plate(12.4, 3.6, (i, j) => (j < 0 ? 0xf6dfa8 : 0xd9a04c));
  plate(9.6, 2.4, (i, j) => (i - j * 2 < -2 ? 0xe9f7f4 : i > 4 ? 0x86b4bc : 0xb5d9da));
}

// Smooth closed-form path through control points, k in 0..1.
function glide(points, k) {
  const n = points.length - 1, i = Math.min(n - 1, Math.floor(k * n)), u = k * n - i, p = (j) => points[clamp(j, 0, n)];
  return points[0].map((_, d) => {
    const [a, b, e, f] = [p(i - 1)[d], p(i)[d], p(i + 1)[d], p(i + 2)[d]];
    return 0.5 * (2 * b + (e - a) * u + (2 * a - 5 * b + 4 * e - f) * u * u + (3 * b - a - 3 * e + f) * u * u * u);
  });
}

const BOOK_CAT = poly([[312, 196], [314, 194], [316, 186], [320, 189], [324, 195], [327, 198], [342, 196], [345, 189], [351, 186], [355, 189], [357, 190], [364, 189], [376, 188], [388, 189], [396, 191], [402, 193], [408, 196]]);
function bookWindow(c, dark, t) {
  const pane = (x) => x < 105 || x > 407 || (x >= 161 && x <= 170) || (x >= 342 && x <= 351);
  // Walkers under umbrellas share the bridge with the tram.
  behind(c, 80, 143, 352, 23, (v, x, y) => pane(x) || Math.abs(((x - 138 + 560) % 56 + 28) % 56 - 28) < 1.6 || y === 158 || (y > 158 && (x - 115) % 6 === 0) || y === 165, () => {
    [[1, 0.02, 0xd8504a, 0x3c4668], [-1, 0.2, 0x3f9a94, 0x6a3a4c], [1, 0.42, 0xe9b04c, 0x37506a], [-1, 0.63, 0x8a62a8, 0x3a3a52], [1, 0.8, 0xe8dcc4, 0x7a4a3c], [-1, 0.88, 0xc9566e, 0x2f4a5c]].forEach(([dir, at, hood, coat], i) => {
      const k = phase(t, 1, at), x = Math.round(dir > 0 ? 92 + 326 * k : 418 - 326 * k), step = Math.floor(t * 96 + i) & 3, y = 150 + (step & 1 ? 0 : 1);
      const h = dark ? mix(hood, 0x26305e, 0.35) : hood, b = dark ? mix(coat, 0x141a3a, 0.4) : coat;
      c.rect(x - 2, y - 4, 5, 1, h); c.rect(x - 4, y - 3, 9, 1, h); c.rect(x - 5, y - 2, 11, 1, mix(h, 0, 0.18)); c.set(x, y - 5, h); c.rect(x - 3, y - 3, 2, 1, mix(h, 0xffffff, 0.4));
      c.line(x + dir, y - 1, x + dir, y + 5, 0x2a2036);
      c.rect(x - 1, y - 1, 3, 3, dark ? 0xc09078 : 0xe8b08c); c.rect(x - 1, y - 1, 3, 1, 0x4a2c30);
      c.rect(x - 2, y + 2, 4, 7, b); c.rect(x - 2, y + 2, 1, 7, mix(b, 0xffffff, 0.2));
      c.rect(x - 2 + (step === 1 ? -1 : 0), y + 9, 1, 5, 0x2a2036); c.rect(x + 1 + (step === 3 ? 1 : 0), y + 9, 1, 5, 0x2a2036);
    });
  });
  // The evening boat slips out along the near bank and turns for home behind the sash.
  behind(c, 30, 180, 430, 26, (v, x, y) => pane(x) || y > 203 || (x >= 312 && y >= BOOK_CAT(x)) || x < 105 || (x > 126 && x < 173 && y > 202), () => {
    const [go, face, way] = trip(phase(t, 1, 0.145), 0, 0.45, 0.55, 1), x = Math.round(86 + 80 * go), y = 192 + Math.round(0.6 * sine(t, 8));
    const hull = dark ? 0x3a2648 : 0x7a3340, trim = dark ? 0xc9a76a : 0xf6dfa8;
    turned(c, x - 19, y - 7, 38, 17, face, (l) => {
      l.rect(2, 11, 34, 1, trim); for (let j = 0; j < 5; j++) l.rect(3 + j, 12 + j, 33 - j * 1.6, 1, j > 2 ? mix(hull, 0, 0.3) : hull);
      l.rect(7, 6, 22, 5, dark ? 0x4a3658 : 0xd9b48a); l.rect(6, 4, 24, 2, dark ? 0x2f6470 : 0x3f8a88);
      for (let i = 0; i < 5; i++) { l.rect(8 + i * 4, 7, 3, 3, dark ? 0xffc864 : 0xfff0c0); if (i % 2) l.rect(9 + i * 4, 8, 1, 2, 0x4a2c3c); }
      l.line(32, 1, 32, 10, 0x3a2430); l.rect(31, 0, 3, 2, 0xffd98a); l.line(4, 5, 4, 10, 0x3a2430); l.rect(0, 5, 4, 2, 0xc93b40);
    });
    for (let i = 0; i < 9; i++) c.rect(x - 1 - Math.sign(face) * (19 + i * 4), y + 8 + (i % 2), 3, 1, dark ? 0x9fb4e8 : 0xf0f6ea, way * (0.7 - i * 0.07));
    if (dark) for (let i = 0; i < 5; i++) c.rect(x + face * (i * 4 - 10 + (i % 2)), y + 10, 2, 1, 0xffc864, 0.7);
  });
  // Pigeons by day, bats by night, looping the clock tower.
  for (let i = 0; i < 6; i++) {
    const a = TAU * phase(t, 2, i * 0.055), x = 296 + (30 + i * 2) * Math.cos(a), y = 58 + i % 3 * 3 + 7 * Math.sin(a) + 2 * sine(t, 5, i * 0.3);
    if (Math.sin(a) < 0 && x > 276 && x < 316) continue;
    bird(c, Math.round(x) - 2, Math.round(y), Math.floor(t * 288) + i, dark ? 0x141634 : 0x6b4a58);
  }
}

function bookshop(c, dark, t) {
  rainfall(c, still(c, "book-city" + dark, (l) => bookCity(l, dark)), t, dark);
  const dusk = 0x2a1838, tone = (v, k = 0.25) => (dark ? mix(v, dusk, k) : v), ink = (o, k = 0.22) => (dark ? tint(o, dusk, k) : o);
  bookWindow(c, dark, t);
  still(c, "books" + dark, (l) => { shopfit(l, dark); bookStill(l, dark); });
  // Candlelight breathes on the shelves behind it.
  for (const [i, [x, y]] of [[72, 176], [91, 161], [450, 178], [469, 192]].entries()) glow(c, x, y, 17, 17, 0xffb04a, (dark ? 0.5 : 0.34) + 0.04 * Math.round(sine(t, 11 + i * 3, i * 0.3)), 6);

  // A stroller comes up the lane inside the book nook, turns in at the bakery, and starts again.
  {
    const k = phase(t, 2), z = smooth(0, 0.86, k), s = 0.35 + 0.75 * z, x = 48.5 + 1.2 * Math.sin(k * 30) + 9 * smooth(0.86, 1, k), y = 135 + 11 * z, h = Math.round(9 * s);
    if (x < 55) { c.rect(x - s * 1.5, y - h * 0.7, Math.max(1, 3 * s), h * 0.7, 0x2a2440); c.rect(x - s * 2.5, y - h, Math.max(2, 5.5 * s), Math.max(1, 2 * s), 0xd8504a); }
    for (let i = 0; i < 6; i++) c.set(41 + i * 3, 119 + Math.round(1.6 * Math.sin(Math.PI * i / 5)), [0xffe08a, 0xff8f6a, 0x9fe0c8][(i + Math.floor(t * 24)) % 3]);
    glow(c, 48, 128, 9, 7, 0xffc070, 0.3 + 0.04 * Math.round(sine(t, 4)));
  }

  // The librarian fetches the slim red volume, reads a chapter, and files it again.
  {
    const up = track(t, [[0.03, 0], [0.17, 1], [0.24, 1], [0.36, 0], [0.64, 0], [0.78, 1], [0.85, 1], [0.97, 0]]), has = t > 0.21 && t < 0.815;
    if (has) { c.rect(444, 120, 4, 31, dark ? 0x140c1e : 0x25131f); c.rect(444, 120, 1, 31, 0x1a0e1a); }
    const m = ink(MOUSE_INK, 0.16);
    if (t > 0.38 && t < 0.62) {
      const sit = smooth(0.38, 0.41, t) * (1 - smooth(0.59, 0.62, t)), x = Math.round(432 + 20 * sit);
      if (sit > 0.95) {
        c.sprite(x, 141, MOUSE.read, m);
        const flip = phase(t, 6);
        if (flip < 0.2) c.rect(x + 6 - Math.floor(flip * 30), 146 - (flip > 0.05 && flip < 0.15 ? 1 : 0), 1, 3, 0xfff6de);
      } else { c.sprite(x, 143, MOUSE.walk[Math.floor(t * 144) & 1], m, t > 0.5); c.rect(x + 4, 141, 5, 2, m.c); }
    } else {
      const moving = [[0.03, 0.17], [0.24, 0.36], [0.64, 0.78], [0.85, 0.97]].some(([a, b]) => t > a && t < b), y = Math.round(140 - 23 * up), x = Math.round(431 + 3 * up);
      c.sprite(x, y, MOUSE.climb[moving ? Math.floor(t * 120) & 1 : 0], m);
      if (has) { c.rect(x + 7, y + 1, 3, 9, m.c); c.rect(x + 7, y + 2, 3, 1, 0xe0b15c); }
      else if ((t > 0.19 && t <= 0.21) || (t >= 0.815 && t < 0.835)) c.rect(x + 7, y + 4, 3, 1, m.b);
      if (phase(t, 5) > 0.5) c.line(x + 4, y + 9, x + 8, y + 12, m.p); else c.line(x + 4, y + 9, x + 2, y + 13, m.p);
    }
  }

  // A paper boat tacks around the tea.
  {
    const a = TAU * t, x = Math.round(149 + 11 * Math.cos(a)), y = Math.round(208 + 1.6 * Math.sin(a)), s = Math.sin(a) < 0 ? 1 : -1;
    c.rect(x - 3, y + 1, 7, 1, 0x5a2f28); c.sprite(x - 4, y - 5, ["....w....", "...wws...", "...wws...", "w.wwwss.s", ".wwwwsss.", "..wwwss.."], { w: tone(0xfffaf0, 0.12), s: tone(0xc9d3dc, 0.12) }, s < 0);
    c.rect(x + s * -6, y + 1, 2, 1, 0xe0a870, 0.8); c.rect(x + s * -9, y + 1, 1, 1, 0xe0a870, 0.5);
  }

  // The quill writes the left page by itself; when the page is full the words lift off as cranes.
  {
    const page = c.get(188, 226), W0 = 0.05, W1 = 0.7, lines = 7, k = clamp((t - W0) / (W1 - W0)) * lines, row = Math.min(lines - 1, Math.floor(k)), across = clamp((k - row) / 0.84), back = row < lines - 1 ? smooth(0.85, 1, k - row) : 0;
    const fade = smooth(0.8, 0.95, t);
    for (let y = 219; y < 242; y++) for (let x = 190; x < 222; x++) {
      if (luma(c.get(x, y)) > luma(page) - 0.12) continue;
      const line = Math.floor((y - 219) / 3.2), done = t >= W1 || line < row || (line === row && x < 191 + 30 * across);
      if (!done || t < W0 || hash(x, y, 402) < fade) c.set(x, y, page);
      else if (line === row && x > 188 + 30 * across && t < W1) c.set(x, y, 0x2d4a78);
    }
    const home = [160, 247], dip = t > 0.36 && t < 0.41;
    // At the end of a line the quill lifts and swings back to the margin.
    let tip = [191 + 30 * across * (1 - back) + 0.8 * Math.sin(across * 90), 221 + (row + back) * 3.2 + 0.8 * Math.cos(across * 70) - 4 * Math.sin(Math.PI * back)];
    const leave = 1 - smooth(W0 - 0.035, W0, t) + smooth(W1, W1 + 0.04, t), away = clamp(leave + (dip ? Math.sin(Math.PI * (t - 0.36) / 0.05) : 0));
    const lift = Math.sin(Math.PI * away) * 14;
    tip = [Math.round(lerp(tip[0], home[0], away)), Math.round(lerp(tip[1], home[1], away) - lift)];
    const rest = smooth(0.7, 1, away), sway = away > 0.98 ? Math.round(sine(t, 6)) : 0;
    for (let q = 0; q < 24; q++) {
      const px = tip[0] + q * lerp(0.62, 0.32, rest) + 0.006 * q * q + (q > 14 ? sway : 0), py = tip[1] - q * lerp(0.78, 0.94, rest), w = q < 6 ? 0 : 3.4 * Math.sin(Math.PI * (q - 5) / 20);
      if (away > 0.98 && q < 3) continue;
      for (let i = -w; i <= w; i++) if (!((q * 3 + Math.round(i)) % 7 === 0 && Math.abs(i) > 1.4)) c.set(px + i, py, tone(i < 0 ? 0xfff6e2 : 0xb9d3d2, 0.15));
      c.set(px, py, q < 3 ? 0x2a2036 : tone(0xd9a873, 0.15));
    }
    if (fade > 0 && fade < 1) for (let i = 0; i < 14; i++) { const q = clamp(fade * 1.7 - hash(i, 3, 403) * 0.7); if (q > 0 && q < 1) c.set(192 + 29 * hash(i, 1, 403) + 5 * Math.sin(q * 5 + i), 238 - 18 * hash(i, 2, 403) - 26 * q, i % 2 ? 0x3d5f96 : 0xffe08a, 1 - q); }
    const path = [[206, 224], [184, 176], [206, 112], [262, 74], [318, 104], [312, 150], [272, 176], [260, 222]];
    for (let i = 0; i < 4; i++) {
      const q = event(t, 0.84 + i * 0.035, 0.74);
      if (q < 0) continue;
      const [x, y] = glide(path, q), [nx] = glide(path, Math.min(1, q + 0.01)), near = Math.min(q, 1 - q);
      if (near < 0.03) { c.rect(x - 2, y - 1, 4, 3, 0xfff6e2); continue; }
      const beat = Math.floor(t * 96 + i * 1.3) & 3, wash = [0xfffaf0, 0xffe3c2, 0xf6d3cf, 0xd6ece6][i];
      rimmed(c, Math.round(x + i * 3) - 7, Math.round(y + 4 * sine(t, 6, i * 0.23)) - 5, CRANE[beat === 3 ? 1 : beat], ink({ w: wash, s: mix(wash, 0x7a5a78, 0.38), n: mix(wash, 0x7a5a78, 0.16), m: mix(wash, 0x7a5a78, 0.6), t: mix(wash, 0x7a5a78, 0.28) }, 0.1), nx > x, 0x3a2440, 0.5);
    }
  }

  // Sugar. Taken on tiptoe, and returned on second thoughts.
  {
    const lump = (x, y) => { c.rect(x, y, 5, 4, tone(0xf0ece4, 0.12)); c.rect(x, y, 5, 1, 0xffffff); c.rect(x + 4, y + 1, 1, 3, tone(0xb9b2bc, 0.12)); };
    const gone = t > 0.29 && t < 0.72;
    lump(119, 240); lump(125, 241); if (!gone) lump(122, 237);
    const x = track(t, [[0.03, -18], [0.13, 40], [0.16, 40], [0.27, 106], [0.31, 106], [0.49, -20], [0.53, -20], [0.7, 106], [0.75, 106], [0.97, -20]]);
    if (x > -17) {
      const back = (t > 0.31 && t < 0.51) || t > 0.75, still2 = (t > 0.13 && t < 0.16) || (t > 0.27 && t < 0.31) || (t > 0.7 && t < 0.75), y = 252;
      c.rect(x + 1, y + 8, 11, 1, 0x3a1a26, 0.5);
      c.sprite(x, y + (still2 ? 0 : Math.floor(t * 192) & 1) - 1, MOUSE.walk[still2 ? 0 : Math.floor(t * 192) & 1], { ...ink(MOUSE_INK, 0.14), v: tone(0xb8553f) }, back);
      const tail = still2 ? 0 : Math.round(sine(t, 40));
      c.line(back ? x + 13 : x, y + 5, back ? x + 18 : x - 5, y + 4 + tail, tone(0xe8a39a, 0.2));
      if (gone) lump(back ? x - 3 : x + 11, y + 2);
    }
  }

  // Weather in the snow globe, and a dancer who never tires.
  for (let i = 0; i < 16; i++) {
    const a = TAU * phase(t, 2 + (i % 3), hash(i, 0, 404)), r = 3 + 6.6 * hash(i, 1, 404), x = Math.round(30 + r * Math.cos(a)), y = Math.round(240 + r * 0.8 * Math.sin(a) + 1.5 * Math.sin(a * 2 + i));
    if (Math.hypot(x - 30, y - 241) < 9.6 && y < 246) c.set(x, y, 0xffffff);
  }
  c.line(23, 235, 25, 233, 0xffffff, 0.85); c.set(22, 237, 0xffffff, 0.7);
  {
    const turn = Math.floor(t * 72) % 8, frame = [0, 1, 2, 3, 0, 1, 2, 3][turn];
    c.sprite(482, 232 - (turn % 4 === 0 ? 1 : 0), DANCER[frame], ink({ h: 0x5a2f28, s: 0xf9cfae, p: 0xf7a8b4, q: 0xffdde0 }, 0.08), turn > 3);
    const key = Math.floor(t * 48) & 3; c.rect(499, 254, 3, 1, 0xe0b15c); c.rect(502, key % 2 ? 254 : 252, 2, key % 2 ? 1 : 5, 0xf6cf7a);
    for (let i = 0; i < 4; i++) { const k = phase(t, 4, i / 4); c.sprite(494 + 8 * Math.sin(k * 6 + i), 230 - 26 * k, i % 2 ? [".nnn", ".n.n", "nn.n"] : [".n", ".n", "nn"], { n: [0xffd98a, 0xf09aa8, 0x9fe0c8, 0xffd98a][i] }, false, Math.sin(Math.PI * k) * 0.9); }
  }

  // Moths keep the lamps company after dark; by day a butterfly inspects the roses.
  if (dark) for (let i = 0; i < 5; i++) {
    const [lx, ly] = i < 3 ? [123, 86] : [385, 94], a = TAU * phase(t, 3 + i, i * 0.21), x = Math.round(lx + (9 + i * 2) * Math.cos(a)), y = Math.round(ly + 5 * Math.sin(a * 2) + 2 * Math.sin(a));
    c.rect(x - 1, y - (Math.floor(t * 192 + i) & 1), 3, 1, 0xffe9b8); c.set(x, y, 0xa8764c);
  } else {
    const [x, y] = glide([[30, 158], [52, 150], [58, 136], [40, 128], [22, 142], [12, 150], [24, 162], [30, 158]], t).map(Math.round), open = Math.floor(t * 288) & 3;
    c.set(x, y, 0x3a2036); c.set(x, y + 1, 0x3a2036);
    for (const s of [-1, 1]) if (open) { c.rect(x + (s < 0 ? -open : 1), y - 1, open, 2, 0x6fb7d8); c.rect(x + (s < 0 ? -Math.min(2, open) : 1), y + 1, Math.min(2, open), 1, 0xf6cf7a); }
  }
}

// ================================================================== port aster

const PORT = {
  light: {
    ink: 0x16233f, navy: 0x29405f, steel: 0x4a6780, teal: 0x7ba1a9, pale: 0xb9cfcc, cream: 0xfbe6c4, accent: 0xd95b35, hot: 0xf79a5e, lamp: 0xc8fff6, warm: 0xffefb8,
    water: ramp("f3c39c dcbfa6 b3bdb8 8fb0b4 6f98a8 577f97 41657f 304d69 233a56"), sun: ramp("ffd9a0 fff3cf"), foam: 0xf4f7ea,
    wall: ramp("1f3354 29405f 35526f 4a6780 6b8b9b 93b3b6 c9d6cd"), hull: ramp("5b7c8d 7ba1a9 a5bdbd cfd2c4 f3e2c4 fff4dc"),
  },
  dark: {
    ink: 0x050918, navy: 0x0e1d3b, steel: 0x20406a, teal: 0x3f7391, pale: 0x7cb9c9, cream: 0xf0b0a0, accent: 0xe8694a, hot: 0xffa277, lamp: 0x5ff0f0, warm: 0xffe0a0,
    water: ramp("e08f8c b87592 84659a 5c5f97 43588c 314a7c 233a68 182a51 101d3c"), sun: ramp("ff9f8c ffe3b0"), foam: 0xbfe6f0,
    wall: ramp("070d22 0c1734 12234a 1b3560 2b5078 4c7f9b 8f9fb8"), hull: ramp("20335f 34507f 5c6f9f 9a83a5 d9a0a4 ffd3b8"),
  },
};

function portWater(c, dark, t) {
  const p = PORT[dark ? "dark" : "light"], W = 512, HZ = 216;
  for (let y = HZ; y < 288; y++) {
    const d = (y - HZ) / 72, len = 3 + d * 15;
    let last = -1, n = 0, flick = 0, sway = 0;
    for (let x = 0; x < W; x++) {
      const cell = Math.floor((x + hash(y, 0, 501) * 60) / len);
      if (cell !== last) {
        last = cell; n = hash(cell, y, 502);
        // Every dash breathes on its own slow clock, so only a few change in any one frame.
        flick = sine(t, 2 + Math.floor(4 * hash(cell, y, 503)), hash(cell, y, 504)) > 0.35 ? 1 : 0;
        sway = (hash(cell, y, 505) - 0.5) * (3 + 14 * d) + flick * 3;
      }
      let v = p.water[clamp(Math.floor(Math.pow(d, 0.72) * 8.6 + (n - 0.5) * 1.2 + (bayer(x, y) - 0.5) * 0.5), 0, 8)];
      const up = HZ - (y - HZ) / 0.44 - 1 + (n - 0.5) * 5;
      if (up > 1 && n > 0.2) v = mix(v, c.get(clamp(x + sway, 0, W - 1), up), (dark ? 0.44 : 0.36) * (1 - 0.35 * d));
      const pillar = Math.abs(x - 105 + (n - 0.5) * 10) / (8 + 26 * d);
      if (pillar < 1 && n + 0.35 * flick > 0.44 + pillar * 0.6) v = mix(v, p.sun[flick], 0.85 - 0.3 * d);
      else if (flick && n > 0.86) v = mix(v, dark ? 0x9fd8e8 : 0xf8f4e0, 0.4);
      else if (n < 0.07) v = mix(v, p.navy, 0.35);
      // Shade below the piers.
      const roofed = Math.max(y > 224 ? smooth(286, 312, x) : 0, y > 236 ? 1 - smooth(62, 88, x) : 0, y > 270 ? 1 - smooth(118, 146, x) : 0);
      if (roofed) v = mix(v, p.ink, 0.42 * Math.round(roofed * 4 + (n - 0.5)) / 4);
      seaWide[x] = v;
    }
    for (let x = 0; x < W; x++) c.set(x, y, seaWide[x]);
  }
}
const seaWide = new Uint32Array(512);

// Towers grown rather than ruled: the shaft swells and tapers, floors ride around it as arcs, and
// windows narrow toward the edges the way they do on a real cylinder.
const TOWERS = [
  { cx: bend([[158, 466.4], [180, 465.4], [205, 466.4], [232, 465.8]]), half: bend([[156, 13.4], [164, 14.6], [176, 13.8], [190, 14.8], [206, 13.6], [220, 14.8], [234, 15.4]]), top: 158, foot: 234, sun: -1, seed: 521 },
  { cx: bend([[119, 496.4], [150, 495.2], [190, 496], [232, 495.4]]), half: bend([[116, 16], [124, 17.6], [140, 16.8], [150, 18.4], [168, 17], [184, 18], [204, 17.2], [234, 18.8]]), top: 119, foot: 234, sun: -1, seed: 522 },
  { cx: bend([[131, 15.4], [160, 16.4], [200, 15.6], [232, 16]]), half: bend([[128, 17.6], [136, 19.4], [152, 18.2], [164, 19.6], [182, 18], [200, 19], [216, 18.2], [234, 19.6]]), top: 131, foot: 234, sun: 1, seed: 523 },
].map((b) => {
  const floors = [b.top];
  for (let i = 0; floors.at(-1) < b.foot; i++) floors.push(floors.at(-1) + 6 + Math.floor(3.3 * hash(i, 1, b.seed)));
  return { ...b, floors, lift: (y) => clamp((216 - y) / 216) * 6.4, step: (i) => 0.24 + 0.12 * hash(i, 2, b.seed), shift: (i) => hash(i, 3, b.seed) * 0.3 };
});
const paneAt = (b, i, k) => { const a = (k + 0.5) * b.step(i) - b.shift(i), u = Math.sin(a), y = b.floors[i]; return [b.cx(y) + b.half(y) * u, y - b.lift(y) * (1 - u * u) + 3]; };
// A freight box that has been dropped, stacked, repainted and dropped again.
function dockCrate(l, x, y, w, tone, p, seed, h = 11) {
  const dent = 0.2 + 0.6 * hash(seed, 1, 1101), slump = (hash(seed, 2, 1101) - 0.5) * 1.8;
  let rib = 0, at = 0;
  for (let i = 0; i < w; i++) {
    if (i - at >= 2 + Math.floor(2.4 * hash(rib, seed, 1102))) { at = i; rib++; }
    const top = Math.round(0.9 * Math.sin(Math.PI * i / w + seed) + slump * (i / w - 0.5)), push = Math.max(0, 1 - Math.abs(i / w - dent) / 0.16);
    for (let j = top; j < h; j++) {
      const edge = i === 0 || i === w - 1 || j === h - 1, rust = hash((x + i) >> 1, y + j, 1103) > (j > h - 4 ? 0.82 : 0.95);
      l.set(x + i, y + j, rust && !edge ? mix(tone, 0x7a4030, 0.55) : edge ? mix(tone, p.ink, 0.55) : j === top ? mix(tone, p.cream, 0.6) : push > 0 && j > 3 && j < 8 ? mix(tone, p.ink, 0.3 * push + (i === at ? 0.2 : 0)) : i === at ? mix(tone, p.ink, 0.38) : i === at + 1 ? mix(tone, p.cream, 0.18) : tone);
    }
  }
  const tag = hash(seed, 3, 1101) > 0.5 ? w - 6 : 3; l.rect(x + tag, y + 2 + (seed % 2), 3, 3, mix(tone, p.cream, 0.6)); l.set(x + tag + 1, y + 3 + (seed % 2), mix(tone, p.ink, 0.3));
  l.rect(x + (tag > 5 ? 2 : w - 3), y + 3, 1, 6, mix(tone, p.ink, 0.6));
}

// The city across the bay, repainted over its cut-out blocks: domes, stacks, stairs and washing lines.
function portFar(l, dark) {
  const p = PORT[dark ? "dark" : "light"], r = dark ? ramp("0e1a38 152748 1d365a 2a4c70 46708a") : ramp("33495f 41597a 50708a 7c9aa6 b9cfcc"), sky = dark ? 0x8a5a86 : 0xe9b98e;
  const block = (cx, top, foot, w, seed, crown) => {
    const half = bend([[top, w * 0.86], [lerp(top, foot, 0.3), w], [lerp(top, foot, 0.62), w * 0.9], [foot, w * 1.08]]), sway = bend([[top, 1.4 * hash(seed, 0, 1111) - 0.7], [lerp(top, foot, 0.5), 0], [foot, 0.4]]);
    for (let y = top; y < foot; y++) for (let x = Math.round(cx + sway(y) - half(y)); x <= cx + sway(y) + half(y); x++) {
      const u = clamp((x - cx - sway(y)) / half(y), -1, 1), s = y - 1.8 * (1 - u * u), row = Math.floor((s - top + 2) / 5.4), into = (s - top + 2) - row * 5.4, room = hash(Math.floor((u + 1) * 4.4), row, seed);
      l.set(x, y, into < 1 ? r[0] : into > 2 && into < 4.2 && room > 0.55 && Math.abs(u) < 0.84 ? (room > 0.86 ? p.warm : room > 0.78 ? p.lamp : r[0]) : mix(r[clamp(Math.round(3.6 - 3 * Math.pow((u + 1) / 2, 0.6)), 0, 4)], sky, 0.1));
    }
    const c0 = cx + sway(top);
    if (crown === 0) { shape(l, drawn([[c0 - w, top + 1], [c0 - w * 0.7, top - 4], [c0, top - 6.4], [c0 + w * 0.75, top - 3.6], [c0 + w, top + 1]], 3), (x) => r[x < c0 - 1 ? 3 : 1]); stroke(l, [[c0, top - 7, 0.4], [c0 + 0.8, top - 14, 0.4]], r[1]); }
    if (crown === 1) { for (const [dx, h, q] of [[-w * 0.5, 9, 1.4], [w * 0.1, 13, 1.7], [w * 0.6, 7, 1.2]]) { stroke(l, [[c0 + dx, top, q], [c0 + dx + 0.6, top - h, q * 0.8]], r[1]); stroke(l, [[c0 + dx - 0.8, top, 0.4], [c0 + dx - 0.2, top - h + 1, 0.4]], r[3]); l.rect(c0 + dx - 1, top - h, 3, 1, p.accent); } }
    if (crown === 2) { shape(l, [[c0 - w - 1, top + 2], [c0 - w * 0.4, top - 7], [c0 + w * 0.2, top - 9], [c0 + w + 1, top + 1.6]], (x, y) => r[(y + (x >> 1)) % 4 === 0 ? 0 : x < c0 ? 2 : 1]); stroke(l, [[c0 - w - 1, top + 1.6, 0.5], [c0 - w * 0.4, top - 7, 0.5], [c0 + w * 0.2, top - 9, 0.5]], r[4]); }
    if (crown === 3) { shape(l, [[c0 - w * 0.6, top], [c0 - w * 0.5, top - 7], [c0 + w * 0.7, top - 6], [c0 + w * 0.6, top]], r[1]); stroke(l, [[c0 - w * 0.7, top - 7, 0.6], [c0, top - 9, 0.7], [c0 + w * 0.8, top - 6.4, 0.6]], r[3]); for (const q of [-0.4, 0.4]) l.line(c0 + w * q, top - 1, c0 + w * q, top, r[0]); }
  };
  if (dark) { block(230, 193, 217, 10, 1, 3); block(250.4, 196, 217, 9, 2, 0); block(301, 193, 217, 11, 3, 2); block(312.6, 190, 217, 9, 4, 1); block(341, 188, 217, 12, 5, 0); block(276, 206, 217, 7, 6, 2); block(323, 205, 217, 7, 7, 3); }
  else { block(214.4, 197, 217, 6, 1, 2); block(223, 188, 217, 7, 2, 0); block(243, 193, 217, 7, 3, 3); block(254, 186, 217, 10, 4, 1); block(268.6, 191, 217, 7, 5, 0); block(303.6, 187, 217, 10, 6, 3); block(319, 206, 217, 8, 7, 0); block(346, 187, 217, 10.6, 8, 2); block(337, 200, 217, 6, 9, 1); block(362, 191, 217, 8, 10, 0); }
  // Low quay sheds and trees where the waterline used to be a ruled strip.
  for (let x = 209; x < 372; x++) { const h = 2 + 4 * noise(x / 7, 0, 1113) * noise(x / 2.2, 1, 1113) * 1.8; for (let j = 0; j < h; j++) l.set(x, 216 - j, r[j > h - 1.4 ? 2 : (x >> 2) % 3 ? 1 : 0]); if (hash(x, 2, 1113) > 0.94) l.set(x, 215, p.warm); }
  for (const [x0, y0, x1, y1] of dark ? [[240, 197, 243, 199], [320, 196, 330, 194]] : [[230, 196, 237, 197], [275, 196, 294, 194], [313, 193, 336, 196]]) for (let q = 0; q <= 12; q++) { const x = lerp(x0, x1, q / 12), y = lerp(y0, y1, q / 12) + 3.4 * Math.sin(Math.PI * q / 12); l.set(x, y, r[1]); if (q % 4 === 2) l.rect(x, y + 1, 1, 2, [p.accent, p.cream, p.teal][q % 3]); }
}

function portStill(l, dark) {
  const p = PORT[dark ? "dark" : "light"], lit = (a, b, k) => mix(a, b, k), leaf = dark ? ramp("143f44 1d5552 2f7a68") : ramp("2f5f4c 3f7a58 6fa866");
  const tower = (b) => {
    for (let y = b.top - 8; y < b.foot; y++) for (let x = Math.round(b.cx(y) - b.half(y)); x <= b.cx(y) + b.half(y); x++) {
      const u = clamp((x - b.cx(y)) / b.half(y), -1, 1), yy = y + b.lift(y) * (1 - u * u);
      if (yy < b.top) continue;
      let i = 0; while (i < b.floors.length - 2 && yy >= b.floors[i + 1]) i++;
      const j = yy - b.floors[i], tall = b.floors[i + 1] - b.floors[i], s = b.sun < 0 ? (u + 1) / 2 : (1 - u) / 2, a = (Math.asin(u) + b.shift(i)) / b.step(i), k = Math.floor(a), f = a - k, room = hash(k, i, b.seed), plain = hash(i, 5, b.seed) > 0.86;
      let v = shade(p.wall, 0.94 - 1.35 * Math.pow(s, 0.62) + (s > 0.93 ? 0.4 : 0) + (hash(k >> 1, i, b.seed + 1) - 0.5) * 0.22, x, y, 0.5);
      if (j < 1) v = lit(v, p.ink, 0.6); else if (j < 2) v = lit(v, p.pale, s < 0.35 ? 0.45 : 0.16);
      else if (plain) v = f < 0.16 ? lit(v, p.ink, 0.4) : j > tall - 2 && room > 0.4 ? lit(v, p.accent, 0.35) : v;
      else if (j > 2.4 && j < tall - 0.8 - (room > 0.5 ? 0.8 : 0) && f > 0.2 && f < 0.84) v = room > 0.72 ? (j < 3.5 + 2 * hash(k, i, b.seed + 2) - 0.6 ? lit(p.warm, p.accent, 0.4) : p.warm) : room > 0.62 ? lit(p.lamp, p.teal, j > 4 ? 0.4 : 0.1) : room > 0.26 ? lit(v, p.ink, 0.5) : lit(v, p.pale, 0.24);
      l.set(x, y, v);
    }
    // Lip of the roof, then what people bolted on later: pipes, coolers, planted balconies, a patched panel or two.
    const arc = (y, reach, r, color, dy = 0) => stroke(l, [-1, -0.5, 0, 0.5, 1].map((u) => [b.cx(y) + b.half(y) * u * reach, y - b.lift(y) * (1 - u * u) + dy, r]), color);
    arc(b.top, 1.05, 1.1, p.navy, 0.6); arc(b.top, 1.06, 0.5, p.cream, -0.8);
    for (const [n, u] of [[2, 0.5], [4, -0.3], [6, 0.24], [8, 0.6], [10, -0.55]]) { if (n >= b.floors.length - 1) continue; const y = b.floors[n], x = b.cx(y) + b.half(y) * u * -b.sun, py = y - b.lift(y) * (1 - u * u) + 3; l.rect(x, py, 4, 3, p.steel); l.rect(x, py, 4, 1, p.pale); l.rect(x + 1, py + 1, 2, 1, p.ink); l.rect(x + 3, py + 3, 1, 3 + (n % 3), p.accent); }
    const drop = b.sun * -0.72, pipe = b.floors.slice(1).filter((_, i) => i % 2).map((y, i) => [b.cx(y) + b.half(y) * (drop + 0.05 * Math.sin(i * 2)), y, 0.6]); stroke(l, pipe, p.steel); stroke(l, pipe, p.pale, -1, 0, 0.6);
    for (const n of b.seed === 522 ? [3, 7, 11] : b.seed === 521 ? [3, 6] : [4, 9]) {
      if (n >= b.floors.length - 1) continue;
      const y = b.floors[n], side = b.sun < 0 ? -1 : 1, x0 = b.cx(y) + side * b.half(y) * 1.16, x1 = b.cx(y) + side * b.half(y) * 0.18, path = [[x0, y + 0.6, 1], [lerp(x0, x1, 0.4), y - 0.8, 1.2], [x1, y - b.lift(y) * 0.9, 1]];
      stroke(l, path, p.ink, 0, 1.4); stroke(l, path, p.pale);
      for (let q = 0; q < 9; q++) { const [gx, gy] = glide(path, q / 8), h = 2 + 3 * hash(q, n, b.seed); for (let j = 0; j < h; j++) l.set(gx + (hash(q, j, b.seed) > 0.6 ? 1 : 0), gy - 1.6 - j, leaf[j > h - 1.6 ? 2 : 1]); if (q % 3 === 1) for (let j = 0; j < 3 + 3 * hash(q, 1, n); j++) l.set(gx, gy + 1.6 + j, leaf[j % 2]); }
    }
  };
  const mast = (x, y, h, lean = 0.8) => { stroke(l, [[x, y, 0.6], [x + lean * 0.3, y - h * 0.5, 0.5], [x, y - h, 0.4]], p.steel); l.set(x, y - h, p.hot); l.rect(x - 1, y - (h >> 1), 3, 1, p.steel); };
  const garden = (x, y, w) => {
    for (let j = 0; j < 9; j++) for (let i = 0; i < w; i++) {
      const u = (i - (w - 1) / 2) / (w / 2), v = j / (9 - 1.2 * Math.max(0, u));
      if (u * u + v * v > 1) continue;
      const rim = u * u + v * v > 0.8 || Math.abs(u - 0.42 * Math.sqrt(1 - v * v)) < 0.07 || Math.abs(u + 0.36 * Math.sqrt(1 - v * v)) < 0.07;
      l.set(x + i, y - j, rim ? p.pale : noise(i / 2, j / 2, 511) * 9 > j + 1 ? leaf[hash(i, j, 512) > 0.5 ? 2 : 1] : dark ? 0x2a5a70 : 0xbfe0d8);
    }
  };
  // A rooftop hut with a bowed roof and a wall that was never finished the same way twice.
  const hut = (x, y, w, h) => {
    planks(l, [[x, y], [x + w, y + 0.6], [x + w + 0.6, y + h], [x - 0.4, y + h]], y, y + h, [[x - 1, x - 1, 0], [x + w * 0.2, x + w * 0.22, 0], [x + w * 0.46, x + w * 0.44, 0.3], [x + w * 0.7, x + w * 0.72, 0]], [3, 2, 3.4, 2.4], [p.ink, p.navy, lit(p.navy, p.steel, 0.5), p.steel, p.teal], x);
    stroke(l, [[x - 1.6, y + 0.4, 0.8], [x + w * 0.35, y - 1, 1], [x + w * 0.7, y - 0.4, 0.8], [x + w + 1.8, y + 1, 0.8]], p.teal); stroke(l, [[x - 1.6, y - 0.4, 0.4], [x + w * 0.35, y - 1.8, 0.5], [x + w + 1.4, y + 0.2, 0.4]], p.cream); l.rect(x + 3, y + 3, 3, 2, p.warm);
  };
  // Right-hand towers.
  hut(456, 150, 20, 8); mast(459, 149, 7, -1); mast(474, 150, 5, 1); tower(TOWERS[0]);
  hut(482, 110, 25, 8); garden(484, 109, 21); mast(483, 108, 8, 1); tower(TOWERS[1]);
  // Sign with lamps of unequal size, hung from one good bolt.
  shape(l, [[502.6, 136], [508, 135], [509, 170], [503.8, 171.4]], p.ink); for (let j = 0; j < 5; j++) { l.rect(504 + (j === 2 ? 1 : 0), 138 + j * 6 + (j % 2), 3, 4 - (j === 3 ? 1 : 0), [p.accent, p.lamp, p.hot, p.lamp, p.accent][j]); l.set(504, 138 + j * 6 + (j % 2), p.cream); }
  // Left tower, lit from the right by the sun.
  hut(2, 125, 23, 7); garden(4, 124, 19); mast(29, 130, 8, -1); tower(TOWERS[2]);
  // Lattice towers: tapered legs, decks at whatever height the last crew needed, braces of mixed stock.
  const truss = (x, w, y0, decks, y1) => {
    const flare = (y) => 1.6 * ((y - y0) / (y1 - y0)) ** 2, left = (y) => x - flare(y) + 0.5 * Math.sin(y / 11), right = (y) => x + w - 4 + flare(y) + 0.5 * Math.sin(y / 9 + 2);
    decks.forEach((y, i) => {
      const next = decks[i + 1] ?? y1, bow = (hash(i, x, 1121) - 0.5) * 3;
      stroke(l, [[left(y) + 3, y + 3, 0.5], [x + w / 2 + bow, (y + next) / 2, 0.5], [right(next), next - 1, 0.5]], i % 3 === 1 ? p.accent : p.steel);
      if (hash(i, x, 1122) > 0.2) stroke(l, [[right(y), y + 3, 0.5], [x + w / 2 - bow, (y + next) / 2 + 1, 0.5], [left(next) + 3, next - 1, 0.5]], p.navy);
    });
    for (let y = y0; y < y1; y++) for (const [s, at] of [[0, left(y)], [1, right(y)]]) { const splice = hash(y >> 3, s + x, 1123) > 0.82; l.set(at, y, splice ? p.hot : p.cream); l.rect(at + 1, y, splice ? 4 : 3, 1, splice ? p.steel : p.ink); }
    decks.forEach((y, i) => {
      const a = left(y) - 1 - (i % 3 === 0 ? 2 : 0), b = right(y) + 5 + (i % 3 === 1 ? 2 : 0), sag = 0.7 + 0.8 * hash(i, x, 1124), path = [[a, y, 0.8], [lerp(a, b, 0.35), y + sag, 1], [lerp(a, b, 0.7), y + sag * 0.5, 0.8], [b, y - 0.4, 0.9]];
      stroke(l, path, p.ink, 0, 2.2); stroke(l, path, (px) => (hash(px >> 1, y, 1125) > 0.88 ? lit(p.accent, p.ink, 0.4) : p.accent), 0, 1); stroke(l, path, p.hot, 0, -0.4, 0.4);
      for (let q = 0; q <= 5; q++) { const px = lerp(a + 0.5, b - 0.5, q / 5); if (hash(q, i, 1126) > 0.12) l.line(px, y - 1, px + (hash(q, i, 1127) > 0.7 ? 1 : 0), y - 4, p.steel); }
      stroke(l, [[a, y - 4, 0.4], [lerp(a, b, 0.5), y - 3 - (i % 2) * 0.8, 0.4], [b, y - 4.4, 0.4]], p.teal);
    });
  };
  truss(41, 21, 170, [172, 185, 203, 217], 230);
  // Harbour control: a glazed cab like a ship's bridge, bleached on the sunny side.
  shape(l, [[36.4, 162], [65.6, 161.4], [63.6, 171], [39, 171]], p.navy); shape(l, [[37.6, 163], [64.6, 162.6], [63.8, 167], [38.8, 167.4]], (x, y) => ((x - 37) % 5 === 0 || (x > 55 && (x - 36) % 5 === 1) ? p.ink : y < 164 ? lit(p.lamp, 0xffffff, 0.5) : x > 52 ? lit(p.lamp, p.warm, 0.35) : p.lamp));
  shape(l, drawn([[33.6, 162.4], [38, 159.4], [48, 158], [58, 158.6], [68, 161.6], [58, 162], [44, 161.6], [33.6, 162.4]], 3), p.teal); stroke(l, [[35, 160.6, 0.5], [42, 158, 0.6], [52, 157.4, 0.5], [60, 158.4, 0.6], [67, 160.8, 0.4]], p.cream); stroke(l, [[37, 171, 0.8], [50, 172, 1], [66, 170.6, 0.8]], p.ink);

  // Gantry: mast, crane head, service decks.
  truss(412, 22, 98, [99, 114, 134, 150, 168, 187, 203], 218);
  shape(l, [[407, 87], [437, 86], [435.4, 96], [409.6, 97]], p.navy); shape(l, drawn([[403.6, 87.6], [409, 85], [421, 83.6], [432, 84.6], [441, 87], [430, 87.4], [416, 87], [403.6, 87.6]], 3), p.teal); stroke(l, [[405, 85.8, 0.4], [414, 83.6, 0.6], [424, 82.8, 0.5], [434, 84, 0.6], [440, 85.8, 0.4]], p.cream); stroke(l, [[409, 97, 0.7], [421, 98, 1], [436, 96.6, 0.7]], p.ink);
  for (const [x, y, w, h, v] of [[410, 89, 3, 4, 1], [414, 89, 4, 3, 0], [419, 88, 3, 4, 0], [423, 89, 3, 3, 1], [427, 88, 4, 4, 0], [432, 88, 2, 3, 0]]) { l.rect(x, y, w, h, v ? p.lamp : p.warm); l.rect(x, y + h - 1, w, 1, v ? p.teal : p.hot); }
  mast(415, 84, 13, 1.4); stroke(l, [[430, 84, 0.6], [430.6, 80, 0.5], [430, 77.6, 0.5]], p.steel); stroke(l, [[426, 79.4, 0.5], [430, 78.4, 0.7], [435, 75.4, 0.5]], p.teal); stroke(l, [[415, 76, 0.4], [410, 81, 0.4], [406, 85, 0.4]], p.steel); stroke(l, [[415, 76, 0.4], [426, 81.6, 0.4], [437, 85, 0.4]], p.steel);
  for (const [i, [y, x0]] of [[107, 397], [143, 400], [180, 403]].entries()) {
    const arm = [[x0, y + 2.6 + i * 0.4, 2.2], [lerp(x0, 413, 0.5), y + 3.4, 2.6], [414, y + 2.4, 2.9]];
    stroke(l, [[x0 + 1, y + 6, 0.5], [lerp(x0, 413, 0.6), y + 11, 0.6], [413, y + 13.4, 0.5]], p.navy); stroke(l, arm, p.ink, 0, 1); stroke(l, arm, p.steel); stroke(l, arm, p.cream, 0, -2.2, 0.2);
    for (let q = 0; q < 4; q++) { const x = Math.round(x0 + 3 + q * (3 + (i === 2 ? 0 : 0.6))); if (x < 411) l.rect(x, y + 2 + (q % 2), 2, 2, q === 1 + i ? p.warm : p.navy); }
    shape(l, [[x0 - 1.6, y - 1.4], [x0 + 1.8, y - 0.6], [x0 + 1.4, y + 7.6], [x0 - 1, y + 7]], p.accent); l.line(x0 - 1, y, x0 - 1, y + 6, p.hot);
  }

  // The rocket: core stage, two boosters, frost, panels, a ringed planet for a badge.
  const body = (cx, half, y0, y1, nose) => {
    for (let y = y0; y < y1; y++) {
      const k = clamp((y - y0) / nose), w = y - y0 < nose ? half * Math.sqrt(1 - (1 - k) ** 2) : half;
      for (let i = -Math.round(w); i <= Math.round(w); i++) {
        const u = clamp((i + w) / (2 * w || 1)), v = 1.02 - 1.15 * Math.pow(u, 1.25) + (u > 0.9 ? 0.28 : 0) - (u < 0.07 ? 0.14 : 0);
        l.set(cx + i, y, shade(p.hull, v, cx + i, y, 0.55));
      }
    }
  };
  const ring = (cx, half, y, h, a, b) => { for (let i = -half; i <= half; i++) for (let j = 0; j < h; j++) l.set(cx + i, y + j + Math.round(-(1 - (i / half) ** 2) * half * 0.13 + 0.6 + 0.35 * Math.sin(i * 0.9 + y)), lit(i < half * 0.15 ? a : b, p.ink, j === h - 1 ? 0.3 : 0)); };
  body(385, 14, 96, 212, 30);
  const belt = (cx, half, i) => -(1 - (i / half) ** 2) * half * 0.13;
  // Panels swapped over many flights: each patch has its own tone and its own end point.
  for (const [i0, i1, y0, y1, tone, k] of [[-12, -5, 128, 136, p.cream, 0.4], [3, 9, 147, 157, p.teal, 0.35], [-7, 1, 147, 158, 0xffffff, 0.3], [-13, -6, 176, 189, p.pale, 0.4], [5, 12, 168, 182, p.steel, 0.25], [-2, 6, 191, 197, p.hot, 0.25]]) for (let i = i0; i <= i1; i++) for (let y = y0; y < y1 - (i === i1 ? 1 : 0); y++) { const yy = Math.round(y + belt(385, 14, i)); l.set(385 + i, yy, lit(l.get(385 + i, yy), tone, k)); }
  for (const [y, a, b2] of [[127, -14, 14], [147, -14, 5], [148, 5, 14], [159, -14, 14], [176, -13, -4], [190, -14, 9], [183, 4, 14]]) for (let i = a; i <= b2; i++) { const yy = Math.round(y + belt(385, 14, i)); l.set(385 + i, yy, lit(l.get(385 + i, yy), p.ink, 0.38)); if (i % 4 === 0) l.set(385 + i, yy + 1, lit(l.get(385 + i, yy + 1), 0xffffff, 0.3)); }
  for (const [i, y0, y1] of [[-9, 128, 146], [-5, 147, 175], [2, 128, 158], [7, 149, 190], [-8, 178, 210], [11, 160, 200], [0, 191, 211]]) for (let y = y0; y < y1; y++) if ((y + i) % 5) l.set(385 + i + (y > (y0 + y1) / 2 ? 0 : 1), y, lit(l.get(385 + i, y), p.steel, 0.24));
  for (const [i, y, long] of [[-6, 202, 9], [8, 204, 8], [3, 205, 6], [-11, 206, 5]]) for (let j = 0; j < long; j++) l.set(385 + i + (j > 4 ? 1 : 0), y + j - 6, lit(l.get(385 + i, y + j - 6), p.ink, 0.3 - j * 0.02));
  ring(385, 14, 137, 4, p.accent, lit(p.accent, p.navy, 0.35)); ring(385, 14, 142, 1, p.hot, p.accent); ring(385, 14, 201, 3, p.navy, p.ink);
  for (let i = -14; i <= 14; i++) if (((i + 14 + (i > 3 ? 1 : 0)) >> 2) % 2) l.rect(385 + i, 196 + Math.round(-(1 - (i / 14) ** 2) * 1.8), 1, 4 - (i > 8 ? 1 : 0), p.navy);
  for (let y = 159; y < 188; y++) for (let i = -13; i <= 13; i++) { const f = noise(i / 3, y / 5, 531) + (174 - y) * 0.012; if (f > 0.6) l.set(385 + i, y, lit(l.get(385 + i, y), 0xffffff, 0.3 + 0.5 * (f - 0.6))); }
  l.rect(381, 113, 9, 5, p.ink); l.rect(382, 114, 7, 3, p.lamp); l.rect(382, 114, 3, 1, 0xffffff); l.set(385, 115, p.navy);
  l.disk(384, 131, 3, p.accent); l.line(379, 133, 389, 129, p.navy); l.set(383, 130, p.hot);
  for (const cx of [367, 403]) {
    body(cx, 5, 154, 214, 14); ring(cx, 5, 170, 2, p.accent, lit(p.accent, p.navy, 0.35)); ring(cx, 5, 205, 2, p.navy, p.ink);
    l.rect(cx < 385 ? 371 : 398, 176, 2, 3, p.navy); l.rect(cx < 385 ? 371 : 398, 199, 2, 3, p.navy); l.rect(cx - 3, 214, 7, 3, p.steel); l.rect(cx - 4, 216, 9, 2, p.ink);
  }
  l.rect(377, 212, 17, 3, p.steel); l.rect(375, 215, 21, 3, p.ink); l.rect(377, 212, 5, 3, p.teal); l.rect(358, 216, 54, 2, p.navy);

  // Piers: legs driven at whatever angle the seabed allowed, decks patched plate by plate.
  const pier = (x0, x1, y, foot, seed) => {
    const legs = []; for (let x = x0 + 3, i = 0; x < x1; i++) { legs.push([x, i]); x += 14 + Math.floor(9 * hash(i, 0, seed)); }
    legs.forEach(([x, i]) => {
      const next = legs[i + 1], lean = 3 * hash(i, 1, seed) - 1.5, r = 1.6 + 1.3 * hash(i, 2, seed);
      if (next && hash(i, 3, seed) > 0.2) stroke(l, [[x + 3, y + 9, 0.5], [(x + next[0]) / 2 + 2, Math.min(foot - 3, y + 13 + 4 * hash(i, 4, seed)), 0.6], [next[0] + 1, Math.min(foot - 1, y + 20), 0.5]], p.navy);
      if (next && hash(i, 5, seed) > 0.45) stroke(l, [[next[0], y + 9, 0.4], [(x + next[0]) / 2, Math.min(foot - 2, y + 17), 0.4], [x + 3, Math.min(foot - 1, y + 19), 0.4]], p.steel);
      const path = [[x + 2, y + 7, r], [x + 2 + lean * 0.4, (y + foot) / 2, r - 0.3], [x + 2 + lean, foot, r + 0.2]];
      stroke(l, path, p.ink); stroke(l, path, p.teal, -r + 0.4, 0, 0.2);
      for (let q = 0; q < 8; q++) l.set(x + 2 + lean - 2 + 5 * hash(q, i, seed + 1), foot - 1 - 5 * hash(q, i, seed + 2), q % 3 ? p.steel : p.pale);
      if (hash(i, 6, seed) > 0.6) { l.rect(x + lean * 0.4, y + 14, 5, 2, p.accent); l.rect(x + lean * 0.4, y + 14, 5, 1, p.hot); }
      if (hash(i, 7, seed) > 0.62) { l.disk(x + 8, y + 10, 2.4, p.ink); l.disk(x + 8, y + 10, 1, p.steel); }           // a tyre for a fender
    });
    const conduit = legs.flatMap(([x, i]) => (legs[i + 1] ? [[x + 2, y + 8.6, 0.5], [(x + legs[i + 1][0]) / 2 + 2, y + 9.4 + 2 * hash(i, 8, seed), 0.5]] : [[x + 2, y + 8.6, 0.5]])); if (conduit.length > 1) { stroke(l, conduit, p.ink, 0, 1); stroke(l, conduit, p.steel); }
    for (let x = x0, i = 0; x < x1; i++) {
      const wide = 7 + Math.floor(15 * hash(i, 9, seed)), rise = hash(i, 10, seed) > 0.6 ? 1 : 0, tone = hash(i, 11, seed), plate = tone > 0.86 ? lit(p.accent, p.navy, 0.45) : tone > 0.62 ? lit(p.navy, p.steel, 0.5) : tone > 0.4 ? lit(p.navy, p.steel, 0.2) : p.navy, deep = 6 + Math.floor(2.2 * hash(i, 12, seed));
      for (let q = 0; q < wide && x + q < x1; q++) for (let j = 0; j < deep; j++) {
        const edge = q === 0 || (q === wide - 1 && j > 1), chip = j === deep - 1 && hash((x + q) >> 1, j, seed) > 0.7;
        if (!chip) l.set(x + q, y + j - rise, j === 0 ? (q === 0 || hash((x + q) >> 1, 0, seed + 3) > 0.86 ? p.teal : p.cream) : j === 1 ? (hash((x + q) >> 1, 1, seed + 3) > 0.84 ? p.steel : p.teal) : j === deep - 1 ? p.ink : edge ? p.ink : j === 2 ? lit(plate, p.teal, 0.3) : hash(x + q, j, seed + 4) > 0.95 ? p.accent : plate);
      }
      if (hash(i, 13, seed) > 0.24 && wide > 9 && x + 7 < x1) { const at = x + 2 + Math.floor((wide - 8) * hash(i, 14, seed)), w = 3 + Math.floor(3 * hash(i, 15, seed)); l.rect(at, y + 3 - rise, w, 1, p.lamp); l.rect(at, y + 4 - rise, w, 1, lit(p.lamp, p.navy, 0.6)); }
      else if (wide > 8) for (let j = 0; j < 3; j++) l.set(x + 3 + (j >> 1), y + 4 + j, p.accent);
      l.set(x + 1, y + 3, p.pale); x += wide;
    }
  };
  pier(290, 512, 218, 243, 541); pier(326, 512, 241, 274, 542);
  const tones = [p.accent, p.steel, p.teal, dark ? 0x7a4a7a : 0xc99a4a, p.navy, dark ? 0x2f6f6a : 0x5f8f7a];
  [[310, 263, 22, 0], [333, 263, 18, 1], [315, 252, 20, 2], [383, 263, 20, 5], [404, 263, 18, 1], [387, 252, 23, 3], [456, 263, 24, 0], [481, 263, 20, 2], [502, 263, 20, 4], [463, 252, 19, 1], [484, 252, 24, 0]].forEach(([x, y, w, i], n) => dockCrate(l, x, y, w, tones[i], p, n + 3));
  // A tarpaulin dragged over the odd one out, one corner already loose.
  shape(l, [...drawn([[461, 253.4], [466, 251], [474, 251.6], [483, 250.8]], 3), ...drawn([[483, 250.8], [484, 256], [482.4, 261]], 3), ...drawn([[482.4, 261], [478, 257.4], [473, 259.6], [468, 256.6], [463, 258.4], [461, 253.4]], 3)], (x, y) => lit(p.pale, p.steel, y < 253 ? 0 : (x + (y >> 1)) % 6 < 2 ? 0.5 : 0.24));
  stroke(l, [[466, 252, 0.4], [471, 256, 0.4], [477, 262, 0.4]], p.ink);
  pier(191, 512, 274, 288, 543); pier(-4, 79, 230, 266, 544); pier(-4, 136, 264, 288, 545);
  const rail = (x0, x1, y, seed) => {
    const posts = []; for (let x = x0, i = 0; x < x1; i++) { posts.push([x, i]); x += 5 + Math.floor(5 * hash(i, 0, seed)); }
    for (const [x, i] of posts) { const lean = 2 * hash(i, 1, seed) - 1, next = posts[i + 1]; stroke(l, [[x, y, 0.5], [x + lean, y - 5 - hash(i, 2, seed), 0.4]], p.steel); if (next) { const to = next[0] + 2 * hash(i + 1, 1, seed) - 1; stroke(l, [[x + lean, y - 5, 0.4], [(x + next[0]) / 2, y - 4.2 + hash(i, 3, seed) * 0.8, 0.4], [to, y - 5, 0.4]], p.teal); if (hash(i, 4, seed) > 0.14) l.line(x, y - 3, next[0], y - 3 + (hash(i, 5, seed) > 0.6 ? 1 : 0), p.navy); } }
  };
  rail(292, 358, 218, 561); rail(438, 512, 218, 562); rail(0, 79, 230, 563); rail(98, 136, 264, 564);
  // Lamp standards with swan necks, each bent by a different lorry.
  for (const [i, [x, y]] of [[300, 218], [342, 218], [446, 218], [8, 230], [72, 230], [130, 264], [240, 274], [290, 274]].entries()) { const bow = [1.6, -1.2, 1, -1.8, 1.4, -1, 1.8, -1.4][i]; stroke(l, [[x + bow, y, 0.6], [x + bow * 1.4, y - 8, 0.5], [x + bow * 0.8, y - 14, 0.5], [x, y - 17, 0.5]], p.ink); stroke(l, [[x - 2, y - 16.4, 0.5], [x, y - 17.6, 0.7], [x + 2, y - 16.4, 0.5]], p.steel); l.rect(x - 1, y - 16, 3, 2, p.warm); l.set(x, y - 14, p.hot); }

  // Noodle bar on the lower left pier, knocked together from hatch covers.
  planks(l, [[34, 257], [68, 257.6], [67, 264], [35, 264]], 257, 264, [[33, 34, 0], [38, 38, 0], [43, 44, 0], [47, 47, 0], [53, 52, 0], [58, 59, 0], [63, 63, 0]], [2, 3, 1.6, 2.6, 2, 3, 2.4], [p.ink, p.navy, lit(p.navy, p.teal, 0.25), lit(p.navy, p.teal, 0.5), p.teal], 571);
  shape(l, [[34, 248], [68, 248], [67.6, 257], [34.4, 257]], dark ? 0x3a2440 : 0x7a4a44); shape(l, [[36, 250], [66, 249.6], [66, 255], [36.4, 255]], dark ? 0x8a4a3a : 0xc97a4a); l.line(37, 252, 65, 251, dark ? 0x5a3040 : 0x9a5a44); for (const x of [38, 56, 60, 63]) l.rect(x, 250, 2, 2 - (x % 2), [p.cream, p.accent, p.teal][x % 3]);
  stroke(l, [[32, 256.6, 0.8], [44, 257.4, 1], [57, 256.8, 0.8], [70, 257.6, 1]], p.cream); stroke(l, [[33, 258.4, 0.5], [50, 259.2, 0.5], [69, 259, 0.5]], p.ink);
  for (let i = -1; i < 40; i++) { const stripe = Math.floor((i + 0.8 * Math.sin(i)) / 4.4), y = 243 + 1.4 * Math.sin(Math.PI * i / 38) + 0.5 * Math.sin(i * 0.6), hem = 5 + 1.6 * Math.abs(Math.sin((i + 1) * 0.72)); for (let j = 0; j < hem; j++) l.set(31.6 + i, y + j, stripe === 5 && j > 1 ? lit(p.teal, p.ink, j * 0.07) : stripe % 2 ? lit(p.cream, p.accent, j * 0.08) : lit(p.accent, p.ink, j * 0.07)); l.set(31.6 + i, y - 1, p.hot); }
  for (const x of [40, 50, 60]) { l.rect(x, 251, 5, 4, p.warm); l.rect(x, 254, 5, 1, p.hot); }
  shape(l, [[4.4, 252.6], [13.4, 251.6], [14.2, 264], [5.2, 264]], p.accent); shape(l, [[6, 254.4], [12.6, 253.8], [13, 258.6], [6.4, 259]], p.lamp); l.line(5, 252, 13, 251, p.hot); l.rect(7, 261, 4, 2, p.ink); l.set(12, 261, p.warm); // drinks machine
  stroke(l, [[17.6, 258.4, 0.6], [22, 257.8, 0.8], [27, 258.6, 0.6]], p.cream); stroke(l, [[22.4, 259, 0.6], [22, 264, 0.8]], p.ink); stroke(l, [[15, 260, 0.6], [17.6, 260.4, 0.6]], p.steel); l.line(16, 261, 15, 263, p.steel); l.line(17, 261, 18, 263, p.steel); stroke(l, [[28, 260.4, 0.6], [30.6, 260, 0.6]], p.steel); l.line(29, 261, 28, 263, p.steel); l.line(30, 261, 31, 263, p.steel);
}

// 5 x 11 dock worker or passer-by. step 0..3, arm: 0 down, 1 up.
function docker(c, x, y, coat, hat, step, dir = 1, arm = 0, skin = 0xe8b08c) {
  c.rect(x, y, 3, 2, hat); c.rect(x + (dir > 0 ? 1 : 0), y + 1, 2, 2, skin);
  c.rect(x, y + 3, 3, 4, coat); c.rect(dir > 0 ? x : x + 2, y + 3, 1, 4, mix(coat, 0, 0.25));
  if (arm) { c.set(x + 1 + dir * 2, y + 3, coat); c.set(x + 1 + dir * 3, y + 2, coat); c.set(x + 1 + dir * 3, y + 1, skin); } else c.set(x + 1 + dir * 2, y + 5, skin);
  c.rect(x + (step === 1 ? -1 : 0), y + 7, 1, 4, 0x1a1c34); c.rect(x + 2 + (step === 3 ? 1 : 0), y + 7, 1, 4, 0x1a1c34);
}

// Where a film actor is at drawing k of the original 384, read from a table of letters; k may fall between two.
const tracked = (table, k) => { const i = Math.floor(k), n = table.length; return lerp(table.charCodeAt(i % n), table.charCodeAt((i + 1) % n), k - i); };
// The film's starship passes in front of everything new: its silhouette and its height, frame by frame.
const SHIP = [[125, 136], [127, 139], [129, 142], [131, 145], [133, 148], [135, 151], [126, 154], [123, 157], [120, 161], [120, 163], [120, 169], [123, 171], [124, 175], [127, 179], [127, 183], [127, 187], [128, 191], [128, 195], [128, 193], [126, 189], [123, 185], [120, 181], [120, 177], [120, 173], [123, 169], [124, 165], [136, 149], [134, 146], [132, 143], [130, 140], [128, 137], [126, 134]];
const SHIP_Y = "baaa``___^^]]\\[[ZZYYXWWVVUTTSRRQPPOONMMLLKJJIIHHGGGFFEEEDDDDCCCCCCBBBBBBBCCCCCCCDDDDEEEFFFGGGHHIIIJJKKLLLMMNNNOOOPPQQQQRRRSSSSSTTTTTTTTTTTTTTTTTTTTTTTTTSSSSSSSSRRRRRRRRRRRQQQQQQRRRRRRRRSSSSTTTUUUVVWWXXYYZZ[\\\\]^^_``abccdefgghijkklmnoopqrsstuuvwxxy";
function portShip(c, t) {
  // It noses in from the left just before the loop point: count those frames as negative.
  let k = t * 384; if (k > 350) k -= 384;
  if (k > SHIP_Y.length - 1) return null;
  const dx = Math.floor(-127 + 800 * k / 384 + 0.1), dy = k >= 0 ? Math.round(tracked(SHIP_Y, k)) - 67 : k > -3 ? 31 : k > -6 ? 32 : k > -11 ? 33 : k > -21 ? 34 : 35, kept = [];
  SHIP.forEach(([a, b], j) => { for (let x = a; x <= b; x++) { const v = c.get(x + dx, 101 + j + dy); if (v >= 0) kept.push(x + dx, 101 + j + dy, v); } });
  return { x: dx + 120, y: 101 + dy, kept };
}

function portSky(c, dark, t) {
  const p = PORT[dark ? "dark" : "light"];
  // The great storm churns in its cloud band. The planet is far too large to be seen turning.
  {
    const x = 190, y = 52, tone = dark ? ramp("5a2f6a 8f4584 c76a94 f0a2a0") : ramp("b4766e d98e72 f3b183 ffdfae");
    for (let j = -9; j <= 9; j++) for (let i = -16; i <= 16; i++) {
      const px = x + i, py = y + j - 0.3 * i, d = Math.hypot(i / 15.7, j / 7);
      if (d > 1 || (d > 0.86 && bayer(px, Math.round(py)) > 0.5)) continue;
      const swirl = Math.sin(d * 9 - Math.atan2(j / 7, i / 15.7) * 2 - TAU * t * 2);
      c.set(px, py, tone[clamp(Math.floor(1.6 + swirl * 1.1 + (1 - d) * 1.5), 0, 3)]);
    }
  }
  // Ring barges: running lights along the near side of the rings. Each one takes the place of the next in its lane.
  for (let i = 0; i < 7; i++) {
    const k = i % 2 ? phase((t + (i >> 1)) / 3, 1, 0.17) : phase((t + (i >> 1)) / 4), near = smooth(0, 0.06, k) * (1 - smooth(0.94, 1, k));
    const a = Math.PI * (1 - k), r = i % 2 ? 174 : 190, X = r * Math.cos(a), Y = (i % 2 ? 31 : 37) * Math.sin(a), x = 238 + X * 0.955 + Y * 0.29, y = 71 - X * 0.29 + Y * 0.955;
    c.rect(x, y, 2, 1, 0xffffff, near); c.set(x - 1, y, p.hot, 0.8 * near); c.set(x - 2, y + 1, p.hot, 0.45 * near); c.set(x + 2, y, p.lamp, 0.7 * near);
  }
  // Orbital station high above: it drifts out of the planet's shadow and back into it.
  {
    const x = Math.round(128 - 92 * t), y = Math.round(21 - 5 * t), a = dark ? 0xc9d8ee : 0xf4f7f2, b = dark ? 0x5a78b0 : 0x5b86b4, sun = Math.round(12 * smooth(0, 0.12, t) * (1 - smooth(0.88, 1, t))) / 12;
    for (const s of [-8, -5, 5, 8]) { c.rect(x + s - 1, y - 4, 1, 9, mix(b, a, 0.4), sun); c.rect(x + s, y - 4, 1, 9, b, sun); }
    c.rect(x - 9, y, 19, 1, a, sun); c.rect(x - 2, y - 2, 5, 5, a, sun); c.rect(x + 1, y - 1, 2, 4, b, sun); c.rect(x - 9, y, 19, 1, a, sun); c.set(x, y - 3, a, sun);
    if (phase(t, 12) < 0.5) c.set(x, y - 4, p.hot, sun);
  }
  // Across the bay another crew leaves for orbit while the pad here is quiet.
  {
    const k = event(t, 0.46, 0.54);
    if (k >= 0) {
      const at = (q) => [158 + 46 * q * q * q, 211 - 214 * Math.pow(q, 1.8)], go = clamp(k / 0.72), fade = 1 - smooth(0.72, 1, k), plume = dark ? [0xe0a0b0, 0xffcf9f] : [0xfff4e2, 0xffd9ae];
      for (let i = 0; i < 150; i++) {
        const q = i / 150 * go, age = go - q, [x, y] = at(q), r = 1 + 6.5 * Math.sqrt(age) * (1 - 0.6 * q), sx = x + 2.4 * Math.sin(i * 0.31) * age;
        const a = Math.round(10 * 0.85 * fade * (1 - age * 0.35)) / 10;
        for (let j = -Math.round(r); j <= r; j++) {
          const u = j / r, edge = Math.abs(u) > 0.7 && hash(i, j, 551) > 0.5;
          if (!edge) c.set(sx + j, y, age < 0.1 ? plume[1] : u > 0.35 ? (dark ? 0x8a5f94 : 0xc9b3b8) : u > -0.2 ? (dark ? 0xb9809f : 0xe9d6cc) : plume[0], a);
        }
      }
      for (let i = -11; i <= 11; i++) { const h = (4 + 3 * noise(i / 3, 0, 552)) * smooth(0, 0.2, k) * fade * (1 - (i / 12) ** 2); for (let j = 0; j < h; j++) c.set(158 + i, 215 - j, plume[0], 0.75 * fade); }
      const [x, y] = at(go);
      if (go < 1) { glow(c, x + 1, y + 2, 13, 13, 0xffb86a, dark ? 0.7 : 0.5); c.rect(x, y - 8, 3, 7, 0xffffff); c.rect(x + 2, y - 7, 1, 6, p.teal); c.set(x + 1, y - 9, p.accent); c.rect(x - 1, y - 3, 5, 2, p.steel); c.rect(x, y - 1, 3, 4, 0xfff3c0); c.rect(x, y + 3, 3, 3, 0xffc66a); c.rect(x + 1, y + 6, 1, 2 + (Math.floor(t * 192) & 1), p.hot); }
    }
  }
  // Commuter pods keep two lanes over the bay. In one loop each moves up two places in its lane.
  for (let i = 0; i < 9; i++) {
    const right = i % 2, k = phase((2 * t + (i >> 1)) / (right ? 4 : 5)), x = Math.round(right ? -20 + 560 * k : 540 - 570 * k), y = Math.round((right ? 184 : 175) + 3.4 * sine(k, 3, right * 0.3)), s = right ? -1 : 1;
    if (x < 34 || x > 366) continue;
    c.rect(x - 2, y, 5, 2, p.navy); c.rect(x - 1, y - 1, 3, 1, p.pale); c.set(x - s * 2, y, p.warm); c.rect(x + s * 3, y, 2, 1, p.hot); c.rect(x + s * 5 - (s < 0 ? 3 : 0), y, 4, 1, p.hot, 0.45);
  }
}

const MANTA = ["......kk.kk......", ".......kkk.......", ".....kkkkkkk.....", "..kkkmmkkkmmkkk..", "kkkmmmkkkkkmmmkkk", "k..kkkkkkkkkkk..k", ".....wkkkkkw.....", ".......www.......", "........t........", "........t........", ".........t......."];
function portBay(c, dark, t) {
  const p = PORT[dark ? "dark" : "light"];
  // Hydrofoil ferry, behind the pier legs.
  {
    const [go, face, way] = trip(phase(t, 1, 0.3), 0, 0.45, 0.55, 1), x = Math.round(50 + 110 * go), y = 234 + Math.round(0.7 * sine(t, 9)), astern = -Math.sign(face), drops = Math.floor(t * 48);
    for (let i = 0; i < 22; i++) { const w = i * 3; c.rect(x - 1 + astern * (23 + w), y + 9 + (i % 3 === 0 ? 1 : 0), 3, 1, p.foam, way * (0.85 - i * 0.036)); if (i < 9 && hash(i, drops, 561) > 0.4) c.set(x + astern * (23 + w * 0.8), y + 7 - hash(i, drops, 562) * 5, p.foam, 0.8 * way); }
    turned(c, x - 25, y - 10, 51, 20, face, (l) => {
      l.rect(9, 15, 2, 5, p.ink); l.rect(37, 15, 2, 5, p.ink); l.rect(6, 19, 8, 1, p.foam); l.rect(34, 19, 9, 1, p.foam);
      for (let j = 0; j < 6; j++) l.rect(3 + j, 10 + j, 45 - j * 2 + (j < 3 ? 3 - j : 0), 1, j === 0 ? p.cream : j < 3 ? mix(p.hull[4], p.steel, j * 0.15) : j === 3 ? p.accent : p.navy);
      l.rect(8, 5, 30, 5, p.hull[3]); l.rect(7, 4, 28, 1, p.cream); for (let i = 0; i < 8; i++) l.rect(10 + i * 3, 6, 2, 2, i % 3 ? p.warm : p.lamp); l.rect(34, 5, 5, 3, p.lamp); l.rect(17, 2, 9, 2, p.steel); l.set(21, 0, p.hot); l.set(21, 1, p.steel);
    });
    if (dark) for (let i = 0; i < 8; i++) c.rect(x + face * (i * 3 - 14), y + 12 + (i % 2) * 2, 2, 1, p.warm, 0.6);
  }
  // Sky-rays breach in the open bay.
  for (const [a, x0, dir, big] of [[0.2, 176, 1, 1], [0.235, 158, 1, 0], [0.52, 262, -1, 1], [0.86, 206, 1, 0]]) {
    const k = event(t, a, 0.11);
    if (k < 0) continue;
    const u = clamp((k - 0.08) / 0.62), rise = 4 * u * (1 - u), x = Math.round(x0 + dir * 38 * u), y = Math.round(259 - (big ? 36 : 24) * rise), ink = dark ? { k: 0x1b2f5e, m: 0x4f8fb0, w: 0xd9e8f0, t: 0x4f8fb0 } : { k: 0x2c4568, m: 0x6f9cad, w: 0xfff4dc, t: 0x2c4568 };
    const splash = (sx, q) => { if (q > 0 && q < 1) { for (let i = 0; i < 14; i++) c.set(sx + (hash(i, 1, 563) - 0.5) * 22 * q, 258 - 4 * 13 * q * (1 - q) * hash(i, 2, 563), p.foam, 1 - q); for (let e = -1; e <= 1; e += 2) c.rect(sx + e * (4 + 12 * q) - 2, 260, 4, 1, p.foam, 1 - q); c.rect(sx - 4, 259, 8, 1, p.foam, 0.8 * (1 - q)); } };
    if (u > 0 && u < 1) {
      const rows = big ? MANTA : MANTA.slice(2, 9).map((r) => r.slice(2, 15)), n = Math.min(rows.length, Math.max(0, 260 - y + 3));
      c.sprite(x - (rows[0].length >> 1), y - 4, rows.slice(0, n), ink);
      const flap = u < 0.3 || (u > 0.5 && u < 0.7) ? -1 : 1; for (const s of [-1, 1]) if (big && y < 250) { c.set(x + s * 9, y + flap, ink.k); c.set(x + s * 10, y + flap * 2, ink.k); }
      for (let i = 0; i < 5; i++) c.set(x + (hash(i, 4, 563) - 0.5) * 14, y + 7 + 9 * phase(k * 6 + i * 0.2), p.foam, 0.7);
    }
    splash(x0, k / 0.4); splash(x0 + dir * 38, (k - 0.66) / 0.34);
  }
}

function portLife(c, dark, t) {
  const p = PORT[dark ? "dark" : "light"], walk = Math.floor(t * 64) & 3;
  if (dark) {
    for (const [x, y] of [[300, 204], [342, 204], [446, 204], [8, 216], [72, 216], [130, 250], [240, 260], [290, 260]]) glow(c, x, y + 1, 9, 9, 0xffc27a, 0.5);
    glow(c, 385, 150, 46, 66, 0x7ce0f0, 0.16); glow(c, 51, 262, 34, 12, 0xff9a5a, 0.42);
  }
  // Floodlit vapour boils off the tanks and pours over the pad.
  smoke(c, t, 371, 176, { n: 7, cycles: 6, rise: -30, drift: -17, size: 3, color: 0xffffff, alpha: 0.5, sway: 2 });
  smoke(c, t, 400, 162, { n: 7, cycles: 5, rise: -34, drift: 12, size: 3, color: 0xffffff, alpha: 0.5, sway: 2 });
  smoke(c, t, 385, 97, { n: 6, cycles: 4, rise: 15, drift: -22, size: 2.4, color: 0xffffff, alpha: 0.45, sway: 1.5 });
  for (let i = 0; i < 12; i++) { const k = phase(t, 4, i / 12), s = i % 2 ? 1 : -1; c.disk(385 + s * (8 + 34 * k), 215 - 2.5 * Math.sin(k * 5 + i) * k, 1 + 3 * Math.sin(Math.PI * Math.min(1, k * 1.2)), 0xffffff, 0.55 * (1 - k)); }
  // Hoses sag from the arms; the crew elevator works its shift.
  [[398, 112, 409, 126], [400, 148, 410, 162], [404, 185, 411, 197]].forEach(([x1, y1, x2, y2], i) => { for (let q = 0; q <= 14; q++) { const u = q / 14; c.set(lerp(x1, x2, u) + 1.2 * Math.sin(Math.PI * u) * sine(t, 4, i * 0.3), lerp(y1, y2, u) + 5 * Math.sin(Math.PI * u), i === 1 ? p.accent : p.ink); } });
  {
    const y = Math.round(track(t, [[0.03, 206], [0.36, 104], [0.46, 104], [0.62, 155], [0.7, 155], [0.87, 206]]));
    c.line(422, 98, 422, y, p.steel); c.rect(417, y, 12, 11, p.accent); c.rect(417, y, 12, 1, p.hot); c.rect(418, y + 2, 10, 6, dark ? 0xffd98a : 0xfff0c0); c.rect(417, y + 10, 12, 1, p.ink);
    c.rect(420, y + 4, 2, 4, p.navy); c.rect(424, y + 4, 2, 4, p.steel); c.set(420, y + 3, 0xe8b08c); c.set(424, y + 3, 0xe8b08c);
  }
  // Pad crew. The marshal waves two wands, a painter touches up the booster, inspectors walk the deck.
  {
    const wave = Math.floor(t * 48) & 3, amber = 0xffa53c;
    docker(c, 350, 207, amber, 0xffffff, 0, 1);
    for (const s of [-1, 1]) { const up = (wave + (s > 0 ? 1 : 0)) % 4 < 2; c.line(351 + s * 2, 211, 351 + s * 4, up ? 206 : 212, p.accent); c.line(351 + s * 4, up ? 206 : 212, 351 + s * 5, up ? 203 : 215, p.hot); }
    [[1, 0.1, amber, 0xfff0c0], [-1, 0.55, p.lamp, p.accent]].forEach(([dir, off, coat, hat]) => {
      const k = phase(t, 1, off), q = k < 0.45 ? k / 0.45 : k < 0.5 ? 1 : k < 0.95 ? (0.95 - k) / 0.45 : 0, moving = k < 0.45 || (k >= 0.5 && k < 0.95), face = k < 0.5 ? 1 : -1;
      docker(c, Math.round((dir > 0 ? 296 : 440) + q * (dir > 0 ? 42 : 62)), 207, mix(coat, p.navy, dark ? 0.25 : 0.1), hat, moving ? walk : 0, face);
    });
    // Tanker drone: rolls in, couples up, rolls out.
    const x = Math.round(track(t, [[0.03, 520], [0.31, 418], [0.62, 418], [0.92, 520]]));
    if (x < 512) {
      c.rect(x + 3, 209, 22, 6, p.hull[4]); c.rect(x + 3, 209, 22, 1, 0xffffff); c.rect(x + 3, 213, 22, 2, p.hull[2]); c.rect(x + 11, 209, 3, 6, p.accent); c.rect(x - 2, 210, 6, 6, p.accent); c.rect(x - 2, 211, 3, 2, p.lamp); c.rect(x - 2, 216, 28, 1, p.ink);
      for (const w of [1, 9, 20]) { c.rect(x + w, 215, 3, 3, p.ink); c.set(x + w + (Math.floor(x / 2) & 1), 216, p.pale); }
      if (t > 0.34 && t < 0.6) { for (let q = 0; q <= 10; q++) c.set(x - 2 - q, 213 + 2 * Math.sin(q / 10 * Math.PI), p.ink); if (phase(t, 16) < 0.5) c.set(x + 24, 208, p.lamp); }
    }
  }
  // Bridge crane between the lower decks: one crate, there and back.
  {
    const run = track(t, [[0.1, 0], [0.4, 1], [0.59, 1], [0.89, 0]]), down = track(t, [[0.02, 1], [0.1, 0], [0.4, 0], [0.47, 1], [0.52, 1], [0.59, 0], [0.89, 0], [0.97, 1]]), x = Math.round(354 + 72 * run), y = Math.round(252 + 11 * down);
    const held = !(t > 0.98 || t < 0.01 || (t > 0.48 && t < 0.51)), tone = dark ? 0xd98a3a : 0xf0a83c, hook = held ? y : 253;
    c.rect(340, 249, 118, 1, p.steel); c.rect(x + 6, 248, 12, 3, p.accent); c.rect(x + 6, 248, 12, 1, p.hot); c.set(x + 8, 251, p.ink); c.set(x + 15, 251, p.ink);
    c.line(x + 8, 251, x + 6, hook, p.ink); c.line(x + 15, 251, x + 17, hook, p.ink);
    dockCrate(c, x, y, 24, tone, p, 2);
    c.rect(x + 9, y + 3, 6, 4, p.cream); c.set(x + 11, y + 4, p.accent);
  }
  // Forklift on the front pier, and a welder on the mid deck whose sparks fall to the water.
  {
    const q = track(t, [[0.02, 0], [0.24, 1], [0.31, 1], [0.5, 0], [0.54, 0], [0.73, 1], [0.8, 1], [0.99, 0]]), x = Math.round(222 + 62 * q), load = t < 0.29 || t > 0.76;
    const lift = Math.round(2 * (t < 0.29 ? 1 - smooth(0.25, 0.28, t) : smooth(0.76, 0.79, t)));
    if (!load) { c.rect(297, 264, 10, 10, 0xc99a5a); c.rect(297, 264, 10, 1, 0xf6dfa8); c.rect(301, 264, 2, 10, 0x8a5f3a); }
    c.rect(x, 265, 11, 7, 0xf0a83c); c.rect(x, 265, 11, 1, 0xffe0a0); c.rect(x + 2, 258, 7, 7, p.ink); c.rect(x + 3, 259, 5, 5, p.lamp); c.rect(x + 4, 260, 2, 2, 0xe8b08c); c.rect(x + 4, 262, 3, 2, p.accent); c.rect(x + 1, 257, 9, 1, p.ink); c.rect(x + 12, 256, 1, 17, p.steel); c.rect(x + 12, 273 - lift, 6, 1, p.pale);
    for (const w of [1, 7]) { c.rect(x + w, 271, 3, 3, p.ink); c.set(x + w + (x & 1), 272, p.pale); }
    if (load) { c.rect(x + 13, 264 - lift, 10, 10, 0xc99a5a); c.rect(x + 13, 264 - lift, 10, 1, 0xf6dfa8); c.rect(x + 17, 264 - lift, 2, 10, 0x8a5f3a); }
    if (phase(t, 12) < 0.5) c.set(x + 5, 256, p.hot);
    docker(c, 436, 230, 0x5a6f9a, 0xf0a83c, 0, 1); c.rect(439, 232, 2, 3, p.ink); c.set(442, 235, 0xffffff); glow(c, 442, 235, 6, 6, 0xaef4ff, 0.6);
    for (let i = 0; i < 9; i++) { const k = phase(t, 14 + (i % 4), hash(i, 0, 571)); c.set(442 + (hash(i, 1, 571) - 0.35) * 15 * k, 235 + 16 * k * k - 4 * k, k < 0.4 ? 0xfff2c0 : p.hot, 1 - k); }
  }
  // Anglers' corner: a rod, a float, a robot dog with opinions.
  {
    const bite = during(t, 0.44, 0.52, 0.01) > 0.5, y = bite ? 285 : 283 + Math.round(0.6 * sine(t, 8));
    c.rect(199, 266, 5, 5, 0x3f8a88); c.rect(200, 262, 4, 4, 0xe8b08c); c.rect(199, 261, 6, 2, 0xf0a83c); c.rect(197, 262, 3, 1, 0xf0a83c); c.rect(196, 270, 5, 2, 0x2a3358); c.rect(195, 271, 2, 5, 0x2a3358);
    c.line(199, 268, 184, bite ? 262 : 258, p.ink); c.line(184, bite ? 262 : 258, 182, y, 0xffffff, 0.6); c.set(182, y, p.accent); c.rect(180, y + 1, 5, 1, p.foam, 0.6);
    c.rect(210, 268, 7, 3, p.pale); c.rect(210, 268, 7, 1, 0xffffff); c.rect(215, 265 - (bite ? 1 : 0), 4, 3, p.pale); c.set(217, 266 - (bite ? 1 : 0), p.lamp); c.rect(211, 271, 1, 3, p.steel); c.rect(215, 271, 1, 3, p.steel); c.line(210, 268, 208 - (walk & 1), 265, p.steel);
  }
  // Noodle bar regulars, paper lanterns, a chef with four arms.
  {
    smoke(c, t, 50, 249, { n: 5, cycles: 6, rise: 14, drift: 5, size: 1.8, color: 0xffffff, alpha: 0.5, sway: 1.5 });
    const s = Math.round(sine(t, 8)); c.rect(47, 249, 5, 5, p.pale); c.rect(48, 250, 3, 1, p.lamp); c.set(49, 248, p.accent); c.line(46, 252, 43 + s, 254, p.steel); c.line(52, 252, 55 - s, 254, p.steel); c.line(46, 251, 44, 249 - s, p.steel); c.line(52, 251, 54, 249 + s, p.steel);
    for (let i = 0; i < 5; i++) { const x = 34 + i * 8 + Math.round(0.6 * sine(t, 4, i * 0.2)); c.rect(x - 1, 248 + (i % 2), 3, 3, [p.accent, 0xffc85a][i % 2]); c.set(x, 249 + (i % 2), 0xfff2c0); }
    docker(c, 27, 253, 0x7a4f8a, 0x2a2440, 0, 1, phase(t, 6) < 0.3 ? 1 : 0); docker(c, 72, 253, 0x3f8a6a, 0xd95b35, 0, -1, phase(t, 5) > 0.7 ? 1 : 0);
    // Parent and child wave the big ships through.
    const wave = phase(t, 10) < 0.5 ? 1 : 0, by = 231 + Math.round(1.5 * sine(t, 3));
    docker(c, 112, 253, 0x35608f, 0x5a3a34, 0, 1, 0); c.rect(112, 247, 3, 4, 0xf0a83c); c.rect(112, 244, 3, 3, 0xe8b08c); c.rect(112, 243, 3, 1, 0x5a3a34); c.set(115, 247 - wave * 2, 0xe8b08c); c.set(114, 248 - wave, 0xf0a83c);
    c.line(111, 248, 108 + Math.round(sine(t, 3, 0.2)), by + 7, 0xffffff, 0.7); const bx = 108 + Math.round(sine(t, 3, 0.2)); c.disk(bx, by, 4, p.accent); c.disk(bx - 1, by - 1, 2, p.hot); c.set(bx - 2, by - 2, 0xffffff); c.line(bx - 5, by + 1, bx + 5, by - 2, p.cream);
    const k = phase(t, 1, 0.3), x = Math.round(k < 0.5 ? -8 + 150 * k * 1.0 : 67 - 150 * (k - 0.5)); docker(c, x, 219, mix(0xd9a04c, p.navy, dark ? 0.3 : 0), 0x2a2440, walk, k < 0.5 ? 1 : -1); c.rect(x + (k < 0.5 ? 4 : -4), 223, 4, 4, 0xc99a5a);
  }
  // Radar sweep, slow beacons, windows that come and go.
  {
    const a = TAU * phase(t, 6), w = Math.cos(a) * 7; c.rect(51, 153, 1, 6, p.steel); for (let q = -7; q <= 7; q++) { const u = q / 7; c.set(51 + u * w, 152 - 2.2 * u * u + (Math.sin(a) > 0 ? 0 : 1), p.pale); c.set(51 + u * w, 153 - 2.2 * u * u + (Math.sin(a) > 0 ? 0 : 1), p.steel); } c.set(51, 150, p.hot);
    for (const [x, y, f] of [[415, 71, 0], [483, 100, 0.3], [459, 142, 0.6], [29, 122, 0.45], [474, 145, 0.1]]) { const b = 0.5 + 0.5 * sine(t, 6, f); c.set(x, y, 0xff6a4a, Math.round(4 * b) / 4); if (dark) glow(c, x, y, 5, 5, 0xff6a4a, 0.5 * Math.round(3 * b) / 3); }
    for (let i = 0; i < 16; i++) if (phase(t, 1 + (i % 3), hash(i, 0, 572)) < 0.4) { const [x, y] = paneAt(TOWERS[i % 4 ? 1 : 2], 1 + Math.floor(hash(i, 2, 572) * 11), Math.floor(hash(i, 1, 572) * 5) - 2); c.rect(x - 1, y, 2, 3, i % 3 ? p.warm : p.lamp); }
  }
  // Courier drones: tower to pier, always with a parcel.
  for (let i = 0; i < 3; i++) {
    const k = phase(t, 1, i / 3), [x, y] = glide([[498, 96], [462, 132], [440, 168], [350, 186], [312, 200], [330, 176], [440, 120], [498, 96]], k).map(Math.round), spin = Math.floor(t * 192 + i) & 1;
    c.rect(x - 1, y, 4, 2, p.ink); c.rect(x - 4, y - 1, 3, 1, spin ? p.pale : p.steel); c.rect(x + 3, y - 1, 3, 1, spin ? p.steel : p.pale); c.set(x, y + 1, p.lamp); if (k < 0.55) { c.rect(x - 1, y + 3, 4, 3, 0xc99a5a); c.set(x, y + 3, 0xf6dfa8); }
  }
  // A hologram koi circles the glass tower.
  {
    // It turns away at each end of the lap, so its length follows the turn.
    const a = TAU * phase(t, 2), hx = 478 + 26 * Math.cos(a), hy = 146 + 9 * Math.sin(a) + 3 * sine(t, 3), dir = (Math.sin(a) > 0 ? -1 : 1) * Math.max(0.12, Math.sqrt(Math.abs(Math.sin(a)))), solid = dark ? 0.92 : 0.86;
    if (dark) glow(c, hx - dir * 14, hy, 24, 12, 0x5ff0f0, 0.3);
    for (let q = 33; q >= 0; q--) {
      const px = Math.round(hx - dir * q), py = hy + 2.8 * Math.sin(q * 0.3 - TAU * t * 14) * (q / 33);
      const w = q < 6 ? 1.4 + 3 * Math.sqrt(q / 6) : q < 21 ? 4.4 - (q - 6) * 0.2 : q < 25 ? 1.3 : 1.4 + (q - 25) * 0.55;
      for (let j = -Math.round(w); j <= Math.round(w); j++) {
        const y = Math.round(py + j), rim = Math.abs(j) >= Math.round(w), patch = noise(q / 5.5, j / 5, 575) > 0.52;
        if (q > 27 && Math.abs(j) < (q - 27) * 0.4) continue;
        c.set(px, y, q > 24 ? (rim ? 0xffffff : 0x8ff6f0) : rim ? 0x43cfd6 : patch ? 0xff8a5c : 0xf4ffff, solid * (y % 4 ? 1 : 0.72));
      }
      if (q > 8 && q < 13) c.rect(px, py + w + 1, 1, 13 - q, 0x8ff6f0, solid * 0.8);
      if (q === 3) c.rect(px, py - 2, 2, 2, 0x12264a);
    }
  }
  // Gulls wheel over the bay.
  for (let i = 0; i < 6; i++) {
    const a = TAU * phase(t, 1 + (i % 2), i * 0.19), x = Math.round(214 + (46 + i * 5) * Math.cos(a)), y = Math.round(206 + i * 3 + 8 * Math.sin(a));
    bird(c, x, y, Math.floor(t * 144 + i), dark ? 0xd9b6c4 : 0xffffff, phase(t, 7, i * 0.17) > 0.5);
  }
}

function port(c, dark, t) {
  const ship = portShip(c, t), p = PORT[dark ? "dark" : "light"];
  still(c, "port-far" + dark, (l) => portFar(l, dark));
  portSky(c, dark, t);
  const over = () => { if (ship) for (let i = 0; i < ship.kept.length; i += 3) c.set(ship.kept[i], ship.kept[i + 1], ship.kept[i + 2]); };
  over();
  // Wipe the film's old pad steam: it hung in mid-air beside the gantry.
  for (let y = 182; y < 216; y++) for (let x = 404; x < 446; x++) { const v = c.get(x, y); if (dark ? luma(v) > 0.45 : luma(v) > 0.6 && (v & 255) >= v >> 16) c.set(x, y, c.get(447, y)); }
  portWater(c, dark, t);
  portBay(c, dark, t);
  still(c, "port" + dark, (l) => portStill(l, dark));
  portLife(c, dark, t);
  if (ship) {
    // Ion wake behind both engines, then the ship itself on top.
    for (const j of [9, 22]) for (let q = 0; q < 46; q++) {
      const w = (1 - q / 46) * 1.6, cut = hash(q >> 2, Math.floor(t * 96) % 8, 581) > 0.25;
      if (cut) for (let e = -w; e <= w; e++) c.set(ship.x - q, ship.y + j + e, q < 14 ? 0xffffff : p.lamp, 0.9 * (1 - q / 46));
    }
    over();
    if (phase(t, 12) < 0.5) { c.set(ship.x + 8, ship.y, p.hot); c.set(ship.x + 8, ship.y + 31, p.lamp); }
    c.rect(ship.x + 46 + Math.floor(20 * phase(t, 6)), ship.y + 17, 2, 1, 0xffffff);
  }
}

// ================================================================== tempest run

// Fill a polygon, scanline by scanline. color may be a function of x, y; warp(x, y) places each pixel.
function shape(c, points, color, warp = (x, y) => [x, y]) {
  const ys = points.map((q) => q[1]), y1 = Math.ceil(Math.max(...ys));
  for (let y = Math.floor(Math.min(...ys)); y < y1; y++) {
    const cuts = [];
    points.forEach(([ax, ay], i) => {
      const [bx, by] = points[(i + 1) % points.length], m = y + 0.5;
      if ((ay <= m) !== (by <= m)) cuts.push(ax + (m - ay) / (by - ay) * (bx - ax));
    });
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2) for (let x = Math.round(cuts[i]); x < Math.round(cuts[i + 1]); x++) c.set(...warp(x, y), typeof color === "function" ? color(x, y) : color);
  }
}

// How far the film's car has drifted from its first position, frame by frame.
const CAR_X = "XYYZZ[[\\\\\\]]]^^^^^________^^^^^^]]]]\\\\\\[[[ZZZYYYXXWWWVVVUUTTTSSSRRRRQQQQPPPPOOOOOONNNNNNNNNMMMMMMMMMMMLLLLLLLLLKKKKKKJJJJIIIIHHHHGGGFFFEEDDDCCCBBAAA@@@???>>>====<<<<<<;;;;;;;;<<<<<===>>>??@@AABCCDEEFGHIIJKLMNOPQRRSTUVWXYZ[\\]]^_`aabcddeeffgghhhiiiiijjjiiiiihhhggffeedcbba`_^]\\[ZYXWVUTSRPONMLKJHGFEDCBA@?>=<;:988765544332221111100011111222334455667899:;<==>?@ABCDEFGHHIJKLMNOPQQRSTUUVWW";
const CAR_Y = "HHHHHHHHHHHHHHHHHHHHHHHGGGGGGGGGGGGGGGGGGGGGGGGGHHHHHHHHIIIIIIIJJJJJJJJJJJJJJJJJIIIIIIHHHHHGGGGFFFEEEEDDDDDCCCCCCBBBBBBBBBBBBBBBBBCCCCCCCDDDDDDDDEEEEEEEEEEEEEEEEEEEEEEEEEDDDDDDDDDDDDDDDDDDDDDDDDDDDEEEEEFFFFGGGGGHHHHIIIIJJJJJJJKKKKKKKKKKKKKKJJJJJJJIIIIIHHHHHGGGGGGFFFFFFFFFFFFEEEFFFFFFFFFFFFFFFFFFFFFGGGFFFFFFFFFFFFEEEEEEDDDDDCCCCCBBBBBBBAAAAAAAAAAAAAABBBBBBBCCCCDDDDEEEEEFFFFGGGGGHHHH";
const CAR_TOP = poly([[166, 230], [168, 162], [203, 163], [204, 167], [222, 156], [277, 155], [290, 162], [312, 182], [345, 188], [360, 194], [364, 230]]);
// Road furniture: screen x of a post by its age in frames, and the top of a sign standing there.
const ROAD_X = poly([[-24, 577], [-20, 534], [-16, 492], [-12, 450], [-8, 408], [-4, 368], [0, 329], [2, 310], [16, 188], [20, 156], [24, 125], [28, 96], [32, 68], [36, 42], [40, 17], [44, -7], [50, -42]]);
const ROAD_Y = poly([[-20, 116], [0, 124], [17, 130], [42, 137], [68, 142], [96, 146], [125, 149], [156, 152], [188, 155], [310, 161], [348, 163], [388, 164], [429, 167], [450, 168], [492, 169]]);
const roadAge = (t, lag) => { const p = 76.8, a = ((t * 384 - 40 - lag) % p + p) % p; return a > p - 24 ? a - p : a; };

const RALLY = {
  light: { cliff: ramp("1d2742 28324e 343a57 413f60 514a69 66566f"), roof: ramp("2a2440 6a3a44 8a4a48"), wall: ramp("8a7a86 c9a894 f0cfa4"), lamp: 0xffd27a, foam: 0xfff0d2, sea: 0x55607f, stone: ramp("2a3049 4a4a66 7a6a78 b99a8c"), haze: 0xf0a878 },
  dark: { cliff: ramp("080f2a 0c1a3e 10254f 143061 1a3d73 245088"), roof: ramp("080d24 14204a 1d2f60"), wall: ramp("1c3566 2c4f82 4a78a8"), lamp: 0xffc868, foam: 0xc8f6ff, sea: 0x123a78, stone: ramp("0a1534 16305e 28508a 5a9ac8"), haze: 0x2a90c0 },
};

function rallyStill(l, dark) {
  const p = RALLY[dark ? "dark" : "light"];
  // The hillside village, rebuilt as terraces under the tree line.
  const top = poly([[340, 147], [347, 141], [358, 139], [366, 134], [382, 131], [392, 127], [404, 127], [414, 130], [424, 124], [436, 123], [448, 124], [452, 128]]);
  const low = poly([[340, 150], [348, 158], [372, 161], [400, 157], [424, 150], [444, 146], [452, 140]]);
  for (let x = 340; x < 452; x++) for (let y = Math.round(top(x)); y < low(x) + 2 * noise(x / 2, 0, 601); y++) {
    const terrace = Math.abs((y + (x - 340) * 0.27) % 9) < 1.2 && noise(x / 8, y / 9, 602) > 0.3;
    l.set(x, y, terrace ? p.cliff[4] : shade(p.cliff, 0.08 + 0.72 * fbm(x / 9, y / 7, 603), x, y, 0.7));
  }
  // Switchback lane, stone walls and garden pines tie the terraces together.
  [[344, 160, 398, 158], [398, 158, 446, 149], [446, 149, 430, 139], [430, 139, 392, 146], [392, 146, 362, 152]].forEach(([a, b, d, e]) => { l.line(a, b, d, e, p.cliff[5]); l.line(a, b + 1, d, e + 1, p.cliff[0]); });
  for (let i = 0; i < 26; i++) {
    const x = Math.round(344 + 104 * hash(i, 0, 609)), y = Math.round(lerp(top(x) + 6, low(x), hash(i, 1, 609))), tall = 5 + Math.floor(4 * hash(i, 2, 609));
    for (let j = 0; j < tall; j++) l.rect(x - (j >> 2) - (j % 2), y - tall + j, 1 + 2 * ((j >> 2) + (j % 2)), 1, j % 2 ? p.cliff[0] : p.cliff[1]);
  }
  const house = (x, y, w, h, i) => {
    const lean = (hash(i, 1, 606) - 0.5) * 2.4, peak = x + w * (0.28 + 0.44 * hash(i, 2, 606)), rise = 4 + 3 * hash(i, 3, 606), tip = (hash(i, 4, 606) - 0.5) * 2.4;
    shape(l, [[x, y - 1], [x + w, y - 1 + tip * 0.4], [x + w + lean * 0.5, y + h], [x + lean * 0.5, y + h]], (px) => p.wall[px < x + w * 0.45 ? (dark ? 1 : 2) : px > x + w - 3 ? 0 : 1]);
    const cx = Math.round(x + w * (hash(i, 5, 606) > 0.5 ? 0.76 : 0.2)); l.rect(cx, y - rise - 1, 2, 4, p.roof[0]); l.set(cx, y - rise - 2, p.roof[2]);
    shape(l, [...drawn([[x - 2, y + 1], [lerp(x, peak, 0.5), y - rise * 0.42], [peak, y - rise]], 3), ...drawn([[peak, y - rise], [lerp(peak, x + w, 0.5), y - rise * 0.62 + 1], [x + w + 2, y + 1 + tip]], 3)], (px, py) => p.roof[px < peak - 1 ? 2 : (px + py * 2) % 5 === 0 ? 0 : i % 2 ? 1 : 0]);
    for (let q = 1, j = 0; q < w - 1; q += 3 + (hash(i, j, 607) > 0.7 ? 1 : 0), j++) { const up = hash(i, j, 608) > 0.6 ? 1 : 0; l.rect(x + q, y + 2 - up, 2, 2 + (hash(i, j, 609) > 0.7 ? 1 : 0), hash(x, q, 604) > 0.25 ? p.lamp : p.roof[1]); }
    l.rect(x - 1, y + h, w + 2, 1, p.cliff[0]); if (i % 3 === 0) l.rect(x + w, y + h - 2, 3, 2, p.cliff[1]);
  };
  [[424, 132, 9, 6], [436, 130, 9, 6], [408, 137, 8, 5], [395, 138, 9, 6], [418, 143, 10, 6], [432, 141, 9, 5], [381, 141, 8, 6], [403, 148, 10, 6], [367, 144, 8, 6], [388, 151, 9, 6], [353, 149, 8, 6], [373, 153, 9, 6]].forEach(([x, y, w, h], i) => house(x, y, w, h, i));
  // Chapel with a copper spire.
  l.rect(346, 143, 5, 12, p.wall[2]); l.rect(349, 143, 2, 12, p.wall[0]); for (let j = 0; j < 8; j++) l.rect(346 + (j >> 1) * 0.7, 142 - j, Math.max(1, 5 - (j >> 1) * 1.4), 1, dark ? 0x2a6a80 : 0x4f8a80); l.rect(347, 146, 2, 3, p.lamp);
  // Tunnel mouths at both ends of the viaduct.
  for (const [x, y, s] of [[73, 111, 1], [187, 125, -1]]) {
    for (let j = -10; j <= 1; j++) { const w = j < -5 ? Math.round(Math.sqrt(36 - (j + 5) ** 2)) + 2 : 8; for (let i = -w; i <= w; i++) l.set(x + i, y + j, p.stone[clamp(Math.floor(1.4 + 1.8 * hash((x + i) >> 1, y + j, 606) - (i * s < 0 ? 0 : 0.7)), 0, 3)]); }
    for (let j = -6; j <= 1; j++) l.rect(x - 4 + (j === -6 ? 1 : 0), y + j, 8 - (j === -6 ? 2 : 0), 1, j === 1 ? mix(0x1a1428, 0xffa850, 0.5) : j > -2 ? mix(0x1a1428, 0xffa850, 0.22) : 0x1a1428);
    l.set(x, y - 8, p.lamp); l.set(x, y - 9, 0xffa850);
  }
  // Lighthouse on the outer stack, keeper's hut beside it.
  for (let j = 0; j < 19; j++) { const w = j > 12 ? 3 : 2; for (let i = -w; i <= w; i++) l.set(303 + i, 118 + j, (j >> 2) % 2 ? (i < 0 ? (dark ? 0x9a3a4a : 0xd8504a) : dark ? 0x5a2440 : 0x9a3444) : i < 0 ? (dark ? 0xa8d8ee : 0xfff0d8) : dark ? 0x3f78a8 : 0xc9a6a0); }
  l.rect(300, 116, 7, 1, p.stone[0]); l.rect(301, 112, 5, 4, p.lamp); l.rect(303, 112, 1, 4, 0xfff6d8); l.rect(300, 111, 7, 1, p.stone[0]); l.rect(301, 110, 5, 1, dark ? 0x9a3a4a : 0xd8504a); l.set(303, 109, p.stone[0]);
  l.rect(308, 134, 7, 5, p.wall[1]); l.rect(307, 133, 9, 1, p.roof[2]); l.rect(308, 132, 7, 1, p.roof[1]); l.rect(310, 135, 2, 2, p.lamp);
  // Rock behind the falls.
  for (let y = 86; y < 170; y++) { const x = 484 - (y > 126 ? 9 : 0) - (y - 86) * 0.05; for (let i = -7; i <= 8; i++) if (Math.abs(i) < 5 + 3 * noise(y / 5, i < 0 ? 0 : 9, 607)) l.set(x + i, y, shade(p.cliff, 0.05 + 0.35 * noise((x + i) / 3, y / 6, 608), x, y, 0.5)); }
}

// ---- the guardrail and its signs: fifty posts, each knocked about in its own way, scrolling with the road
const RAIL = bend([[-20, 142], [2, 150], [20, 156], [40, 161], [60, 166], [80, 170], [100, 173], [120, 175.4], [140, 177], [380, 191.6], [400, 192.4], [420, 193.2], [440, 194], [460, 195], [480, 195.4], [512, 196.4], [560, 198]]);
const STEEL = {
  light: { near: ramp("c49383 565a70 3f4054 262c44 1c243a 3f4054 161b30 12162a"), lit: ramp("dcb294 726e70 5d5b61 474a50 3f434b 5d5b61 363a42 2c3038"), rust: 0xa65a3c, grass: ramp("1c2438 3a4048 6a6550 c49a68"), tar: 0x35334a, paint: 0xedaa75, sign: ramp("1a1c30 c8742a ffa842 ffc86a fff0b0"), post: ramp("1a1e34 3a3e58 6a6478") },
  dark: { near: ramp("4a90c0 24487c 1a3462 0e2044 0a1836 1a3462 081228 060e20"), lit: ramp("6fb0d0 3d6484 2c4c6c 203a56 1c334c 2c4c6c 162a40 122234"), rust: 0x7a4a52, grass: ramp("071026 12304c 1f5270 5aa8c8"), tar: 0x0f1a3c, paint: 0x84d8f4, sign: ramp("060c24 b8682a ffa842 ffc264 ffe8a0"), post: ramp("060d22 14284c 2c5480") },
};
// Ten signs in a loop: tilt, then how far each corner has been pushed, then the damage it carries.
const SIGNS = [
  [-0.07, [[-1, -0.6], [1.6, -1.4], [0.4, 1], [-0.6, 0.6]], "fold"], [0.05, [[-0.4, -1.4], [0.8, 0], [1.4, 1.2], [-1.4, 0]], "rust"],
  [0.08, [[-1.4, 0], [0.4, -1], [1, 0.4], [-0.4, 1.4]], "dent"], [-0.04, [[0, -0.8], [1.4, -0.8], [0.2, 1.4], [-1.2, 0.4]], "sticker"],
  [0.03, [[-0.8, -1.2], [1, 0.4], [1.4, 0.6], [-0.2, 0.8]], "scrape"], [-0.09, [[-1.2, 0.2], [0.8, -1.4], [0.6, 0.8], [-1, 1]], "fold"],
  [0.06, [[-0.2, -1], [1.4, 0.2], [0.8, 1.4], [-1.4, 0.8]], "sticker"], [-0.05, [[-1, -1], [0.6, -0.4], [1.2, 0.8], [-0.4, 0.2]], "dent"],
  [0.1, [[-0.6, 0], [0.2, -1.6], [1.6, 0.8], [-0.8, 1.2]], "rust"], [-0.02, [[-1.4, -0.4], [1.2, -1], [0.2, 0.6], [-0.6, 1.4]], "scrape"],
];
function roadSign(c, x, y, look, dark) {
  const { sign, post, rust } = STEEL[dark ? "dark" : "light"], [tilt, push, harm] = SIGNS[look], cos = Math.cos(tilt), sin = Math.sin(tilt);
  const at = (a, b) => [x + a * cos - b * sin, y + a * sin + b * cos], plate = (r, k) => {
    const q = [[-r, -r], [r, -r], [r, r], [-r, r]].map(([a, b], i) => [a + push[i][0] * k, b + push[i][1] * k]), out = [];
    // A folded corner is really gone from the outline.
    if (harm === "fold") q.splice(1, 1, [q[1][0] - 7, q[1][1]], [q[1][0], q[1][1] + 7]);
    q.forEach((p1, i) => { const p2 = q[(i + 1) % q.length], bow = [0.5, -0.4, 0.6, -0.3][(i + look) % 4]; out.push(at(...p1), at((p1[0] + p2[0]) / 2 + (i % 2 ? bow : 0), (p1[1] + p2[1]) / 2 + (i % 2 ? 0 : bow))); });
    return out;
  };
  for (const [dx, lean] of [[-3, -0.6], [3.4, 0.8]]) { stroke(c, [[x + dx, y + 8, 1.2], [x + dx + lean, y + 31, 1.4]], post[0]); stroke(c, [[x + dx - 0.6, y + 12, 0.4], [x + dx + lean - 0.6, y + 28, 0.4]], post[2]); }
  shape(c, plate(12.4, 1), sign[0]);
  shape(c, plate(10.9, 1), (px, py) => { const u = ((px - x) * cos + (py - y) * sin) / 11, v = ((py - y) * cos - (px - x) * sin) / 11; return sign[v < -0.84 ? 4 : u > 0.86 || v > 0.86 ? 1 : v < -0.5 && u < 0.1 ? 3 : 2]; });
  // The chevron was cut from tape by hand: arms of different weight, a blunt point.
  shape(c, [[-7.4, -8], [-1, -8.4], [4.4, -3.2], [8, 0.4], [3.6, 4.6], [-0.6, 8.2], [-7, 7.8], [-2.8, 3.6], [0.6, 0.2], [-3.2, -4]].map(([a, b], i) => at(a + 0.5 * Math.sin(i * 2.3 + look), b + 0.5 * Math.cos(i * 1.7 + look))), sign[0]);
  for (const [a, b] of [[-9, -9.4], [9.2, -9], [9, 9.2], [-9.2, 9]]) { const [px, py] = at(a, b); c.set(px, py, post[2]); c.set(px + 1, py + 1, sign[1]); }
  if (harm === "fold") { shape(c, [at(11.6, -4), at(4.4, -11.4), at(4.8, -4.4)], sign[1]); shape(c, [at(10.2, -5), at(5.4, -10), at(5.6, -5.2)], sign[4]); }
  if (harm === "rust") for (const [a, b, long] of [[-8.4, -8.6, 7], [6, -9.4, 5], [1.6, 8, 4]]) for (let q = 0; q < long; q++) { const [px, py] = at(a + (q > 3 ? 1 : 0), b + q); c.set(px, py, rust); if (q < 3) c.set(px + 1, py, rust, 0.6); }
  if (harm === "dent") { const [px, py] = at(-5, 1); c.disk(px, py, 2.6, sign[1]); c.disk(px - 1, py - 1, 1.4, sign[4]); }
  if (harm === "sticker") { const [px, py] = at(6, 6.6); c.disk(px, py, 2.8, 0x3f9ab0); c.rect(px - 1, py - 1, 3, 1, 0xf6f2e8); c.set(px, py + 1, 0xf6f2e8); }
  if (harm === "scrape") for (const [a, b, d, e] of [[-8, 5, 2, 7.4], [-6, -6, -1, -4.4], [3, -7, 8, -5.6]]) c.line(...at(a, b), ...at(d, e), sign[4], 0.75);
}
// Place the visible posts for this frame: [id, screen x, rail height there].
function railPosts(t) {
  const out = [];
  for (let n = 0; n < 50; n++) {
    let age = ((t * 384 - 40 - n * 7.68) % 384 + 384) % 384; if (age > 350) age -= 384;
    if (age > -23.9 && age < 49) { const x = ROAD_X(age) + 10; out.push([n, x, RAIL(x) + 3.2 * hash(n, 0, 1011) - 1.8]); }
  }
  return out.sort((a, b) => a[1] - b[1]);
}
function guardrail(c, t, dark, X, hides) {
  const steel = STEEL[dark ? "dark" : "light"], posts = railPosts(t), free = (x) => (x < 256 ? 1 - smooth(112 + X, 136 + X, x) : smooth(366 + X, 386 + X, x));
  for (let i = 0; i + 1 < posts.length; i++) {
    const [n, x0, y0] = posts[i], [, x1, y1] = posts[i + 1], slump = 3.4 * hash(n, 1, 1011) - 0.8, dent = hash(n, 2, 1011) > 0.55 ? 0.2 + 0.6 * hash(n, 3, 1011) : -1;
    for (let x = Math.max(0, Math.ceil(x0)); x < Math.min(512, x1); x++) {
      const k = free(x), f = (x - x0) / (x1 - x0), old = Math.round(RAIL(x)); if (k <= 0) continue;
      const crease = dent > 0 ? 2.4 * Math.max(0, 1 - Math.abs(f - dent) / 0.09) : 0, top = Math.round(old + k * (lerp(y0 - RAIL(x0), y1 - RAIL(x1), f) + slump * Math.sin(Math.PI * f) + crease)), tone = x < 256 ? steel.near : steel.lit, cell = Math.floor(f * 34);
      const put = (y, v, a) => { if (!hides(x, y)) c.set(x, y, v, a); };
      const above = c.get(x, old - 1); for (let y = old; y < top; y++) put(y, above);
      for (let j = 0; j < 8; j++) {
        const seam = f < 0.05 || f > 0.96, stain = (f < 0.13 || (dent > 0 && Math.abs(f - dent) < 0.06)) && hash(cell >> 2, n * 9 + (j >> 1), 1021) > 0.3;
        put(top + j, stain ? mix(tone[j], steel.rust, 0.6) : seam ? tone[Math.min(7, j + 2)] : tone[j]);
      }
      if (n % 9 === 4 && f > 0.24 && f < 0.72) for (let j = 1; j < 6; j++) put(top + j, ((x - Math.round(x0) + j) >> 2) % 2 ? mix(0xd8504a, tone[2], 0.25) : mix(0xf0e6dc, tone[2], 0.25), 0.85);
      // Road edge: the painted line has been driven over, patched and driven over again.
      const gone = noise((n * 60 - f * 60) / 8, 3, 1031);
      if (gone > 0.72) { put(old + 18, steel.tar, 0.8); put(old + 19, steel.tar, 0.8); }
    }
    // Tufts that the mower cannot reach.
    for (let q = 0; q < 2; q++) {
      const f = hash(n, 10 + q, 1041), x = Math.round(lerp(x0, x1, f)); if (x < 0 || x > 511 || free(x) < 0.5) continue;
      const foot = Math.round(RAIL(x)) + 13, tall = 4 + Math.floor(6 * hash(n, 20 + q, 1041));
      for (let b = -3; b <= 3; b++) { const h = tall * (1 - Math.abs(b) / 5) * (0.6 + 0.6 * hash(n * 7 + q, b, 1043)), lean = b * 0.5 - 1.4; for (let j = 0; j < h; j++) { const px = x + b + Math.round(lean * (j / h) ** 2), py = foot - j; if (!hides(px, py)) c.set(px, py, steel.grass[j > h - 2 ? 3 : j > h * 0.5 ? 2 : 1]); } }
    }
  }
  for (const [n, x, y] of posts) {
    if (x < -4 || x > 516 || free(x) < 0.3) continue;
    const lean = 3 * hash(n, 4, 1011) - 1.5, foot = RAIL(x) + 14, top = y - 1 - 2.4 * hash(n, 5, 1011), tone = x < 256 ? steel.post : [steel.post[0], steel.lit[3], steel.lit[1]];
    for (let py = Math.round(top); py <= foot; py++) { const cx = Math.round(x + lean * (foot - py) / 14); for (let q = -2; q <= 2; q++) if (!hides(cx + q, py)) c.set(cx + q, py, tone[q < -1 ? 2 : q < 1 ? 1 : 0]); }
    if (hash(n, 6, 1011) > 0.14) for (let j = 0; j < 5; j++) for (let q = -2; q <= 2; q++) { const px = Math.round(x + lean * 0.8 + q), py = Math.round(y + 1 + j + q * lean * 0.12); if (!hides(px, py)) c.set(px, py, j < 2 ? (q === 2 ? 0xffb84a : 0xffe08a) : j < 4 ? 0xff9a3c : 0xc8602c); }
  }
}

const FAN_COATS = [0xe8503f, 0xf0b03c, 0x3f9ab0, 0x7ab060, 0xb060a0, 0xf4e6cc];
// One roadside figure behind the rail: x centre, y rail top.
function roadside(c, x, y, i, beat, dark) {
  const night = 0x0e2450, k = dark ? 0.42 : 0.12, col = (v) => mix(v, night, k), coat = col(FAN_COATS[i % 6]), kind = i % 4, up = (beat + i) % 4 < 2 ? 1 : 0;
  c.rect(x - 3, y - 8 - up, 7, 8 + up, 0x14182c); c.rect(x - 2, y - 7 - up, 5, 7 + up, coat); c.rect(x + 1, y - 7 - up, 2, 7 + up, mix(coat, 0, 0.25));
  c.rect(x - 2, y - 13 - up, 5, 6, 0x14182c); c.rect(x - 1, y - 11 - up, 4, 3, col(0xf0b890)); c.rect(x - 2, y - 13 - up, 5, 2, col(FAN_COATS[(i + 2) % 6]));
  c.set(x + 2, y - 10 - up, 0x14182c); if (up) c.rect(x + 1, y - 9 - up, 2, 1, 0x7a2430);
  if (kind === 0) { c.line(x + 4, y - 5, x + 4, y - 18, 0x14182c); c.rect(x - 1, y - 21, 11, 1, col(0xd8504a)); c.rect(x - 3, y - 20, 15, 1, col(0xf4e6cc)); c.rect(x - 4, y - 19, 17, 2, col(0xd8504a)); }
  else if (kind === 1) { c.line(x + 4, y - 4, x + 7, y - 20, 0x14182c); for (let q = 0; q < 10; q++) for (let j = 0; j < 7; j++) c.set(x + 8 + q, y - 20 + j + Math.round(1.3 * Math.sin(q * 0.8 - beat * 1.6)), ((q >> 1) + (j >> 1)) % 2 ? 0xf6f2e8 : 0x1a1c30); }
  else if (kind === 2) for (const s of [-1, 1]) { c.line(x + s * 3, y - 6 - up, x + s * 5, y - 12 - up * 3, coat); c.set(x + s * 5, y - 13 - up * 3, col(0xf0b890)); }
  else { c.rect(x + 3, y - 11, 4, 3, 0x14182c); c.rect(x + 7, y - 10, 2, 2, col(0x8fd0e0)); }
}
function sheep(c, x, y, beat, dark) {
  const w = dark ? 0x9fb8dc : 0xf4e2cc, s = dark ? 0x5a78ac : 0xb99a98, k = 0x1c1a30, nod = beat % 6 < 2 ? 1 : 0;
  c.rect(x - 6, y - 8, 12, 7, w); c.rect(x - 7, y - 7, 14, 5, w); c.rect(x - 6, y - 3, 12, 2, s); for (let i = 0; i < 5; i++) c.set(x - 5 + i * 2 + (i & 1), y - 6 + (i % 3), s);
  c.rect(x + 5, y - 11 + nod, 5, 6, k); c.rect(x + 4, y - 12 + nod, 4, 2, w); c.set(x + 8, y - 9 + nod, 0xffe8b0); c.rect(x + 3, y - 10 + nod, 2, 1, k);
}

const RIVAL_BODY = [[1, 13], [4, 10], [17, 9], [25, 2], [43, 2], [53, 9], [66, 11], [71, 15], [71, 21], [2, 21]];
function rival(c, x, y, t, dark) {
  const blue = dark ? ramp("0f2260 1f49a8 3a78e0 8fc4ff") : ramp("1a2a68 2a58b0 4a86d8 a9d0f0"), k = 0x0a0d1e, w = (px, py) => [x + px, y + py + px * 0.2];
  const cel = (pts, v) => shape(c, pts, v, w);
  for (let i = 0; i < 74; i++) c.set(...w(i, 24), k, 0.7), c.set(...w(i, 25), k, 0.5);
  cel(RIVAL_BODY.map(([a, b]) => [a + (a > 36 ? 1 : -1), b + (b > 12 ? 1 : -1)]), k); cel(RIVAL_BODY, blue[1]);
  cel([[4, 10], [17, 9], [53, 9], [66, 11], [70, 13], [3, 13]], blue[2]); cel([[25, 2], [43, 2], [44, 4], [23, 4]], blue[3]); cel([[2, 18], [71, 18], [71, 21], [2, 21]], blue[0]);
  cel([[20, 9], [26, 4], [32, 4], [32, 9]], dark ? 0x1a3a70 : 0x34406a); cel([[34, 4], [42, 4], [49, 9], [34, 9]], dark ? 0x2a5aa0 : 0x5a6a90); cel([[42, 4], [44, 4], [51, 9], [49, 9]], dark ? 0x9fe4ff : 0xf6d8b0);
  cel([[27, 10], [33, 10], [25, 21], [19, 21]], 0xffd24a); cel([[35, 10], [37, 10], [29, 21], [27, 21]], 0xfff4d8);
  cel([[0, 5], [10, 5], [10, 7], [0, 7]], k); cel([[0, 4], [10, 4], [10, 5], [0, 5]], blue[3]); cel([[5, 7], [7, 7], [8, 10], [6, 10]], k);
  cel([[1, 13], [5, 13], [5, 16], [1, 16]], 0xff5a40); cel([[65, 13], [70, 14], [71, 17], [65, 17]], 0xfff6c8);
  const spin = TAU * phase(t, 72);
  for (const wx of [15, 56]) { const [hx, hy] = w(wx, 20); c.disk(hx, hy, 6.4, k); c.disk(hx, hy, 3.6, 0x4a4258); for (let q = 0; q < 4; q++) c.line(hx, hy, hx + 3 * Math.cos(spin + q * TAU / 4), hy + 3 * Math.sin(spin + q * TAU / 4), 0xffd24a); c.set(hx, hy, 0xfff4d8); }
}

function rally(c, dark, t) {
  const p = RALLY[dark ? "dark" : "light"], X = Math.round(tracked(CAR_X, t * 384)) - 88, Y = Math.round(tracked(CAR_Y, t * 384)) - 72, slow = Math.floor(t * 96), fall = Math.floor(t * 1536), rotor = Math.floor(t * 360);
  const carHides = (x, y) => x > 164 + X && x < 366 + X && y >= CAR_TOP(x - X) + Y;
  const signs = [0, 7.68].map((lag) => { const x = Math.round(ROAD_X(roadAge(t, lag))); return [x, Math.round(ROAD_Y(x))]; });
  const signHides = (x, y) => signs.some(([sx, sy]) => x > sx - 3 && x < sx + 23 && y > sy - 3 && (y < sy + 23 || (x > sx + 7 && x < sx + 14)));

  behind(c, 270, 100, 240, 88, (v, x, y) => carHides(x, y) || signHides(x, y) || (y > 160 && luma(v) < (dark ? 0.09 : 0.2)), () => {
    still(c, "rally" + dark, (l) => { rallyStill(l, dark); });
    // Two-step falls down the right-hand cliff, spray where they land.
    for (let y = 92; y < 170; y++) {
      const low = y > 128, into = low ? (y - 128) / 41 : (y - 92) / 36, x = (low ? 474 : 483) - into * 1.6 + 0.8 * Math.sin(y / 7), w = low ? 1.4 + 2.6 * into : 0.6 + 1.5 * into;
      for (let i = -Math.round(w); i <= Math.round(w); i++) {
        const strand = hash(i + 9, low ? 1 : 0, 610), n = hash(i + 9, ((Math.floor(y - fall * [0.75, 1, 1.25][Math.floor(strand * 3)]) % 24) + 24) % 24 >> 2, 611);
        if (Math.abs(i) >= w - 0.4 && n < 0.45) continue;
        c.set(x + i, y, mix(p.foam, dark ? 0x2f6fae : 0x8a7f9e, clamp(0.15 + 0.75 * n + 0.2 * strand)));
      }
    }
    for (let i = 0; i < 9; i++) c.set(484 - i * 1.3, 128 + Math.round(0.14 * i * i * 0.3), p.foam, 0.9 - i * 0.05);
    for (let i = 0; i < 10; i++) { const k = phase(t, 12, i / 10); c.disk(472 + (hash(i, 0, 612) - 0.5) * 18 * (0.4 + k), 169 - 7 * k, 1 + 1.6 * k, p.foam, 0.36 * (1 - k)); }
    // Someone drives home along the terraces.
    const k = phase(t, 2), [hx, hy] = glide([[352, 158], [376, 161], [402, 156], [424, 151], [444, 148], [428, 139], [412, 145]], k); if (k > 0.03 && k < 0.97) { c.rect(hx, hy, 2, 1, 0xfff4c8); c.set(hx - 1, hy, 0xff6a4a); }
    // Trawler noses into the right-hand channel, thinks better of it and turns back.
    {
      const [go, face, way] = trip(t, 0.01, 0.47, 0.56, 0.99), x = Math.round(526 - 76 * go), y = 174 + Math.round(1.2 * sine(t, 9)), tilt = Math.round(sine(t, 9, 0.2)), astern = Math.sign(face);
      const hull = dark ? 0x2a4a8a : 0x3a5a7a, white = dark ? 0xa8d0ec : 0xf6e2c8;
      turned(c, x - 13, y - 12, 28, 17, face, (l) => {
        for (let j = 0; j < 5; j++) l.rect(1 + j, 12 + j, 26 - j * 2, 1, j ? hull : white); l.rect(21, 11 - (tilt > 0 ? 0 : 1), 6, 1, hull); l.rect(1, 10, 3, 2, hull);
        l.rect(5, 6, 9, 6, white); l.rect(6, 7, 7, 2, p.lamp); l.rect(4, 5, 11, 1, 0xc84a44); l.line(18, 1, 18, 12, 0x2a2440); l.line(18, 2, 26, 10, 0x2a2440); l.set(18, 0, 0xff7a4a);
      });
      c.rect(x - 2 - astern * (12 + (slow & 1)), y + 4, 6, 1, p.foam, Math.max(0.4, way)); c.rect(x - 2 + astern * 12, y + 4, 5, 1, p.foam, 0.7 * way); for (let i = 0; i < 4; i++) c.rect(x - 1 + astern * (17 + i * 5), y + 5, 3, 1, p.foam, way * (0.6 - i * 0.13));
      if (go && sine(t, 9, 0.35) > 0.6) for (let i = 0; i < 5; i++) c.set(x - astern * (14 + i), y + 1 - (i * 3) % 5, p.foam, way);
    }
    // Seas break over the lighthouse rock; a moored skiff takes the place of the stray boulder.
    for (let q = 0; q < 2; q++) { const k2 = phase(t, 6, q * 0.5), e = Math.sin(Math.PI * clamp(k2 / 0.4)); if (k2 < 0.4) for (let i = 0; i < 16; i++) c.set((q ? 313 : 294) + (hash(i, q, 613) - 0.5) * 13, 155 - e * 11 * hash(i, q + 2, 613), p.foam, 1 - k2 * 1.6); }
    c.rect(291, 155, 27, 1, p.foam, 0.6 + 0.2 * Math.round(sine(t, 6)));
    const by = Math.round(0.8 * sine(t, 10)); c.rect(279, 153, 11, 6, dark ? 0x5fd8ee : 0xffd98f); c.rect(278, 155 + by, 13, 1, dark ? 0xc8f6ff : 0xfff0d2); c.rect(279, 156 + by, 11, 2, dark ? 0x1f3f7a : 0x7a3a48); c.line(284, 146 + by, 284, 155 + by, 0x2a2440); shape(c, [[285, 147 + by], [290, 154 + by], [285, 154 + by]], dark ? 0xa8d8ee : 0xfff0d8);
    for (let i = 0; i < 4; i++) { const a = TAU * phase(t, 2, i * 0.21); bird(c, Math.round(302 + (17 + i * 3) * Math.cos(a)), Math.round(112 + i * 3 + 6 * Math.sin(a)), Math.floor(t * 128 + i), dark ? 0xd8f4ff : 0x3a2a48, i % 2 === 0); }
    // The lamp turns once every twelve seconds.
    const a = TAU * phase(t, 3), reach = Math.cos(a) * 54, near = Math.sin(a);
    for (let q = 3; q < Math.abs(reach); q++) for (let j = -q * 0.07; j <= q * 0.07; j++) c.set(303 + Math.sign(reach) * q, 114 + j, 0xfff2c0, (dark ? 0.55 : 0.4) * (1 - q / 56));
    if (near > 0.8) { c.rect(300, 113, 7, 2, 0xffffff); c.rect(302, 111, 3, 6, 0xffffff); }
  });

  // Viaduct traffic, tunnel to tunnel.
  [[1, 0.02, 0], [1, 0.31, 1], [-1, 0.12, 0], [1, 0.55, 2], [-1, 0.47, 1], [-1, 0.74, 2], [1, 0.8, 0]].forEach(([dir, at, kind], i) => {
    const k = event(t, at, 0.38);
    if (k < 0) return;
    const long = [6, 13, 9][kind], x = Math.round(dir > 0 ? 70 + 119 * k : 189 - 119 * k), y = Math.round(110 + (x - 76) * 0.12) - (dir > 0 ? 0 : 1), tone = mix([0xd8504a, 0xf0e2c8, 0x3f8a9a, 0xe0a040][(i + kind) % 4], dark ? 0x0e2450 : 0x4a4060, 0.3);
    for (let q = 0; q < long; q++) { const px = x + q - (long >> 1); if (px < 72 || px > 187) continue; const h = kind === 1 ? 5 : kind === 2 ? (q > 6 === dir > 0 ? 3 : 5) : q > 0 && q < 5 ? 3 : 2; c.rect(px, y - h, 1, h, tone); if (h > 2 && q % 2) c.set(px, y - h + 1, kind === 2 && h === 5 ? tone : 0xffe0a0); c.set(px, y - 1, q % 4 === 1 ? 0x14182c : tone); }
    const nose = x + dir * ((long >> 1) + 1), tail = x - dir * ((long >> 1) + 1);
    if (nose > 77 && nose < 183) { c.set(nose, y - 2, 0xfff6d0); for (let q = 1; q < 6; q++) c.set(nose + dir * q, y - 1, 0xffe09a, 0.6 - q * 0.09); }
    if (tail > 77 && tail < 183) c.set(tail, y - 2, 0xff5a40);
  });

  // Television helicopter keeps the leader in frame.
  {
    const x = Math.round(402 + 30 * sine(t)), y = Math.round(58 + 6 * sine(t, 2, 0.15)), red = dark ? 0xb83a50 : 0xd84a40, white = dark ? 0xc8e4f4 : 0xfff0d8, k = dark ? 0x0a1230 : 0x2a2440;
    if (dark) for (let q = 0; q < 56; q++) { const w = 1 + q * 0.2, cx = x - 9 - q * 1.05; c.rect(Math.round(cx - w), y + 8 + q, Math.round(2 * w), 1, 0xbfeeff, 0.3 * (1 - Math.floor(q / 7) / 8)); }
    shape(c, [[x - 12, y], [x - 8, y - 4], [x + 3, y - 5], [x + 9, y - 1], [x + 8, y + 4], [x - 7, y + 5], [x - 12, y + 3]], k);
    shape(c, [[x - 11, y], [x - 7, y - 3], [x + 3, y - 4], [x + 8, y - 1], [x + 7, y + 3], [x - 7, y + 4], [x - 11, y + 3]], white);
    c.rect(x - 9, y + 2, 17, 2, red); c.rect(x - 10, y - 1, 5, 3, dark ? 0x5fc8e8 : 0x5a7a9a); c.rect(x - 9, y - 2, 4, 1, 0xdff6ff); c.rect(x - 3, y - 2, 4, 3, dark ? 0x3a78a8 : 0x4a5a80);
    c.rect(x + 8, y - 1, 15, 2, white); c.rect(x + 8, y + 1, 11, 1, red); c.rect(x + 21, y - 5, 3, 7, red); const tr = rotor & 1; c.line(x + 23 - (tr ? 0 : 2), y - 5 + (tr ? -2 : 0), x + 23 + (tr ? 0 : 2), y - 5 + (tr ? 2 : 0), k);
    c.line(x - 9, y + 7, x + 6, y + 7, k); c.line(x - 5, y + 5, x - 6, y + 7, k); c.line(x + 3, y + 4, x + 4, y + 7, k); c.rect(x - 11, y + 4, 4, 3, k); c.set(x - 12, y + 5, dark ? 0xffffff : 0x9fd0e0);
    c.rect(x - 1, y - 7, 2, 3, k); const span = [20, 13, 17, 9][rotor & 3]; c.rect(x - 20, y - 8, 40, 1, k, 0.5); c.rect(x - span, y - 8, span * 2, 1, k, 0.4); c.rect(x - (span >> 1), y - 8, span, 1, white, 0.35);
    if (phase(t, 16) < 0.4) c.set(x + 23, y - 6, 0xff6a4a);
  }

  // The film cuts the lower headlight beam short whenever the car drifts left: carry it to the edge.
  for (let x = 520 + X; x < 512; x++) for (let y = 233 + Y + Math.round((x - 520 - X) * 0.2), end = 248 + Y + (x - 520 - X) * 0.27; y < end; y++) if (x > 520 + X || y < 241 + Y) c.set(x, y, 0xffe8a3, 0.17);

  // Signs stand on their own posts; the hero car passes in front.
  for (const [n, x] of railPosts(t)) if (n % 10 < 2 && x > -16 && x < 528) {
    const sx = Math.round(x - 0.4), sy = Math.round(ROAD_Y(x - 10) + 8.6);
    behind(c, sx - 17, sy - 17, 34, 50, (v, px, py) => carHides(px, py) || py > RAIL(px) + 6, () => roadSign(c, sx, sy, (n % 10) + 2 * Math.floor(n / 10), dark));
  }
  // Fans, flags and unimpressed sheep behind the rail, passing at road speed.
  for (let lap = 0; lap < 9; lap++) {
    const lag = [21, 23.4, 25.6, 28.6, 31, 43, 45.4, 47.6, 50][lap], age = roadAge(t, lag), x = Math.round(ROAD_X(age));
    if (age < -21 || age > 46) continue;
    const turn = ((Math.round((t * 384 - 40 - lag - age) / 76.8) % 5) + 5) % 5, y = Math.round(ROAD_Y(x - 10)) + 27, flock = lap > 4;
    if (flock && turn % 2) continue;
    behind(c, x - 9, y - 23, 30, 24, (v, px, py) => carHides(px, py) || signHides(px, py), () => { if (flock) { if (lap < 8) sheep(c, x, y, slow + lap, dark); } else roadside(c, x, y, lap + turn * 2, Math.floor(t * 64), dark); });
  }

  guardrail(c, t, dark, X, carHides);

  // A blue rival closes in twice, then loses the line in the spray.
  {
    const x = Math.round(track(t, [[0.1, -96], [0.33, 14], [0.41, 22], [0.57, -96], [0.6, -96], [0.78, 4], [0.84, 10], [0.99, -96]])), y = 170 + Math.round(0.6 * sine(t, 48));
    if (x > -80) {
      for (let q = 0; q < 46; q++) for (let j = -q * 0.1; j <= q * 0.13; j++) if (x + 72 + q < 164 + X) c.set(x + 72 + q, y + 30 + q * 0.2 + j, 0xffeeb0, (dark ? 0.32 : 0.22) * (1 - q / 46));
      rival(c, x, y, t, dark);
      for (let i = 0; i < 18; i++) { const q = phase(t, 48, hash(i, 0, 621)), wx = i % 2 ? 9 : 50; c.rect(x + wx - 16 * q, y + 25 + wx * 0.2 - 9 * q * (1.4 - q) * hash(i, 1, 621), 2, 1, p.foam, 1 - q); }
    }
  }

  // Details that ride on the hero car: whip aerial, wiper, exhaust pops, and sheets of water off the tyres.
  {
    const at = (x, y) => [x + X, y + Y], whip = sine(t, 24) * 1.5;
    for (let q = 0; q < 15; q++) { const [x, y] = at(231 - q * q * 0.05 - whip * q / 15, 156 - q); c.set(x, y, 0x14101e); if (q > 10) { c.rect(x - 5 - Math.round(whip), y, 5, 1, q % 2 ? 0xffd24a : 0xf6f2e8); } }
    const sweep = 0.5 - 0.5 * Math.cos(TAU * phase(t, 16)), [wx, wy] = at(293, 182), a = lerp(3.25, 4.02, sweep); for (let q = 4; q < 20; q++) c.set(wx + Math.cos(a) * q * 1.15, wy + Math.sin(a) * q, 0x0c0a16);
    for (const s of [0.055, 0.21, 0.37, 0.49, 0.71, 0.88]) { const k = event(t, s, 0.015); if (k < 0) continue; const [x, y] = at(171, 214), n = 9 * Math.sin(Math.PI * k); for (let q = 0; q < n; q++) for (let j = -2 + q / 4; j <= 2 - q / 4; j++) c.set(x - q, y + j, q < 3 ? 0xfff6d0 : q < 6 ? 0xffb03c : 0xf0602c); }
    // Water peels off in ballistic beads and torn sheets. Pixels here already change every frame.
    for (const [ox, oy, long, high, n] of [[186, 222, 70, 21, 34], [276, 229, 40, 12, 16]]) for (let i = 0; i < n; i++) {
      const k = phase(t, 40 + (i % 5) * 4, hash(i, ox, 622)), v = 0.45 + 0.55 * hash(i, ox, 623), [x, y] = at(ox - long * v * k, oy - high * v * 4 * k * (1 - k) * (0.4 + 0.6 * hash(i, ox, 624)) + 5 * k);
      c.rect(x, y, k < 0.5 ? 3 : 2, i % 3 ? 1 : 2, i % 4 ? p.foam : dark ? 0x7ad4f0 : 0xf0c89a, 0.95 - 0.7 * k);
    }
    for (let i = 0; i < 3; i++) {
      const k = phase(t, 32, i / 3); let last = null;
      for (let q = 0; q <= 12; q++) { const u = q / 12, [x, y] = at(190 - (18 + 44 * k) * u, 225 - (6 + 15 * k) * Math.sin(Math.PI * u) * (1 - 0.35 * u)); if (last) c.line(last[0], last[1], x, y, p.foam, 0.8 * (1 - k)); if (q % 3 === 1) c.line(x, y, x + 3, y + 4, p.foam, 0.4 * (1 - k)); last = [x, y]; }
    }
  }
  // Leaves torn off the hillside tumble across the lens side of the road.
  for (let i = 0; i < 9; i++) {
    const k = phase(t, 3 + (i % 3), hash(i, 0, 631)), x = 530 - 560 * k, y = 188 + 82 * hash(i, 1, 631) + 13 * Math.sin(k * 13 + i) + 12 * k, turn = Math.floor(k * 26 + i) & 3, tone = dark ? [0x5f8ac8, 0x9a7a5a, 0x3f9a9a][i % 3] : [0xd9713c, 0xe8b04a, 0x9a4a3a][i % 3];
    if (carHides(x, y) && i % 3) continue;
    if (turn === 0) c.rect(x, y, 4, 2, tone); else if (turn === 1) { c.rect(x + 1, y - 1, 2, 3, tone); c.set(x, y + 1, tone); } else if (turn === 2) c.rect(x, y, 4, 1, mix(tone, 0xffffff, 0.3)); else { c.rect(x, y - 1, 2, 3, tone); c.set(x + 2, y - 1, tone); }
  }
}

const SCENES = {
  "aurora-watch": aurora,
  "christmas-village": christmas,
  "bookshop-rain": bookshop,
  "port-aster": port,
  "tempest-run": rally,
};

export function enhance(slug, c, mode, t) {
  SCENES[slug]?.(c, mode === "dark", phase(t));
}
