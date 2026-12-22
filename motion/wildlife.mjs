// Wildlife paintings: Glass Reef, Jelly Nook, Pearl Abyss, Cloudwake and Dragon Pass.
// enhance() mutates one RGB frame. Every moving value is a function of the loop phase t, built
// from whole cycles or wrapped conveyors, so t = 1 paints the same pixels as t = 0.
import { canvas, mix, phase, sine } from "./pixel.mjs";

const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const ramp = (s) => s.split(" ").map((c) => parseInt(c, 16));
const pick = (r, v) => r[clamp(Math.floor(v * r.length), 0, r.length - 1)];
// A visit: 0 outside [a, b], easing to 1 inside. Wraps around the loop.
const visit = (t, a, b, ease = 0.02) => {
  const p = phase(t - a);
  const n = phase(b - a);
  return p > n ? 0 : smooth(0, ease, p) * smooth(0, ease, n - p);
};

// A band of mist stays in its place: it grows, drifts a few pixels with the wind and thins out. Returns [shift, size].
const wisp = (t, start, reach) => {
  const u = phase(t + start);
  return [reach * (u - 0.5), Math.sin(Math.PI * u)];
};

function hash(x, y, s) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x, y, s) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let u = x - ix, v = y - iy;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  return lerp(lerp(hash(ix, iy, s), hash(ix + 1, iy, s), u), lerp(hash(ix, iy + 1, s), hash(ix + 1, iy + 1, s), u), v);
}
// Angular 1D noise in [-1, 1] for broken stone edges.
const jag = (v, s) => lerp(hash(Math.floor(v), 7, s), hash(Math.floor(v) + 1, 7, s), v - Math.floor(v)) * 2 - 1;
// Nearest cell and the distance to its border: flat stone facets with cracks.
function facet(x, y, s) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let d1 = 9, d2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const d = Math.hypot(ix + i + hash(ix + i, iy + j, s) - x, iy + j + hash(ix + i, iy + j, s + 1) - y);
    if (d < d1) { d2 = d1; d1 = d; id = hash(ix + i, iy + j, s + 2); } else if (d < d2) d2 = d;
  }
  return [id, d2 - d1];
}
// A hand-drawn contour y(x): a smooth curve through sorted knots, never a straight run between them.
const knots = (k) => {
  const slope = (i) => (i <= 0 || i >= k.length - 1 ? 0 : (k[i + 1][1] - k[i - 1][1]) / (k[i + 1][0] - k[i - 1][0]));
  return (x) => {
    if (x <= k[0][0]) return k[0][1];
    for (let i = 1; i < k.length; i++) if (x <= k[i][0]) {
      const [a, p] = k[i - 1], [b, q] = k[i], w = b - a, u = (x - a) / w, v = 1 - u;
      return p * v * v * (1 + 2 * u) + q * u * u * (1 + 2 * v) + w * u * v * (v * slope(i - 1) - u * slope(i));
    }
    return k.at(-1)[1];
  };
};

// ---------------------------------------------------------------- layers

const KEY = 0xff00ff; // transparent
const cache = new Map();
const cached = (key, build) => {
  if (!cache.has(key)) cache.set(key, build());
  return cache.get(key);
};
// A transparent painting with the canvas API. Stamp it many times; paint it once.
function layer(w, h, paint) {
  const rgb = new Uint8Array(w * h * 3);
  for (let i = 0; i < rgb.length; i++) rgb[i] = i % 3 === 1 ? 0 : 255;
  const l = canvas(rgb, w, h);
  paint(l);
  const px = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (l.get(x, y) !== KEY) px.push(x, y, l.get(x, y));
  return { px, w, h };
}
function stamp(c, l, x = 0, y = 0, shift = null, flip = false) {
  const p = l.px;
  for (let i = 0; i < p.length; i += 3)
    c.set((flip ? l.w - 1 - p[i] : p[i]) + x + (shift ? Math.round(shift(p[i + 1])) : 0), p[i + 1] + y, p[i + 2]);
}
// Take an old shape out where the new drawing leaves it bare: each gap mirrors the scenery beside it.
function mend(c, isOld, x0, y0, x1, y1, drawn) {
  const keep = new Set();
  for (let i = 0; i < drawn.px.length; i += 3) keep.add(drawn.px[i + 1] * c.width + drawn.px[i]);
  for (let y = y0; y < y1; y++) {
    const row = [];
    for (let x = x0 - 24; x < x1 + 24; x++) { const q = c.get(x, y); row.push(q < 0 || isOld(q) ? -1 : q); }
    for (let i = 24; i < row.length - 24; i++) if (row[i] < 0 && !keep.has(y * c.width + x0 - 24 + i)) {
      let a = i, b = i;
      while (a >= 0 && row[a] < 0) a--;
      while (b < row.length && row[b] < 0) b++;
      const near = i - a <= b - i, edge = near ? a : b, q = row[2 * edge - i];
      const fill = q >= 0 ? q : row[edge];
      if (fill >= 0) c.set(x0 - 24 + i, y, fill);
    }
  }
}
// The canvas API over a restricted set(). canvas() closes over its own set, so the shapes are rebuilt here.
function guard(c, set) {
  const rect = (x, y, w, h, color, alpha) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) set(x + i, y + j, color, alpha); };
  const disk = (x, y, r, color, alpha) => { const n = Math.floor(r); for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) if (i * i + j * j <= r * r) set(x + i, y + j, color, alpha); };
  const line = (x1, y1, x2, y2, color, alpha) => { const n = Math.ceil(Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1))); for (let i = 0; i <= n; i++) set(lerp(x1, x2, i / (n || 1)), lerp(y1, y2, i / (n || 1)), color, alpha); };
  return { get: c.get, set, rect, disk, line, width: c.width, height: c.height };
}
// Light in four steps, so a glow stays a pixel cluster.
function bloom(c, x, y, r, color, alpha) {
  for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
    const d = Math.hypot(i, j) / r;
    if (d < 1) c.set(x + i, y + j, color, alpha * Math.ceil((1 - d) * 4) / 4);
  }
}

// A dithered halo, for the scenes that already dither their light.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const screen = (x, y, density) => density > (BAYER[(Math.round(y) & 3) * 4 + (Math.round(x) & 3)] + 0.5) / 16;
function halo(c, x, y, r, color, alpha, strength = 1) {
  for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
    const d = Math.hypot(i, j) / r;
    if (d < 1 && screen(x + i, y + j, (1 - d) * strength)) c.set(x + i, y + j, color, alpha);
  }
}

// Folds in the light. Old shafts run dead straight, so broad curved swells step their water one tone
// up or down. Only exact water tones move: animals, glow and plants are never touched.
function folds(c, tones, step, y0, y1) {
  const map = new Map(tones.map((q, i) => [q, i]));
  for (let y = y0; y < y1; y++) for (let x = 0; x < c.width; x++) {
    const i = map.get(c.get(x, y));
    if (i === undefined) continue;
    const swell = Math.sin(y / 17 + 2.3 * Math.sin(x / 43 + 1.3) + x / 95) * (0.62 + 0.38 * Math.sin(x / 31 - y / 47));
    const depth = Math.max(0, Math.abs(swell) - 0.28) * 1.4 * step * smooth(y1, y1 - 60, y) * smooth(y0, y0 + 24, y);
    const n = Math.floor(depth) + (screen(x, y, depth % 1) ? 1 : 0);
    if (n) c.set(x, y, tones[clamp(i + (swell > 0 ? n : -n), 0, tones.length - 1)]);
  }
}

// ---------------------------------------------------------------- forms

const LX = -0.48, LY = -0.72, LZ = 0.5; // key light: up and to the left

// A round form with an optional texture; tex and edge are small signed offsets.
function ball(c, cx, cy, rx, ry, r, { tex, edge, lift = 0, cut = 9 } = {}) {
  for (let y = Math.floor(cy - ry * 1.3); y <= cy + Math.min(ry * 1.3, cut); y++) for (let x = Math.floor(cx - rx * 1.3); x <= cx + rx * 1.3; x++) {
    const nx = (x - cx) / rx, ny = (y - cy) / ry;
    const d = nx * nx + ny * ny, e = edge ? 1 + edge(Math.atan2(ny, nx)) : 1;
    if (d > e * e) continue;
    const nz = Math.sqrt(Math.max(0, 1 - d / (e * e)));
    c.set(x, y, pick(r, clamp(0.46 + 0.5 * (nx * LX + ny * LY + nz * LZ) + lift + (tex ? tex(x, y, nx, ny) : 0), 0, 0.999)));
  }
}
// A tapered round stem.
function limb(c, x0, y0, r0, x1, y1, r1, r, lift = 0, tex = null) {
  const dx = x1 - x0, dy = y1 - y0, n = Math.hypot(dx, dy) || 1, m = Math.max(r0, r1) + 1;
  for (let y = Math.floor(Math.min(y0, y1) - m); y <= Math.max(y0, y1) + m; y++) for (let x = Math.floor(Math.min(x0, x1) - m); x <= Math.max(x0, x1) + m; x++) {
    const u = clamp(((x - x0) * dx + (y - y0) * dy) / (n * n));
    const ox = x - x0 - dx * u, oy = y - y0 - dy * u, w = lerp(r0, r1, u);
    if (ox * ox + oy * oy > w * w + 0.2) continue;
    c.set(x, y, pick(r, clamp(0.5 + 0.44 * (ox * LX + oy * LY) / Math.max(w, 0.8) + lift + (tex ? tex(x, y, u) : 0), 0, 0.999)));
  }
}
// A ribbon along path(u), shaded by color(u, v) with v from -1 to 1 across its width.
function ribbon(c, path, width, n, color, u0 = 0) {
  for (let i = 0; i <= n; i++) {
    const u = lerp(u0, 1, i / n);
    const [x, y] = path(u), [x2, y2] = path(u + 0.01);
    const l = Math.hypot(x2 - x, y2 - y) || 1, w = width(u);
    for (let k = -w; k <= w + 0.01; k += 0.5) {
      const v = w ? k / w : 0, col = color(u, v);
      if (col != null) c.set(x - (y2 - y) / l * k, y + (x2 - x) / l * k, col);
    }
  }
}
function blade(c, x, y, h, w, r, lean) {
  for (let k = 0; k < h; k++) {
    const u = k / h, half = w * Math.sin(Math.PI * (0.25 + u * 0.74)), dx = lean * u * u;
    for (let i = -Math.round(half); i <= Math.round(half); i++)
      c.set(x + dx + i, y - k, pick(r, clamp(0.12 + u * 0.62 + (i < 0 ? 0.16 : i > 0 ? -0.1 : 0), 0, 0.999)));
  }
}
// Broken stone under a top line: lit ledges, cracks and a crusted crown.
function stone(c, top, x0, x1, base, r, crust, seed, scale = 1) {
  for (let x = x0; x <= x1; x++) {
    const crown = top(x) + jag(x / 5, seed) * 2.2 + jag(x / 2, seed + 1) * 0.8;
    const slope = top(x + 5) - top(x - 5);
    for (let y = Math.round(crown); y <= base; y++) {
      const [id, crack] = facet((x + y * 0.3) / (11 * scale), (y - x * 0.15) / (8 * scale), seed + 2);
      const [small] = facet(x / 4, y / 3.4, seed + 5);
      const d = y - crown, bed = phase((y + jag(x / 8, seed + 9) * 3) / (15 * scale));
      let v = 0.5 - d * 0.0052 + (id - 0.5) * 0.36 + (small - 0.5) * 0.14 + slope * 0.012;
      if (crack < 0.09) v -= 0.2;
      if (bed < 0.12) v += 0.16; else if (bed > 0.88) v -= 0.12;
      if (d < 1.6) v += 0.28 - Math.min(0.3, Math.abs(slope) * 0.03); // flat ledges catch the light, cliffs do not
      const moss = noise(x / 9, y / 6, seed + 20) - d * 0.012;
      c.set(x, y, crust && moss > 0.56 && d > 1 ? pick(crust[noise(x / 17, y / 13, seed + 21) > 0.5 ? 0 : 1], clamp(v + 0.1, 0, 0.999)) : pick(r, clamp(v, 0, 0.999)));
    }
  }
}

// ---------------------------------------------------------------- coral

function staghorn(c, x, y, a, len, w, r, s, depth = 0) {
  const x2 = x + Math.cos(a) * len, y2 = y - Math.sin(a) * len;
  const kids = depth > 3 || w < 1 ? 0 : 2 + (hash(s, depth, 1) > 0.62 ? 1 : 0);
  const grow = (i) => staghorn(c, x2, y2, clamp(a + (i - (kids - 1) / 2) * (0.72 + 0.3 * hash(s, i, 2)) + (hash(s, i, 3) - 0.5) * 0.3, 0.12, 3.02),
    len * (0.68 + 0.26 * hash(s, i, 4)), w * 0.76, r, s * 3 + i + 1, depth + 1);
  if (kids) grow(0);
  limb(c, x, y, w, x2, y2, w * 0.86, r, depth * 0.03 - 0.06, (px, py) => (hash(px, py, s) > 0.9 ? 0.16 : 0));
  for (let i = 1; i < kids; i++) grow(i);
  if (!kids) { c.disk(x2, y2, 1, r.at(-2)); c.set(x2, y2 - 1, r.at(-1)); c.set(x2 - 1, y2 - 1, r.at(-1)); }
}
function brain(c, x, y, rx, ry, r, s) {
  ball(c, x, y, rx, ry, r, {
    cut: ry * 0.62, edge: (a) => 0.03 * Math.sin(a * 5 + s),
    tex: (px, py, nx, ny) => {
      const u = Math.asin(clamp(nx, -1, 1)) * rx * 0.42, v = Math.asin(clamp(ny, -1, 1)) * ry * 0.42;
      const m = Math.abs(noise(u + 40, v + 40, s) - 0.5);
      return (m < 0.07 ? -0.24 : m > 0.25 ? 0.08 : 0) - 0.09;
    },
  });
}
function table(c, x, y, rx, r, s) {
  const lean = hash(s, 1, 601) > 0.5 ? 1 : -1;
  limb(c, x + 3 * lean, y + 11, 4.4, x + lean, y + 6, 2.2, r, -0.24); limb(c, x + lean, y + 6, 2.2, x - lean, y + 2, 3.2, r, -0.2);
  for (let i = -rx; i <= rx; i++) {
    // The plate droops, tilts and has bites out of its rim.
    const n = i / rx, e = Math.sqrt(1 - n * n) * rx * (0.2 + 0.07 * Math.sin(n * 5 + s)) + jag(i / 3, s) * 1.1;
    const sag = 2.4 * n * n + lean * n * 1.8 + 0.9 * Math.sin(n * 4 + s * 2), thick = 3 * (1 - n * n) + 1 + (hash(i >> 1, 2, s) > 0.7 ? 1.4 : 0);
    for (let j = 0; j < thick; j++) c.set(x + i, y + sag + e * 0.5 + j, r[j > 1 ? 0 : 1]);
    for (let j = Math.round(-e); j <= e * 0.5; j++)
      c.set(x + i, y + sag + j, pick(r, clamp(0.62 - n * 0.16 + (hash(i, j, s) > 0.72 ? 0.2 : 0) - (hash(i, j, s + 1) > 0.78 ? 0.16 : 0) + (j < 1 - e ? 0.2 : 0), 0, 0.999)));
  }
}
// A sponge pipe: pinched at the foot, bowed, bulging, with a tilted flared lip and a young bud.
function tube(c, x, y, w, h, r, s, bud = true) {
  const bow = (hash(s, 1, 611) > 0.5 ? 1 : -1) * (1 + h * 0.11), tilt = (hash(s, 2, 611) - 0.5) * 0.7;
  const mid = (u) => bow * (u * u * 1.3 - 0.5 * Math.sin(u * 3.1)) + 0.7 * Math.sin(u * 7 + s);
  const wide = (u) => w * (0.66 + 0.3 * Math.sin(u * 2.5 + 0.2) + 0.1 * Math.sin(u * 9 + s * 1.7) + 0.3 * u ** 7);
  if (bud && h > 14) tube(c, x + mid(0.3) + Math.sign(bow) * w, y - h * 0.18, w * 0.62, h * 0.42, r, s + 40, false);
  for (let j = 0; j <= h; j++) {
    const u = j / h, half = wide(u) + 0.3 * jag(j / 3, s), dx = mid(u);
    for (let i = -Math.ceil(half); i <= half; i++) if (Math.abs(i) <= half) {
      const n = i / half, rib = Math.sin(n * 5 + u * 3 + s) > 0.72 ? -0.13 : 0, pore = hash(i, j, s) > 0.94 ? -0.2 : 0;
      c.set(x + dx + i, y - j + tilt * i * u, pick(r, clamp(0.5 - n * 0.34 + u * 0.12 + rib + pore - (u < 0.12 ? 0.16 : 0), 0, 0.999)));
    }
  }
  const m = wide(1) + 0.5, dx = mid(1);
  for (let i = -Math.round(m); i <= m; i++) {
    const e = Math.sqrt(Math.max(0, 1 - (i / (m + 0.4)) ** 2)) * Math.max(1, m * 0.44);
    for (let j = Math.round(-e); j <= e; j++) c.set(x + dx + i, y - h + j + tilt * i, Math.abs(j) > e - 1 || Math.abs(i) > m - 1 ? r.at(j < 0 ? -2 : -1) : r[0]);
  }
}
// A flat gorgonian net. Its own layer shears from the foot, so it leans in the swell.
const fan = (h, r, s) => layer(h * 2, h + 2, (c) => {
  const grow = (x, y, a, len, w, d, k) => {
    const x2 = x + Math.cos(a) * len, y2 = y - Math.sin(a) * len;
    if (w > 1) limb(c, x, y, w, x2, y2, w * 0.8, r, -0.1);
    else c.line(x, y, x2, y2, pick(r, clamp(0.25 + d * 0.1 - (x2 - h) / h * 0.2, 0, 0.999)));
    if (d > 6) { c.set(x2, y2, r.at(-1)); return; }
    for (const q of [-1, 1]) if (d < 5 || hash(k, q, s) > 0.2)
      grow(x2, y2, clamp(a + q * (0.2 + 0.26 * hash(k, q, s + 1)), 0.25, 2.9), len * (0.76 + 0.14 * hash(k, q, s + 2)), w * 0.62, d + 1, k * 2 + (q + 1) / 2 + 1);
  };
  grow(h, h, Math.PI / 2 + (hash(s, 1, 621) - 0.5) * 0.3, h * 0.2, 1.9, 0, 1); // short enough that no twig meets the layer's top edge
});
// Tentacle crown. Paint the back row, then the guests, then the front row.
function crown(c, x, y, rx, h, r, tip, t, s, front) {
  for (let i = 0; i < rx * 1.5; i++) {
    const a = (i + hash(i, 1, s)) / (rx * 1.5) * 2 - 1;
    const len = h * (0.72 + 0.34 * hash(i, 2, s)) * (front ? 0.72 : 1);
    const lean = a * h * 0.52 + 2.4 * sine(t, 5, a * 0.3 + hash(i, 3, s) * 0.16);
    for (let k = 0; k <= len; k++) {
      const u = k / len, px = x + a * rx + lean * u * u, py = y + (front ? 2 : -1) - k;
      c.set(px, py, pick(r, clamp(0.1 + u * 0.72 + (front ? 0.12 : -0.08), 0, 0.999)));
      if (u < 0.6) c.set(px + 1, py, pick(r, u * 0.6));
    }
    c.set(x + a * rx + lean, y + (front ? 1 : -2) - len, tip);
    c.set(x + a * rx + lean + 1, y + (front ? 1 : -2) - len, tip);
  }
}

// ---------------------------------------------------------------- fish

const ANTHIAS = [["t..hhh...", "tt.abbbh.", ".taabbbeb", "tt.caabb.", "t...cc..."], [".t..hhh..", ".t.abbbh.", ".taabbbeb", ".t.caabb.", "....cc..."]];
const CHROMIS = [["t.hhh.", ".aabbe", "t.cca."], [".thhh.", ".aabbe", ".tcca."]];
const CLOWN = [
  ["....oooo.....", "o..dwwooo....", "oo.owwoowwo..", "oodowwoowwoe.", "ooddwwoowwooo", "oo.dwwddwwo..", "o...ddddd....", ".....kk.k...."],
  [".....ooo.....", ".o.dwwooo....", ".ooowwoowwo..", ".oodwwoowwoe.", ".oddwwoowwooo", ".oodwwddwwo..", ".o..ddddd....", "....k.kk....."],
];
const TANG = [
  ["....bbbbbb.....", "y..bBBhhhBBb...", "yy.BBkkkBBBBB..", "yyyBkBBBkBBBeB.", ".yykkBBBBkBBBBb", "yyyBkkkkkBBBBb.", "yy.dBBBBBBBdb..", "y...ddddddd....", ".....dddd......"],
  ["....bbbbbb.....", ".y.bBBhhhBBb...", ".yyBBkkkBBBBB..", ".yyBkBBBkBBBeB.", ".yykkBBBBkBBBBb", ".yyBkkkkkBBBBb.", ".yydBBBBBBBdb..", ".y..ddddddd....", "......dddd....."],
];
const IDOL = [
  "..w..............", "..ww.............", "...ww............", "....ww...........", ".....wwk.........", ".....wwkk........",
  "......wkkw.......", ".....ywkkww......", "k...yywkkwwk.....", "kk.yyywkkwwkk....", "kkkyyywkkwwkkwo..", "kk.yyywkkwwkewwoo",
  "kkkyyywkkwwkkwwk.", "kk.yyywkkwwkkw...", "k...yywkkwwkk....", ".....ywkkwwk.....", ".....ywkkw.......", "......wkk........", ".......wk........",
];
const STAR = ["...a...", "...b...", "aabhbaa", ".abbba.", "..bbb..", ".ab.ba.", ".a...a."];

// ================================================================ glass reef

const REEF = {
  light: {
    water: ramp("113a5e 14486c 17587b 1c6989 257c97 338fa3 48a3ab 62b7b1 83cab9 abdcc3 d6edce"),
    far: 0.6, haze: 0x3f97a6,
    stone: ramp("12304c 1b415c 2a566c 3f6e7d 5b888c 82a59b abc3a8 d8e0b8"),
    crust: [ramp("5c3a5c 86506f b26e80 d99992 f3c4a5"), ramp("2c5a50 46795a 6f9c62 a2bd72 d6d990")],
    sand: ramp("3f6f7b 5a8a8b 7ba497 a1bda1 c5d2ab e6e4b9 f8f3cf"),
    pink: ramp("5a2350 8c3262 c14c74 e8738a f9a2a0 ffd9c4"), orange: ramp("6b2c3f a3463f d96a48 f4955a fcc07c ffeabf"),
    violet: ramp("35285f 53408a 7a62b3 a48bd2 cdb6e6 f1e6fa"), gold: ramp("5a3f3a 8c6540 c4924a e6bd62 f7df92 fff7cf"),
    aqua: ramp("12455a 1b6a74 2e9189 57b79c 93d9b3 d6f5d4"), red: ramp("4a1838 7c2244 b23450 dd5a5c f58d76 ffc3a0"),
    glass: ramp("5fa9b4 8fcac5 c4ebd9 f6fff0"), ink: 0x0d2740,
    manta: ramp("0e2238 15304a 1f435e 2f5c75 48798c 7ca6ab b9d6cc f3f8e6"), silver: ramp("2e7288 5fa3a8 a9d6c6 f7fff0"),
    turtle: ramp("24372f 3e5436 667a3e 9aa34f cfc873 f2e8a6"), skin: ramp("28483f 45705a 78a07a b7cf9c e9efc4"),
    foam: 0xf4fff0, bubble: 0xcdf3e6, mote: 0xd9f5dc,
  },
  dark: {
    water: ramp("040716 060c23 081332 0a1c43 0c2756 0f3568 13477b 185c8d 21759d 3392aa 5ab5b8"),
    far: 0.5, haze: 0x0d2f61,
    stone: ramp("03061a 070d2a 0d183e 152654 1f396c 2f5688 4a7fa2 7fb6bd"),
    crust: [ramp("1a0f3c 34195a 5a2a7c 8a4a9e c07fc0"), ramp("04202f 083a45 0f5a58 1f8470 4fb58c")],
    sand: ramp("070e2b 0c183e 142654 1e386a 2d4f80 456f97 6f9cae"),
    pink: ramp("1c0d3c 3e1560 7a2190 bf32ac f560bf ffb8e4"), orange: ramp("220e36 541a4b 9a2f58 dc545a ff8a63 ffd79c"),
    violet: ramp("110c3c 241a66 41309e 6b4fd2 a07cf5 dccaff"), gold: ramp("1b1631 453348 85603f cb953f f8cf5a fff6b4"),
    aqua: ramp("04203b 073f58 0a6a78 12a193 3de0b5 c4ffe4"), red: ramp("1d0a34 48104d 8c1b5a d13260 ff6a6c ffb48d"),
    glass: ramp("1f7f9c 35b6bd 7ff0d8 f0fff4"), ink: 0x02040f,
    manta: ramp("050a24 0a1238 121d52 1c2f72 2b4b98 3f79bd 5cc4d6 c8fff0"), silver: ramp("15396d 2b6f97 58b8bf d6fff0"),
    turtle: ramp("0a1c2c 123640 1f5b55 3a8a68 74bd7a c4eb96"), skin: ramp("0c2440 164a5c 2a7c7c 57b395 aee8b8"),
    foam: 0xa5f3e4, bubble: 0x62cfd6, mote: 0x7ffbe0,
  },
};

const LEFT = knots([[0, 124], [20, 128], [40, 133], [56, 146], [78, 152], [96, 164], [110, 178], [122, 194], [130, 212]]);
const LEFT_LOW = knots([[0, 166], [22, 170], [44, 176], [70, 180], [92, 190], [108, 202], [118, 214]]);
const RIGHT = knots([[250, 214], [262, 196], [276, 184], [292, 170], [312, 160], [334, 146], [352, 136], [370, 126], [384, 122]]);
const RIGHT_LOW = knots([[284, 214], [300, 200], [322, 192], [346, 184], [366, 176], [384, 172]]);
const FLOOR = knots([[90, 187], [118, 182], [138, 184], [161, 178], [184, 181], [203, 183], [226, 177], [247, 181], [268, 186], [290, 184]]);

// Water value before the moving shafts: horizontal strokes over a depth gradient.
const reefWater = () => cached("reef-water", () => {
  const base = new Float32Array(384 * 216), shaft = [];
  for (let y = 0; y < 216; y++) for (let x = 0; x < 384; x++) {
    const d = Math.hypot(x - 96, (y + 8) * 1.25);
    base[y * 384 + x] = 6.9 - Math.pow(y / 186, 0.72) * 6.6 + 3.4 * Math.exp(-d / 58)
      + (noise(x / 38, y / 3, 11) - 0.5) * 0.9 + (noise(x / 11, y / 1.7, 12) - 0.5) * 0.34;
  }
  for (const [x0, w, lean, reach, k] of [[40, 9, 0.42, 150, 1.1], [82, 17, 0.52, 196, 1.9], [124, 8, 0.6, 170, 1.4], [160, 13, 0.66, 178, 1.3], [214, 9, 0.74, 150, 1], [262, 15, 0.8, 140, 0.9]]) {
    const f = new Float32Array(384 * 216);
    for (let y = 0; y < 216; y++) for (let x = 0; x < 384; x++) {
      // Swell bends each shaft and pinches it, so no edge runs true.
      const bend = 5.5 * Math.sin(y / 31 + x0) * smooth(0, 60, y) + 2.2 * Math.sin(y / 12 + x0 * 2);
      const s = (x - x0 - y * lean - bend) / (w * (1 + y / 210) * (1 + 0.26 * Math.sin(y / 23 + x0 * 3)));
      f[y * 384 + x] = k * smooth(1, 0.25, Math.abs(s)) * smooth(reach - 26 * s * s, 14, y) * (0.72 + 0.5 * noise(s * 2.6 + 9, y / 70, x0));
    }
    shaft.push(f);
  }
  return { base, shaft };
});

// A crystal sponge: a lattice vase with a frilled lip. The reef is named after them.
const BELLY = knots([[0, 0.34], [0.12, 0.42], [0.34, 0.86], [0.55, 1], [0.76, 0.84], [0.9, 0.7], [1, 0.92]]);
function vase(c, x, y, w, h, r, bend) {
  for (let j = 0; j <= h; j++) {
    const u = j / h, half = w * BELLY(u), dx = bend * u * u;
    for (let i = -Math.ceil(half); i <= half; i++) {
      if (Math.abs(i) > half) continue;
      const n = i / half, a = Math.asin(clamp(n, -1, 1)) * w * 0.9, sag = Math.sqrt(1 - n * n) * half * 0.34;
      const ring = phase((j - sag) / 5) < 0.2, weave = phase((a + j * 0.9) / 5) < 0.2 || phase((a - j * 0.9) / 5) < 0.2;
      const edge = Math.abs(i) > half - 1;
      const q = edge ? (i < 0 ? 3 : 2) : ring ? (n < -0.1 ? 3 : 2) : weave ? (n < 0.3 ? 2 : 1) : n > 0.2 ? 0 : 1;
      c.set(x + dx + i, y - j, r[q], edge ? 0.9 : ring ? 0.75 : weave ? 0.66 : 0.4);
    }
  }
  const lip = Math.round(w * 0.92);
  for (let i = -lip; i <= lip; i++) {
    const e = Math.sqrt(1 - (i / (lip + 0.5)) ** 2) * w * 0.3;
    c.set(x + bend + i, y - h - e - (i & 1), r[2]);
    c.set(x + bend + i, y - h + e, r[3]);
    for (let j = Math.ceil(-e); j < e - 0.5; j++) c.set(x + bend + i, y - h + j, r[0], 0.8);
  }
}

const reefPlate = (mode) => cached("reef-plate-" + mode, () => layer(384, 216, (c) => {
  const P = REEF[mode], dark = mode === "dark";
  // Sand with swell ridges, lighter where the shafts land.
  for (let x = 60; x < 300; x++) for (let y = Math.round(FLOOR(x)); y < 216; y++) {
    const d = y - FLOOR(x), wave = Math.sin((x * 0.14 + Math.sin(y * 0.21) * 2.4 + d * 0.9) * 0.9);
    let v = 0.34 + d * 0.004 + wave * 0.1 + (noise(x / 12, y / 2.2, 31) - 0.5) * 0.26 + 0.24 * Math.exp(-(((x - 178) / 44) ** 2));
    if (d < 1) v += 0.2;
    if (hash(x, y, 33) > 0.975) v += 0.16;
    c.set(x, y, pick(P.sand, clamp(v, 0, 0.999)));
  }
  // Left bank, back to front.
  stone(c, LEFT, 0, 130, 216, P.stone, P.crust, 41);
  staghorn(c, 7, 128, 1.45, 14, 3.4, P.pink, 7);
  table(c, 58, 137, 15, P.gold, 5);
  staghorn(c, 84, 155, 1.7, 9, 2.6, P.violet, 12);
  brain(c, 40, 142, 12, 11, P.aqua, 51);
  stone(c, LEFT_LOW, 0, 118, 216, P.stone, P.crust, 61);
  tube(c, 8, 176, 4, 24, P.violet, 3);
  tube(c, 17, 178, 3, 16, P.violet, 4);
  tube(c, 1, 178, 3, 15, P.violet, 5);
  staghorn(c, 32, 179, 1.62, 12, 3.2, P.orange, 23);
  brain(c, 90, 197, 13, 11, P.pink, 52);
  brain(c, 107, 206, 7, 6, P.gold, 53);
  ball(c, 58, 187, 4, 4, P.red, { cut: 2 });
  // Right bank with the crystal sponges.
  stone(c, RIGHT, 250, 383, 216, P.stone, P.crust, 71);
  table(c, 316, 151, 14, P.pink, 8);
  staghorn(c, 380, 130, 1.8, 13, 3.4, P.red, 31);
  brain(c, 291, 173, 9, 8, P.gold, 54);
  // The eel's den.
  for (let j = -6; j <= 6; j++) for (let i = -8; i <= 8; i++) if ((i / 8) ** 2 + (j / 6) ** 2 < 1) c.set(277 + i, 193 + j, j < -4 ? P.stone[4] : P.ink);
  stone(c, RIGHT_LOW, 284, 383, 216, P.stone, P.crust, 81);
  staghorn(c, 304, 200, 1.5, 9, 2.7, P.aqua, 44);
  tube(c, 362, 181, 4, 20, P.orange, 6);
  tube(c, 371, 180, 5, 28, P.orange, 7);
  tube(c, 380, 180, 4, 19, P.orange, 8);
  brain(c, 350, 196, 14, 12, P.violet, 55);
  brain(c, 378, 204, 12, 10, P.aqua, 56);
  // Small residents on the sand.
  c.sprite(150, 201, STAR, { a: P.orange[2], b: P.orange[3], h: P.orange[4] });
  c.sprite(216, 192, STAR, { a: P.red[2], b: P.red[3], h: P.red[4] }, true);
  for (const [x, y, s] of [[139, 197, 3], [146, 211, 3], [232, 205, 3]]) {
    for (let k = 0; k <= 12; k++) c.line(x, y, x + Math.cos(k / 12 * Math.PI) * (s + 4), y - Math.sin(k / 12 * Math.PI) * (s + 4), P.violet[k & 1 ? 0 : 1]);
    ball(c, x, y, s, s, P.violet, { cut: 1, lift: -0.3 });
  }
  if (dark) for (const [x, y, r, col] of [[7, 108, 24, 0xf560bf], [32, 158, 18, 0xff8a63], [380, 104, 24, 0xff6a6c], [316, 151, 18, 0xf560bf], [304, 186, 14, 0x3de0b5]])
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
      const d = Math.hypot(i, j) / r, q = c.get(x + i, y + j);
      if (d < 1 && q !== KEY && q !== -1) c.set(x + i, y + j, col, 0.16 * Math.ceil((1 - d) * 3) / 3);
    }
}));

// Hazy pinnacles and a sea arch behind the open water.
function reefFar(c, P, dark, t) {
  const tone = cached("reef-far", () => {
    const f = [];
    // Weathered pinnacles, each drawn from its own contour. cave cuts a leaning, lumpy arch.
    const stack = (contour, seed, depth, cave) => {
      const line = knots(contour), x0 = contour[0][0], x1 = contour.at(-1)[0];
      for (let x = x0; x <= x1; x++) {
        const crown = line(x) + jag(x / 4, seed) * 1.8 + jag(x / 1.7, seed + 1) * 0.8;
        for (let y = Math.round(crown); y < 192; y++) {
          if (cave) {
            const a = (y - cave[1]) / cave[3], u = (x - cave[0] - a * 4 - 2.4 * Math.sin(y / 5)) / (cave[2] * (1 + 0.24 * a));
            if (u * u + (a < 0 ? a * a : 0) < 1) continue;
          }
          const [id] = facet((x + y * 0.3) / 9, y / 13, seed + 4);
          const lit = line(x + 4) - line(x - 4) < jag(y / 8, seed + 5) * 3;
          f.push(x, y, depth, clamp((lit ? 0.62 : 0.3) + (id - 0.5) * 0.3 + (y - crown < 2 ? 0.3 : 0) - (y - crown) * 0.002, 0, 0.999));
        }
      }
    };
    stack([[108, 192], [115, 168], [120, 152], [126, 147], [131, 129], [137, 122], [142, 128], [145, 143], [151, 149], [157, 145], [163, 152], [168, 169], [178, 192]], 91, 0);
    stack([[246, 192], [254, 166], [259, 141], [266, 133], [270, 117], [277, 107], [283, 112], [286, 126], [293, 131], [298, 148], [304, 160], [312, 192]], 92, 0);
    stack([[172, 192], [178, 171], [184, 154], [191, 147], [200, 149], [208, 137], [217, 129], [225, 133], [233, 129], [241, 141], [250, 147], [256, 160], [262, 176], [272, 192]], 94, 1, [218, 166, 15, 22]);
    stack([[84, 192], [93, 166], [99, 151], [105, 148], [111, 157], [119, 163], [126, 178], [134, 192]], 95, 1); stack([[258, 192], [268, 168], [274, 151], [281, 144], [288, 150], [296, 153], [306, 192]], 96, 1);
    return f;
  });
  for (let i = 0; i < tone.length; i += 4) {
    const near = tone[i + 2];
    c.set(tone[i], tone[i + 1], mix(P.haze, pick(P.stone, tone[i + 3] * 0.8), near ? 0.5 : 0.24), near ? 0.92 : 0.6);
  }
  // Kelp towers rise out of the haze.
  for (let k = 0; k < 9; k++) {
    const x = [136, 143, 150, 264, 271, 279, 287, 168, 256][k], h = 34 + 34 * hash(k, 1, 97), lit = mix(P.haze, P.crust[1][3], 0.5), dim = mix(P.haze, P.crust[1][0], 0.55);
    for (let j = 0; j < h; j++) {
      const dx = (3.4 * sine(t, 3, k * 0.09 - j * 0.006) + 1.4 * Math.sin(j / 9 + k)) * (j / h);
      c.set(x + dx, 186 - j, dim);
      if (j % 5 === 2) for (let q = 1; q < 5; q++) c.set(x + dx + ((j / 5 & 1) ? q : -q), 186 - j - (q >> 1) + (q > 3 ? 1 : 0), q < 3 ? dim : lit);
    }
  }
  stamp(c, cached("reef-garden" + dark, () => layer(384, 216, (g) => {
    const h = (r) => r.map((q) => mix(q, P.haze, dark ? 0.5 : 0.42));
    for (const [x, y, w, r] of [[160, 184, 9, P.pink], [176, 183, 6, P.gold], [205, 182, 7, P.violet], [236, 183, 9, P.orange], [252, 185, 7, P.aqua], [146, 187, 7, P.violet]]) ball(g, x, y, w, w * 0.8, h(r), { cut: 1, lift: -0.12, tex: (px, py) => (hash(px, py, 3) > 0.8 ? -0.18 : 0) });
    staghorn(g, 188, 184, 1.5, 6, 1.7, h(P.orange), 5); staghorn(g, 220, 183, 1.7, 6, 1.7, h(P.pink), 17); staghorn(g, 268, 184, 1.5, 7, 1.8, h(P.gold), 29);
  })));
}

const mantaAt = (t) => ({ x: phase(t + 0.307) * 560 - 62, y: 66 + 5 * sine(t, 1, 0.1), flap: sine(t, 7, 0.52) });

// The manta: two flexing wings sampled in (span, chord) space around a domed back.
function manta(c, P, t, dark) {
  const { x, y, flap } = mantaAt(t);
  const R = P.manta, lag = sine(t, 7, 0.4);
  const curl = (u) => u * u * lerp(flap, lag, u);
  ribbon(c, (u) => [x - 40 - u * 62, y + 3 + Math.sin(u * 4.6 - t * TAU * 7) * 5 * u + u * 5], (u) => 1.5 * (1 - u), 90, (u, v) => R[v < 0 ? 4 : 1]);
  const wing = (side) => {
    const tip = side < 0 ? [x - 17, y - 52 + flap * 9] : [x - 11, y + 46 + flap * 12];
    const a = [x + 34, y + side * 6], b = [x - 38, y + side * 3];
    const n = 170, m = 110;
    for (let i = 0; i <= n; i++) {
      const u = i / n, k = curl(u) * 6;
      // Leading edge bows forward, trailing edge scoops in.
      const lead = [lerp(a[0], tip[0], u) + Math.sin(Math.PI * Math.min(1, u * 1.02)) * 9, lerp(a[1], tip[1], Math.pow(u, 1.08)) - k * 0.4];
      const trail = [lerp(b[0], tip[0] - 3, u) + Math.sin(Math.PI * u) * 11, lerp(b[1], tip[1], Math.pow(u, 0.92)) - k * 0.4];
      for (let j = 0; j <= m; j++) {
        const v = j / m, px = lerp(lead[0], trail[0], v), py = lerp(lead[1], trail[1], v) + Math.sin(v * Math.PI) * side * -3 * (1 - u);
        let q = side < 0 ? 0.42 : 0.3;
        q += (side < 0 ? -0.1 : 0.05) * flap * u; // wings catch the light as they turn
        q -= (dark ? 0.1 : 0.16) * v;
        q += (noise(u * 9 + side * 7, v * 5, 71) - 0.5) * 0.18;
        q += Math.sin(u * 26 + v * 3) * 0.028; // radial muscle bands
        // Pale shoulder blaze: a hook that starts at the head and curls back along the wing.
        const hook = Math.abs(v - 0.2 - 3.4 * (u - 0.04) ** 2) / (0.17 * Math.sqrt(clamp(1 - u / 0.4)) + 0.025 * jag(u * 40, 73));
        if (u < 0.4 && hook < 1) q = hook < 0.42 ? 0.8 : hook < 0.75 ? 0.66 : 0.52;
        if (v < 0.045) q = side < 0 ? 0.84 : 0.74; else if (v < 0.1) q += 0.12;
        if (v > 0.965) q = dark ? 0.62 : 0.08;
        if (u > 0.93) q += 0.22;
        c.set(px, py, pick(R, clamp(q, 0, 0.999)));
      }
    }
  };
  wing(-1);
  // Far head fin, then the near wing, back and head.
  ribbon(c, (u) => [x + 34 + u * 17, y - 6 - Math.sin(u * 2.4) * 3 + 1.2 * sine(t, 5)], (u) => 2.4 * (1 - u * 0.6), 40, (u, v) => R[v < -0.2 ? 5 : 2]);
  wing(1);
  for (let j = -13; j <= 13; j++) for (let i = -44; i <= 42; i++) {
    const nx = i / (i < 0 ? 44 : 42), half = 12 * Math.pow(1 - Math.pow(Math.abs(nx), i < 0 ? 1.5 : 3.2), 0.62);
    if (Math.abs(j) > half) continue;
    const ny = j / (half || 1), bump = Math.sqrt(1 - ny * ny);
    let q = 0.24 - ny * 0.24 + bump * 0.16 + (noise((i + 60) / 7, (j + 20) / 3, 74) - 0.5) * 0.16;
    if (Math.abs(ny + 0.3) < 0.1 && i > -30) q += 0.16;
    if (i > 34) q += 0.12;
    c.set(x + i, y + j, pick(R, clamp(q, 0, 0.8)));
  }
  // Gill rakes and the pale mouth corner.
  for (let k = 0; k < 4; k++) c.line(x + 14 - k * 5, y + 6 + (k >> 1), x + 12 - k * 5, y + 9, R[1]);
  ribbon(c, (u) => [x + 36 + u * 18, y + 5 + Math.sin(u * 2.6) * 3 + 1.4 * sine(t, 5, 0.2)], (u) => 3 * (1 - u * 0.62), 44, (u, v) => R[v < -0.3 ? 7 : v < 0.4 ? 5 : 2]);
  c.line(x + 40, y - 4, x + 42, y + 4, R[6]); c.line(x + 41, y - 3, x + 43, y + 3, R[0]);
  c.disk(x + 33, y + 2, 1, R[0]); c.set(x + 33, y + 1, R[7]);
  // A constellation on the back; at night it carries a slow pulse from head to tail.
  for (let k = 0; k < 15; k++) {
    const u = k / 14, px = x + 22 - u * 52, py = y - 5 + 3 * Math.sin(k * 2.1) + (k % 3) * 2;
    c.set(px, py, R[7], dark ? 0.55 + 0.45 * sine(t, 6, -u) : 0.62);
    if (dark && k % 2) c.set(px - 1, py, R[6], 0.7);
  }
  if (dark) for (let k = 0; k < 10; k++) for (const side of [-1, 1]) {
    const u = 0.25 + k * 0.066, h = side < 0 ? -52 + flap * 9 : 46 + flap * 12;
    c.set(x + 20 - u * 42 + (k % 3) * 3, y + h * u * 0.92, R[7], 0.45 + 0.4 * sine(t, 6, -u));
  }
}

function turtle(c, P, x, y, tilt, stroke, dark) {
  const S = P.turtle, K = P.skin, cos = Math.cos(tilt), sin = Math.sin(tilt);
  const at = (u, v) => [x + u * cos - v * sin, y + u * sin + v * cos];
  const flipper = (u0, v0, len, a, w, lift) => ribbon(c, (u) => at(u0 + Math.cos(a - u * 0.7) * len * u, v0 + Math.sin(a - u * 0.7) * len * u), (u) => w * Math.sin(Math.PI * (0.3 + u * 0.66)), Math.ceil(len * 3),
    (u, v) => (v > 0.7 || (hash(u * 9, v * 2.5, 5) > 0.5 && Math.abs(v) < 0.7 && u > 0.12) ? K[clamp(1 + lift, 0, 4)] : K[clamp(3 + lift, 0, 4)]));
  flipper(9, -3, 17, -2 - stroke * 0.5, 3.4, -1);
  flipper(-14, -2, 8, 3.7 + stroke * 0.2, 2.4, -1);
  ribbon(c, (u) => at(13 + u * 8, 0.5 - u * 1.5), (u) => 3.4 - Math.abs(u - 0.62) * -1.2, 26, (u, v) => K[v < -0.4 ? 4 : v < 0.3 ? 3 : 1]);
  const [hx, hy] = at(23, -1.5);
  ball(c, hx, hy, 4.6, 3.8, K, { lift: 0.06, tex: (px, py) => (hash(px, py, 7) > 0.74 ? -0.26 : 0) });
  for (let j = -14; j <= 14; j++) for (let i = -21; i <= 21; i++) {
    const u = i * cos + j * sin, v = -i * sin + j * cos;
    const nx = u / 17.5, ny = v / (v < 0 ? 10.5 : 7), d = nx * nx + ny * ny;
    if (d > 1) continue;
    const row = Math.round((u + (v > 1 ? 3 : 0)) / 7), cu = u + (v > 1 ? 3 : 0) - row * 7;
    const seam = Math.abs(Math.abs(cu) - 3.5) < 0.6 || Math.abs(v + 3 + Math.abs(cu) * 0.3) < 0.55 || Math.abs(v - 2.4) < 0.55;
    let q = 0.5 - nx * 0.06 - ny * 0.34 + (hash(row, v > -3 ? 1 : 0, 9) - 0.5) * 0.14 + (Math.abs(Math.sin(cu * 1.4 + v)) > 0.86 ? 0.1 : 0);
    if (d > 0.8) q = v > 0 ? 0.22 : 0.82; else if (seam) q -= 0.3;
    c.set(x + i, y + j, pick(S, clamp(q, 0, 0.999)));
  }
  flipper(9, 4, 20, 1.95 + stroke * 0.62, 4.2, 0);
  flipper(-13, 4, 9, 2.6 - stroke * 0.25, 2.8, 0);
  const [ex, ey] = at(25, -2.2);
  c.set(ex, ey, P.ink); c.set(ex, ey - 1, K[4]);
  if (dark) for (let k = 0; k < 6; k++) { const [a, b] = at(12 - k * 5, -6 + Math.abs(k - 2.5)); c.set(a, b, P.foam, 0.8); }
}

function clam(c, x, y, open, P, pearl, w = 14) {
  const V = P.violet, G = P.aqua, k = w / 14, f = 1.12 / k, gape = 1.5 + open * 9 * k, mouth = [];
  for (let i = -w; i <= w; i++) {
    const e = Math.sqrt(1 - (i / (w + 0.5)) ** 2), rib = Math.cos(i * f), wavy = Math.sin(i * f + 1.2) * 1.1 * k;
    const hi = -gape * e + wavy, lo = wavy * 0.7 + 1, top = hi - 7.5 * k * e - 1 + rib * 0.7, foot = lo + 7 * k * e + rib * 0.7;
    for (let j = Math.round(top); j <= hi; j++) c.set(x + i, y + j, pick(V, clamp(0.78 + rib * 0.15 - i / k * 0.011 - (j - top) / k * 0.05, 0, 0.999)));
    for (let j = Math.round(hi); j <= lo; j++) c.set(x + i, y + j, pick(G, clamp(0.1 + 0.75 * (j - hi) / (lo - hi + 0.1) + 0.12 * Math.sin(i * 0.9 + j * 1.4), 0, 0.999)));
    for (let j = Math.round(lo); j <= foot; j++) c.set(x + i, y + j, pick(V, clamp(0.66 + rib * 0.17 - (j - lo) / k * 0.075 - i / k * 0.011, 0, 0.999)));
    c.set(x + i, y + Math.round(hi), V[5]); c.set(x + i, y + Math.round(lo), G[5]);
    mouth.push([y + Math.round(hi), y + Math.round(lo)]);
  }
  if (open > 0) { // the pearl lies still while the shell lifts off it
    const inside = guard(c, (px, py, q) => { const m = mouth[Math.round(px) - x + w]; if (Math.round(py) > m[0] && Math.round(py) < m[1]) c.set(px, py, q); });
    ball(inside, x + 1, y - 2 * k, 3 * k, 3 * k, pearl); inside.set(x + 1 - k, y - 3 * k, 0xffffff);
  }
}

function bubble(c, x, y, r, color, a) {
  if (r < 1.5) { c.set(x, y, color, a); return; }
  const n = r < 2.5 ? 8 : 16;
  for (let k = 0; k < n; k++) c.set(x + Math.cos(k / n * TAU) * r, y + Math.sin(k / n * TAU) * r, color, a * (k > n * 0.45 && k < n * 0.85 ? 1 : 0.55));
  c.set(x - r * 0.4, y - r * 0.5, 0xffffff, a);
}

function glassReef(c, mode, t) {
  const P = REEF[mode], dark = mode === "dark", W = 384, H = 216, n = P.water.length;
  const { base, shaft } = reefWater();
  const gain = shaft.map((_, i) => 0.74 + 0.36 * sine(t, 2 + (i % 3), i * 0.37));
  for (let y = 0; y < 192; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    let v = base[i] + (dark ? 0 : 0.4);
    for (let k = 0; k < 6; k++) v += shaft[k][i] * gain[k] * (dark ? 0.8 : 1);
    if (y < 24) v += (noise((x + 7 * sine(t, 2 + (y % 3), hash(y, 1, 5))) / (5 + y * 0.5), y * 0.8, 21) - 0.46) * 5 * (1 - y / 24);
    c.set(x, y, P.water[clamp(Math.floor(v), 0, n - 1)]);
  }
  reefFar(c, P, dark, t);

  // Silversides wheel in the blue and open a lane for the manta.
  const m = mantaAt(t), fish = [];
  for (let i = 0; i < 150; i++) {
    const a = TAU * (hash(i, 1, 101) + t), q = Math.pow(hash(i, 2, 101), 0.6), z = Math.sin(a);
    let x = 226 + 20 * sine(t, 1, 0.2) + Math.cos(a) * (20 + 44 * q) + 5 * sine(t, 2, hash(i, 3, 101));
    let y = 112 + 7 * sine(t, 2) + z * (7 + 13 * q) + (hash(i, 4, 101) - 0.5) * 22 + Math.cos(a) * 9;
    const dx = x - m.x, dy = (y - m.y) * 1.25, d = Math.hypot(dx, dy) || 1, push = Math.max(0, 74 - d) * 0.72;
    x += dx / d * push * 0.7; y += dy / d * push * 0.8 + push * 0.12;
    fish.push([x, y, z, Math.sin(a) > 0 ? -1 : 1, i]);
  }
  fish.sort((a, b) => a[2] - b[2]);
  for (const [x, y, z, dir, i] of fish) {
    const lit = clamp(Math.floor((z + 1) * 1.1 + 0.7 + sine(t, 6, x / 90)), 0, 3);
    c.set(x, y, P.silver[lit]); c.set(x + dir, y, P.silver[Math.min(3, lit + 1)]); c.set(x - dir, y, P.silver[Math.max(0, lit - 1)]);
    if (z > 0.1) { c.set(x + dir * 2, y, P.silver[lit]); c.set(x, y + 1, P.silver[Math.max(0, lit - 1)]); if (i & 1) c.set(x - dir * 2, y - 1, P.silver[0]); }
  }

  // The turtle follows the manta across the empty water, up toward the light, and is gone before the next pass.
  const tq = phase(t - 0.25) / 0.7;
  if (tq < 1) {
    const x = lerp(-34, 424, tq), y = 104 - 62 * smooth(0, 0.9, tq) + 5 * Math.sin(tq * 14);
    turtle(c, P, x, y, -0.2 + 0.16 * Math.cos(tq * 14) - 0.1 * Math.sin(tq * Math.PI), Math.sin(tq * TAU * 7), dark);
  }
  manta(c, P, t, dark);

  stamp(c, reefPlate(mode));
  // Soft shade of the manta slides over the sand.
  for (let i = -34; i <= 34; i++) for (let j = -4; j <= 4; j++) if ((i / 34) ** 2 + (j / 4) ** 2 < 1 && m.x + i > 124 && m.x + i < 252) c.set(m.x + i, 194 + j, P.stone[1], 0.26);
  // Caustic net on the sand.
  for (let y = 188; y < 214; y++) for (let x = 122; x < 256; x++) {
    const u = x / 7 + Math.sin(y / 4 + TAU * 2 * t) * 0.8, w = y / 2.6 + Math.sin(x / 9 - TAU * 3 * t) * 0.9;
    if (Math.abs(Math.sin(u + Math.sin(w)) + Math.sin(w * 0.8 - u * 0.4)) < 0.13 && hash(x >> 2, y, 7) > 0.35) c.set(x, y, P.sand[dark ? 5 : 6], dark ? 0.6 : 0.72);
  }

  // Sea fans and sponges.
  const sway = (k, foot, h) => (y) => k * Math.pow(clamp((foot - y) / h), 1.5) * (sine(t, 4, foot * 0.13) + 0.4 * sine(t, 7, foot * 0.31));
  const f1 = cached("fan1" + mode, () => fan(46, P.red, 3)), f2 = cached("fan2" + mode, () => fan(34, P.violet, 9)), f3 = cached("fan3" + mode, () => fan(26, P.gold, 14));
  stamp(c, f1, -22, 88, sway(3.2, 46, 46));
  stamp(c, f2, 334, 106, sway(2.6, 34, 34));
  stamp(c, f3, 88, 154, sway(2, 26, 26));
  const glow = 0.5 + 0.5 * sine(t, 3);
  if (dark) for (const [x, y, r] of [[350, 118, 26], [331, 134, 18]]) bloom(c, x, y, r, P.glass[1], 0.16 + 0.12 * glow);
  vase(c, 349, 142, 10, 44, P.glass, 3); vase(c, 333, 150, 7, 30, P.glass, -5); vase(c, 361, 137, 6, 24, P.glass, 5);

  // The moray slides out to watch the school pass, then backs into its den.
  const out = visit(t, 0.12, 0.5, 0.1);
  if (out > 0.02) {
    const reach = 25 * out, gape = 1.4 + 1.2 * sine(t, 12), lit = smooth(0.02, 0.12, out);
    const eel = guard(c, (x, y, q) => c.set(x, y, q, lit)); // the head comes out of the dark of the den
    ribbon(eel, (u) => [281 - u * (reach + 3), 193 - Math.sin(u * 1.5) ** 2 * 7 * out + 1.4 * u * sine(t, 5, u * 0.4)], (u) => 3.6 + u * 1.2, 70, (u, v) => (u * reach < 3 - v * 2 ? (u * reach < 1.4 - v ? null : P.gold[0]) : hash((u * reach) / 2, v * 2, 9) > 0.7 ? P.gold[1] : pick(P.gold, clamp(0.56 - v * 0.32 - 0.3 * smooth(9, 2, u * reach), 0, 0.999))));
    const hx = 278 - reach, hy = 193 - Math.sin(1.5) ** 2 * 7 * out + 1.4 * sine(t, 5, 0.4);
    ribbon(eel, (u) => [hx - u * 9, hy - 1.5 - u * 0.6], (u) => 3.4 * (1 - u * 0.62), 24, (u, v) => pick(P.gold, clamp(0.66 - v * 0.24, 0, 0.999)));
    ribbon(eel, (u) => [hx - u * 8, hy + 2 + u * gape], (u) => 2 * (1 - u * 0.5), 20, (u, v) => pick(P.gold, clamp(0.44 - v * 0.24, 0, 0.999)));
    eel.line(hx - 3, hy + 1.4, hx - 9, hy + 1 + gape * 0.4, P.ink);
    eel.set(hx - 4, hy - 3, P.foam); eel.set(hx - 5, hy - 3, P.ink);
  }

  // Anemone garden: a clownfish pair plays peekaboo between the tentacle rows.
  const pair = (x, y, w, k, ph) => {
    const a = TAU * (k * t + ph), px = x + Math.cos(a) * w, py = y - 12 - 6 * Math.sin(a * 2);
    c.sprite(px - 6, py - 4, CLOWN[phase(t, 60, ph) < 0.5 ? 0 : 1], { o: P.orange[3], d: P.orange[2], w: dark ? 0xd8f2f4 : 0xfffbea, k: P.orange[0], e: P.ink }, Math.sin(a) > 0);
  };
  crown(c, 64, 182, 15, 17, P.aqua, dark ? P.violet[5] : P.pink[4], t, 111, false);
  pair(64, 181, 15, 3, 0.1); pair(66, 178, 12, 3, 0.62);
  ball(c, 64, 188, 14, 8, P.pink, { cut: 9, lift: -0.2, tex: (x) => (x % 3 ? 0 : -0.12) });
  crown(c, 64, 185, 14, 16, P.aqua, dark ? P.violet[5] : P.pink[5], t, 112, true);
  crown(c, 326, 196, 10, 11, P.pink, P.gold[5], t, 113, false);
  crown(c, 326, 197, 9, 9, P.pink, P.gold[4], t, 114, true);

  // The first school patrols the open water between the banks. Each fish turns in its own moment.
  for (let i = 0; i < 34; i++) {
    const u = hash(i, 1, 121), v = hash(i, 2, 121), small = i % 3 === 0;
    const leg = TAU * (t + 0.1 - 0.03 * v), sx = 205 + 75 * Math.asin(0.95 * Math.sin(leg)) / Math.asin(0.95), back = Math.cos(leg) < 0;
    const x = sx + (u - 0.5) * 118 + 5 * sine(t, 2, v), y = 122 + (v - 0.5) * 36 * (1.1 - Math.abs(u - 0.5)) + 7 * Math.sin((sx + u * 90) / 34) * 0.7 + 1.6 * sine(t, 9, u);
    const flick = phase(t, 72, u) < 0.5 ? 0 : 1;
    if (small) c.sprite(x, y, CHROMIS[flick], { t: P.aqua[2], h: P.aqua[5], a: P.aqua[3], b: P.aqua[4], c: P.aqua[2], e: P.ink }, back);
    else { const r = i % 2 ? P.orange : P.pink; c.sprite(x, y, ANTHIAS[flick], { t: r[2], h: r[5], a: r[3], b: r[4], c: P.violet[3], e: P.ink }, back); }
  }
  // Two tangs and a moorish idol graze along the banks. The second tang keeps to the wake of the first.
  const tint = { b: dark ? 0x3f6fe0 : 0x2f6fc4, B: dark ? 0x2a49b8 : 0x3f8fe0, h: dark ? 0x7fb6ff : 0x9ad0f5, d: dark ? 0x1b2f80 : 0x2458a0, k: P.ink, y: P.gold[4], e: P.foam };
  for (const lag of [0, 0.045])
    c.sprite(128 + 74 * sine(t, 1, 0.3 - lag), 164 + 6 * sine(t, 3) + (lag ? 8 + 2 * sine(t, 4) : 0), TANG[phase(t, 40, lag * 9) < 0.5 ? 0 : 1], tint, sine(t, 1, 0.55 - lag) < 0);
  const ix = 246 + 28 * sine(t, 1, 0.55);
  c.sprite(ix, 134 + 5 * sine(t, 2, 0.1), IDOL, { w: dark ? 0xcfeaf2 : 0xfff8dc, k: P.ink, y: P.gold[4], o: P.orange[3], e: P.foam }, sine(t, 1, 0.8) < 0);

  // Giant clam: opens slowly, shows its pearl and lets a string of bubbles go.
  const open = visit(t, 0.55, 0.92, 0.07);
  clam(c, 176, 200, open, P, ramp(dark ? "5a86b8 a8d6e4 ffffff" : "c2a6b8 f1dcd6 fffdf4"));
  if (dark && open > 0.3) bloom(c, 177, 196, 13, P.glass[2], 0.2 * open);
  for (let i = 0; i < 26; i++) {
    const vent = [[177, 194], [24, 164], [343, 180], [120, 188]][i % 4], life = phase(t, 2, hash(i, 1, 131));
    if (i % 4 === 0 && visit(t - life / 2, 0.55, 0.92, 0.04) < 0.5) continue;
    const y = lerp(vent[1], 14, life), r = 1 + 2.4 * hash(i, 2, 131) * (0.5 + life * 0.6);
    bubble(c, vent[0] + (hash(i, 3, 131) - 0.5) * 12 + Math.sin(life * 17 + i) * 3, y, r, P.bubble, 0.9 * smooth(0, 0.06, life) * smooth(1, 0.93, life));
  }
  for (let i = 0; i < 44; i++) {
    const x = hash(i, 1, 141) * W + 6 * sine(t, 2, hash(i, 2, 141)), y = 30 + phase(hash(i, 3, 141) - t) * 150;
    c.set(x, y, P.mote, (dark ? 0.6 : 0.32) * (0.6 + 0.4 * sine(t, 5, hash(i, 4, 141))) * smooth(30, 44, y) * smooth(180, 166, y));
  }
  // Seagrass frames the corners.
  for (let i = 0; i < 26; i++) {
    const right = i & 1, x = right ? 384 - hash(i, 1, 151) * 46 : 100 + hash(i, 1, 151) * 34, h = 14 + 20 * hash(i, 2, 151) * (right ? 1 : 0.7);
    blade(c, x, 217, h, 1.4, P.crust[1], (4 * sine(t, 4, x * 0.012) + 1.6 * sine(t, 7, x * 0.03)) * h / 26);
  }
}

// ================================================================ jelly nook

const NOOK = {
  light: {
    water: ramp("3495b7 3da2bd 45afc3 4ebcca 5ac3ca 66caca 72d1cb 7ed8cb 8adfcc 91e2ce 99e5d1 a1e8d3 a9ebd6 b1efd9 b9f0d9 c1f2da"),
    stone: ramp("1d4663 2c6078 45808e 6a9f9f 97beae c6dbbd eef0cf"), moss: ramp("2b6b56 4a8f5e 7cb56a b7d57d e6ee9f"),
    sand: ramp("5fa9ad 83c0b0 a8d4b4 cae3bb e6ecc4 f8f3d6 fffbe8"), shade: 0x3d8ba0, light: 0xfffdea,
    pink: ramp("8c3f6c c25f86 ea8aa0 fbb3b4 ffd6cc fff0e6"), peach: ramp("9a4a50 cf6f5a f2976b fdbd8b ffdcb0 fff3d8"),
    lilac: ramp("57458c 7d67b5 a68ed6 c9b3ea e5d6f7 f9f2ff"), butter: ramp("9a6a3c cf9a4a f0c566 fbe08f fff1bd fffbe4"),
    mint: ramp("1f6f78 379a8e 63c1a2 98dcb8 c9f0d0 effce6"), kelp: ramp("1c5a58 2c7a62 4d9c68 82bf75 bedd8c e9f3b4"),
    heart: ramp("b8406a ee6f8a ffb0b4 ffe8e4"), ink: 0x2b2750, blush: 0xff8f9c, white: 0xfffaf4, speck: 0xbfb2c9, bubble: 0xf0fff6,
  },
  dark: {
    water: ramp("11295c 122f63 12356b 133b72 14417a 164880 184f86 1b578c 1d5e92 206699 266e9d 2d77a2 347fa7 3b88ac"),
    stone: ramp("0a0e36 121846 1e285f 2f3d7c 48609c 6f8dbb a4c0d8"), moss: ramp("06283c 0d4550 18696a 2f9a86 72d0a4"),
    sand: ramp("14144a 211f5e 302d74 423f8b 5a58a3 7a7cbd a3aad6"), shade: 0x0d0f3c, light: 0x9fc4ee,
    pink: ramp("3a1a5c 6b2a80 a8459f e070b8 ffa6cf ffdced"), peach: ramp("431c50 7f3357 c45762 f58a70 ffc08f ffe9c4"),
    lilac: ramp("1f1b66 3a3393 6657c4 9a86ec c8b8ff efe8ff"), butter: ramp("3c2a50 7a5548 c08e4c f5c964 ffe99c fffbdc"),
    mint: ramp("07304f 0f5a6c 1d8d8c 46c7a9 98f0c8 e2fff0"), kelp: ramp("071f3c 0c3a4e 146060 299078 62c495 b8f0b8"),
    heart: ramp("8c2c72 e0558f ff98b4 ffe0ec"), ink: 0x0c0a2c, blush: 0xf0709c, white: 0xe6e8ff, speck: 0x7c78b8, bubble: 0x9adcf0,
  },
};

// Dunes: never below the old sand line, with a soft lip and hollow of their own.
const DUNE = knots([[0, 214], [41, 226], [87, 239], [138, 254], [177, 262], [225, 257], [272, 249], [333, 251], [379, 243], [441, 224], [512, 211]]);
const RISE = knots([[0, 2], [30, 6], [58, 1], [92, 7], [124, 2], [150, 8], [186, 11], [214, 3], [240, 1], [268, 4], [300, 9], [330, 5], [352, 1], [384, 6], [412, 2], [446, 7], [480, 2], [512, 5]]);
const SHORE = (x) => DUNE(x) - RISE(x);
const HEARTS = [["ab.ba", "bcbbb", "bbbbb", ".bbb.", "..a.."], [".ab.ba.", "abcbbba", "bccbbbb", "abbbbba", ".abbba.", "..aba..", "...a..."]];
const SEABUNNY = [
  "..k..k........g...", "..kk.kk......g.g..", "..wk.wk.....gwg...", "..wwwwwwwwwwwwg...", ".wwwkwwwkwwwkwww..",
  "wwewwewwwwwwwwwww.", "wpwwwwpwkwwwkwwss.", "wwwwwwwwwwwwwwsss.", ".sswwwwwwwwwsssss.", "..ssssssssssssss..",
];
const WALTZER = [
  "....g.g.......", "...gggg.......", "..gaaaab......", ".gaabbbb......", ".gaabkbbbbbb..", "..aabkbbpbbbb.", "..gaabbbb..bb.", "...aaabb......",
  "..gaaab.......", "g.aaabbb......", "gfaaabbcb.....", "fffaabbccb....", "ffffaabbccb...", ".fffaabbccb...", "..ffaabbccb...", "...aaabbcb....",
  "....aabbc.....", "....aabb......", "....aab.......", "...aab........", "...aab..aa....", "...aabbaaba...", "....aaaa.aa...", ".........a....",
];
const MAMA = [
  "......fff........", "....ffgggf.......", "...bbbbbbbbb.....", "t.bbhhhbbbbbbb...", "ttbhhbbbbbbbebb..", "tttbbbffbbbbebbb.",
  "tttbbfggfbbpbbbk.", "ttbbbbffbbbpbbb..", "t.bccbbbbbbbbb...", "...ccccccccbb....", "....fccccccf.....", "......f....f.....",
];
const FRY = [["...ff....", "t.bhhbb..", "ttbbbbeb.", "ttbbbbbpb", "t.bcccb..", "...ff...."], ["...ff....", ".tbhhbb..", ".tbbbbeb.", ".tbbbbbpb", ".tbcccb..", "....ff..."]];

const inHeart = (x, y) => { const a = x * x + y * y - 1; return a * a * a - x * x * y * y * y <= 0; };
// A heart-shaped brain coral with grooves that follow its outline.
function heartCoral(c, x, y, k, r) {
  for (let j = -k * 1.4; j <= k * 1.3; j++) for (let i = -k * 1.35; i <= k * 1.35; i++) {
    const u = i / k, v = -j / k;
    if (!inHeart(u, v)) continue;
    let ring = 1;
    while (ring > 0.2 && inHeart(u / ring, v / ring)) ring -= 0.05;
    c.set(x + i, y + j, pick(r, clamp(0.58 - u * 0.2 + v * 0.26 + (phase(ring * 3.4) < 0.32 ? -0.2 : 0.04), 0, 0.999)));
  }
}
function boulder(c, x, y, rx, ry, P, s) {
  ball(c, x, y, rx, ry, P.stone, {
    edge: (a) => 0.04 * Math.sin(a * 3 + s) + 0.03 * Math.sin(a * 7 + s * 2), lift: -0.04,
    tex: (px, py) => { const [id, crack] = facet(px / 9, py / 7, s); return (id - 0.5) * 0.18 + (crack < 0.07 ? -0.1 : 0) + (hash(px, py, s) > 0.94 ? 0.12 : 0); },
  });
  for (let i = -rx; i <= rx; i++) {
    const n = i / rx, top = y - ry * Math.sqrt(Math.max(0, 1 - n * n)), depth = ry * (0.3 + 0.34 * noise((x + i) / 5, s, 3)) * (1 - n * n);
    for (let j = 0; j < depth; j++) c.set(x + i, top + j, pick(P.moss, clamp(0.94 - j / depth * 0.62 - n * 0.16 + (hash(x + i, j, s) - 0.5) * 0.24, 0, 0.999)));
  }
}
const nookPlate = (mode) => cached("nook-plate-" + mode, () => layer(512, 288, (c) => {
  const P = NOOK[mode];
  for (let x = 0; x < 512; x++) for (let y = Math.round(SHORE(x)); y < 288; y++) {
    const d = y - SHORE(x), wave = Math.sin(d * 0.42 + Math.sin(x * 0.045 + 1) * 1.6 + x * 0.03);
    let v = 0.52 + wave * 0.13 * smooth(1, 9, d) + (noise(x / 22, y / 3, 201) - 0.5) * 0.2 - d * 0.003 + 0.16 * Math.exp(-(((x - 262) / 120) ** 2));
    if (d < 1 + 2.4 * noise(x / 19, 1, 206)) v += 0.24 * smooth(0.25, 0.6, noise(x / 13, 2, 207)) + 0.05; // the lit lip thins out and breaks
    if (hash(x, y, 203) > 0.982) v += 0.16; else if (hash(x, y, 204) > 0.985) v -= 0.18;
    v -= 0.2 * (smooth(120, 20, x) + smooth(392, 500, x));
    c.set(x, y, pick(P.sand, clamp(v, 0, 0.999)));
  }
  const shell = (x, y, r) => { for (let i = -4; i <= 4; i++) for (let j = 0; j < 5 - Math.abs(i) * 0.7; j++) c.set(x + i, y - j, r[clamp(4 - (i & 1) * 2 - (j < 1 ? 1 : 0), 0, 5)]); };
  // Left garden.
  boulder(c, 8, 238, 25, 20, P, 211); staghorn(c, 11, 222, 1.5, 11, 3, P.pink, 7);
  boulder(c, 40, 251, 22, 15, P, 212); boulder(c, -2, 270, 26, 20, P, 213);
  heartCoral(c, 71, 251, 10, P.pink); boulder(c, 66, 272, 20, 13, P, 214); boulder(c, 28, 281, 25, 15, P, 215);
  tube(c, 3, 262, 4, 22, P.lilac, 9); tube(c, 13, 265, 4, 15, P.lilac, 10);
  boulder(c, 96, 277, 15, 10, P, 216); brain(c, 118, 281, 11, 9, P.butter, 58); staghorn(c, 50, 270, 1.62, 7, 2.2, P.peach, 23);
  // Right garden.
  boulder(c, 504, 234, 26, 20, P, 221); boulder(c, 474, 247, 21, 13, P, 222); staghorn(c, 447, 246, 1.62, 7, 2.2, P.butter, 17);
  boulder(c, 510, 268, 24, 19, P, 223); boulder(c, 444, 260, 18, 12, P, 224); heartCoral(c, 418, 257, 9, P.lilac);
  boulder(c, 478, 277, 25, 16, P, 225); tube(c, 503, 262, 4, 17, P.peach, 11); tube(c, 511, 264, 4, 25, P.peach, 12);
  boulder(c, 414, 275, 16, 10, P, 226); brain(c, 442, 283, 13, 10, P.mint, 57); boulder(c, 390, 284, 11, 8, P, 227);
  shell(164, 277, P.pink); shell(352, 274, P.butter); shell(231, 281, P.lilac);
  // A sleepy starfish.
  c.sprite(287, 276, [".....aa.....", "....abba....", "....abba....", "aaaabhbbaaaa", "abbbbbbbbbba", ".abbkbbkbba.", "..apbbbbpa..", "..abbbbbba..", ".abbbaabbba.", ".aba....aba.", ".aa......aa."],
    { a: P.peach[1], b: P.peach[3], h: P.peach[5], k: P.ink, p: P.blush });
}));

function hermit(c, P, x, y, t, dir) {
  const put = (i, j, col) => c.set(x + dir * i, y + j, col), step = phase(t, 30);
  for (let k = 0; k < 3; k++) for (const side of [0, 1]) {
    const lift = phase(step + k / 3 + side / 2) < 0.4 ? 1 : 0, foot = 5 + k * 4;
    put(foot - side, -4 - lift, P.peach[1]); put(foot + 1 - side, -3 - lift, P.peach[side ? 1 : 2]); put(foot + 1 - side, -2 - lift, P.peach[2]); put(foot + 2 - side, -1 - lift, P.peach[1]);
  }
  const bob = Math.round(Math.sin(step * TAU) * 0.6);
  ball(c, x - dir * 3, y - 9 + bob, 9, 8, P.lilac, { tex: (px, py) => { const u = dir * (px - x) + 3, v = py - y + 9 - bob; return phase(Math.atan2(v, u) / TAU + Math.hypot(u, v) / 4.6) < 0.26 ? -0.26 : 0.05; } });
  ball(c, x + dir * 7, y - 6 + bob, 5, 4, P.peach);
  for (const i of [6, 10]) { put(i, -11 + bob, P.peach[3]); put(i, -12 + bob, P.white); put(i + 1, -12 + bob, P.ink); put(i, -13 + bob, P.ink); put(i + 1, -13 + bob, P.white); }
  put(6, -5 + bob, P.blush); put(10, -5 + bob, P.blush); put(8, -5 + bob, P.ink);
  const wave = Math.round(1.6 * sine(t, 16));
  ball(c, x + dir * 13, y - 6 - wave, 3, 3, P.peach); put(15, -9 - wave, P.peach[4]); put(14, -8 - wave, P.peach[0]);
}
function octopus(c, P, x, y, t) {
  const breathe = sine(t, 6), R = P.pink, blink = phase(t, 5) > 0.95;
  for (let k = 0; k < 6; k++) {
    const a = (k - 2.5) / 2.5, wave = k === 0 ? sine(t, 8) : 0;
    ribbon(c, (u) => k === 0 ? [x - 8 - u * 13 - 3 * Math.sin(u * 3), y + 5 - u * 17 + wave * 4 * u * u] : [x + a * (7 + 13 * u), y + 6 + 7 * u * u + 1.6 * Math.sin(u * 7 + k + TAU * 4 * t) * u],
      (u) => 2.6 * (1 - u * 0.66), 44, (u, v) => (Math.floor(u * 16) % 2 && v > 0.2 ? R[4] : pick(R, clamp(0.56 - v * 0.24, 0, 0.999))));
  }
  ball(c, x, y - 4, 11 + breathe * 0.5, 11 - breathe * 0.6, R, { lift: 0.06, tex: (px, py) => (hash(px >> 1, py >> 1, 5) > 0.93 && py < y - 6 ? 0.18 : 0) });
  for (const i of [-5, 3]) {
    if (blink) c.line(x + i, y - 1, x + i + 2, y - 1, P.ink);
    else { c.rect(x + i, y - 3, 3, 4, P.ink); c.set(x + i, y - 3, P.white); }
  }
  c.rect(x - 8, y + 2, 2, 1, P.blush); c.rect(x + 7, y + 2, 2, 1, P.blush); c.set(x - 1, y + 2, P.ink); c.set(x, y + 3, P.ink); c.set(x + 1, y + 2, P.ink);
}
// Feather worms unfurl like tiny parasols and duck when somebody walks by.
function worm(c, x, y, h, r) {
  if (h < 1) { c.set(x, y, r[1]); return; }
  for (let j = 0; j < h; j++) for (let i = -Math.round((h - j) * 0.55); i <= (h - j) * 0.55; i++) if (j % 2 === 0 || i === 0) c.set(x + i, y - j - 1, r[clamp(3 + (i < 0 ? 1 : 0) - (Math.abs(i) > (h - j) * 0.4 ? 0 : 1), 0, 5)]);
}
function kelp(c, x, y, h, r, t, s) {
  const dx = (u) => (7 * sine(t, 3, s * 0.21 - u * 0.24) + 3 * sine(t, 5, s * 0.4 - u * 0.3)) * u + 3 * Math.sin(u * 5 + s);
  for (let j = 0; j < h; j++) c.rect(x + dx(j / h), y - j, 2, 1, r[1]);
  for (let j = 8; j < h; j += 7) {
    const u = j / h, side = (j / 7 | 0) & 1 ? 1 : -1, len = 13 * (1.1 - u * 0.6), flap = sine(t, 4, s * 0.3 - u);
    ribbon(c, (q) => [x + dx(u) + side * q * len, y - j - Math.sin(q * 2) * 8 + q * q * (3 + flap * 2)], (q) => 2.4 * Math.sin(Math.PI * (0.12 + q * 0.86)), 26, (q, v) => pick(r, clamp(0.5 - v * 0.26 + u * 0.18, 0, 0.999)));
    c.set(x + dx(u) + side, y - j, r[5]);
  }
}

function jellyNook(c, mode, t) {
  const P = NOOK[mode], dark = mode === "dark";
  folds(c, P.water, dark ? 1.2 : 2.4, 16, 214);
  // Misty coral heads between the far dunes and the sand.
  const mist = cached("nook-mist", () => layer(512, 288, (l) => {
    const r = [1, 1, 2, 2, 3, 3];
    staghorn(l, 146, 262, 1.6, 7, 2, r, 5); brain(l, 170, 258, 11, 13, r, 3); staghorn(l, 197, 262, 1.5, 6, 1.8, r, 17);
    staghorn(l, 300, 252, 1.6, 6, 1.8, r, 7); table(l, 324, 240, 15, r, 4); staghorn(l, 350, 252, 1.5, 8, 2.2, r, 29); brain(l, 372, 244, 9, 12, r, 9);
  }));
  for (let i = 0; i < mist.px.length; i += 3) c.set(mist.px[i], mist.px[i + 1], dark ? 0x3a72b0 : 0x86d8d0, 0.1 + mist.px[i + 2] * 0.1);
  kelp(c, 7, 232, 116, P.kelp, t, 1); kelp(c, 20, 236, 82, P.kelp, t, 3); kelp(c, 505, 226, 118, P.kelp, t, 2); kelp(c, 492, 232, 76, P.kelp, t, 5);
  // A mother fish leads her class home through the lower water while the mint jelly is high.
  const trip = phase(t - 0.122);
  for (let i = 8; i >= 0; i--) {
    const x = lerp(-30, 660, trip) - (i ? 16 + i * 13 : 0), y = 213 + 11 * smooth(230, 150, x) * smooth(20, 120, x) + 5 * Math.sin(x / 34) + (i ? 2.2 * sine(t, 14, i * 0.21) : 0);
    if (x < -20 || x > 520) continue;
    if (!i) c.sprite(x - 8, y - 6, MAMA, { t: P.peach[2], b: P.butter[3], h: P.butter[5], c: P.butter[4], f: P.peach[3], g: P.peach[4], e: P.ink, p: P.blush, k: P.ink });
    else { const r = [P.butter, P.pink, P.lilac, P.mint][i % 4]; c.sprite(x - 4, y - 3, FRY[phase(t, 60, i * 0.3) < 0.5 ? 0 : 1], { t: r[2], b: r[3], h: r[5], c: r[4], f: r[2], e: P.ink, p: P.blush }); }
  }

  stamp(c, nookPlate(mode));
  // Young eelgrass along the crest.
  for (let i = 0; i < 46; i++) {
    const right = i & 1, x = right ? 392 + hash(i, 1, 261) * 60 : 44 + hash(i, 1, 261) * 90, h = 6 + 9 * hash(i, 2, 261);
    blade(c, x, SHORE(x) + 3, h, 0.7, P.kelp, 3 * sine(t, 4, x * 0.008) + 1.5 * sine(t, 7, x * 0.02));
  }

  // Sun coins roll over the dune.
  for (let y = 246; y < 284; y++) for (let x = 128; x < 384; x++) if (y > SHORE(x) + 3) {
    const u = x / 11 + Math.sin(y / 5 + TAU * 2 * t) * 0.9, w = y / 4 + Math.sin(x / 15 - TAU * 3 * t);
    if (Math.abs(Math.sin(u + Math.sin(w)) + Math.sin(w * 0.8 - u * 0.4)) < 0.1) c.set(x, y, P.light, dark ? 0.22 : 0.5);
  }

  // The hermit crab digs itself out, promenades from one garden to the other and digs in again; its neighbours react.
  const out = visit(t, 0.03, 0.97, 0.06), cx = lerp(386, 102, clamp((t - 0.09) / 0.82));
  // Garden eels dance to the jellies' beat and shrink back as the crab goes by.
  for (let i = 0; i < 9; i++) {
    const x = [154, 164, 175, 186, 198, 312, 323, 335, 346][i], y = SHORE(x) + 6 + (i % 3) * 2, near = out * smooth(58, 20, Math.abs(x - cx));
    const h = (18 + 9 * hash(i, 1, 231)) * (1 - 0.86 * near), sway = 4.5 * sine(t, 7, i * 0.07) + 2 * sine(t, 4, i * 0.12);
    for (let k = -3; k <= 3; k++) c.set(x + k, y + 1, P.shade, 0.5 - Math.abs(k) * 0.1);
    ribbon(c, (u) => [x + sway * u * u, y - h * u], () => 1, Math.ceil(h * 1.6), (u, v) => (phase(u * h / 6) < 0.42 ? P.peach[v < 0 ? 3 : 2] : P.butter[v < 0 ? 5 : 4]));
    const hx = x + sway, hy = y - h, d = sway > 0 ? 1 : -1;
    c.rect(hx - 1, hy - 2, 4, 3, P.butter[5]); c.rect(hx + (d > 0 ? 2 : -2), hy - 1, 2, 2, P.butter[4]); c.set(hx + (d > 0 ? 1 : 0), hy - 1, P.ink);
  }
  if (out > 0) {
    const y = Math.round(SHORE(cx) + 21 + 2 * Math.sin(cx / 21));
    for (let i = -11; i <= 13; i++) c.set(cx - i, y, P.shade, 0.4 * out);
    hermit(guard(c, (x, j, q, a) => { if (Math.round(j) < y) c.set(x, j, q, a); }), P, cx, y + Math.round(24 * (1 - out)), t, -1);
  }
  for (const [x, y, i] of [[92, 268, 0], [101, 268, 1], [114, 273, 2], [122, 273, 3], [409, 266, 4], [419, 266, 5], [438, 274, 6], [447, 274, 7]]) {
    const near = out * smooth(70, 42, Math.abs(x - cx));
    worm(c, x, y, Math.round((7 + (i % 3)) * (1 - near) * (0.86 + 0.14 * sine(t, 5, i * 0.17))), [P.mint, P.pink, P.butter, P.lilac][i % 4]);
  }

  // Behind the rocks: anemones, an octopus that waves, a sea bunny out for a stroll.
  crown(c, 142, 279, 9, 13, P.mint, P.butter[4], t, 241, false); ball(c, 142, 282, 8, 5, P.mint, { lift: -0.1 }); crown(c, 142, 281, 8, 11, P.mint, P.butter[5], t, 242, true);
  crown(c, 370, 278, 9, 13, P.pink, P.butter[4], t, 243, false); ball(c, 370, 281, 8, 5, P.pink, { lift: -0.1 }); crown(c, 370, 280, 8, 11, P.pink, P.butter[5], t, 244, true);
  octopus(c, P, 489, 217, t);
  const hop = 24 + 9 * sine(t, 1, 0.12), look = sine(t, 1, 0.37) < 0;
  c.sprite(hop, 226 + Math.round(Math.abs(hop - 40) * 0.12), SEABUNNY, { w: P.white, s: P.speck, k: P.ink, e: P.ink, p: P.blush, g: P.peach[3] }, !look);

  // Seahorses waltz in the quiet corner, face to face, and part with a small heart.
  const a = TAU * 3 * t, wx = 446 + 7 * sine(t, 1), wy = 74 + 7 * sine(t, 2, 0.2);
  const dance = [[Math.cos(a), Math.sin(a), P.butter, P.peach], [-Math.cos(a), -Math.sin(a), P.lilac, P.pink]].sort((p, q) => p[1] - q[1]);
  for (const [u, v, r, f] of dance)
    c.sprite(wx + u * 15 - 7, wy + v * 5 - 12, WALTZER, { a: r[2], b: r[3], c: r[4], f: f[3], g: f[2], k: P.ink, p: P.blush }, u > 0);

  // The two old hearts keep their paths. Smaller ones join in and circle them upward.
  const heart = (x, y, big, a) => c.sprite(x - (big ? 3 : 2), y - 2, HEARTS[big ? 1 : 0], { a: P.heart[0], b: P.heart[1], c: P.heart[3] }, false, a);
  for (const [t0, x0, y0] of [[0.17, 148, 104], [0.597, 374, 130]]) for (let i = 0; i < 6; i++) {
    // Three pairs; each pair turns around its own rising centre.
    const age = phase(t - t0 - (i >> 1) * 0.034) / 0.26;
    if (age >= 1) continue;
    const spin = TAU * (age * 1.5 + (i & 1) / 2 + (i >> 1) * 0.15), grow = 8 + 6 * age;
    heart(x0 - age * 14 + 9 * Math.sin(age * 5 + i) + Math.cos(spin) * grow, y0 - 4 - age * 66 + Math.sin(spin) * 5, !(i & 1), smooth(0, 0.12, age) * smooth(1, 0.72, age));
  }
  for (let i = 0; i < 3; i++) { const age = phase(t, 3, i / 3 * 0.12) / 0.5; if (age < 1) heart(wx + 5 * Math.sin(age * 9 + i * 2), wy - 14 - age * 26, false, smooth(0, 0.15, age) * smooth(1, 0.6, age) * (i ? 0.75 : 1)); }
  for (let i = 0; i < 16; i++) {
    const [x, y] = [[118, 268], [417, 244], [12, 244], [498, 210]][i % 4], life = phase(t, 2, hash(i, 1, 251));
    bubble(c, x + (hash(i, 2, 251) - 0.5) * 10 + 4 * Math.sin(life * 13 + i), y - life * 190, 1 + 2.2 * hash(i, 3, 251), P.bubble, 0.8 * smooth(0, 0.06, life) * smooth(1, 0.86, life));
  }
}

// ================================================================ pearl abyss

const ABYSS = {
  light: {
    water: ramp("47a4a5 5cb9b1 76cbbb 92d9c3 afe5cb cbeed3 e2f5da f4fae2 fffbe6"),
    stone: ramp("0e3447 15465a 1f5d6d 317a84 549e9b 8cc6b2 cdeace"), crust: [ramp("4d4570 756a98 a498bf d3c4dc f3e8f0"), ramp("1d5a4c 32805f 5dab78 97cf95 d6edb4")],
    pink: ramp("7a3560 b4557a e27f92 f7aaa8 ffd4c6 fff1e4"), gold: ramp("7d5233 b97e3c e3ad55 f8d384 ffeeba fffbe6"),
    lilac: ramp("463b7a 6b5cab 9684d0 beade8 e0d4f8 faf4ff"), mint: ramp("125a64 25837f 4cb09a 8bd4b2 c6efcf f3ffe8"),
    red: ramp("7c2843 b8405a e8697a ffa0a0"), silver: ramp("3a6f88 6ba1ae a6d0cb d9f0e2 fbfff6"), shell: ramp("8c4a44 c4735a f0b48c fff0dc"),
    pearl: ramp("c9a9bd f0dcd8 fffef6"), ink: 0x12304a, glow: 0xfff6d8, spark: 0xffffff, fish: ramp("1f6076 3f8f97 9fd8c4"),
  },
  dark: {
    water: ramp("030511 040819 060c23 08112e 0a173a 0e1f48 122857 173268 1d3d7c"),
    stone: ramp("02030f 060b26 0b153c 13265a 213f86 3e68b8 8cb8f2"), crust: [ramp("170f3e 2c1c62 4f3694 8160cc c0a4f4"), ramp("041b30 08344a 0f5868 239a94 7ae6c4")],
    pink: ramp("2c0d48 5e1a6c a42c92 ea4fb0 ff93ce ffdcf0"), gold: ramp("2e1a3c 6c3b3c b9702f f4ab3c ffdc78 fffad0"),
    lilac: ramp("150f4a 2b2180 4f3dbe 8068ee b8a4ff ece4ff"), mint: ramp("031c3c 06405e 0b7484 17b0a0 5cf0c4 d6ffec"),
    red: ramp("4a1040 9a2050 f0486c ff9a94"), silver: ramp("12306a 2a5fa0 5a9fd0 a4dcec f0ffff"), shell: ramp("3c1c4c 80385c d8805c ffdca8"),
    pearl: ramp("6fa4d8 c8ecf8 ffffff"), ink: 0x02040f, glow: 0x8ff4ff, spark: 0xb8fff4, fish: ramp("0e2c5c 1f5a94 62c0dc"),
  },
};

// A smooth curve through points; s runs from 0 to 1 and extrapolates past both ends.
const spline = (p) => (s) => {
  const f = clamp(s, 0, 0.9999) * (p.length - 1), i = Math.floor(f), u = f - i;
  const at = (k) => p[clamp(k, 0, p.length - 1)];
  const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
  return [0, 1].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u * u + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * u ** 3)
    + (s < 0 ? s : s > 1 ? s - 1 : 0) * (p.length - 1) * (s < 0 ? p[1][k] - p[0][k] : p.at(-1)[k] - p.at(-2)[k]));
};
// Jellies are the only warm or violet shapes in the open water, so new swimmers can pass behind them.
// Openness is judged on the old frame, so layered strokes of one swimmer never block each other.
const behind = (c, open) => {
  const old = new Map();
  return guard(c, (x, y, color, alpha) => {
    x = Math.round(x); y = Math.round(y);
    const k = y * c.width + x;
    if (!old.has(k)) { const q = c.get(x, y); old.set(k, q >= 0 && open(q >> 16, (q >> 8) & 255, q & 255, x, y)); }
    if (old.get(k)) c.set(x, y, color, alpha);
  });
};

// The tower stems grow like kelp: each old stem is lifted out row by row, so its lamps and haze
// survive, and set down again along its own drawn curve with swollen joints.
const STEMS = [ // left edge, right edge, bend
  [[[137, 51], [150, 50], [175, 50], [210, 48], [240, 49], [262, 47]], [[137, 59], [175, 59], [210, 61], [240, 62], [262, 64]], [[137, 0], [152, 3], [170, 7], [190, 7], [208, 3], [228, -1], [246, 0], [262, 3]], 1], // 1: vines stand on its left, so mend from the right
  [[[73, 113], [120, 113], [160, 114], [222, 114], [236, 111]], [[73, 118], [120, 118], [160, 120], [200, 121], [222, 122], [236, 125]], [[73, 0], [88, -3], [106, -5], [126, -1], [146, 5], [168, 6], [188, 1], [206, -4], [224, -3], [236, 0]]],
  [[[152, 153], [170, 152], [200, 151], [230, 149], [246, 147]], [[152, 155], [230, 155], [246, 157]], [[152, 0], [166, 4], [184, 5], [204, 0], [222, -4], [238, -2], [246, 0]]],
  [[[71, 398], [110, 396], [160, 395], [200, 392], [226, 391]], [[71, 402], [110, 403], [160, 401], [226, 401]], [[71, 0], [88, 4], [106, 6], [126, 3], [146, -3], [168, -5], [190, 0], [210, 4], [226, 1]]],
  [[[139, 359], [220, 359], [246, 356]], [[139, 361], [180, 362], [220, 364], [246, 367]], [[139, 0], [154, -4], [174, -6], [196, -1], [214, 4], [232, 4], [246, 0]]],
  [[[114, 429], [170, 428], [183, 428]], [[114, 431], [170, 432], [183, 432]], [[114, 0], [130, 3], [150, 4], [168, 1], [183, 0]]],
  [[[168, 462], [200, 461], [240, 459], [260, 458]], [[168, 468], [240, 468], [260, 470]], [[168, 0], [182, -4], [200, -6], [220, -2], [238, 3], [260, 1]]],
  [[[141, 91], [190, 91]], [[141, 95], [190, 95]], [[141, 0], [155, 3], [170, 3], [182, 0], [190, 0]]],
  [[[170, 236], [262, 235]], [[170, 241], [262, 242]], [[170, 0], [190, 4], [212, 3], [234, -3], [262, 0]]],
  [[[166, 187], [262, 188]], [[166, 190], [262, 193]], [[166, 0], [186, -3], [208, -4], [230, 2], [262, 0]]],
  [[[140, 331], [200, 329], [262, 330]], [[140, 333], [262, 334]], [[140, 0], [160, 3], [184, 4], [206, -2], [230, -3], [262, 0]]],
];
function regrow(c, water) {
  for (const [l, r, b, side] of STEMS) {
    const left = knots(l), right = knots(r), bend = knots(b), rows = [];
    for (let y = l[0][0]; y <= l.at(-1)[0]; y++) {
      const x0 = Math.round(left(y)), x1 = Math.round(right(y)), w = x1 - x0 + 1, px = [];
      for (let x = x0; x <= x1; x++) { const q = c.get(x, y); px.push(water(q) ? q : rows.at(-1)?.px[Math.min(x - x0, rows.at(-1).px.length - 1)] ?? q); }
      rows.push({ y, x0, w, px, joint: w > 3 && px.filter((q) => q === px[0]).length > w * 0.8 });
    }
    // A joint line sticks out past the stem. Clear it with the row, mirrored from the water beside it.
    for (const { y, x0, w, joint } of rows) {
      const m = joint ? 4 : 1, a = x0 - m, z = x0 + w - 1 + m, fill = [];
      for (let x = a; x <= z; x++) fill.push(c.get(!side && x - a < z - x ? 2 * a - 1 - x : 2 * z + 1 - x, y));
      fill.forEach((q, i) => { if (water(q) && water(c.get(a + i, y))) c.set(a + i, y, q); });
    }
    rows.forEach(({ y, x0, w, px, joint }, i) => {
      const near = Math.min(...[-3, -2, -1, 0, 1, 2, 3].map((k) => (rows[i + k]?.joint ? Math.abs(k) : 9)));
      const n = w + (near < 2 ? 2 : near < 4 ? 1 : 0), x = x0 + Math.round(bend(y)) - ((n - w) >> 1);
      for (let k = 0; k < n; k++) if (water(c.get(x + k, y))) c.set(x + k, y, joint ? rows[Math.max(0, i - 1)].px[Math.min(w - 1, Math.floor(k * w / n))] : px[Math.min(w - 1, Math.floor(k * w / n))]);
      if (joint) for (let k = -1; k <= n; k++) { const v = (k + 0.5) / n * 2 - 1, yy = y + Math.round(1.6 * (1 - v * v)); if (water(c.get(x + k, yy))) c.set(x + k, yy, px[0], k < 0 || k === n ? 0.6 : 1); }
    });
  }
}
// Old masonry: ruler-straight courses are taken out and laid again by hand, sagging and broken.
const COURSES = [[10, 45, 63], [21, 14, 64], [33, 28, 66], [45, 13, 45], [57, 13, 66], [68, 13, 50], [139, 27, 48], [139, 60, 74], [164, 66, 80], [168, 72, 108], [189, 60, 84], [214, 64, 86],
  [22, 0, 12], [45, 0, 14], [58, 0, 12], [69, 0, 11], [82, 0, 13], [94, 0, 14], [106, 0, 13],
  [11, 452, 477], [46, 451, 477], [57, 449, 479], [70, 459, 491], [82, 477, 498], [93, 468, 500], [105, 444, 486], [117, 477, 496], [152, 474, 492], [178, 471, 488], [190, 477, 492], [214, 471, 490], [166, 437, 456], [33, 502, 511], [44, 502, 511], [68, 494, 511], [80, 500, 511]];
function relay(c) {
  const far = (a, b) => Math.abs((a >> 16) - (b >> 16)) + Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)) + Math.abs((a & 255) - (b & 255)) > 9;
  for (const [y, x0, x1] of COURSES) for (let x = x0; x <= x1; x++) {
    const col = [-3, -2, -1, 0, 1, 2, 3, 4].map((k) => c.get(x, y + k)), wall = col[0], under = col[7];
    const dy = Math.round(2.1 * Math.sin((x - x0) / 7.5 + y) + 1.2 * Math.sin(x / 3.4 + y * 2)), gone = noise(x / 8, y, 641) > 0.68;
    if (col.some((q) => q >> 16 > 200)) continue; // a window
    for (let k = 1; k < 7; k++) if (far(col[k], wall) && far(col[k], under)) c.set(x, y + k - 3, k < 4 ? wall : under);
    if (!gone) for (let k = 1; k < 7; k++) if (far(col[k], wall) && far(col[k], under)) c.set(x, y + k - 3 + dy, col[k]);
  }
}
// The lit crest of the near seabed, and how far new hummocks rise above it.
const CREST = knots([[0, 247], [48, 255], [66, 259], [125, 267], [170, 273], [250, 277], [305, 276], [360, 270], [410, 265], [456, 259], [512, 248]]);
const FAR_CREST = [knots([[62, 234], [100, 241], [130, 248], [160, 257], [190, 268]]), knots([[324, 268], [356, 256], [367, 252], [389, 245], [407, 241], [427, 236], [459, 232]])];
const FAR_HUMMOCK = [knots([[66, 0], [76, 5], [90, 3], [99, 0], [124, 0], [137, 5], [152, 2], [166, 6], [180, 2], [190, 0]]), knots([[324, 0], [336, 5], [350, 2], [364, 6], [380, 3], [390, 0], [432, 0], [444, 5], [458, 1]])];
const HUMMOCK = knots([[64, 0], [78, 4], [92, 1], [108, 6], [126, 2], [146, 6], [168, 1], [190, 7], [214, 3], [236, 8], [262, 4], [286, 1], [312, 7], [336, 3], [356, 7], [378, 1], [398, 5], [424, 2], [440, 5], [456, 0]]);
const RIDGE = knots([[0, 236], [66, 236], [110, 244], [160, 262], [200, 276], [318, 272], [358, 255], [427, 238], [460, 232], [512, 230]]);
const NEAR_L = knots([[0, 257], [40, 262], [84, 266], [120, 273], [150, 281], [176, 290]]);
const NEAR_R = knots([[338, 290], [362, 280], [396, 270], [440, 263], [478, 258], [512, 252]]);

// New banks lie behind the fans; the garden plate lies in front of them.
const abyssBank = (mode) => cached("abyss-bank-" + mode, () => layer(512, 288, (c) => {
  const P = ABYSS[mode];
  const veiled = mode === "dark" ? ramp("09163c 0e2150 24468c") : ramp("398d9d 4aa3a8 a5dcca");
  for (const [k, x0, x1] of [[0, 67, 99], [0, 125, 189], [1, 325, 389], [1, 433, 457]]) for (let x = x0; x <= x1; x++) {
    const top = Math.round(FAR_CREST[k](x) - FAR_HUMMOCK[k](x) + jag(x / 5, 655) * 0.7);
    for (let y = top; y < FAR_CREST[k](x) + 3; y++) c.set(x, y, veiled[y === top && noise(x / 8, 3, 656) > 0.34 ? 2 : noise(x / 6, y / 2, 657) > 0.6 ? 1 : 0]);
  }
  for (let x = 66; x < 456; x++) {
    const top = CREST(x) - HUMMOCK(x) + jag(x / 4, 651) * 0.8, turn = CREST(x + 3) - HUMMOCK(x + 3) - CREST(x - 3) + HUMMOCK(x - 3);
    for (let y = Math.round(top); y < CREST(x) + 5; y++) {
      const d = y - top;
      c.set(x, y, d < 1 && noise(x / 9, 1, 652) > 0.3 ? P.stone[turn < 1 ? 5 : 4] : pick(P.stone, clamp(0.5 - d * 0.03 + (noise(x / 7, y / 2.4, 653) - 0.5) * 0.24, 0.16, 0.56)));
    }
  }
}));
const abyssPlate = (mode) => cached("abyss-plate-" + mode, () => layer(512, 288, (c) => {
  const P = ABYSS[mode];
  tube(c, 139, 273, 2.4, 11, P.lilac, 21, false); tube(c, 145, 275, 2.8, 17, P.lilac, 22); tube(c, 234, 276, 2.4, 10, P.gold, 23, false); tube(c, 240, 277, 2.8, 15, P.gold, 24);
  tube(c, 370, 272, 2.6, 11, P.pink, 25, false); tube(c, 377, 272, 2.8, 16, P.pink, 26);
  stone(c, NEAR_L, 0, 176, 288, P.stone, P.crust, 301);
  stone(c, NEAR_R, 338, 511, 288, P.stone, P.crust, 311);
  staghorn(c, 24, 262, 1.5, 9, 2.8, P.lilac, 7); table(c, 92, 262, 14, P.mint, 6);
  brain(c, 118, 277, 11, 9, P.pink, 61); tube(c, 4, 262, 4, 20, P.gold, 14); tube(c, 12, 264, 3, 13, P.gold, 15);
  brain(c, 70, 274, 9, 7, P.gold, 62);
  staghorn(c, 494, 258, 1.66, 9, 2.8, P.pink, 31); table(c, 418, 262, 15, P.lilac, 9);
  brain(c, 392, 276, 11, 9, P.mint, 63); tube(c, 448, 266, 4, 17, P.pink, 16); tube(c, 456, 265, 3, 11, P.pink, 17);
  brain(c, 500, 276, 13, 10, P.lilac, 64);
}));

function seaPen(c, x, y, h, r, t, s, tip) {
  const lean = 4 * sine(t, 3, s) + 1.6 * sine(t, 5, s * 2);
  for (let j = 0; j < h; j++) {
    const u = j / h, px = x + lean * u * u;
    c.rect(px, y - j, 2, 1, r[u < 0.3 ? 1 : 3]);
    if (u < 0.26 || j % 2) continue;
    const w = Math.round(8 * Math.sin(Math.PI * Math.pow((u - 0.24) / 0.78, 0.7)));
    const lit = phase(t * 6 - u * 0.9 + s); // light climbs the feather
    for (let i = 1; i <= w; i++) for (const d of [-1, 1])
      c.set(px + (d > 0 ? 1 : 0) + d * i, y - j - (i >> 1), i === w ? tip : pick(r, clamp(0.36 + (d < 0 ? 0.2 : 0) + 0.44 * smooth(0.3, 0, Math.abs(lit - 0.3)), 0, 0.999)));
  }
}
function nautilus(c, P, x, y, t, s, dir) {
  const puff = 0.5 + 0.5 * sine(t, 5, s), r = P.shell;
  for (let k = 0; k < 8; k++) ribbon(c, (u) => [x + dir * (8 + u * (9 - puff * 3)), y + 3 + (k - 3.5) * (0.7 + u * 0.9) + Math.sin(u * 4 + k + TAU * 5 * t) * u], () => 0, 14, () => P.gold[k & 1 ? 4 : 3]);
  ball(c, x, y, 11, 10, r, { lift: 0.12, tex: (px, py) => {
    const u = dir * (px - x) - 1, v = py - y - 1, d = Math.hypot(u, v), a = Math.atan2(v, u);
    if (u > 5 && v > -2) return 0.2;
    return v < 3 && phase((a + d * 0.12) * 1.5) < 0.46 && d > 2.5 ? -0.42 : 0.14;
  } });
  for (let k = 0; k < 9; k++) c.set(x + dir * (2 + Math.cos(k * 0.6) * (4 - k * 0.42)), y + 1 + Math.sin(k * 0.6) * (4 - k * 0.42), r[1]);
  c.rect(x + dir * 7 - 1, y, 3, 3, P.pearl[2]); c.set(x + dir * 7, y + 1, P.ink);
}
function oarfish(c, P, path, head, t, dark) {
  const S = P.silver, len = 0.27;
  const at = (u) => { const s = head - u * len, [x, y] = path(s), [x2, y2] = path(s + 0.004), d = Math.hypot(x2 - x, y2 - y) || 1, k = 3.4 * Math.sin(u * 17 - TAU * 9 * t) * smooth(0.02, 0.4, u); return [x + (y2 - y) / d * k, y - (x2 - x) / d * k]; };
  // The crest runs the whole back and ripples; the first rays stand up as a crown.
  for (let i = 0; i < 230; i++) {
    const u = i / 230, [x, y] = at(u), [x2, y2] = at(u + 0.006), d = Math.hypot(x2 - x, y2 - y) || 1, nx = (y2 - y) / d, ny = -(x2 - x) / d;
    const w = 5.4 * Math.pow(1 - u, 0.45), h = (2.8 + Math.sin(u * 46 - TAU * 9 * t)) * (1 - u * 0.4);
    for (let k = 0; k < h; k += 0.7) c.set(x + nx * (w + k) + (x2 - x) / d * k * 0.7, y + ny * (w + k) + (y2 - y) / d * k * 0.7, P.red[clamp(3 - Math.floor(k / h * 3) + (i & 1 ? 0 : -1), 0, 3)]);
  }
  ribbon(c, at, (u) => 5.4 * Math.pow(1 - u, 0.45) * (u < 0.03 ? 0.62 + u * 13 : 1), 460, (u, v) => {
    const spot = hash(Math.floor(u * 64), Math.floor(v * 2.4), 321) > 0.82, seam = Math.abs(v + 0.1) < 0.12;
    return spot ? S[0] : seam ? (dark && phase(u * 13 + t * 6) < 0.3 ? P.spark : S[4]) : pick(S, clamp(0.58 + v * 0.32 + 0.1 * Math.sin(u * 90), 0, 0.999));
  });
  const [x, y] = at(0.03), [hx, hy] = at(0), n = Math.hypot(hx - x, hy - y) || 1, fx = (hx - x) / n, fy = (hy - y) / n;
  for (let k = 0; k < 6; k++) ribbon(c, (u) => {
    const l = 13 - k * 1.3, back = u * u * l * 0.9 + k * 2.2 - 1 + 1.5 * u * sine(t, 9, k * 0.1);
    return [x + fy * -(4 + u * l) - fx * back, y + fx * (4 + u * l) - fy * back];
  }, () => 0, 18, (u) => P.red[u > 0.7 ? 3 : u > 0.3 ? 2 : 1]);
  ribbon(c, (u) => [x + fx * u * 9, y + fy * u * 9], (u) => 4.6 - u * u * 3, 24, (u, v) => S[v > 0.35 ? 2 : u > 0.8 ? 2 : 4]);
  c.disk(x + fx * 3 - fy * 1, y + fy * 3 + fx * 1, 2, P.pearl[2]); c.rect(x + fx * 3 - fy, y + fy * 3 + fx, 2, 2, P.ink);
  c.line(x + fx * 9 + fy * 1.5, y + fy * 9 - fx * 1.5, x + fx * 5 + fy * 2.5, y + fy * 5 - fx * 2.5, S[0]);
}

function pearlAbyss(c, mode, t) {
  const P = ABYSS[mode], dark = mode === "dark";
  const cool = dark ? (q) => q >= 0 && q >> 16 <= ((q >> 8) & 255) + 12 : (q) => q >= 0 && q >> 16 <= ((q >> 8) & 255) + 5 && (q & 255) <= ((q >> 8) & 255) + 22;
  folds(c, P.water, 0.9, 0, 230);
  regrow(c, cool);
  relay(c);
  // Lamp bowls: the straight dotted rim becomes the front of a round one.
  for (const [x, y, w, k] of [[54, 115, 29, 1], [464, 153, 19, 1]]) for (let i = -w; i <= w; i++) {
    const e = Math.sqrt(1 - (i / (w + 0.5)) ** 2), dip = Math.round(4.4 * e - 1);
    c.set(x + i, y, c.get(x + i, y + 2));
    for (let j = 0; j < 2; j++) c.set(x + i, y + dip + j - 1, P.stone[j ? 1 : 2]);
    if (i % 3 === 0) c.set(x + i, y + dip, P.stone[5]);
  }
  const b = behind(c, dark ? (r, g) => r <= g + 5 && r < 200 : (r, g, l) => r <= g + 5 && l <= g + 14 && l < 248);

  // Lamplighter fish stream from tower to tower, one long ribbon of small lights. The second half of the
  // ribbon repeats the first, so the loop closes when every fish has swum half the way.
  const river = cached("abyss-river", () => spline([[470, 214], [420, 178], [372, 120], [306, 96], [228, 84], [150, 96], [100, 150], [96, 206], [40, 226]]));
  for (let i = 0; i < 64; i++) {
    const j = i & 31, s = phase((t + (i >> 5) + hash(j, 1, 331)) / 2) * 1.06 - 0.03, [x, y] = river(s), [x2, y2] = river(s + 0.01), k = (hash(j, 2, 331) - 0.5) * 26 * (0.5 + Math.sin(s * Math.PI)) + 2 * sine(t, 7, hash(j, 3, 331));
    const d = Math.hypot(x2 - x, y2 - y) || 1, ux = (x2 - x) / d, uy = (y2 - y) / d, px = x - uy * k, py = y + ux * k, a = smooth(-0.03, 0.05, s) * smooth(1.03, 0.94, s);
    const big = j % 3 ? 1 : 1.6;
    for (let q = -3; q <= 2; q++) b.set(px + ux * q * big, py + uy * q * big, P.fish[q < -1 ? 0 : 1], a);
    b.set(px - ux * 3 * big, py - uy * 3 * big - 1, P.fish[0], a); b.set(px - ux * 3 * big, py - uy * 3 * big + 1, P.fish[0], a);
    b.set(px, py - 1, P.fish[1], a); if (big > 1) b.set(px + ux, py - 1, P.fish[1], a);
    b.set(px + ux * 2 * big, py + uy * 2 * big, dark ? P.spark : P.fish[2], a);
    if (dark && big > 1) b.set(px, py, P.spark, a * (0.6 + 0.4 * sine(t, 8, j * 0.13)));
  }

  // A silver oarfish rises from behind the ridge, slips behind the jelly chain and climbs to the light.
  const path = cached("abyss-path", () => spline([[470, 300], [420, 262], [360, 226], [292, 214], [222, 222], [160, 196], [118, 146], [106, 84], [138, 26], [150, -40]]));
  const head = phase(t - 0.03) / 0.94 * 1.34 - 0.03;
  if (head < 1.31) oarfish(behind(b, (r, g, l, x, y) => y < RIDGE(x)), P, path, head, t, dark);

  // Two nautiluses jet about in the calm water beside the chain.
  nautilus(b, P, 306 + 16 * sine(t, 1, 0.1), 176 + 9 * sine(t, 2) - 3 * sine(t, 5, 0.1), t, 0, 1);
  nautilus(b, P, 164 + 12 * sine(t, 1, 0.6), 44 + 7 * sine(t, 2, 0.3) - 3 * sine(t, 5, 0.6), t, 0.5, -1);

  // Hand-painted foreground, sea pens and living crowns.
  const f1 = cached("abyss-fan1" + mode, () => fan(38, P.pink, 5)), f2 = cached("abyss-fan2" + mode, () => fan(34, P.gold, 21));
  const sway = (k, h) => (y) => k * Math.pow(clamp((h - y) / h), 1.5) * (sine(t, 3, h * 0.01) + 0.4 * sine(t, 7));
  stamp(c, abyssBank(mode));
  stamp(c, f1, 112, 238, sway(2.8, 38)); stamp(c, f2, 334, 242, sway(2.6, 34));
  stamp(c, abyssPlate(mode));
  seaPen(c, 44, 272, 34, P.mint, t, 0.1, P.mint[5]); seaPen(c, 56, 278, 24, P.lilac, t, 0.4, P.lilac[5]);
  seaPen(c, 436, 276, 32, P.mint, t, 0.6, P.mint[5]); seaPen(c, 470, 276, 26, P.gold, t, 0.85, P.gold[5]);
  for (const [x, y, r, tip, s] of [[142, 284, P.lilac, P.pink[4], 341], [370, 285, P.mint, P.gold[4], 345], [96, 286, P.mint, P.gold[4], 349], [414, 285, P.pink, P.gold[5], 353]]) {
    crown(c, x, y, 9, 13, r, tip, t, s, false); ball(c, x, y + 3, 8, 5, r, { lift: -0.15 }); crown(c, x, y + 1, 8, 11, r, tip, t, s + 1, true);
  }

  // The clam that names the abyss. It opens once a loop and lights the water above it.
  const open = visit(t, 0.3, 0.74, 0.08), cx = 288, cy = 281;
  if (open > 0.05) {
    for (let j = 0; j < 92; j++) { // a warm plume that curls as it climbs, not a beam
      const drift = (4 + j * 0.07) * Math.sin(j / 15 - TAU * 2 * t) * smooth(4, 40, j), w = 8 + j * 0.2 + 3 * Math.sin(j / 9 + 1 - TAU * 2 * t);
      for (let i = -Math.ceil(w); i <= w; i++) if (screen(cx + i + Math.round(drift), cy - 8 - j, open * (1 - (i / w) ** 2) * Math.pow(1 - j / 92, 1.2) * 0.95)) b.set(cx + i + Math.round(drift), cy - 8 - j, P.glow, dark ? 0.3 : 0.5);
    }
    halo(b, cx, cy - 10, 26, P.glow, dark ? 0.34 : 0.5, open);
  }
  clam(c, cx, cy, open, { violet: P.lilac, aqua: P.pink }, P.pearl, 21);
  for (let i = 0; i < 22; i++) {
    const life = phase(t, 3, hash(i, 1, 361)), a = open * smooth(0, 0.1, life) * smooth(1, 0.5, life);
    if (a > 0.02) b.set(cx + (hash(i, 2, 361) - 0.5) * (12 + life * 34) + 3 * Math.sin(life * 9 + i), cy - 8 - life * 78, P.spark, a);
  }
  // Lantern glass breathes with a slow warm light.
  if (dark) for (const [x, y, r, k] of [[53, 97, 30, 0], [466, 138, 24, 0.4], [115, 68, 15, 0.2], [401, 50, 15, 0.7]]) halo(b, x, y, r, 0xffb45e, 0.2, 0.8 + 0.2 * sine(t, 3, k));
  for (let i = 0; i < 18; i++) {
    const [x, y] = [[118, 268], [392, 266], [70, 266]][i % 3], life = phase(t, 2, hash(i, 1, 371));
    bubble(b, x + (hash(i, 2, 371) - 0.5) * 12 + 4 * Math.sin(life * 12 + i), y - life * 200, 1 + 2 * hash(i, 3, 371), dark ? 0x8fd0ff : 0xffffff, 0.75 * smooth(0, 0.06, life) * smooth(1, 0.85, life));
  }
}

// ================================================================ cloudwake

const SKY = {
  light: {
    drips: [0xbfeaf5, 0x7cc7e0, 0x1d1524, 0x4fd0d6, 0x1c7f96, 0xe8fffb, 0xffffff, 0xf2a0b8],
    whale: [0x2f7896, 0x235f86, 0x1b4a74, 0xe6dcc2, 0xfff6e0, 0x13355a, 0x0b1f33, 0x8aa0a4, 0xa9b8b2, 0xf0b35e, 0xc98a3e], sill: 0xffd89b,
    wall: ramp("5b3f3a 7d564a 9a6b55 bb8966 d9a777 e9c28f f6d9a6"), rock: ramp("2b2233 3a2e3f 4a3a4a 5c485a 6e5560 82676d 96787a b8968c e2bd92"), turf: ramp("174637 1f5b45 27734d 2f8a55 4ea558 6cc05a c8e36a"),
    roof: ramp("4e1c2a 7a2f2f 9a3c33 b84a3a d06a4a e8825a"), dome: ramp("154c4c 1f6f6a 2f8c80 3fa894 66c4aa 8fe0c2"), trim: ramp("5a3020 8a4a2a b56232 e07a3a f0a45c"), pane: [0x33405e, 0x7f9fb8], stone: [0x2b2233, 0x6e5560, 0x96787a, 0x4a3a4a, 0x2f8a55, 0x1f5b45, 0x6cc05a, 0x4fd0d6, 0xe2bd92, 0xc8e36a],
    cloud: ramp("7a5c92 a5709a cb8b9f e6a79f f6c6a5 ffe6ba fff8dc"), far: ramp("7f6088 96708f aa7e94 c3959b dfb39f f6d6aa"), moss: ramp("6f6a80 858487 a0a08c c4c096 e6dca6"),
    key: 0xaa7e94, back: ramp("102b4c 1a4569 24638a 3383a2 5fa9b6"), belly: ramp("8fa6b0 c4d0c4 f1ead2 fffbe9"), rim: 0xf2b866, ink: 0x10243f,
    red: ramp("7c2a48 b43c52 e06058 f79a72 ffd2a0"), cream: ramp("b98f7c dcb893 f6dcb0 fff3d0 fffdee"), teal: ramp("174f63 217a80 3fa79a 7dcfae c9efc8"), gold: ramp("8c5a3a c4873f edb552 fbdc88 fff4c4"),
    wood: ramp("4a2c38 7a4a40 a87050"), water: ramp("5fb4d6 a6dcec e6f8f8 ffffff"), bird: [0xfffdf4, 0x9fb4c4, 0x3a4a66], spark: 0xffffff, mist: 0xffeccb, skin: 0xe8b48c,
  },
  dark: {
    drips: [0x7fe3f0, 0x3a8fb5, 0x060814, 0x8ff4ff, 0x1fb8d6, 0xd8fbff, 0xffffff, 0x8fe8ff],
    whale: [0x2c4590, 0x232a72, 0x181c52, 0x237f92, 0x4fc9c9, 0x0d1036, 0x04051a, 0x2fe6e2, 0x16506a, 0xe3c27a, 0x8f8a5a], sill: 0x76a3b0,
    wall: ramp("141a35 1c2344 232c52 2e3a65 3a4878 5a7fa4 7fb6d6"), rock: ramp("0b1026 10172f 151d3d 1c2750 22305a 2b4070 345080 4d7aa8 7fb6d6"), turf: ramp("081f30 0c2b3a 103b46 14484f 1a5c5c 1f6e66 5fd0b8"),
    roof: ramp("180e28 2a1838 38203f 46254f 5e3260 7a3f6a"), dome: ramp("0a2836 0f3b4a 16505e 1c6670 38949a 58c4b8"), trim: ramp("2a1a30 5a3030 8a4630 c2683a e09a54"), pane: [0xffb83d, 0xffe9a0], stone: [0x0b1026, 0x22305a, 0x345080, 0x151d3d, 0x14484f, 0x0c2b3a, 0x1f6e66, 0x5fd0b8, 0x7fb6d6, 0x6fc3d6],
    cloud: ramp("14305e 1f4a7a 2e6890 4488a4 68aab4 9fd2c8 dcf6e8"), far: ramp("1d3463 274576 31548a 436f9e 669fb4 a6dccc"), moss: ramp("1b3a5e 24506c 34707c 559a90 8fcbaa"),
    key: 0x31548a, back: ramp("0d1034 191a52 262a78 3a45a0 6377c8"), belly: ramp("1a7488 2aa8ac 4cdccc a8fbe8"), rim: 0xeccb82, ink: 0x060a24,
    red: ramp("3a1444 6c2458 a83e68 e0707a ffb48c"), cream: ramp("5a5080 8a7ca4 bfb0c4 e8dcd8 fffaf0"), teal: ramp("0b2a50 124f70 1f8088 4cb8a4 a0ecc8"), gold: ramp("3e2a4c 84503f c88a44 ffc862 fff0a8"),
    wood: ramp("141430 2c2444 4e3c56"), water: ramp("2f7fb4 62c0dc b4f0f4 ffffff"), bird: [0xd4ecf4, 0x6a90b8, 0x182850], spark: 0x9cfff0, mist: 0xa8d8dc, skin: 0xb08890,
  },
};
// Nose x, nose y and the height of the back at the blowhole, read off the original swim cycle.
const SWIM = [[341, 126, 100], [351, 122, 102], [354, 100, 86], [353, 85, 69], [350, 89, 68], [346, 105, 78], [341, 121, 93], [332, 120, 99], [323, 103, 87], [316, 92, 74], [319, 97, 76], [328, 113, 86]];
function swim(t) {
  const f = phase(t) * 12, i = Math.floor(f), u = f - i, q = (k) => SWIM[(i + k + 12) % 12];
  return [0, 1, 2].map((k) => { const [a, b, c, d] = [q(-1)[k], q(0)[k], q(1)[k], q(2)[k]]; return 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u ** 3); });
}
// Shapes that thin out through the dither screen instead of fading.
const veil = (c, density) => guard(c, (x, y, color, alpha) => { if (screen(x, y, density)) c.set(x, y, color, alpha); });
function puff(c, x, y, r, P, density) {
  if (density <= 0) return;
  ball(veil(c, density), x, y, r, r * 0.86, P.cloud, { lift: -0.02, edge: (a) => 0.08 * Math.sin(a * 4 + r * 9) });
}
// Fine vapour is too small to dither, so it fades.
function vapour(c, x, y, r, P, alpha) {
  c.disk(x, y, r, P.cloud.at(-2), alpha * 0.62);
  if (r >= 1.5) c.disk(x - r * 0.3, y - r * 0.35, r * 0.55, P.cloud.at(-1), alpha * 0.7);
}

// A far islet: rolling crown, leaning turrets under bent roofs, a root-tangled keel that hangs to one side.
function islet(c, P, dark, { crown, keel, turrets, fade = 0 }) {
  const top = knots(crown), low = knots(keel), x0 = crown[0][0], x1 = crown.at(-1)[0], tint = (q) => (fade ? mix(q, P.key, fade) : q);
  const roofs = [P.red, P.teal].map((r) => r.map((q) => mix(q, P.key, 0.48 + fade * 0.5)));
  for (const [x, w, h, lean, roof, k] of turrets) {
    const foot = Math.round(top(x)) + 2, bend = (j) => lean * (j / h) ** 2;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const wide = j < 2 ? 1 : 0; // splayed foot
      for (const e of i === 0 ? [-wide, 0] : i === w - 1 ? [0, wide] : [0]) c.set(x + i + e + bend(j), foot - j, tint(pick(P.far, clamp(0.84 - i / w * 0.5 - ((j + (i >> 1)) % 6 === 0 ? 0.12 : 0) + (hash(x + i, j, 406) - 0.5) * 0.12, 0, 0.999))));
    }
    for (let j = 0; j < roof; j++) {
      const u = j / roof, half = (w / 2 + 1.4) * Math.pow(u, 0.72) + (j === roof - 1 ? 0.6 : 0), mid = x + (w - 1) / 2 + bend(h) + lean * (1 - u) * 0.7;
      for (let i = -Math.round(half); i <= Math.round(half); i++) c.set(mid + i, foot - h - roof + 1 + j + (Math.abs(i) > half - 1 && u > 0.7 ? 1 : 0), tint(pick(roofs[k], clamp(0.74 - i / (half + 1) * 0.3, 0, 0.999))));
    }
    for (let j = 5; j < h - 2; j += 7) c.set(x + (w >> 1) + bend(j), foot - j, dark ? 0xffd27a : tint(P.far[0]));
  }
  for (let x = x0; x <= x1; x++) {
    const a = Math.round(top(x) + jag(x / 3, 401) * 0.7), z = low(x) + jag(x / 2.4, 402) * 2.6 + (hash(x >> 1, 2, 401) > 0.76 ? 4 : 0);
    for (let y = a; y < z; y++) {
      const [id, crack] = facet((x + y * 0.4) / 7, (y - x * 0.2) / 9, 402), lit = low(x + 3) - low(x - 3) > 1.5;
      c.set(x, y, tint(pick(P.far, clamp((lit ? 0.6 : 0.32) + (id - 0.5) * 0.32 - (crack < 0.08 ? 0.12 : 0) - (y - a) * 0.004, 0, 0.999))));
    }
    const moss = 1.6 + noise(x / 3, 1, 405) * 4;
    for (let y = a - (hash(x, 1, 407) > 0.72 ? 1 : 0); y < Math.min(z, a + moss); y++) c.set(x, y, tint(pick(P.moss, clamp(0.92 - (y - a) * 0.15, 0, 0.999))));
  }
}
const farIsles = (mode) => cached("isles-" + mode, () => layer(512, 200, (c) => {
  const P = SKY[mode], dark = mode === "dark";
  islet(c, P, dark, { crown: [[461, 121], [466, 118], [474, 119], [482, 116], [490, 118], [499, 115], [507, 118], [513, 121]], keel: [[461, 122], [467, 131], [473, 138], [479, 151], [484, 146], [491, 156], [497, 149], [503, 153], [508, 141], [513, 134]],
    turrets: [[486, 6, 10, 1, 7, 1], [469, 7, 9, -1.4, 7, 1], [504, 7, 8, 1.6, 8, 1], [477, 9, 17, 1.6, 12, 0], [496, 8, 13, -1.6, 10, 0]] });
  islet(c, P, dark, { fade: 0.25, crown: [[7, 168], [12, 165], [19, 166], [26, 163], [34, 165], [42, 164], [51, 168]], keel: [[7, 169], [13, 173], [18, 179], [23, 176], [30, 183], [35, 180], [41, 177], [51, 169]],
    turrets: [[13, 4, 8, -1.2, 5, 1], [22, 5, 13, 1.4, 7, 0], [31, 4, 9, 1, 5, 1], [38, 4, 11, -1.4, 6, 0]] });
  islet(c, P, dark, { fade: 0.25, crown: [[331, 151], [335, 149], [341, 150], [347, 148], [353, 149], [359, 151]], keel: [[331, 152], [336, 156], [341, 163], [345, 161], [349, 166], [354, 158], [359, 152]],
    turrets: [[335, 3, 6, -1, 4, 1], [341, 4, 10, 1.2, 5, 0], [349, 4, 8, -0.8, 5, 1]] });
}));

// Round masonry between two drawn edges. Courses sag around the wall and no two stones match.
function masonry(c, L, R, y0, y1, r, s) {
  const left = knots(L), right = knots(R), rows = [y0 - 4];
  while (rows.at(-1) < y1 + 6) rows.push(rows.at(-1) + 3.4 + 2.6 * hash(rows.length, 1, s));
  for (let y = y0; y <= y1; y++) for (let x = Math.floor(left(y)) - 1; x <= right(y) + 1; x++) {
    const mid = (left(y) + right(y)) / 2, half = (right(y) - left(y)) / 2, n = (x - mid) / half;
    const v = y - 1.9 * Math.max(0, 1 - n * n) + 0.6 * Math.sin(x * 0.55 + s);
    let k = 0;
    while (rows[k + 1] <= v) k++;
    if (Math.abs(n) > 1 + (hash(k, n < 0 ? 1 : 2, s + 3) > 0.62 ? 1 : 0) / half) continue; // some stones stand proud
    const w = 4 + 4 * hash(k, 3, s), a = (Math.asin(clamp(n, -1, 1)) * half + hash(k, 4, s) * 9 + 60) / w, id = Math.floor(a);
    const joint = v - rows[k] < 1 || (a - id) * w < 1;
    let q = 0.66 - n * 0.36 + (hash(id, k, s + 5) - 0.5) * 0.26;
    if (joint && hash(x >> 1, y >> 1, s + 6) < 0.76) q -= 0.21; else if (v - rows[k] < 2) q += 0.09;
    c.set(x, y, pick(r, clamp(q, 0, 0.999)));
  }
}
// A wooden ring or ledge around a wall: bowed, uneven, with a shadow under it.
function ledge(c, x0, x1, y, r, sag, s) {
  for (let x = x0; x <= x1; x++) {
    const n = (x - x0) / (x1 - x0) * 2 - 1, dip = sag * (1 - n * n) + 0.8 * Math.sin(n * 2.6 + s), h = 2 + (hash(x >> 2, s, 408) > 0.6 ? 1 : 0);
    for (let j = 0; j < h; j++) c.set(x, y + dip + j, pick(r, clamp(0.86 - n * 0.24 - j * 0.24, 0, 0.999)));
    if (c.get(x, y + dip + h) !== KEY) c.set(x, y + dip + h, r[0], 0.55);
  }
}
function opening(c, P, x, y, w, h, wood) { // arched window or plank door
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (j === 0 && (i === 0 || i === w - 1) && w > 2) continue;
    c.set(x + i, y + j, wood ? P.trim[i % 3 === 2 ? 0 : 1] : j === 0 || i === 0 ? P.pane[0] : P.pane[j < h / 2 ? 1 : 0]);
  }
  for (let j = 1; j < h; j++) { c.set(x - 1, y + j, P.wall[hash(x, j, 409) > 0.4 ? 5 : 3]); c.set(x + w, y + j, P.wall[1]); }
  for (let i = 0; i < w; i++) c.set(x + i, y - 1, P.wall[i < w / 2 ? 6 : 4]);
  if (wood) c.set(x + w - 2, y + (h >> 1) + 1, P.gold[3]); else for (let i = -1; i <= w; i++) c.set(x + i, y + h, P.wall[i < w / 2 ? 6 : 3]);
}
function cottage(c, P, x, base, w, wallH, roofH, lean, s) {
  for (let j = 0; j <= wallH; j++) for (let i = 0; i < w; i++) {
    const dx = lean * j / wallH - (j < 2 && i === 0 ? 1 : 0);
    c.set(x + i + dx, base - j, pick(P.wall, clamp(0.8 - i / w * 0.42 + (hash(i >> 1, j >> 1, s) - 0.5) * 0.24, 0, 0.999)));
  }
  const cx = x + (w - 1) / 2 + lean, half = w / 2 + 2.4;
  c.rect(cx + w * 0.22, base - wallH - roofH, 3, roofH - 1, P.wall[2]); c.rect(cx + w * 0.22 - 1, base - wallH - roofH - 1, 4, 1, P.wall[4]); // chimney
  for (let j = 0; j <= roofH; j++) {
    const u = j / roofH, e = half * Math.pow(u, 0.8) + 0.8; // bowed slopes that kick out at the eaves
    for (let i = -Math.round(e); i <= Math.round(e); i++) {
      const n = i / (e + 0.5), droop = u > 0.55 ? Math.abs(n) ** 3 * 1.8 : 0, tile = (j + Math.round(n * n * 2)) % 3 === 0;
      c.set(cx + i + lean * (1 - u) * 1.3, base - wallH - roofH + 1 + j + droop, pick(P.roof, clamp(0.76 - n * 0.3 - (tile ? 0.26 : 0) + (hash(i >> 1, (j + 1) / 3 | 0, s + 1) - 0.5) * 0.12, 0, 0.999)));
    }
  }
}
// The home island. Tusks of rock hang from a rolling meadow; each is drawn as a leaning, tapering form.
const TUSKS = [ // centre line, half width, brightness
  [[[188, 400], [208, 402], [222, 399]], [[188, 14], [206, 9], [222, 1]], -0.24], [[[188, 456], [206, 458], [222, 455]], [[188, 13], [208, 8], [222, 1]], -0.26],
  [[[188, 361], [199, 359], [210, 363], [219, 368]], [[188, 9], [199, 8], [210, 4.6], [219, 0.8]], 0], [[[188, 494], [201, 495], [212, 499], [222, 496]], [[188, 14], [199, 10], [212, 4], [222, 0.8]], -0.1],
  [[[188, 446], [208, 448], [226, 442], [242, 445]], [[188, 13], [208, 11], [226, 6], [242, 1]], -0.14], [[[188, 384], [207, 383], [226, 389], [246, 385]], [[188, 15], [207, 13], [226, 8], [246, 1.4]], 0.02],
  [[[188, 473], [206, 472], [224, 467], [240, 471]], [[188, 13], [206, 11], [224, 7], [240, 1]], -0.02], [[[188, 422], [207, 424], [230, 417], [252, 421], [266, 418]], [[188, 18], [207, 17], [230, 11], [252, 6], [266, 1]], 0.04],
];
const MEADOW = knots([[349, 193], [354, 189], [362, 187], [371, 188], [381, 186], [393, 188], [403, 186], [411, 183], [419, 182], [436, 182], [445, 184], [452, 187], [462, 188], [474, 187], [482, 184], [491, 183], [499, 185], [505, 189], [511, 196]]);
const skyIsland = (mode) => cached("sky-island-" + mode, () => layer(512, 270, (c) => {
  const P = SKY[mode], dark = mode === "dark";
  TUSKS.forEach(([mid, half, bright], k) => {
    const cx = knots(mid), hw = knots(half), y1 = mid.at(-1)[0];
    for (let y = 186; y <= y1; y++) for (let x = 345; x < 512; x++) {
      const w = hw(y) + jag(y / 5, k + 411) * 1.5 + jag(y / 2, k + 421) * 0.6, n = (x - cx(y)) / w;
      if (Math.abs(n) > 1) continue;
      const v = y + 2.6 * (1 - n * n) + 2.2 * Math.sin(x / 7 + k), bed = phase(v / (9 + 3 * hash(k, 1, 412))), [id, crack] = facet((x + y * 0.25) / 6.5, (y - x * 0.15) / 9, k + 431);
      let q = 0.5 + bright - n * 0.32 + (id - 0.5) * 0.2 - (y - 188) * 0.0024;
      if (bed < 0.12) q -= 0.16; else if (bed < 0.26) q += 0.1;
      if (crack < 0.06) q -= 0.14;
      if (n < -0.82 && noise(y / 6, k, 441) > 0.4) q += 0.3;
      if (n > 0.86) q -= 0.1;
      c.set(x, y, pick(P.rock, clamp(q, 0, 0.999)));
    }
  });
  for (let i = 0; i < 15; i++) { // moss shelves follow the bedding
    const k = i % 8, y = 200 + hash(i, 1, 451) * 24, [mid, half] = TUSKS[k], w = 2 + 5 * hash(i, 2, 451), x = knots(mid)(y) + (hash(i, 3, 451) - 0.6) * knots(half)(y);
    for (let j = -w; j <= w; j++) for (let q = 0; q < 2.6 * (1 - (j / (w + 0.5)) ** 2); q++) if (c.get(x + j, y + q) !== KEY) c.set(x + j, y + q + Math.round(j * j / 14), P.turf[q ? 2 : 4]);
  }
  // Tower, bridge and observatory.
  masonry(c, [[111, 419], [126, 418], [140, 417.4], [156, 415.6], [170, 413.6], [180, 410.4], [187, 407]], [[111, 435.6], [124, 436.4], [138, 437], [154, 438.4], [168, 440.4], [178, 443.4], [187, 447]], 112, 187, P.wall, 461);
  masonry(c, [[161, 447], [172, 447.6], [181, 446], [190, 443.6]], [[161, 473.6], [170, 473], [180, 474.6], [190, 477]], 162, 190, P.wall, 471);
  for (let x = 436; x <= 450; x++) { // a small stone arch with a worn parapet joins the two
    const n = (x - 443) / 7, dip = 1.7 * (1 - n * n), foot = 162 + dip + 6 * Math.abs(n) ** 2.4;
    for (let y = Math.round(155 + dip + (hash(x >> 1, 1, 472) > 0.7 ? 1 : 0)); y < foot; y++) {
      const d = y - 155 - dip;
      c.set(x, y, P.wall[d < 1 ? 6 : d < 5 ? ((x + (d > 3 ? 2 : 0)) % 4 === 0 ? 2 : 4) : d < 6.4 ? 1 : 2]);
    }
  }
  ledge(c, 415, 439, 109, P.wall.slice(2), 1.8, 1); ledge(c, 418, 437, 112, P.wall, 1.8, 1.4);
  ledge(c, 416, 438, 131, P.trim, 1.8, 2); ledge(c, 413, 441, 156, P.trim, 2.2, 0.4); ledge(c, 445, 476, 159, P.trim, 1.6, 2.4);
  opening(c, P, 425, 119, 3, 6); opening(c, P, 429, 140, 3, 5); opening(c, P, 421, 146, 3, 5); opening(c, P, 429, 164, 3, 5);
  opening(c, P, 451, 167, 4, 7); opening(c, P, 466, 168, 4, 7); opening(c, P, 457, 177, 7, 12, true); opening(c, P, 424, 171, 7, 12, true);
  for (let j = 0; j < 3; j++) c.rect(421 - j * 2, 183 + j, 13 + j * 3, 1, P.wall[5 - j]);
  // Copper cap: a slightly tipped onion with bent ribs and a wavy rim.
  for (let j = 0; j <= 13; j++) {
    const u = j / 13, half = 10.4 * Math.pow(Math.sin(u * 1.5), 0.82) + (u > 0.86 ? 0.8 : 0), mid = 427.6 + (1 - u) * 0.8;
    for (let i = -Math.round(half); i <= Math.round(half); i++) {
      const n = i / (half + 0.4), rib = Math.abs(Math.sin(Math.asin(clamp(n, -1, 1)) * 3 + 0.4)) < 0.2;
      c.set(mid + i, 80 + j + (u > 0.8 ? Math.round(1.3 * n * n + 0.5 * Math.sin(i * 0.9)) : 0), pick(P.dome, clamp(0.68 - n * 0.42 - (rib ? 0.16 : 0) - (u > 0.9 ? 0.14 : 0), 0, 0.999)));
    }
  }
  // Village. Every house leans its own way.
  cottage(c, P, 365, 187, 11, 7, 8, -1, 481); cottage(c, P, 394, 187, 10, 5, 8, 1, 483); cottage(c, P, 379, 187, 12, 13, 9, 1, 482);
  opening(c, P, 367, 182, 2, 3); opening(c, P, 372, 182, 3, 5, true); opening(c, P, 382, 176, 2, 3); opening(c, P, 388, 177, 2, 3); opening(c, P, 381, 182, 2, 3); opening(c, P, 386, 181, 4, 6, true); opening(c, P, 396, 183, 2, 3); opening(c, P, 400, 183, 3, 4, true);
  // Meadow: rolling crown, ragged hem, clumps that spill over the edge and hide every foundation.
  for (let x = 350; x < 512; x++) {
    const top = MEADOW(x) + jag(x / 3.2, 491) * 0.8, hem = 4 + 7 * noise(x / 6, 1, 492) + 5 * Math.max(0, Math.sin(x / 9.4 + 1) * Math.sin(x / 4.1)), slope = MEADOW(x + 3) - MEADOW(x - 3);
    for (let y = Math.round(top); y < top + hem; y++) {
      const d = (y - top) / hem;
      c.set(x, y, pick(P.turf, clamp(0.9 - d * 0.66 - slope * 0.03 + (noise(x / 2.4, y / 2, 493) - 0.5) * 0.44, 0, 0.999)));
    }
    const door = Math.abs(x - 427) < 6 || Math.abs(x - 460) < 5 || Math.abs(x - 388) < 2 || Math.abs(x - 373) < 2;
    if (!door && hash(x, 3, 494) > 0.42) c.line(x, top, x + (hash(x, 4, 494) > 0.5 ? 1 : -1), top - 1 - 3 * hash(x, 5, 494), P.turf[4 + (x % 3 ? 0 : 1)]);
  }
  // Ivy climbs the weather side of the tower and the observatory corner.
  for (const [x0, y0, x1, y1, n, w] of [[411, 183, 419, 138, 74, 4], [447, 187, 449, 166, 30, 3], [474, 187, 473, 172, 20, 2]]) for (let i = 0; i < n; i++) {
    const u = i / n, x = lerp(x0, x1, u) + 2.4 * Math.sin(u * 9) + (hash(i, 1, x0) - 0.4) * w * 2 * (1 - u * 0.6), y = lerp(y0, y1, u) + hash(i, 2, x0) * 3;
    c.rect(x, y, 2, 1, P.turf[2 + Math.floor(hash(i, 3, x0) * 3.4)]); c.set(x, y + 1, P.turf[1]); if (i % 5 === 0) c.set(x, y - 1, P.turf[6]);
  }
  // Bent jetty planks on splayed posts.
  for (let x = 345; x <= 362; x++) { const y = 187 + Math.round(1.6 * Math.sin((x - 345) / 5.4)); c.rect(x, y, 1, 2 + (x % 5 === 0 ? 1 : 0), P.wood[x % 4 === 3 ? 0 : 1]); c.set(x, y, P.wood[2]); }
  c.line(349, 190, 347, 197, P.wood[0]); c.line(355, 190, 357, 196, P.wood[0]);
}));

function skyBalloon(c, x, y, r, a, b, P, t, dark, s) {
  if (dark) halo(c, x, y, Math.round(r * 1.8), P.gold[2], 0.24, 0.9);
  for (let j = -r; j <= r * 1.45; j++) {
    const v = j / r, half = v < 0.25 ? r * Math.sqrt(Math.max(0, 1 - (v < 0 ? v * v : v * v * 0.5))) : r * lerp(0.985, 0.26, Math.pow((v - 0.25) / 1.2, 1.25));
    for (let i = -Math.floor(half); i <= half; i++) {
      const n = i / (half + 0.5), gore = Math.floor(Math.asin(n) / Math.PI * 8 + 20), inner = dark ? 0.24 * smooth(-0.6, 1.2, v) : 0;
      c.set(x + i, y + j, pick(gore & 1 ? a : b, clamp(0.62 - n * 0.3 - v * 0.16 + inner + (Math.abs(v - 0.42) < 0.09 ? -0.2 : 0), 0, 0.999)));
    }
  }
  const foot = y + Math.round(r * 1.45), hang = Math.round(r * 0.62);
  for (const i of [-1, 1]) c.line(x + i * r * 0.26, foot, x + i * 2, foot + hang, P.wood[0]);
  const flame = visit(t, s, s + 0.2, 0.04) * (0.7 + 0.3 * sine(t, 30));
  if (flame > 0.2) { c.rect(x - 1, foot, 2, Math.round(1 + flame * 2), P.gold[4]); c.set(x, foot + 3, P.gold[3]); }
  for (let j = 0; j < 5; j++) for (let i = -3; i <= 3; i++) c.set(x + i, foot + hang + j, P.wood[j === 0 ? 2 : (i + j) & 1 ? 1 : 0]);
  c.rect(x - 1, foot + hang - 4, 2, 2, P.skin); c.rect(x - 1, foot + hang - 5, 2, 1, P.red[1]); c.rect(x - 1, foot + hang - 2, 2, 2, P.teal[2]);
}

function calf(c, P, at, t) {
  const width = (u) => (u < 0.3 ? 9.4 * Math.pow(1 - (1 - u / 0.3) ** 2, 0.55) : lerp(9.4, 1.6, smooth(0.3, 1.02, u)));
  const [tx, ty] = at(1), [ux, uy] = at(0.92), d = Math.hypot(tx - ux, ty - uy) || 1, ax = (tx - ux) / d, ay = (ty - uy) / d;
  for (const s of [-1, 1]) ribbon(c, (u) => [tx + ax * u * 9 - ay * s * u * 12, ty + ay * u * 9 + ax * s * u * 12 + 2 * sine(t, 20) * u], (u) => 3 * Math.sin(Math.PI * (0.2 + u * 0.78)), 30, (u, v) => (v > 0.5 ? P.ink : P.back[s < 0 ? 2 : 1]));
  ribbon(c, at, width, 220, (u, v) => {
    if (Math.abs(v) > 0.9) return v < 0 ? P.ink : P.rim;
    const line = 0.05 - 0.55 * smooth(0.42, 0.9, u) - 0.25 * smooth(0.08, 0, u);
    if (v < line) return Math.floor(v * 9 + 20) % 2 && u < 0.5 ? P.belly[1] : pick(P.belly, clamp(0.62 + (v - line) * 0.4 + 0.3, 0, 0.999));
    if (u < 0.2 && v < line + 0.13) return P.ink; // the smile
    return pick(P.back, clamp(0.36 + v * 0.42 + (noise(u * 18, v * 3, 411) - 0.5) * 0.3, 0, 0.999));
  });
  const [ex, ey] = at(0.17), [bx, by] = at(0.21), e = Math.hypot(ex - bx, ey - by) || 1, qx = ex - (ey - by) / e * 1.5, qy = ey + (ex - bx) / e * 1.5;
  c.disk(qx, qy, 1.5, P.belly[3]); c.rect(qx, qy, 2, 2, P.ink);
  const [fx, fy] = at(0.36), beat = sine(t, 12);
  ribbon(c, (u) => [fx - u * 15, fy + 3 + u * (9 + beat * 5)], (u) => 3 * Math.sin(Math.PI * (0.25 + u * 0.7)), 40, (u, v) => (v < -0.6 ? P.ink : v < 0.2 ? P.belly[3] : P.back[3]));
}

const FLYER = [["....www......", "...wWWw......", "t..aaWaabbb..", ".ttaaaaabbbeb", "t...cccccc...", "......W......"], [".............", ".............", "t..aaaaabbb..", ".ttaaWWabbbeb", "t...cWWwcc...", "....wWww.....", "...www......."]];

function cloudwake(c, mode, t) {
  const P = SKY[mode], dark = mode === "dark", W = 512;

  // Far islets replace the flat slabs, behind the whale and with the lamp beam still sweeping over them.
  const flat = (q) => q >= 0 && Math.abs((q >> 16) - (P.key >> 16)) + Math.abs(((q >> 8) & 255) - ((P.key >> 8) & 255)) + Math.abs((q & 255) - (P.key & 255)) < 14;
  const bob = Math.round(2 * sine(t)), hide = new Set(P.whale), key = [P.key >> 16, (P.key >> 8) & 255, P.key & 255];
  // One spire of a hidden city poked out of a cloud like a stray mark; close the gap with sky.
  for (let y = 164; y < 184; y++) for (let x = 155; x < 164; x++) if (flat(c.get(x, y))) c.set(x, y, c.get(x + 3, y));
  const isles = farIsles(mode).px, moved = { px: isles.map((v, i) => (i % 3 === 1 ? v + bob : v)) }, slab = (q) => flat(q) || q === P.sill;
  let row = -1, lit = [0, 0, 0];
  const beam = [];
  for (let i = 0; i < isles.length; i += 3) {
    const x = isles[i], y = isles[i + 1] + bob, q = c.get(x, y);
    if (row !== y) { row = y; lit = [0, 0, 0]; }
    if (q >= 0 && x > 450) { const e = key.map((k, n) => ((q >> (16 - n * 8)) & 255) - k); if (dark && e[0] > 8 && e[0] > e[2]) lit = e; else if (flat(q)) lit = [0, 0, 0]; }
    beam.push(hide.has(q) || (x < 60 && y > 170 && !slab(q)) ? -1 : [16, 8, 0].reduce((s, n, k) => s | clamp(((isles[i + 2] >> n) & 255) + (x > 450 ? lit[k] : 0), 0, 255) << n, 0));
  }
  mend(c, slab, 8, 130, 52, 190, moved); mend(c, slab, 330, 126, 360, 172, moved); mend(c, slab, 462, 88, 512, 158, moved);
  mend(c, (q) => Math.abs((q >> 16) - key[0]) + Math.abs(((q >> 8) & 255) - key[1]) < (dark ? 18 : 60), 482, 78, 490, 92, moved);
  beam.forEach((q, i) => { if (q >= 0) c.set(isles[i * 3], isles[i * 3 + 1] + bob, q); });

  // The home island. Low down, only old rock may change, so the near clouds still roll in front of it.
  const land = skyIsland(mode), rocky = new Set(P.stone), low = [];
  for (let i = 0; i < land.px.length; i += 3) { const q = c.get(land.px[i], land.px[i + 1]); low.push(rocky.has(q) || P.drips.includes(q)); }
  mend(c, (q) => rocky.has(q) || P.drips.includes(q), 350, 184, 512, 262, land);
  for (let i = 0; i < land.px.length; i += 3) { const [x, y, q] = [land.px[i], land.px[i + 1], land.px[i + 2]]; if (y < 216 || low[i / 3]) c.set(x, y, q); }
  for (let i = 0; i < 19; i++) { // vines hang from the hem and swing
    const x = [353, 358, 374, 379, 392, 397, 401, 408, 414, 431, 437, 444, 452, 459, 465, 484, 490, 498, 504][i], y = MEADOW(x) + 5, h = 9 + 20 * hash(i, 1, 495);
    for (let j = 0; j < h; j++) {
      const u = j / h, dx = 2.6 * u * u * sine(t, 4, x * 0.008 + 0.1) + 2 * Math.sin(u * 5 + i);
      if (y + j < 216) { c.set(x + dx, y + j, P.turf[u > 0.75 ? 5 : 3]); if (j % 4 === i % 4) { c.set(x + dx + (j & 4 ? 1 : -1), y + j, P.turf[u > 0.6 ? 5 : 2]); } }
    }
  }
  for (let i = 0; i < 16; i++) { // crystals breathe in the shaded stone
    const x = 366 + hash(i, 1, 496) * 130, y = 201 + hash(i, 2, 496) * 24;
    if (rocky.has(c.get(x, y)) || y < 212) c.set(x, y, P.water[2], 0.45 + 0.4 * sine(t, 3, hash(i, 3, 496)));
  }
  if (dark) for (const [x, y] of [[427, 169], [460, 175]]) { c.rect(x, y, 2, 2, 0xfff0b8); halo(c, x, y + 1, 6, P.gold[3], 0.3, 0.9); }

  // Two balloons share the high air on the right.
  skyBalloon(c, 377 + 7 * sine(t, 1, 0.2), 34 + 5 * sine(t, 2), 14, P.red, P.cream, P, t, dark, 0.12);
  skyBalloon(c, 484 + 5 * sine(t, 1, 0.7), 33 + 4 * sine(t, 2, 0.4), 9, P.teal, P.gold, P, t, dark, 0.55);

  // Terns wheel around the tower, passing behind it on the far side.
  for (let i = 0; i < 15; i++) {
    const a = TAU * (t + i * 0.021 + (i % 3) * 0.33), z = Math.sin(a), x = 424 + Math.cos(a) * (62 + 14 * hash(i, 1, 431)), y = 118 + z * 15 + (hash(i, 2, 431) - 0.5) * 24 + 4 * sine(t, 3, i * 0.2);
    if (z < 0 && x > 410 && x < 444) continue;
    const f = Math.round(sine(t, 34 + (i % 3) * 2, hash(i, 3, 431)) * 1.4 * (0.6 + 0.4 * sine(t, 5, i * 0.3))), col = P.bird[z < -0.2 ? 1 : 0], n = z > 0.1 ? 3 : 2;
    for (let k = 1; k <= n; k++) { c.set(x - k, y - f * k * 0.6, col); c.set(x + k, y - f * k * 0.6, k === n ? P.bird[2] : col); }
    c.set(x, y, P.bird[1]); c.set(x - Math.sign(z), y, P.bird[0]);
  }

  if (dark) { // the whale's constellation is drawn one stroke at a time
    const star = [[152, 17], [157, 37], [168, 27], [188, 20], [212, 15], [234, 21], [249, 32], [232, 40], [206, 41], [184, 35], [200, 53]], lines = [[0, 2], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 2], [8, 10]];
    const show = phase(t - 0.12), fade = smooth(1, 0.86, show);
    lines.forEach(([a, b], i) => { const k = clamp(show / 0.34 * 11 - i); for (let q = 2; q < 20 * k; q++) if (q % 2 && q < 19) c.set(lerp(star[a][0], star[b][0], q / 20), lerp(star[a][1], star[b][1], q / 20), 0x9fe6f2, 0.75 * fade); });
    star.forEach(([x, y], i) => { const g = 0.7 + 0.3 * sine(t, 3 + (i % 3), i * 0.3); c.set(x, y, 0xffffff, g); for (const [i2, j2] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) c.set(x + i2, y + j2, 0x9fe0ee, 0.5 * g); });
  }

  // She breathes out: sun-lit vapour by day, stardust by night.
  const [nose, , back] = swim(t);
  for (let i = 0; i < 170; i++) {
    const age = phase(t - 0.47 - hash(i, 1, 441) * 0.07) / 0.13;
    if (age >= 1) continue;
    const spread = (hash(i, 2, 441) - 0.5) * 2, up = (30 + 14 * hash(i, 3, 441)) * Math.sin(Math.min(1, age * 1.5) * Math.PI / 2) - 26 * Math.max(0, age - 0.45) ** 2 * 3;
    const x = nose - 60 + spread * (2.5 + 24 * age * age) - 16 * age * age, y = back - 1 - up * (1 - 0.3 * Math.abs(spread));
    c.set(x, y, dark && i % 4 === 0 ? 0xffe9a4 : P.spark, smooth(1, 0.6, age) * 0.95);
    if (i % 4 === 0) vapour(c, x, y, 1.6 + age * 1.6, P, smooth(1, 0.5, age) * 0.7);
  }

  // Her calf leaps through the cloud tops, twice per loop, and throws up spray.
  const sea = (x) => 238 + 3 * Math.sin(x / 9) + 2 * Math.sin(x / 4), leap = 0.21;
  for (const [t0, x0, span, high] of [[0.1, 52, 128, 48], [0.62, 150, 136, 40]]) {
    const tau = phase(t - t0 + 0.05) / leap * 1.9 - 0.45;
    if (tau < 1.5) calf(guard(c, (x, y, q, a) => { if (y < sea(x)) c.set(x, y, q, a); }), P, (u) => { const s = tau - u * 0.5; return [x0 + span * s, 246 - 4 * high * s * (1 - s)]; }, t);
    for (const [when, x] of [[0, x0 + 6], [1, x0 + span - 4]]) { // a low roll of cloud closes over the gap
      const age = phase(t - t0 + 0.05 - (when * 0.95 + 0.33) / 1.9 * leap) / 0.18;
      const k = smooth(0, 0.14, age) * smooth(1, 0.5, age);
      if (age < 1) for (let i = -38; i <= 38; i++) {
        const env = Math.sqrt(1 - (i / 38.5) ** 2), top = 246 - 11 * env * k * (0.62 + 0.38 * Math.abs(Math.sin((x + i) / 6.3 + when)));
        for (let j = 0; j < 14; j++) c.set(x + i, top + j, pick(P.cloud, clamp(0.9 - j * 0.055, 0, 0.999)), k * (1 - j / 14) * smooth(0, 0.5, env));
      }
    }
    for (const [when, x] of [[0, x0 + 6], [1, x0 + span - 4]]) for (let i = 0; i < 13; i++) {
      const age = phase(t - t0 + 0.05 - (when * 0.95 + 0.42) / 1.9 * leap - hash(i, 1, 451) * 0.012) / 0.16;
      if (age >= 1) continue;
      const a = Math.PI * (0.08 + 0.84 * hash(i, 2, 451)), v = 12 + 24 * hash(i, 3, 451);
      puff(c, x + Math.cos(a) * v * Math.sqrt(age) * 1.3, 242 - Math.sin(a) * v * Math.sin(Math.PI * Math.min(1, age * 0.8 + 0.12)), 2.5 + 5 * hash(i, 4, 451) * (0.6 + age * 0.6), P, smooth(0, 0.08, age) * smooth(1, 0.35, age));
    }
  }
  // Winged fish skip ahead of the calf from crest to crest.
  for (let i = 0; i < 9; i++) for (let k = 0; k < 4; k++) {
    const go = [0.12, 0.44, 0.8][i % 3] + hash(i, 1, 461) * 0.035 + k * 0.06, q = phase(t - go) / 0.06, row = (i / 3) | 0, x0 = [172, 26, 60][i % 3] + row * 21 + hash(i, 2, 461) * 9 + k * 44, floor = [236, 226, 246][i % 3] + ((row * 2) % 3) * 8 + hash(i, 3, 461) * 3;
    if (q < 1) {
      const y = floor - 17 * Math.sin(Math.PI * q);
      c.sprite(x0 + 44 * q - 7, y - 3, FLYER[phase(t, 72, i * 0.3) < 0.5 ? 0 : 1], { a: P.teal[2], b: P.teal[3], c: P.belly[3], t: P.gold[2], w: P.spark, W: P.teal[4], e: P.ink }, false, smooth(0, 0.15, q) * smooth(1, 0.85, q));
    }
  }

  // Waterfalls pour off the island and break into mist.
  for (const [x, y0, y1, w] of [[369, 188, 238, 2.4], [478, 213, 243, 1.8]]) {
    for (let y = y0; y < y1; y++) { const u = (y - y0) / (y1 - y0), half = w * (0.8 + u * 0.9); for (let i = -Math.round(half); i <= half; i++) c.set(x + i, y, P.water[clamp(Math.floor(phase(y / 11 - 160 * t + hash(i, 1, 471)) * 2.4 + 0.6 + (i < 0 ? 0.6 : 0)), 0, 3)], 0.92); }
    if (!dark && w > 2) for (let k = 0; k < 40; k++) { const a = Math.PI * (0.06 + k / 39 * 0.62); for (let b = 0; b < 4; b++) c.set(x + 4 + Math.cos(a) * (20 + b), y1 + 2 - Math.sin(a) * (20 + b), [0xb48ce0, 0x7fd0c8, 0xf6dc7c, 0xf27c78][b], 0.5); }
    for (let i = 0; i < 9; i++) { const life = phase(t, 6, i / 9); vapour(c, x + (hash(i, 1, 473) - 0.5) * 14 * (0.5 + life), y1 + 3 - life * 13, 2 + 3 * life * w / 2, P, smooth(0, 0.15, life) * smooth(1, 0.4, life)); }
  }
  // Village life: chimney smoke and neighbours on an evening walk.
  for (let i = 0; i < 9; i++) { const life = phase(t, 5, i / 9); vapour(c, 374 + life * 17 + 2 * Math.sin(life * 9), 170 - life * 27, 1 + 2.2 * life, P, 0.8 * smooth(1, 0.3, life)); }
  for (const [x0, x1, s, coat, hair] of [[356, 404, 0, P.red[2], P.wood[0]], [398, 352, 0.4, P.teal[2], P.gold[3]], [476, 505, 0.2, P.gold[2], P.wood[1]]]) {
    const q = phase(t, 1, s), go = q < 0.5 ? q * 2 : 2 - q * 2, x = lerp(x0, x1, smooth(0.04, 0.96, go)), step = go > 0.05 && go < 0.95 && phase(t, 48) < 0.5 ? 1 : 0, y = 187;
    c.rect(x, y - 7, 2, 1, hair); c.rect(x, y - 6, 2, 1, P.skin); c.rect(x - (step ? 1 : 0), y - 5, 3, 3, coat); c.set(x - step, y - 2, P.ink); c.set(x + 1 + step, y - 2, P.ink);
    if (dark) { c.set(x + 3, y - 4, 0xffe08a); halo(c, x + 3, y - 4, 4, P.gold[3], 0.34); }
  }
  // The nearest billows close the bottom edge, where the old crest used to show as a thin line.
  stamp(c, cached("near-billows" + mode, () => layer(512, 288, (l) => {
    const tone = ramp(dark ? "0b1a42 10234f 172f60 214474 3a7292 63a3b0" : "453f74 574a80 6e5790 8c6698 b77a99 e79c8c");
    for (const [x, y, r] of [[20, 309, 35], [78, 305, 27], [128, 313, 39], [190, 306, 28], [243, 312, 36], [300, 305, 25], [349, 313, 40], [409, 306, 28], [456, 312, 35], [506, 306, 30]])
      for (let i = -r; i <= r; i++) {
        const top = y - Math.sqrt(r * r - i * i) * 0.94 - 2.6 * Math.abs(Math.sin((x + i) / 5.7 + r)) - 1.4 * Math.abs(Math.sin((x + i) / 2.9)) + 2;
        for (let j = Math.round(top); j < 288; j++) l.set(x + i, j, pick(tone, clamp(0.72 - (j - top) * 0.075 - i / r * 0.14 + (noise((x + i) / 6, j / 3, 498) - 0.5) * 0.12, 0, 0.78)));
      }
    for (let x = 0; x < 512; x++) for (let y = 286; y < 288; y++) if (l.get(x, y) === KEY) l.set(x, y, tone[0]);
  })));
  // Long wisps form and thin out over the near cloud bank.
  for (let k = 0; k < 6; k++) {
    const [shift, size] = wisp(t, k / 6, 40), x = phase(k * 0.382 + 0.2) * W + shift, y = 204 + k * 13, len = (44 + 34 * hash(k, 2, 481)) * size;
    for (let i = -len; i <= len; i++) for (let j = -2; j <= 2; j++) if (Math.abs(j) < 2.4 * (1 - (i / len) ** 2) * (0.35 + noise((i + 99) / 13, k + j * 0.5, 483))) c.set(x + i, y + j + Math.round(2 * Math.sin((i + x) / 29)), P.mist, 0.24);
  }
}

// ================================================================ dragon pass

const PASS = {
  light: {
    rock: ramp("0f2430 173441 214653 2f5b66 41727a 5c8d8d 86ada3 b2cdbd"), moss2: ramp("2f6e48 4b8f50 7ab560 a4cf72"), mid: ramp("2f7a86 3b8c93 4c9f9f 66b2a9 8ac8b8 a6d5c1"), far: ramp("82bbbc 98cbc5 b3dbd1 cfe9dd"),
    tile: ramp("164f52 217070 33938a 5cb9a2 8fd2ba"), eave: ramp("22171c a2d3ca e9fbef ffffff"), lattice: [0x241618, 0x6a4232, 0x8a5a3c], pole: ramp("7a1c16 9c2018 cf3622 f4673a"), slab: ramp("46605d 6c8883 94b0a6 c3d6c8 e6f0e2"), gild: ramp("8a5a1e c28d2c efc154 fff0b0"),
    air: ramp("9fd3cc bfe2d8 d3eee4 e6f5ec f6fcf2"),
    // Exact tones of what moves in front (dragon, leaves, sea of cloud) and of the old backdrop.
    dragon: ramp("ff7434 2e040c ffac62 6e3a10 d8982e e84624 a8681a c4863c ffe0ac ecbe6c 8a4e20 fde6ae c42a20 fffaea f6c454 fff4d8 6a1018 981a1c 7e5632 30060c e6cc98 e8dcc0 421916 ffe08a d24a5c ffa03a fffbe0 3e120d ffa23c a08a6a 5e3324 f05a24 4d1d10 622016 542518 ffd23a 3d070f b8d8ee f8702a 5d1512 eef6ff 622e22 592915 160404 540e11 ff8a12 e0441c 451711 4b2624 623b34 7aa6cc c2201a fbfdf8 ffd068 b42416 1a1a24 623d35 60341e 490a10"),
    leaf: ramp("ffa23c f8702a e0441c b42416"), sea: ramp("d7ede6 c8e5df c9e7de e5f5ed b5dcd4 f2fbf5 ceeae1 f1faf4 c0e2d9 d0eae1 cde9e0 bcdfd7 bee0d9 e7f6ed e6f5ee"), sky: ramp("1d8ea4 2fa3ae 4db6b6 d3eee4 137a95 f6fcf2 9fd3cc"),
    scenery: ramp("abd7ce b0dbd0 a8d3cc daeccf d4ebe0 d7ede2 b4d9cf bbdacc c1392b 98cbb6 92cab7 b4dad2 c4e3d6 ecf9e7 d0e7d6 f56e40 c7e2d2 256a76 b8dfd3 b0d8d1 9cc7c3 a0c8c2 3c2f2d 88bab8 529197 543327 764933 99c6c4 88babc c8e6dc a7d0ca abd3c8 abd1c9 eaf9ea c89537 f1c55d ed5c34 c8e5db a5d2cc c3e3d9 d7ede1 d8eee2 c5e4da cbe7dc a5cfcc bbded6 86b9b9 c6e3d4 d4ece0 c9e3d3 75b1ae 70b5a9 137a95 173441 1b545c 1d8ea4 214653 244854 267371 2a1414 2d7673 2f7a86 2fa3ae 315159 325d67 327e84 357d87 38958a 3a8e9e 3b8c93 3d8188 3e656b 3e978c 408e93 41727a 418f93 439fab 44737a 45938f 47767b 48261e 489294 4a777b 4b8f50 4c2b21 4c9f9f 4d2c22 4d8f97 4db6b6 4fb6b5 50a19f 52b0b3 569ea1 5ba0a1 5c8d8d 5e8e8d 64ab9c 64adab 65bba2 66b2a9 67bca2 68b0b1 6a5f5f 6aa5a8 6ab3a8 6b5f5f 6bc0ba 6eaab0 71b0af 744731 74beb8 74c8bd 79bcb3 7cbbb7 82bbbc 83b8ba 86ada3 88cabd 8ac8b8 8bc6bd 8bcfc0 8dc1be 8dc9b7 8ec1b8 8fc2c2 93c5c4 93c9c2 94b0a6 95b1a6 95cebf 96c6c3 97cbbd 98c7c6 98cbc5 99cbc4 9ed1c6 9fd3cc 9fd9c6 a12b20 a1d4c6 a2d6c2 a5d0cc a5d2cb a6d5c1 a7d2c9 acd9cc afddc7 b2cdbd b2d9d1 b3dbd1 b4d1bf b4dbd0 b5dbd0 b6dad3 b7d9ce bad8c2 badec5 bbdfd5 bfe1d7 bfe2c8 c2d6c9 c2e3d8 c3d6c8 c4b183 c4dfc5 cae7dc cce8dd cf3622 cfe9dc cfe9dd d03a25 d0e9dc d1eadc d1eadd d1eade d1ebd0 d1ebdf d23f29 d2442d d2c19f d2eadb d2eadc d2eadf d3c29f d3ebde d3ebdf d3ebe0 d3eee4 d4462f d4c3a0 d4ebdc d4ebdd d54b32 d5ece0 d5ece1 d5ede1 d5ede2 d7eee2 d9efe3 dad09d dae4ce dce6c7 dde8cf e2ebd1 eafaeb f0e5cb f1e5cb f45e32 f6fcf2 ffeeb0 fffef0 fffff9"),
    stone: ramp("12283a 1b3d4f 2a5866 4a7b81 7aa299 aac7b2 d6e4c8"), moss: ramp("2c5f3c 418046 68aa4e a0cf62 d9ea92"), pine: ramp("10302f 1c4a3e 2f6b4a 549156 8dba62 cade86"),
    wood: ramp("2c1a24 4c2a2c 7a4434 ad6c42 dba461"), mat: ramp("6d4a34 9c7044 c99d5c ecd08c"), cloud: ramp("8fc8be b4dcd0 d2ebe0 e9f6ec fbfff8"),
    koi: ramp("8c2a1e d24a24 f47c30 ffb35c ffe0a4"), pale: ramp("b8a8a4 e4d8cc fff7ea ffffff"), ink: 0x1a1a2a, red: ramp("7c1f24 b8342c e8583a ff9468"), blue: ramp("1c3560 2f5d94 5c95c4 a6cfe4"),
    skin: 0xe8b48c, straw: ramp("a87c3c d8ae5c f6dc94"), gold: 0xffd873, spark: 0xfff6d0, water: ramp("6fbccb a6dde0 dff6f0 ffffff"), stoneLamp: 0xcfd8c8,
  },
  dark: {
    rock: ramp("02051a 050b26 091334 0e1c46 152858 1e366c 2c4a84 41639c"), moss2: ramp("0d2844 143854 1f4c66 2f6a7c"), mid: ramp("0b1a4c 10225a 162c6a 1e387a 28468a 385ba2"), far: ramp("1b3574 224084 2b4d94 365ba2"),
    tile: ramp("0a1436 13224e 1e3468 2e4b84 4a6aa0"), eave: ramp("0a0818 b8904c f7cd6c fff0b0"), lattice: [0xffc457, 0xe08a2a, 0xfff0b0], pole: ramp("3c1226 5a1e29 842c35 b8483a"), slab: ramp("122046 1c2e5c 2d375a 3e5a8c 6a86b4"), gild: ramp("6e4a24 b07d2c f7ca69 fff6d0"),
    air: ramp("162e70 1c3780 223f88 30509a 88754a"),
    // Exact tones of what moves in front (dragon, leaves, sea of cloud) and of the old backdrop.
    dragon: ramp("140801 ffe286 06324a 16808a d89624 0c5468 2a6eb2 fff8d6 5eb2e6 163e78 b4e8ff aa6616 f4fdff 3cb2a6 fff6dc 482406 76400e 19203e 6e5230 1a0208 ecd8a0 15192f e4e6f2 2b1b0d 221205 351e0a c43c5a ffffff 2c2b3f ffe696 111313 d2643c 80809a ffebd3 27333a 121b1b ffc649 4c3611 1a222d c4f8ff 210f02 ffc86d a63034 452c0a ffe1a6 292531 323450 262332 4f3f22 363852 ffcc60 152623 f39a27 2b2a40 fff3e4 ffc349 3c4060 04101c 3a2006 4ccaf6 ff9a30 7a1a2c 221c26 f29a26 15161f 2f2627 4f4436 45507b e7a241 ffeb9d 1e2850 313451 f39c2a ffdf8d 252332 3f476e f6b056 521022 282432 fff4c4 4e0c1a 3c4041 454f7f c86a12 373c61 313147 ffc149 4c2e11 6b707a 36446c 213567 231d25 323246 1e332a 676a72 2d1604 485168 f4c040"),
    leaf: ramp("d2643c a63034 7a1a2c"), sea: ramp("33539a 2b488f 2a4c96 3c5fa6 22408a eebd52 486cb1 2d4f99 284791 2e509b 2c4e98 25448e 26458f d1ae60 3d60a7 3c5fa7 d9b25d cbab64 466ab0 575c82 476ab0 565c81"), sky: ramp("0a173e 0f2051 06102e 223f88 142a64 162e70"),
    scenery: ramp("2b4a92 2c4d95 2a488f 0b1a4e 2e5098 34569d 213c7c 345399 243d7d 1d3573 364b81 050b26 06102e 091334 0a0818 0a173e 0b1a4c 0e1c46 0f2051 10225a 10225c 111834 121834 12255c 142146 142a64 143854 152858 152a64 161026 162c67 162c6a 162c6c 162e70 172753 1a306c 1b2e63 1b3474 1b3574 1b3577 1c244b 1c2e5c 1c2e62 1c3470 1d233b 1d233c 1d244b 1d2c57 1d3574 1e366c 1e387a 1e387c 1f3673 1f3a7a 1f4384 1f4c66 203b7e 203c7d 212b58 21315d 213c7d 223d81 223e7f 223f88 224084 232335 23325b 233f82 234288 243668 254083 254284 254288 263464 264388 273256 273564 273c75 274486 27458a 28468a 294382 29488e 2a3057 2a4274 2a4481 2a488e 2a498f 2a5ea4 2b3157 2b375f 2b4381 2b4b91 2b4d94 2c4a84 2c4a90 2c4a91 2c4b91 2d4d95 2e2028 2e3555 2e3865 2e4075 2e4076 2e4b90 2e5097 2f4a8e 302128 302a36 303965 305096 305299 314572 31467d 31529a 31549b 32314b 325091 33314b 335091 33549d 344a87 34559c 355394 35559c 363756 364c85 365ba2 373856 374c84 374d84 374d85 37579f 375ba2 375ba3 375ca4 383e61 3859a1 385aa2 385ba2 385ba3 385ca4 3959a2 395aa2 395ca4 3a5aa2 3b508a 3d5d9f 3d5e9e 3e5d9f 3f5d9f 41639c 44496d 445f9c 44609b 46619b 47517b 4783c0 48619a 4c6397 4d6397 4d6398 4f5a84 565a6d 575a6d 7a2234 8a7851 8c7c59 8e8162 918361 91866a 938669 968b70 988c6f a44c39 a54d39 ad553b ae573b b2403a b39b5f b49c62 b59e66 b8812d b8a169 b9a26c e68f2e e89130 ea9432 f0c860 f4d276 f7db8c f8dd91 ffbd52 ffc256 fff2c2"),
    stone: ramp("03051a 080f38 101e56 1c347a 2f56a2 5b86c6 9cc0ea"), moss: ramp("0a2c48 12465e 1f667a 3a8f94 74c4b4"), pine: ramp("030a24 081a3c 0f3154 1c5070 38788e 78b4b0"),
    wood: ramp("0c0a24 1c1534 38244a 604058 9a6c68"), mat: ramp("1f1c40 3c3054 665070 a08484"), cloud: ramp("274a9a 3a62b2 5a86cc 8fb4e4 d2e6fa"),
    koi: ramp("7c2a3c c85a30 f79a3c ffc964 fff0b0"), pale: ramp("6a76b4 a8b8e0 e8f0ff ffffff"), ink: 0x060820, red: ramp("3c1034 7c2444 c0483c f48850"), blue: ramp("0e1c50 1f3c86 4070c0 86b4ec"),
    skin: 0xb48a90, straw: ramp("4c4460 8c7870 d0b484"), gold: 0xffcf66, spark: 0xffe9a0, water: ramp("4a78c8 80acea c0dcfa ffffff"), stoneLamp: 0x5a70a8,
  },
};

function karst(c, x0, x1, top, base, P, s) {
  let x = x0;
  while (x < x1) { // bundled columns, like the old cliffs
    const w = 4 + Math.round(hash(x, 1, s) * 4), y0 = top(x + w / 2) + (hash(x, 2, s) - 0.5) * 9;
    for (let i = 0; i < w; i++) {
      const n = (i + 0.5) / w * 2 - 1, y = Math.round(y0 + n * n * 3);
      for (let j = y; j <= base; j++) {
        const bow = Math.round(1.8 * Math.sin((j - y0) / 8 + x) * smooth(0, 8, j - y0)); // basalt that leans and bows
        const split = Math.abs(((j - y0 + hash(x, 3, s) * 30) % 23) - 11) < 0.9;
        c.set(x + i + bow, j, pick(P.stone, clamp(0.64 - n * 0.36 - (j - y) * 0.007 - (split ? 0.26 : 0) + (hash(x + i, j >> 1, s) - 0.5) * 0.12, 0, 0.999)));
      }
      const m = 2 + noise((x + i) / 4, 1, s) * 6 - Math.abs(n) * 2;
      for (let j = 0; j < m; j++) c.set(x + i, y + j, pick(P.moss, clamp(0.95 - j / m * 0.7, 0, 0.999)));
    }
    x += w;
  }
}
function pinePad(c, x, y, w, P, s) {
  for (let i = -w; i <= w; i++) {
    const e = Math.sqrt(1 - (i / (w + 0.5)) ** 2), h = w * 0.42 * e + noise((x + i) / 2.6, s, 501) * 2.4;
    for (let j = Math.round(-h); j <= 1.6 * e; j++)
      c.set(x + i, y + j, pick(P.pine, clamp(0.42 - j / (w * 0.42) * 0.42 - i / w * 0.12 + ((i + j * 2 + 40) % 3 === 0 ? 0.13 : 0) + (j > 0 ? -0.2 : 0), 0, 0.999)));
  }
}
const passIslet = (mode) => cached("pass-islet-" + mode, () => layer(76, 78, (c) => {
  const P = PASS[mode];
  const limbs = spline([[34, 50], [30, 40], [38, 31], [32, 22], [38, 13]]);
  karst(c, 6, 72, knots([[6, 66], [16, 58], [26, 48], [40, 47], [50, 55], [60, 60], [72, 70]]), 77, P, 511);
  ribbon(c, limbs, (u) => 2.6 - u * 1.6, 90, (u, v) => pick(P.wood, clamp(0.5 - v * 0.36 + (hash(u * 40, v * 2, 512) - 0.5) * 0.3, 0, 0.999)));
  c.line(33, 38, 18, 32, P.wood[1]); c.line(33, 37, 18, 31, P.wood[2]); c.line(36, 29, 54, 25, P.wood[1]); c.line(36, 28, 54, 24, P.wood[2]);
  pinePad(c, 16, 31, 12, P, 1); pinePad(c, 56, 24, 13, P, 2); pinePad(c, 28, 19, 10, P, 3); pinePad(c, 42, 12, 13, P, 4); pinePad(c, 50, 34, 8, P, 5);
  // Stone lantern on the lower step.
  const s = [P.stone[2], P.stoneLamp, P.stone[4]];
  c.rect(58, 57, 5, 2, s[0]); c.rect(59, 51, 3, 6, s[2]); c.rect(57, 49, 7, 2, s[1]); c.rect(58, 44, 5, 5, s[2]); c.rect(59, 45, 3, 3, mode === "dark" ? 0xffe08a : P.ink); c.rect(55, 42, 11, 2, s[1]); c.rect(57, 40, 7, 2, s[2]); c.rect(60, 38, 1, 2, s[1]);
}));

// ---- the pass itself, drawn by hand over the ruler-built one

// Woven basalt: bundles of short, bowed, lozenge-shaped columns with moss in the joints.
function basalt(c, P, inside, x0, x1, y0, y1, s, lean = 0) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const depth = inside(x, y);
    if (depth < 0) continue;
    const u = (x + 4.6 * Math.sin(y / 27 + s) + 1.8 * Math.sin(y / 9.5 + x / 23 + s * 2) + (y - y0) * lean) / 6.6 + noise(x / 26, y / 60, s) * 1.6;
    const k = Math.floor(u), len = 19 + 17 * hash(k, 1, s), v = (y + 9 * Math.sin(k * 1.7) + 50 * hash(k, 2, s) + 3 * (u - k)) / len, m = Math.floor(v), w = v - m;
    const waist = 1 - 0.62 * Math.abs(2 * w - 1) ** 3.2, n = ((u - k) * 2 - 1) / waist;
    if (Math.abs(n) > 1) { c.set(x, y, w < 0.2 && hash(k, m, s + 4) > 0.45 ? P.moss2[hash(x, y, s) > 0.5 ? 1 : 2] : P.rock[hash(k, m, s + 5) > 0.5 ? 1 : 0]); continue; }
    const q = 0.6 - n * 0.36 + (hash(k, m, s + 6) - 0.5) * 0.24 - (y - y0) * 0.0011 + (w < 0.1 ? 0.16 : 0) - (w > 0.9 ? 0.14 : 0) + (depth < 1.6 ? 0.14 : 0);
    c.set(x, y, pick(P.rock, clamp(q, 0, 0.999)));
  }
}
function turfCap(c, P, top, x0, x1, thick, s) {
  for (let x = x0; x <= x1; x++) {
    const y = Math.round(top(x) + jag(x / 2.6, s) * 0.9), h = thick * (0.35 + 0.9 * noise(x / 4, 1, s)) + (hash(x >> 1, 2, s) > 0.8 ? 3 : 0);
    for (let j = -(hash(x, 3, s) > 0.6 ? 1 : 0); j < h; j++) c.set(x, y + j, pick(P.moss2, clamp(0.95 - j / h * 0.8 + (hash(x, j, s) - 0.5) * 0.2, 0, 0.999)));
  }
}
// A wind-shaped pine: a bent trunk, then its own set of flat pads.
function windPine(c, P, trunk, thick, pads, s) {
  ribbon(c, spline(trunk), (u) => thick * (1 - u * 0.65), 60, (u, v) => pick(P.wood, clamp(0.46 - v * 0.34, 0, 0.8)));
  pads.forEach(([x, y, w], i) => {
    c.line(x, y, trunk.at(-1)[0], trunk.at(-1)[1], P.wood[1]);
    for (let k = -w; k <= w; k++) {
      const n = k / (w + 0.5), h = w * 0.44 * Math.sqrt(1 - n * n) * (0.8 + 0.4 * noise((x + k) / 2.6, i, s)), sag = 1.6 * n * n + n * (hash(i, 1, s) - 0.5) * 3;
      for (let j = Math.round(-h); j <= 1; j++) c.set(x + k, y + j + sag, pick(P.pine, clamp(0.4 - j / (h + 1) * 0.3 - n * 0.14 + ((k + j * 2 + 60) % 3 === 0 ? 0.1 : 0) - (j > 0 ? 0.2 : 0), 0, 0.86)));
    }
  });
}
// A drifting scroll cloud: billows above, unequal curls below, a tail that thins to nothing.
function scroll(c, P, x0, x1, y, ups, downs) {
  for (let x = x0; x <= x1; x++) {
    const n = (x - x0) / (x1 - x0), end = Math.min(1, n * 7, (1 - n) * 6), drift = 1.6 * Math.sin(x / 26 + y);
    let a = 1.2, b = 1.2;
    for (const [cx, r] of ups) if (Math.abs(x - cx) < r) a = Math.max(a, Math.sqrt(r * r - (x - cx) ** 2) * 0.62);
    for (const [cx, r] of downs) if (Math.abs(x - cx) < r) b = Math.max(b, Math.sqrt(r * r - (x - cx) ** 2) * 0.66);
    const top = Math.round(y + drift - 4 * end - a * end), low = Math.round(y + drift + 4 * end + b * end);
    for (let j = top; j <= low; j++) c.set(x, j, P.air[j === top && noise(x / 7, y, 571) > 0.26 ? 4 : low - j < 2 ? 0 : low - j < 4 ? 1 : j - top < 3 ? 3 : 2]);
  }
  for (const [cx, r] of downs) for (let k = 0; k < r * 2.6; k++) { const a = 0.4 + k / (r * 2.6) * 4.6, q = r * 0.5 * (1 - k / (r * 5)); c.set(cx + Math.cos(a) * q, y + 4 + r * 0.24 + Math.sin(a) * q * 0.62, P.air[0]); }
}
// Peaks: each one has its own crown, shoulders and lean. They melt into the old mist below.
function peak(c, contour, floor, tones, s, light) {
  const top = knots(contour), x0 = contour[0][0], x1 = contour.at(-1)[0];
  for (let x = x0; x <= x1; x++) {
    const crown = Math.round(top(x) + jag(x / 3.4, s) * 1.3 + jag(x / 1.6, s + 1) * 0.6);
    for (let y = crown; y < floor; y++) {
      if (!screen(x, y, smooth(floor, floor - 24, y) * 1.2)) continue;
      const mid = (x0 + x1) / 2 + 5 * Math.sin(y / 21 + s), n = (x - mid) / ((x1 - x0) / 2), d = y - crown;
      const flute = Math.sin((x + 3.4 * Math.sin(y / 14 + s) + 0.12 * y) / 2.7 + s), bed = phase((y + 7 * n * n + 2.4 * Math.sin(x / 6 + s)) / (15 + 5 * hash(s, 1, 581)));
      let q = light - n * 0.34 + (flute > 0.55 ? 0.1 : flute < -0.7 ? -0.12 : 0) + (d < 2 ? 0.16 : 0) + smooth(crown + 14, floor, y) * 0.2;
      if (bed < 0.08 && noise(x / 5, y / 5, s) > 0.42) q -= 0.16;
      q += (BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * 0.12;
      c.set(x, y, pick(tones, clamp(q, 0, 0.999)));
    }
    // Scrub gathers in the saddles; single trees stand only where a crown is broad enough.
    const slope = Math.abs(top(x + 2) - top(x - 2)), grove = noise(x / 5, s, 582);
    if (slope < 2.4 && grove > 0.5) for (let j = 0; j < 1 + 5 * (grove - 0.5) * 2; j++) c.set(x, crown - j + 1, tones[j < 1 ? 1 : 0]);
  }
}
const passFar = (mode) => cached("pass-far-" + mode, () => layer(512, 200, (c) => {
  const P = PASS[mode];
  scroll(c, P, 296, 474, 32, [[330, 13], [352, 9], [386, 15], [410, 8], [440, 11]], [[318, 8], [343, 12], [372, 7], [399, 14], [431, 9], [452, 6]]);
  scroll(c, P, 376, 511, 82, [[404, 12], [425, 7], [446, 10], [470, 8], [496, 9]], [[396, 7], [418, 11], [441, 7], [476, 10], [500, 8]]);
  scroll(c, P, 40, 166, 95, [[62, 10], [84, 14], [108, 8], [132, 10]], [[56, 7], [77, 10], [100, 13], [126, 8], [146, 6]]);
  scroll(c, P, 180, 318, 122, [[204, 9], [236, 12], [270, 9], [296, 7]], [[212, 8], [250, 9], [284, 8]]);
  for (const [k, light, s] of [
    [[[76, 140], [80, 120], [86, 112], [90, 102], [95, 106], [99, 99], [105, 108], [110, 118], [116, 115], [122, 124], [127, 146]], 0.66, 591], [[[122, 152], [127, 132], [132, 126], [136, 117], [141, 119], [146, 127], [152, 138], [160, 137], [168, 134], [176, 137], [182, 146], [187, 162]], 0.62, 592],
    [[[180, 156], [186, 134], [191, 125], [196, 113], [200, 109], [204, 116], [209, 118], [214, 111], [220, 107], [226, 115], [232, 119], [238, 114], [243, 118], [249, 132]], 0.64, 593], [[[244, 144], [250, 124], [255, 116], [259, 105], [264, 110], [269, 117], [275, 121], [281, 119], [286, 109], [292, 104], [297, 107], [303, 114], [309, 129], [314, 146]], 0.6, 594],
    [[[306, 142], [311, 121], [316, 110], [320, 98], [325, 101], [329, 108], [335, 113], [341, 109], [346, 106], [351, 95], [357, 91], [362, 97], [368, 101], [374, 113], [380, 126], [387, 124], [393, 121], [399, 130], [404, 126], [410, 119], [417, 112], [424, 106], [432, 112], [440, 132]], 0.62, 595],
  ]) peak(c, k, 176, P.far, s, light);
  for (const [k, light, s] of [ // each foot meets the old slope it grew from
    [[[96, 176], [101, 164], [107, 157], [113, 149], [119, 152], [124, 159], [131, 163], [137, 172], [142, 188]], 0.5, 601], [[[140, 186], [145, 164], [149, 150], [154, 143], [158, 131], [164, 126], [168, 133], [173, 137], [177, 150], [180, 168], [184, 188]], 0.52, 602],
    [[[181, 186], [186, 170], [192, 164], [198, 155], [203, 158], [209, 161], [213, 171], [218, 186]], 0.5, 603], [[[215, 186], [220, 166], [225, 154], [229, 143], [234, 138], [239, 144], [244, 147], [248, 164], [252, 186]], 0.54, 604],
    [[[249, 186], [254, 173], [259, 165], [265, 158], [270, 163], [275, 172], [280, 186]], 0.48, 605], [[[275, 186], [281, 164], [286, 150], [291, 146], [296, 134], [302, 129], [308, 137], [313, 142], [317, 156], [321, 172], [324, 188]], 0.52, 606],
    [[[319, 186], [324, 168], [329, 157], [334, 152], [339, 158], [344, 165], [348, 184]], 0.5, 607], [[[343, 184], [348, 163], [353, 152], [358, 144], [363, 137], [368, 141], [373, 150], [378, 160], [383, 178]], 0.54, 608],
  ]) peak(c, k, 190, P.mid, s, light);
}));

// A curved roof. The eave hangs like a rope between two upturned, unequal tips.
function pagodaRoof(c, P, cx, y, left, right, rise, ridge, tilt, curl = 6) {
  for (let i = -left; i <= right; i++) {
    const n = i / (i < 0 ? left : right), a = Math.abs(n), brim = y + 1.8 - curl * a ** 3.4 + tilt * n + 0.5 * Math.sin(i * 0.7);
    const high = brim - 1.4 - rise * Math.pow(1 - clamp((a - ridge) / (1 - ridge)), 1.7);
    for (let j = Math.round(high); j < brim - 1; j++) {
      const rib = Math.sin(i * 1.5 / (0.55 + 0.45 * (j - high + 2) / (rise + 2))) > 0.35, course = (j - Math.round(high)) % 4 === 3;
      c.set(cx + i, j, pick(P.tile, clamp(0.56 - n * 0.24 + (rib ? 0.12 : -0.14) - (course ? 0.1 : 0) + (j - high < 1 ? 0.2 : 0) - (hash(i >> 1, j >> 1, 611) > 0.93 ? 0.3 : 0), 0, 0.999)));
    }
    c.set(cx + i, brim - 1, P.eave[hash(i >> 1, y, 612) > 0.86 ? 1 : 2]); c.set(cx + i, brim, P.eave[a > 0.9 ? 2 : 1]);
    if (a < 0.86) { c.set(cx + i, brim + 1, P.eave[0]); if (i % 4 === 0) c.set(cx + i, brim + 2, P.gild[1]); }
  }
  for (const [d, w] of [[-1, left], [1, right]]) { const ty = y + 1.8 - curl + tilt * d; c.set(cx + d * (w + 1), ty - 1, P.eave[2]); c.set(cx + d * (w + 1), ty - 2, P.gild[2]); c.set(cx + d * w, ty + 2, P.gild[1]); }
}
function hall(c, P, cx, y, half, h, posts, lean) {
  for (let j = 0; j < h; j++) for (let i = -half; i <= half; i++) {
    const x = cx + i + lean * (1 - j / h), sill = j > h - 3 + 0.8 * Math.sin(i / 5);
    c.set(x, y + j, sill ? P.pole[(i + 40) % 5 ? 1 : 0] : j === 0 ? P.eave[0] : P.lattice[(i + (j >> 1) + 40) % 2 ? 0 : hash(i >> 2, j >> 2, 613) > 0.8 ? 2 : 1]);
  }
  for (const [k, u] of posts.entries()) for (let j = 0; j < h; j++) for (let q = 0; q < 2; q++)
    c.set(cx + u * half + lean * (1 - j / h) + q - 0.5 + (k % 2 ? 0.7 : -0.5) * j / h, y + j, P.pole[q ? 1 : k === 0 ? 3 : 2]);
}
const LEFT_EDGE = knots([[60, 44], [72, 46], [84, 45], [96, 51], [104, 49], [116, 56], [127, 77], [138, 78], [150, 85], [160, 83], [170, 115], [180, 114], [192, 121], [203, 119], [214, 127], [226, 129]]);
const LEFT_TOP = knots([[0, 66], [6, 62], [11, 69], [15, 78], [20, 75], [28, 72], [37, 74], [44, 79], [50, 104], [55, 128], [61, 127], [68, 125], [75, 128], [82, 146], [87, 172], [93, 171], [101, 169], [109, 172], [116, 178], [122, 200], [129, 226]]);
const RIGHT_EDGE = knots([[116, 425], [122, 420], [129, 415], [138, 415], [146, 407], [155, 404], [164, 408], [176, 403], [188, 406], [199, 397], [208, 400], [218, 389], [230, 384]]);
const RIGHT_TOP = knots([[384, 218], [398, 199], [405, 158], [414, 134], [420, 123], [426, 119], [433, 120], [441, 118], [449, 120], [458, 119], [470, 121], [486, 119], [500, 120], [511, 118]]);
const passNear = (mode) => cached("pass-near-" + mode, () => layer(512, 240, (c) => {
  const P = PASS[mode], dark = mode === "dark";
  // Left cliff in three leaning steps, right cliff bulging where the old one ran straight down.
  basalt(c, P, (x, y) => Math.min(y - LEFT_TOP(x) - jag(x / 4, 621) * 1.4, LEFT_EDGE(y) + jag(y / 4, 622) * 1.8 - x), 0, 131, 60, 228, 623, 0.05);
  basalt(c, P, (x, y) => Math.min(y - RIGHT_TOP(x) - jag(x / 4, 631), x - RIGHT_EDGE(y) - jag(y / 4, 632) * 1.8), 382, 511, 117, 232, 633, -0.06);
  // Ferns root in the joints: broken, hanging, no two alike.
  for (const [x, y, w] of [[7, 93, 5], [38, 103, 9], [24, 131, 6], [51, 148, 4], [68, 163, 8], [10, 172, 9], [37, 190, 5], [84, 181, 5], [98, 204, 7], [456, 131, 9], [494, 146, 6], [474, 171, 5], [428, 182, 8], [503, 186, 7], [446, 208, 6], [486, 214, 9]])
    for (let i = -w; i <= w; i++) {
      const lush = noise((x + i) / 3, y, 634) - 0.3 * Math.abs(i / w), yy = y + Math.round(2.2 * Math.sin(i * 0.55 + x) + i * 0.12);
      if (lush < 0.22) continue;
      const drop = 1 + lush * 3 + (hash(x + i, y, 635) > 0.72 ? 4 * lush : 0);
      for (let j = 0; j < drop; j++) c.set(x + i, yy + j, P.moss2[j < 1 && lush > 0.5 ? 2 : j < 2 ? 1 : 0]);
    }
  turfCap(c, P, LEFT_TOP, 0, 12, 5, 641); turfCap(c, P, LEFT_TOP, 13, 45, 6, 642); turfCap(c, P, LEFT_TOP, 55, 77, 5, 643); turfCap(c, P, LEFT_TOP, 88, 115, 5, 644); turfCap(c, P, RIGHT_TOP, 419, 511, 6, 645);
  // Four pines, four characters: the windswept elder, a leaning youngster, twins, and one that hangs over the edge.
  windPine(c, P, [[33, 77], [30, 70], [35, 64], [31, 58]], 1.8, [[27, 66, 11], [44, 60, 14], [36, 54, 12], [52, 51, 8], [18, 71, 6]], 651);
  windPine(c, P, [[71, 129], [73, 122], [69, 117]], 1.2, [[76, 121, 7], [67, 118, 6], [73, 114, 5]], 652);
  windPine(c, P, [[96, 173], [94, 167], [97, 163]], 1, [[92, 167, 5], [100, 164, 6], [96, 160, 4]], 653); windPine(c, P, [[104, 173], [107, 170]], 0.8, [[109, 169, 4]], 654);
  windPine(c, P, [[49, 104], [57, 107], [62, 103]], 1.3, [[66, 103, 7], [58, 106, 5]], 655); windPine(c, P, [[408, 163], [400, 158], [397, 153]], 1.2, [[398, 154, 6], [406, 151, 5]], 656);

  // A worn stair winds down the rock face from the pavilion to the balcony house.
  const stair = spline([[430, 123], [421, 128], [424, 136], [433, 142], [429, 150], [417, 153], [412, 160], [411, 168]]);
  for (let i = 0; i <= 90; i++) { const [x, y] = stair(i / 90), w = 2 + (i % 5 < 2 ? 1 : 0); for (let k = -w; k <= w; k++) { c.set(x + k, y, P.slab[k < 0 ? 4 : 3]); c.set(x + k, y + 1, P.slab[i % 5 < 2 ? 1 : 2]); c.set(x + k, y + 2, P.rock[0]); } }
  for (let i = 0; i <= 90; i++) { const [x, y] = stair(i / 90); if (i % 9 === 0) for (let j = 0; j < 4; j++) c.set(x - 3, y - j, P.pole[1]); c.set(x - 3, y - 4 + 0.9 * Math.sin(i / 9 * Math.PI) ** 2, P.pole[2]); }

  // Pagoda on a terrace of uneven blocks. Every storey is a little off the one below.
  for (let x = 449; x < 512; x++) { const top = 115 + 0.9 * Math.sin(x / 8), seam = (x + (x > 480 ? 3 : 0)) % 9; for (let y = Math.round(top); y < 123; y++) c.set(x, y, P.slab[y - top < 1 ? 4 : y - top < 2 ? 3 : (y - Math.round(top)) % 3 === 2 || (seam === 0 && y % 3 !== 2) ? 0 : hash(x / 9 | 0, y / 3 | 0, 661) > 0.5 ? 2 : 1]); }
  hall(c, P, 481, 104, 21, 11, [-1, -0.36, 0.3, 1], 0.6); pagodaRoof(c, P, 481, 105, 33, 31, 7, 0.5, 0.7, 6);
  hall(c, P, 480, 91, 17, 8, [-1, 0.06, 1], -0.6); pagodaRoof(c, P, 480, 91, 27, 29, 7, 0.48, -0.8, 6);
  hall(c, P, 481, 78, 14, 7, [-1, -0.1, 1], 0.5); pagodaRoof(c, P, 481, 78, 24, 22, 6, 0.44, 0.7, 5);
  hall(c, P, 480, 66, 11, 6, [-1, 0, 1], -0.4); pagodaRoof(c, P, 480, 66, 18, 20, 6, 0.2, -0.6, 5);
  for (let j = 0; j < 17; j++) { const x = 480.4 + 1.1 * Math.sin(j / 9), w = j % 4 === 1 ? 2 - (j < 6 ? 1 : 0) : j > 13 ? 2 : 0; for (let i = -w; i <= w; i++) c.set(x + i, 44 + j, P.gild[i < 0 ? 3 : i > 0 ? 1 : 2]); }
  for (let x = 450; x < 511; x += 6) { const y = 115 + 0.9 * Math.sin(x / 8), k = Math.abs(x - 481) < 7; if (!k) { c.line(x, y, x + (x % 4 ? 0 : 1), y - 5, P.slab[3]); c.line(x, y - 4, Math.min(511, x + 6), y - 4 + (x % 12 ? 1 : 0), P.slab[4]); } }

  // Pavilion and balcony house.
  hall(c, P, 437, 111, 9, 10, [-1, 1], -0.4); c.rect(434, 113, 3, 7, P.gild[2]); c.rect(438, 113, 3, 7, P.gild[1]); pagodaRoof(c, P, 437, 111, 14, 13, 5, 0.3, 0.8, 4);
  // The house rests on a buttress and three crooked logs instead of a drafted truss.
  basalt(c, P, (x, y) => Math.min(y - knots([[367, 220], [376, 207], [384, 194], [392, 186], [401, 180], [414, 178]])(x) - jag(x / 3, 671) * 1.4, 416 - x), 367, 416, 178, 220, 672, 0.1);
  turfCap(c, P, knots([[367, 220], [376, 207], [384, 194], [392, 186], [401, 180], [414, 178]]), 370, 402, 4, 673);
  for (const [a, b, d] of [[381, 388, 200], [389, 392, 194], [398, 396, 191]]) ribbon(c, (u) => [lerp(a, b, u) + 1.4 * Math.sin(u * 4), lerp(178, d, u)], () => 0.8, 40, (u, v) => P.wood[v < 0 ? 2 : 1]);
  for (let x = 377; x <= 415; x++) { const y = 177 + 1.5 * Math.sin((x - 377) / 38 * Math.PI) - 0.5; c.rect(x, y, 1, 3, P.wood[x % 6 === 0 ? 0 : 1]); c.set(x, y, P.wood[3]); }
  hall(c, P, 396, 168, 14, 10, [-1, -0.3, 0.4, 1], 0.5);
  for (let i = -12; i <= 12; i++) for (let j = 2; j < 7; j++) if ((i + 13) % 9 > 1) c.set(396 + i, 168 + j, dark ? P.lattice[(i + j) & 1 ? 0 : 2] : [0xf0e5cb, 0xd4c3a0][(i + j) & 1]);
  for (let x = 380; x <= 412; x++) { c.set(x, 174 + 1.2 * Math.sin((x - 377) / 38 * Math.PI), P.pole[2]); if (x % 4 === 0) c.rect(x, 175, 1, 3, P.pole[1]); }
  pagodaRoof(c, P, 396, 168, 20, 20, 7, 0.34, -0.7, 5);
  // Wayside shrine, half sunk in moss.
  c.rect(389, 208, 8, 8, P.slab[2]); c.rect(389, 208, 2, 8, P.slab[3]); c.rect(392, 210, 3, 4, dark ? 0xffd87a : P.lattice[0]); pagodaRoof(c, P, 393, 208, 9, 8, 4, 0.2, 0.7, 3);
  for (let x = 384; x < 403; x++) { const y = 216 - 3.4 * noise(x / 2.4, 1, 681); for (let j = 0; j < 3; j++) c.set(x, y + j, P.moss2[clamp(2 - j - (hash(x, 1, 682) > 0.6 ? 1 : 0), 0, 3)]); }
}));

// One leaping koi. tau runs from below the clouds, over the arc and back under them.
function koi(c, P, at, t, kind, dark) {
  const [tx, ty] = at(1), [px, py] = at(0.9), d = Math.hypot(tx - px, ty - py) || 1, ax = (tx - px) / d, ay = (ty - py) / d;
  for (const s of [-1, 1]) ribbon(c, (u) => [tx + ax * u * 12 - ay * s * u * (7 + 2 * sine(t, 22, u * 0.4)), ty + ay * u * 12 + ax * s * u * 7 + 2 * u * sine(t, 22, 0.3)], (u) => 2.4 * Math.sin(Math.PI * (0.2 + u * 0.75)), 30, (u, v) => (kind === 2 ? P.koi[u > 0.6 ? 4 : 3] : Math.abs(v) < 0.4 && u > 0.2 ? P.pale[2] : P.koi[u > 0.6 ? 3 : 2]));
  const [mx, my] = at(0.42);
  ribbon(c, (u) => [mx - u * 7, my - 4 - u * (kind === 2 ? 8 : 5)], (u) => 3.4 * (1 - u * 0.7), 18, (u, v) => P.koi[(kind === 1 ? 2 : 3) + (u > 0.6 ? 1 : 0) - (v > 0.4 ? 1 : 0)]);
  ribbon(c, at, (u) => 5.4 * Math.pow(Math.sin(Math.PI * clamp(0.09 + Math.pow(u, 0.8) * 0.83)), 0.7), 120, (u, v) => {
    const scale = (Math.floor(u * 26) + Math.floor(v * 3 + 9)) % 2 ? 0.07 : 0, light = 0.62 + v * 0.3 + scale;
    if (kind === 2) return Math.abs(v) > 0.93 ? P.koi[v < 0 ? 1 : 2] : pick(P.koi, clamp(0.56 + v * 0.26 + scale * 3.4 - (u < 0.2 ? -0.16 : 0), 0, 0.999));
    const patch = noise(u * 5.5 + kind * 7, v * 1.4 + 3, 521) > 0.46;
    return kind === 1 && noise(u * 9, v * 2, 522) > 0.72 ? P.ink : patch && v > -0.75 ? pick(P.koi, clamp(light, 0, 0.8)) : pick(P.pale, clamp(light, 0, 0.999));
  });
  const [ex, ey] = at(0.12); c.rect(ex, ey - 1, 2, 2, P.ink); c.set(ex, ey - 1, 0xffffff);
  const [fx, fy] = at(0.3); ribbon(c, (u) => [fx - u * 6, fy + 3 + u * (5 + 2 * sine(t, 24))], (u) => 2 * (1 - u * 0.5), 12, (u) => P.koi[u > 0.6 ? 4 : 3]);
}

function sampan(c, P, x, y, t, dark) {
  const oar = sine(t, 9), hull = (i) => -5 - Math.pow(Math.abs(i) / 29, 2.4) * 9;
  // Ferryman, canopy and cargo, then the hull in front of their feet.
  const mx = x + 18, my = y - 6, lean = Math.round(1.4 * oar);
  c.line(mx - 5 + lean, my - 13, mx + 9 + oar * 4, y + 7, P.wood[1]); c.line(mx - 6 + lean, my - 14, mx - 9 + lean - oar * 2, my - 23, P.wood[1]);
  c.rect(mx - 2, my - 5, 2, 6, P.ink); c.rect(mx + 1, my - 5, 2, 6, P.ink);
  for (let j = 0; j < 9; j++) c.rect(mx - 2 - (j > 5 ? 1 : 0) + Math.round(lean * (1 - j / 9)), my - 13 + j, 5 + (j > 5 ? 2 : 0), 1, j === 5 ? P.gold : P.blue[j < 2 ? 2 : 1]);
  c.line(mx + lean, my - 11, mx - 5 + lean, my - 13, P.blue[2]); c.rect(mx - 1 + lean, my - 16, 3, 3, P.skin);
  for (let j = 0; j < 4; j++) c.rect(mx + lean - 1 - j * 1.6, my - 20 + j, 3 + j * 3.2, 1, P.straw[j === 0 ? 2 : j < 3 ? 1 : 0]);
  for (let i = -13; i <= 10; i++) {
    const h = 14 * Math.sqrt(1 - ((i + 1.5) / 12.6) ** 2);
    for (let j = 0; j < h; j++) c.set(x + i, y - 5 - j, Math.abs(i + 1.5) > 9.5 || j > h - 2 ? P.mat[j > h - 2 ? 3 : 1] : i > -6 && i < 4 && j < 8 ? (dark ? 0xb8602c : P.wood[0]) : pick(P.mat, clamp(0.3 + j / h * 0.5 + ((i + j) & 1 ? 0.14 : -0.06), 0, 0.999)));
  }
  c.rect(x - 3, y - 9, 5, 3, P.red[2]); c.rect(x - 2, y - 12, 3, 3, P.skin); c.rect(x - 2, y - 13, 3, 1, P.ink); // the passenger watches the sky
  for (let i = -29; i <= 29; i++) for (let j = Math.round(hull(i)); j <= 3 - Math.pow(Math.abs(i) / 29, 3) * 6; j++)
    c.set(x + i, y + j, j === Math.round(hull(i)) ? P.wood[4] : pick(P.wood, clamp(0.66 - (j - hull(i)) * 0.055 - ((j + 20) % 3 === 0 ? 0.2 : 0) - i * 0.003, 0, 0.8)));
  // A cat rides at the bow, below the lantern.
  const tail = Math.round(1.5 * sine(t, 7));
  c.rect(x - 20, y - 12, 5, 5, P.pale[2]); c.rect(x - 22, y - 16, 5, 4, P.pale[3]); c.set(x - 22, y - 17, P.pale[2]); c.set(x - 18, y - 17, P.pale[2]); c.set(x - 21, y - 15, P.ink); c.set(x - 19, y - 15, P.ink);
  c.rect(x - 15, y - 9, 2, 2, P.koi[2]); c.set(x - 13, y - 10 - tail, P.pale[2]); c.set(x - 14, y - 9, P.pale[2]); c.set(x - 13, y - 9 - (tail > 0 ? 1 : 0), P.pale[2]);
  const sw = 1.6 * sine(t, 8, 0.2), lx = x - 31 + sw, ly = y - 19;
  c.line(x - 27, y - 13, x - 30, y - 24, P.wood[2]); c.line(x - 30, y - 24, x - 31, y - 23, P.wood[2]); c.line(x - 31, y - 23, lx, ly - 2, P.wood[1]);
  if (dark) halo(c, lx, ly + 1, 15, P.gold, 0.32, 0.95);
  c.rect(lx - 1, ly - 2, 3, 1, P.wood[0]); c.rect(lx - 2, ly - 1, 5, 5, dark ? P.gold : P.red[2]); c.rect(lx - 1, ly - 1, 1, 5, dark ? 0xfff4c8 : P.red[3]); c.rect(lx - 1, ly + 4, 3, 1, P.wood[0]);
  // Cloud laps over the waterline and trails off behind.
  for (let i = -30; i <= 44; i++) {
    const h = 2 + 1.6 * Math.sin((i - x) / 4.2) + (i > 26 ? 1 : 0), a = i > 26 ? smooth(44, 28, i) : 1;
    for (let j = 0; j < 4 + h; j++) c.set(x + i, y + 4 - h + j, P.cloud[j < 1 ? 4 : j < 3 ? 3 : 2], a * (dark ? 0.72 : 0.95) * smooth(7, 2, j));
  }
}

function crane(c, P, x, y, beat, dark) {
  const w = P.pale[2], sh = P.pale[1], k = P.ink, lift = Math.sin(beat), fold = 0.72 + 0.28 * Math.cos(beat);
  for (let i = 0; i < 11; i++) { // far wing
    const u = i / 10, dx = -u * 4 * fold - 1, dy = -(lift * 11 - 2) * Math.pow(u, 1.15);
    for (let q = 0; q < 5 * (1 - u * 0.6); q++) c.set(x + dx - q, y - 1 + dy, u > 0.72 || q > 3 ? k : sh);
  }
  c.line(x - 5, y + 1, x - 12, y + 2, k); c.line(x - 4, y - 1, x + 5, y - 1, w); c.line(x - 5, y, x + 5, y, w); c.line(x - 3, y + 1, x + 3, y + 1, sh);
  c.line(x + 5, y - 1, x + 11, y - 3, k); c.set(x + 5, y - 1, w); c.rect(x + 11, y - 4, 2, 2, w); c.set(x + 11, y - 5, P.red[2]); c.set(x + 12, y - 5, P.red[2]); c.line(x + 13, y - 3, x + 15, y - 3, P.straw[1]);
  for (let i = 0; i < 14; i++) { // near wing
    const u = i / 13, dx = 2 - u * 5 * fold, dy = -lift * 13 * Math.pow(u, 1.1);
    for (let q = 0; q < 6.4 * (1 - u * 0.62); q++) c.set(x + dx - q, y + dy, u > 0.7 || q > 4.4 ? k : q > 3 ? sh : w);
  }
}
const MAGPIE = [
  ["...........kk...", "..........kkkk..", "..........kkeko.", ".........wwkkk..", ".......bbwwww...", ".....bbBBwwww...", "...bbbBBBbwww...", ".bbbBBbbb.ww....", "bbbb......o.o...", "bb.............."],
  ["................", "...........kk...", "..........kkkk..", "bb.......wkkeko.", "bbbb...bbwwkk...", ".bbbbbbBBwwww...", "...bbbBBBbwww...", ".....bbbb.ww....", "..........o.o...", "................"],
];

function dragonPass(c, mode, t) {
  const P = PASS[mode], dark = mode === "dark", W = 512;
  // What passes in front is read off the untouched frame first.
  const dragon = new Set(P.dragon), leaf = new Set(P.leaf), foam = new Set(P.sea), scenery = new Set(P.scenery), clear = new Set(P.sky);
  const was = new Int32Array(W * 288), at = (x, y) => (x < 0 || y < 0 || x >= W || y >= 288 ? -1 : was[y * W + x]);
  for (let y = 0; y < 240; y++) for (let x = 0; x < W; x++) was[y * W + x] = c.get(x, y);
  const around = (x, y, set) => { let n = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if ((i || j) && set.has(at(x + i, y + j))) n++; return n; };
  const front = (x, y) => leaf.has(at(x, y)) || (dragon.has(at(x, y)) ? around(x, y, dragon) > 1 : around(x, y, dragon) > 5) || (y > 196 && foam.has(at(x, y)));
  // Clear sky goes back where the old pagoda stood; the sky's dither repeats every four pixels.
  for (let y = 42; y < 116; y++) for (let x = 448; x < W; x++) if (!front(x, y)) { const from = [64, 128, 32, 96].find((d) => clear.has(at(x - d, y))); if (from) c.set(x, y, at(x - from, y)); }
  const cold = (q) => (q & 255) > (q >> 16) + 14 || (dark && q >> 16 > 96 && q >> 16 < 152 && ((q >> 8) & 255) > (q >> 16) * 0.8); // sky, star or gilt cloud rim, never maple
  const back = passFar(mode).px, fore = passNear(mode).px;
  for (let i = 0; i < back.length; i += 3) { const [x, y] = [back[i], back[i + 1]]; if (scenery.has(at(x, y)) || around(x, y, scenery) > 5 || ((y < 44 || (x > 447 && y > 41)) && !front(x, y) && cold(at(x, y)))) c.set(x, y, back[i + 2]); }
  for (let i = 0; i < fore.length; i += 3) if (!front(fore[i], fore[i + 1])) c.set(fore[i], fore[i + 1], fore[i + 2]);
  // Lanterns swing under the eaves, on the line down to the balcony house, and prayer flags lift in the wind.
  const near = guard(c, (x, y, q, a) => { if (!front(Math.round(x), Math.round(y))) c.set(x, y, q, a); });
  const lamp = (x, y, big, k) => {
    const dx = 1.3 * sine(t, 5, k);
    if (dark) bloom(near, Math.round(x + dx * 0.6), y + 3, big ? 9 : 6, 0xffa848, 0.24 + 0.05 * sine(t, 3, k));
    near.set(x, y, P.gild[1]);
    for (let j = 0; j < (big ? 5 : 3); j++) for (let i = -1; i <= (big ? 1 : 0); i++) near.set(x + i + dx * (j + 1) / 5, y + 1 + j, dark ? (i ? 0xffb648 : 0xfff0b0) : P.pole[i < 0 ? 3 : i ? 1 : 2]);
    near.set(x + dx * 1.2, y + (big ? 6 : 4), P.gild[2]);
  };
  for (const [x, y, k] of [[453, 104, 0], [507, 105, 0.3], [458, 91, 0.6], [505, 89, 0.2], [461, 78, 0.8], [499, 78, 0.5], [380, 168, 0.1], [412, 167, 0.7]]) lamp(x, y, y > 100 || x < 460, k);
  if (dark) for (const [x, y, w] of [[481, 109, 26], [480, 95, 20], [396, 172, 22], [437, 115, 12], [393, 211, 9]]) bloom(near, x, y, w, 0xff9a40, 0.1 + 0.03 * sine(t, 3, x * 0.01));
  const line = (a, b, sag, n, draw) => { for (let i = 0; i <= n; i++) { const u = i / n; draw(lerp(a[0], b[0], u), lerp(a[1], b[1], u) + sag * 4 * u * (1 - u), i, u); } };
  line([450, 101], [413, 164], 13 + 0.8 * sine(t, 4), 74, (x, y, i) => { near.set(x, y, dark ? P.gild[1] : P.wood[1]); if (i % 12 === 7) lamp(Math.round(x), Math.round(y) + 1, false, i * 0.07); });
  line([481, 47], [511, 88], 9 + 0.8 * sine(t, 4, 0.3), 60, (x, y, i) => {
    near.set(x, y, P.gild[1]);
    if (i % 11 === 5) for (let j = 0; j < 5; j++) for (let k = 0; k < 4 - (j >> 1); k++) near.set(x - 1 - k - 0.8 * j * (0.6 + 0.4 * sine(t, 9, i * 0.05 + j * 0.1)), y + 1 + j, [P.pole[2], P.gild[2], P.blue[2], P.pale[2]][(i / 11 | 0) % 4]);
  });

  // The dragon, the pagoda and the maples are warm; sky, peaks and cloud are cool. Paint only on cool pixels.
  const far = behind(c, dark ? (r, g, b) => b > r + 14 && g < b * 0.72 : (r, g) => r <= g + 2 && g > 84);
  const sea = behind(c, dark ? (r, g, b) => b > r + 8 || (r > 150 && g > r * 0.7) || (r > 200 && b > 200) : (r, g) => r <= g + 6);

  // Slow bands of mist thread the peaks.
  for (let k = 0; k < 5; k++) {
    const [shift, size] = wisp(t, k * 0.4 + 0.1, 40), x = 145 + phase(k * 0.382) * 230 + shift, y = 142 + k * 14, len = (58 + 40 * hash(k, 2, 531)) * size;
    for (let i = -len; i <= len; i++) for (let j = -3; j <= 3; j++) {
      const m = (1 - (i / len) ** 2) * (0.4 + noise((i + 120) / 16, k + j * 0.4, 532));
      if (Math.abs(j) < 3.2 * m && x + i > 118 && x + i < 400) far.set(x + i, y + j, P.cloud[dark ? 2 : 4], 0.3);
    }
  }

  // By day two kites play above the balcony; by night the balcony lets paper lanterns go.
  if (!dark) for (const [ax, ay, kind, s] of [[330, 64, 0, 0.1], [262, 60, 1, 0.55]]) {
    const x = ax + 11 * sine(t, 2, s) + 3 * sine(t, 5, s), y = ay + 8 * sine(t, 3, s) + 2 * sine(t, 7, s);
    for (let i = 0; i <= 90; i++) { const u = i / 90; if (i % 2) far.set(lerp(384, x, u), lerp(172, y, u) + 20 * Math.sin(u * Math.PI) * (1 - u * 0.4), 0x5c7f86, 0.7); }
    if (kind) { // carp streamer
      const body = (u) => [x - u * 34, y + 3.4 * Math.sin(u * 7 - TAU * 9 * t) * u - 2 * u];
      ribbon(far, body, (u) => (u > 0.86 ? 2 + (u - 0.86) * 26 : 4.6 - u * 2.4), 90, (u, v) => (u < 0.04 ? P.gold : u < 0.16 ? P.pale[2] : (Math.floor(u * 15) + Math.floor(v * 2 + 6)) % 2 ? P.blue[2] : v > 0.4 ? P.blue[3] : P.blue[1]));
      const [ex, ey] = body(0.1); far.disk(ex, ey - 1, 1.5, 0xffffff); far.set(ex, ey - 1, P.ink);
    } else {
      for (let j = -11; j <= 13; j++) { const w = j < 0 ? (11 + j) * 0.8 : (13 - j) * 0.68; for (let i = -Math.floor(w); i <= w; i++) far.set(x + i, y + j, i === 0 || j === 0 ? P.wood[2] : (i < 0) === (j < 0) ? P.red[j < 0 ? 2 : 1] : P.straw[2]); }
      for (const q of [-1, 1]) ribbon(far, (u) => [x + q * 2 - u * 20 + 3 * Math.sin(u * 8 - TAU * 8 * t + q) * u, y + 13 + u * 15 + q * 2 * u], (u) => 1 - u * 0.6, 34, (u) => P.red[Math.floor(u * 9) % 2 ? 3 : 2]);
    }
  } else for (let i = 0; i < 17; i++) {
    const life = phase(t + hash(i, 1, 541)), x = 384 - life * (70 + 210 * hash(i, 2, 541)) + 7 * Math.sin(life * 11 + i), y = 170 - life * 186, big = i % 3 === 0 ? 1 : 0, a = smooth(0, 0.05, life);
    halo(far, x + 1, y + 2, 9 + big * 4, 0xffa848, 0.34 * a, 0.85);
    far.rect(x - 1 - big, y - big, 4 + big * 2, 4 + big * 2, 0xffb648, a); far.rect(x - big, y + 1, 2 + big * 2, 3 + big, 0xffe9a0, a); far.rect(x - 1, y + 4 + big, 4, 1, 0xc0502c, a); far.rect(x - big, y - 1 - big, 2 + big * 2, 1, 0xe8803c, a);
  }

  // Cranes cross below the far dragon and slip behind the balcony house.
  const open = guard(c, (x, y, q, a) => { if (x < 374 || x > 418 || y < 150) sea.set(x, y, q, a); });
  for (let i = 0; i < 7; i++) {
    const rank = (i + 1) >> 1, side = i & 1 ? 1 : -1, trip = phase(t - 0.235) / 0.72, x = lerp(-20, 612, trip) - rank * 25, y = 178 + side * rank * 7 - 14 * Math.sin(trip * Math.PI) + 2.4 * sine(t, 6, rank * 0.13);
    if (trip < 1 && x > -18 && x < W + 18) crane(open, P, x, y, TAU * phase(t * 36 - rank * 0.12), dark);
  }

  // Waterfalls: the old thread becomes a real fall, and a second one leaves the right cliff in two steps.
  const fall = (x, y0, y1, w, s) => {
    for (let y = y0; y < y1; y++) { const u = (y - y0) / (y1 - y0), half = w * (0.7 + 0.5 * u) + 0.4 * Math.sin(y / 3); for (let i = -Math.round(half); i <= half; i++) c.set(x + i, y, P.water[clamp(Math.floor(phase(y / 13 - 140 * t + hash(i, s, 551)) * 2.6 + (i < 0 ? 0.8 : 0.1)), 0, 3)], Math.abs(i) >= half - 0.6 ? 0.7 : 1); }
    for (let i = 0; i < 9; i++) { const life = phase(t, 6, i / 9); vapour(c, x + (hash(i, s, 553) - 0.5) * 6 * w * (0.4 + life), y1 + 1 - life * 12, 1.6 + 3 * life, P, smooth(0, 0.12, life) * smooth(1, 0.35, life) * 0.9); }
  };
  fall(110, 173, 226, 3, 1); fall(462, 152, 186, 2.4, 2); fall(458, 190, 224, 3.4, 3);
  for (let i = -6; i <= 6; i++) { c.set(459 + i, 188 + (i * i >> 4), P.stone[4]); c.set(459 + i, 189 + (i * i >> 4), P.moss[2]); }
  for (let i = 0; i < 4; i++) { // small koi climb the old fall, one leap at a time
    const life = phase(t, 2, i / 4), hop = life * 5, u = (Math.floor(hop) + smooth(0.1, 0.6, hop % 1)) / 5, y = 224 - u * 50, x = 110 + 5 * Math.sin(Math.PI * smooth(0.1, 0.6, hop % 1)) * (i & 1 ? 1 : -1), tail = phase(t, 60, i * 0.3) < 0.5 ? 1 : 0;
    c.rect(x, y, 2, 4, P.koi[2]); c.set(x, y, P.koi[4]); c.set(x + tail, y + 4, P.koi[3]); c.set(x + 1 - tail, y + 5, P.koi[3]);
  }

  // The cloud ferry comes in from the right and the mist swallows it off the left cliff.
  const ferry = phase(t + 0.453), bx = Math.round(550 - 360 * ferry), by = Math.round(246 + 1.6 * Math.sin(bx / 23) + 0.8 * sine(t, 6));
  const mist = smooth(0.84, 1, ferry), bare = [];
  if (mist) for (let y = by - 36; y < by + 14; y++) for (let x = bx - 50; x < bx + 50; x++) bare.push(x, y, c.get(x, y));
  sampan(sea, P, bx, by, t, dark);
  for (let i = 0; i < bare.length; i += 3) c.set(bare[i], bare[i + 1], bare[i + 2], mist);

  // Koi of the Dragon Gate: each leap in the run is higher, and the golden one goes just before the dragon returns.
  for (const [t0, x0, span, high, kind] of [[0.655, 138, 66, 46, 0], [0.695, 186, 76, 64, 1], [0.745, 276, 98, 92, 2], [0.09, 238, -78, 44, 1], [0.43, 296, 84, 50, 0]]) {
    const long = 0.094 + high * 0.0005, tau = phase(t - t0) / long * 1.7 - 0.35, line = (x) => 241 + 2 * Math.sin(x / 7);
    const at = (u) => { const s = tau - u * (0.42 - high * 0.0018); return [x0 + span * s, 244 - 4 * high * s * (1 - s)]; };
    for (const [when, x] of [[0, x0], [1, x0 + span]]) { // rings open in the cloud
      const age = phase(t - t0 - (when + 0.33) / 1.7 * long) / 0.09;
      if (age < 1) for (let k = 0; k < 90; k++) { const a = k / 90 * TAU; for (const q of [1, 0.55]) sea.set(x + Math.cos(a) * 24 * age * q, 246 + Math.sin(a) * 5 * age * q, P.cloud[dark ? 3 : 0], (1 - age) * 0.8); }
      if (age < 1) for (let i = 0; i < 12; i++) { const a = Math.PI * (0.12 + 0.76 * hash(i, kind, 561)); vapour(sea, x + Math.cos(a) * 20 * Math.sqrt(age), 243 - Math.sin(a) * 20 * hash(i, 2, 561) * Math.sin(Math.PI * Math.min(1, age + 0.1)), 1.5 + 2.4 * hash(i, 3, 561), P, smooth(1, 0.3, age)); }
    }
    if (tau > 1.5) continue;
    if (kind === 2) for (let i = 0; i < 44; i++) { // gold dust hangs along the highest arc
      const s = i / 44, age = (tau - s) * 1.6;
      if (age > 0 && age < 1) far.set(x0 + span * s + (hash(i, 1, 563) - 0.5) * 10, 246 - 4 * high * s * (1 - s) + age * 13 + (hash(i, 2, 563) - 0.5) * 9, i & 1 ? P.spark : P.gold, 1 - age);
    }
    koi(guard(c, (x, y, q, a) => { if (y < line(x)) c.set(x, y, q, a); }), P, at, t, kind, dark);
  }

  // A pine islet anchors the near clouds.
  if (dark) halo(c, 452, 257, 22, P.gold, 0.3, 0.9);
  stamp(c, passIslet(mode), 392, 211);
  for (let i = -8; i <= 84; i++) { // near cloud laps its foot in soft, uneven billows
    const x = 390 + i, end = Math.min(1, (i + 8) / 16, (84 - i) / 18), h = end * (7 + 3.4 * Math.abs(Math.sin(i / 8.5 + 0.7 + 0.5 * sine(t))) + 2 * Math.sin(i / 3.6 - TAU * t));
    for (let y = Math.round(288 - h); y < 288; y++) sea.set(x, y, P.cloud[(y < 289 - h ? 4 : y < 291 - h ? 3 : 2) - (dark ? 2 : 0)]);
  }

  // Magpies keep the pine company: they hop, bow and flick their tails.
  const ink = { k: P.ink, w: P.pale[2], b: P.blue[1], B: P.blue[3], e: 0xffffff, o: P.wood[2] };
  for (const [x, y, s, flip] of [[424, 203, 0, false], [398, 226, 0.45, true]]) {
    const beat = phase(t, 6, s), hop = beat < 0.12 ? Math.round(4 * Math.sin(beat / 0.12 * Math.PI)) : 0;
    c.sprite(x, y - hop, MAGPIE[beat > 0.55 && beat < 0.72 ? 1 : 0], ink, flip);
  }
}

const SCENES = { "glass-reef": glassReef, "jelly-nook": jellyNook, "pearl-abyss": pearlAbyss, cloudwake, "dragon-pass": dragonPass };
export function enhance(slug, c, mode, t) {
  SCENES[slug]?.(c, mode, phase(t));
}
