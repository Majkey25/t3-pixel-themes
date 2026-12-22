#!/usr/bin/env node
// Lighthouse headland | Pixel Horizons background generator.
// Deterministic pixel-art renderer. Native Node only (zlib is used by the preview CLI).
//
// Every animated value is a function of the loop phase p in [0, 1): whole-cycle sines, events with
// a wrapped age, or conveyors whose last slot equals the next object's first slot. The phase is
// wrapped first, so renderRGB(a, 1) is byte-identical to renderRGB(a, 0).
//
// One pinhole camera is shared by the sea, the breakers and the lamp beam, so they agree in
// perspective: a point (X right, Y up from sea level, Z away) lands at
//   x = CX + F * X / Z,  y = HZ + F * (EYE - Y) / Z
//
// CLI:
//   node lighthouse.mjs previews [phase]   writes day.png and night.png (2x) beside this file
//   node lighthouse.mjs raw day|night      rgb24 frames on stdout, 30 fps
//   node lighthouse.mjs check [day|night]  loop, seam and motion report

import { deflateSync, crc32 } from "node:zlib";
import { writeFileSync } from "node:fs";

export const W = 512;
export const H = 288;
export const SECONDS = 36;
const BEATS = 24; // spray and runnels are timed in beats of one and a half seconds

const N = W * H;
const TAU = Math.PI * 2;
const F = 400;
const EYE = 60;
const CX = 256;
const HZ = 166; // horizon row
const LX = 112; // lighthouse axis
const LAMP_Y = 53;
const Z0 = 400; // lighthouse distance: one unit is one pixel there

// ---------------------------------------------------------------- math

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const frac = (v) => v - Math.floor(v);
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const wave = (p, cycles, phase = 0) => Math.sin(TAU * (cycles * p + phase));

function hash(x, y, s) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise(x, y, s) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  return lerp(lerp(hash(ix, iy, s), hash(ix + 1, iy, s), fx), lerp(hash(ix, iy + 1, s), hash(ix + 1, iy + 1, s), fx), fy);
}

// Piecewise-linear 1D noise in [-1, 1]: angular edges for rock.
function jag(v, s) {
  const i = Math.floor(v);
  return lerp(hash(i, 7, s), hash(i + 1, 7, s), v - i) * 2 - 1;
}

// Nearest and second-nearest cell: flat facets with cracks between them.
function facet(x, y, s) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let d1 = 9;
  let d2 = 9;
  let id = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const dx = ix + i + hash(ix + i, iy + j, s) - x;
      const dy = iy + j + hash(ix + i, iy + j, s + 1) - y;
      const d = dx * dx + dy * dy;
      if (d < d1) {
        d2 = d1;
        d1 = d;
        id = hash(ix + i, iy + j, s + 2);
      } else if (d < d2) d2 = d;
    }
  }
  return [id, Math.sqrt(d2) - Math.sqrt(d1)];
}

// Polyline y(x) through sorted knots.
function line(knots) {
  return (x) => {
    if (x <= knots[0][0]) return knots[0][1];
    for (let i = 1; i < knots.length; i++) {
      if (x <= knots[i][0]) {
        const [x0, y0] = knots[i - 1];
        const [x1, y1] = knots[i];
        return lerp(y0, y1, (x - x0) / (x1 - x0));
      }
    }
    return knots.at(-1)[1];
  };
}

// ---------------------------------------------------------------- color

const hex = (s) => parseInt(s.slice(1), 16);
const ramp = (s) => s.split(" ").map((c) => hex(`#${c}`));

function mix(a, b, t) {
  const r = (a >> 16) + ((b >> 16) - (a >> 16)) * t;
  const g = ((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t;
  const l = (a & 255) + ((b & 255) - (a & 255)) * t;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(l);
}

const pick = (r, v) => r[clamp(Math.floor(v * r.length), 0, r.length - 1)];

// Ramps run dark to light. Day shadows lean violet and lights lean cream; night shadows lean
// indigo and lights lean sea green.
const PAL = {
  day: {
    sky: ramp("5fa9c6 6cb3cb 7bbdd0 8cc7d4 9fd0d6 b3d9d7 c7e0d5 d9e5d0 e9e7c8 f5e4bc fbdcab fdd09a fdc58e"),
    orb: ramp("ffe9ad fff4cf fffdf0"),
    halo: hex("#fff0c2"),
    cloud: ramp("a59bb8 bfa9bc dbbdb9 f2d3b9 fce6c8 fff5df"),
    cloudFar: ramp("c9bfc2 dccabf efd6bb fae2bd"),
    cirrus: ramp("cfe2da eaeedb"),
    far: ramp("a7b9c4 b9c4c6 d2cfc2"),
    mid: ramp("7894a8 8fa7b2 b3bdb9"),
    sea: ramp("123f5c 174f6c 1c607b 247389 338797 4b9ca5 69b0b2 8ec3bd b5d3c4 d9dfc6 f3e3bf"),
    shoal: ramp("1a5f77 237985 339392 52ad9f 82c7af b6ddc1"),
    glint: ramp("fbcf94 ffe4b0 fffae4"),
    foam: ramp("7fbcc0 b5dbd5 e2f1e6 fffcf2"),
    curl: ramp("0f4460 13586d 1a727c 2b9089 52b49a 92d6b0 d6f2cf"),
    rock: ramp("2a2841 3b3651 524862 6f5f73 947c81 bd9d8e e0c2a0 f7e1b8"),
    wet: ramp("1f2a40 2b394c 3a4c59 536868 7a8a7c"),
    grass: ramp("23483f 2f5f48 437a4c 639553 8fb05a bfc968 e6df88"),
    white: ramp("6c6890 8d87a8 b2a8bb d6c9c6 f0e3cf fff8e6"),
    red: ramp("55213d 792c41 a03a42 c54c41 e06c4c f49a6b"),
    iron: ramp("20233b 363a55 575c72 8f8f97 cfc6b6"),
    dome: ramp("1c2c48 28465f 397079 62a094 a5cfae e2ecc4"),
    slate: ramp("34344f 474966 61647f 82839a aaa5ae d5c9bf"),
    wood: ramp("3a2838 58393e 7d5146 a87355 d3a06f"),
    door: ramp("1c4a5b 2a6f78 48958f"),
    sand: ramp("a98a72 cdae86 ebd3a2"),
    smoke: ramp("a79bb2 cabfc7 f0e6dc"),
    glass: ramp("4c6f86 7fa7b0 bcd9d0 f4f4dc"),
    lens: ramp("8f6b52 c99a5c f0cf86 fff3c6"),
    window: ramp("3a4f6b 5f8496 a9cdc9"),
    sail: ramp("b79a9f dcc0ae f4ddbc fff4dc"),
    pink: ramp("a83f68 dc6a86 f7a3a6"),
    yellow: ramp("c58a2c f0be3f ffe382"),
    violet: ramp("5b4a94 8570c2 b9a3e0"),
    daisy: ramp("d4cfd0 fffaf0 f3b83c"),
    gull: { w: hex("#fffaf0"), s: hex("#b9b4c2"), k: hex("#3a3a55"), o: hex("#ef9a3d") },
  },
  night: {
    sky: ramp("070a22 090f2d 0c1539 0f1d47 122755 163364 1b4172 21507f 2a6189 387491 4b8898 659c9e 84b0a4"),
    orb: ramp("d8e2cf f1f3dc fffdf0"),
    halo: hex("#a9d8d2"),
    cloud: ramp("1f3f6c 27507c 33648b 47809c 6da3ac a9cfc0"),
    cloudFar: ramp("3a7390 45829a 5894a1 76aaa5"),
    cirrus: ramp("1a2c5d 244072"),
    far: ramp("1b3a66 234972 34627f"),
    mid: ramp("112449 18325a 27507a"),
    sea: ramp("050c22 071430 0a1e40 0e2b52 143a63 1c4d74 296483 3b7e91 58999f 82b7ae b4d5c1"),
    shoal: ramp("07203a 0b334e 114b64 1b687a 318c90 62b7aa"),
    glint: ramp("6fb1b0 b3dcc8 f6fbe0"),
    foam: ramp("26607c 4690a0 86c5c2 cdeedd"),
    curl: ramp("051530 08243f 0c3a55 135a6e 1f8586 4bb8a5 a8ebcd"),
    rock: ramp("070a1e 0c122d 131c3e 1c2b53 2a426c 446488 7294a5 b0cfc4"),
    wet: ramp("060c20 0a162f 102440 1a3a57 32607a"),
    grass: ramp("081a2a 0d2937 133b45 1d5254 306e65 548f7c 8fbf9c"),
    white: ramp("1c2450 2c3a6a 455787 6c83a7 9fb8c4 d8e8da"),
    red: ramp("1e1236 351a45 552552 7c3659 a65361 cf8478"),
    iron: ramp("060918 0d1330 1b264a 3b5273 7d9caa"),
    dome: ramp("081030 0e1f42 163a58 27626f 55948d a5d2b6"),
    slate: ramp("0b1131 121b41 1d2a55 304470 53708f 8aabb0"),
    wood: ramp("0d0e28 191a39 2c2c4c 4b4a63 7b7a80"),
    door: ramp("0a1f3a 113553 1f5569"),
    sand: ramp("26345a 3c5073 638090"),
    smoke: ramp("1d3162 2c4a78 45708f"),
    glass: ramp("5a3a35 a8683d f2ab4e ffe08a"),
    lens: ramp("e0893b ffc258 ffe99a fffdf0"),
    window: ramp("c9682f ffb14a ffe596"),
    sail: ramp("243560 3d5481 6683a0 a3c1be"),
    pink: ramp("3c2458 6d3f74 a8729a"),
    yellow: ramp("3a3f52 77774f c2bd78"),
    violet: ramp("1e2157 3a3c80 6e75b2"),
    daisy: ramp("4c6590 a9c8cc 8f8f66"),
    gull: { w: hex("#b7d2d2"), s: hex("#4f6d93"), k: hex("#0d1430"), o: hex("#8a6b56") },
  },
};

// ---------------------------------------------------------------- layers

class Layer {
  constructor() {
    this.c = new Uint32Array(N);
    this.m = new Uint8Array(N);
  }
  set(x, y, c) {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    this.c[y * W + x] = c;
    this.m[y * W + x] = 1;
  }
  tint(x, y, c, a) {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = y * W + x;
    if (this.m[i]) this.c[i] = mix(this.c[i], c, a);
  }
  rect(x, y, w, h, c) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
  }
  // Merge single-pixel orphans into a neighbour so clusters stay crisp.
  clean() {
    const src = this.c.slice();
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (!this.m[i]) continue;
        const c = src[i];
        const n = [i - 1, i + 1, i - W, i + W];
        if (n.some((k) => !this.m[k] || src[k] === c)) continue;
        if ([i - W - 1, i - W + 1, i + W - 1, i + W + 1].some((k) => src[k] === c)) continue;
        this.c[i] = src[hash(x, y, 5) < 0.5 ? i - 1 : i + 1];
      }
    }
    return this;
  }
  over(f) {
    const { c, m } = this;
    for (let i = 0; i < N; i++) if (m[i]) f[i] = c[i];
  }
}

// A drawn shape on a layer: each character names a color in `ink`, a dot is empty.
function stamp(L, rows, x, y, ink) {
  rows.forEach((row, j) => [...row].forEach((ch, i) => ink[ch] !== undefined && L.set(x + i, y + j, ink[ch])));
}

// One laid stone: lit top edge, shaded foot, knocked-off upper corners.
function stone(L, r, x, y, w, h, tone) {
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      if (j === 0 && w > 2 && (i === 0 || (i === w - 1 && w > 3))) continue;
      L.set(x + i, y + j, pick(r, clamp(tone + (j === 0 ? 0.16 : j === h - 1 ? -0.14 : 0) + (i === w - 1 ? 0.06 : i === 0 ? -0.08 : 0), 0, 0.999)));
    }
  }
}

// A blade the sea wind has bent for good, always to the left.
function bent(L, r, x, y, h) {
  for (let k = 0; k < h; k++) L.set(Math.round(x - 0.5 * h * (k / h) ** 2), y - k, r[k > h * 0.6 ? 5 : k > h * 0.3 ? 4 : 3]);
}

const put = (f, x, y, c) => {
  x = Math.floor(x);
  y = Math.floor(y);
  if (x >= 0 && y >= 0 && x < W && y < H) f[y * W + x] = c;
};
const blend = (f, x, y, c, a) => {
  x = Math.floor(x);
  y = Math.floor(y);
  if (x >= 0 && y >= 0 && x < W && y < H) f[y * W + x] = mix(f[y * W + x], c, a);
};

// Screen blend: light lifts dark pixels and leaves bright ones, such as the moon, intact.
const lift = (v, c, a) => Math.round(v + (255 - v) * (c / 255) * a);
const glow = (f, i, c, a) => {
  const v = f[i];
  f[i] = (lift(v >> 16, c >> 16, a) << 16) | (lift((v >> 8) & 255, (c >> 8) & 255, a) << 8) | lift(v & 255, c & 255, a);
};

function sprite(f, rows, x, y, ink, flip = false) {
  for (let j = 0; j < rows.length; j++) {
    const row = rows[j];
    for (let i = 0; i < row.length; i++) {
      const c = ink[row[flip ? row.length - 1 - i : i]];
      if (c !== undefined) put(f, x + i, y + j, c);
    }
  }
}

// ---------------------------------------------------------------- sky

const ORB = { day: { x: 394, y: 88, r: 14 }, night: { x: 396, y: 60, r: 13 } };

function paintSky(ap, P) {
  const f = new Uint32Array(N);
  const o = ORB[ap];
  const night = ap === "night";
  const n = P.sky.length;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const t = Math.min(1, y / HZ);
      const d = Math.hypot(x - o.x, (y - o.y) * 1.15);
      // Horizontal brush strokes break the bands; the orb pulls lighter bands around itself.
      const stroke = noise(x / 46, y / 3.2, 11) - 0.5 + (noise(x / 13, y / 1.6, 12) - 0.5) * 0.35;
      let v = Math.pow(t, night ? 1.15 : 0.95) * (n - 1.2) + stroke * 1.25;
      v += (night ? 3.4 : 4.2) * Math.exp(-d / 62);
      if (night) {
        // Milky Way: a soft diagonal river of denser sky, quiet enough to read text over.
        const u = (x - 300 + (y - 40) * 1.5) / 44;
        const band = Math.exp(-u * u) * (1 - t);
        v += band * (0.7 + 1.5 * (noise(x / 9, y / 6, 21) - 0.35));
      }
      f[y * W + x] = P.sky[clamp(Math.floor(v + 0.5), 0, n - 1)];
    }
  }
  return f;
}

function paintOrb(f, ap, P) {
  const o = ORB[ap];
  for (let y = -o.r * 3; y <= o.r * 3; y++) {
    for (let x = -o.r * 3; x <= o.r * 3; x++) {
      const d = Math.hypot(x, y) + (noise((x + 90) / 5, (y + 90) / 2.4, 31) - 0.5) * 3;
      const e = Math.hypot(x, y);
      if (e <= o.r) {
        let c = P.orb[e < o.r * 0.62 ? 2 : e < o.r * 0.9 ? 1 : 0];
        if (ap === "night") {
          // Maria on the moon.
          const mare = noise((x + 40) / 4.2, (y + 40) / 3.4, 37) - Math.max(0, e - o.r * 0.6) * 0.06;
          c = mare > 0.66 ? mix(P.orb[0], P.cloud[4], 0.22) : e > o.r - 1.6 && x < 0 ? P.orb[0] : P.orb[1];
          if (x > 4 && y < 2 && e < o.r - 2 && mare < 0.6) c = P.orb[2];
        }
        put(f, o.x + x, o.y + y, c);
      } else if (d < o.r * 1.55) blend(f, o.x + x, o.y + y, P.halo, ap === "day" ? 0.62 : 0.3);
      else if (d < o.r * 2.3) blend(f, o.x + x, o.y + y, P.halo, ap === "day" ? 0.32 : 0.14);
    }
  }
}

function makeStars() {
  const stars = [];
  for (let i = 0; stars.length < 190; i++) {
    const x = Math.floor(hash(i, 1, 41) * W);
    const y = Math.floor(Math.pow(hash(i, 2, 41), 1.35) * 142);
    const river = Math.exp(-(((x - 300 + (y - 40) * 1.5) / 44) ** 2));
    if (hash(i, 3, 41) > 0.5 + river * 0.5) continue;
    if (Math.hypot(x - ORB.night.x, y - ORB.night.y) < 32) continue;
    const mag = hash(i, 4, 41);
    stars.push({ x, y, mag, cyc: 2 + Math.floor(hash(i, 5, 41) * 5), ph: hash(i, 6, 41), live: hash(i, 7, 41) < 0.4 });
  }
  return stars;
}

function drawStars(f, S, p) {
  const { P } = S;
  for (const s of S.stars) {
    // Twinkle moves through three fixed steps, so a star changes a few times a cycle, not every frame.
    const tw = s.live ? Math.round(wave(p, s.cyc, s.ph)) : 0;
    const a = clamp(0.2 + s.mag * 0.55 + tw * 0.18, 0.1, 1);
    blend(f, s.x, s.y, P.orb[2], a);
    if (s.mag > 0.93) {
      const b = 0.3 + tw * 0.12;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) blend(f, s.x + dx, s.y + dy, P.halo, b);
    }
  }
}

// One slow meteor per loop, high on the right, fading in and out.
function drawMeteor(f, S, p) {
  const t = frac(p - 0.62) * SECONDS;
  if (t > 1.3) return;
  const k = t / 1.3;
  const hx = 318 - k * 74;
  const hy = 18 + k * 26;
  const len = 26 * Math.sin(Math.PI * k);
  for (let i = 0; i < len; i++) blend(f, hx + i, hy - i * 0.351, S.P.orb[2], 0.75 * Math.sin(Math.PI * k) * (1 - i / len));
}

// ---------------------------------------------------------------- clouds

// A cloud keeps its place in the sky. Each puff swells on the windward side, drifts through at about
// a pixel per second and thins out, so the bank billows without ever jumping back.
function makeCloud(seed, w, h, count) {
  const puffs = [];
  for (let j = 0; j < count; j++) {
    // Early puffs build the towers, later ones are small billows on the crown and flanks.
    const row = j / count;
    const small = row > 0.42;
    const u = hash(j, 1, seed) * 2 - 1;
    const env = Math.pow(1 - u * u, 0.6) * (0.5 + 0.5 * noise(u * 2.2 + 9, seed, 51));
    const r = h * (small ? 0.09 + 0.09 * hash(j, 3, seed) : 0.2 + 0.16 * hash(j, 3, seed)) * (0.6 + env * 0.55) + 1.6;
    const lift = small ? 0.55 + 0.45 * hash(j, 2, seed) : hash(j, 2, seed) * 0.85;
    puffs.push([u * w * 0.5, -lift * Math.max(0, h * env - r * (small ? 0.3 : 1)), r, (small ? 0.25 : 0) * h + (1 - lift) * h * 0.4]);
  }
  return puffs;
}

const DRIFT = 42; // pixels a puff travels per loop
function billow(slots, seed, count) {
  const clouds = slots.map(([x, y, w, h], i) => ({ x, y, h, puffs: makeCloud(seed + i, w, h, Math.round(count * 1.3)) }));
  return (p) => clouds.map(({ x, y, h, puffs }, i) => ({
    x, y, h,
    puffs: puffs.map(([dx, dy, q, z], j) => {
      const u = frac(p + hash(j, 4, seed + i));
      return [dx + DRIFT * (0.5 - u), dy, q * smooth(0, 0.24, u) * (1 - smooth(0.76, 1, u)), z];
    }).filter((q) => q[2] > 0.7),
  }));
}

const cloudBand = billow([
  [672, 132, 120, 34], [548, 138, 170, 74], [424, 146, 118, 34], [318, 150, 84, 15],
  [218, 147, 86, 17], [112, 142, 120, 40], [2, 134, 150, 62], [-150, 128, 150, 44],
], 300, 46);
const farBand = billow(
  Array.from({ length: 18 }, (_, i) => [572 - i * 36, 163, 62, 11 + 13 * hash(i, 0, 77) * (i > 7 && i < 12 ? 0.6 : 1)]), 500, 12);

// The hanging underside of a cloud, drawn once in offsets from its center.
const BELLY = line([[-92, -3], [-80, 1], [-69, 0], [-57, 4], [-46, 1], [-38, -2], [-27, 3], [-15, 4], [-6, 0], [5, -2], [14, 2], [27, 5], [37, 2], [45, -1], [58, 3], [70, 1], [82, 3], [92, -2]]);

const zbuf = new Float32Array(N);

function drawCloud(f, c, r, orb, alpha = 1) {
  let x0 = W;
  let x1 = 0;
  let y0 = H;
  for (const q of c.puffs) {
    x0 = Math.min(x0, c.x + q[0] - q[2]);
    x1 = Math.max(x1, c.x + q[0] + q[2]);
    y0 = Math.min(y0, c.y + q[1] - q[2]);
  }
  x0 = clamp(Math.floor(x0), 0, W);
  x1 = clamp(Math.ceil(x1), 0, W - 1);
  y0 = clamp(Math.floor(y0), 0, H);
  const y1 = Math.min(H - 1, c.y + 6);
  if (x1 <= x0) return;
  for (let y = y0; y <= y1; y++) zbuf.fill(-1, y * W + x0, y * W + x1 + 1);
  const shade = drawCloud.shade;
  let lx = clamp((orb.x - c.x) / 130, -0.75, 0.75);
  const ln = Math.hypot(lx, 0.72);
  lx /= ln;
  const ly = -0.72 / ln;
  for (const [px, py, pr, pz] of c.puffs) {
    const cx = c.x + px;
    const cy = c.y + py;
    for (let y = Math.max(y0, Math.floor(cy - pr)); y <= Math.min(y1, cy + pr); y++) {
      for (let x = Math.max(x0, Math.floor(cx - pr)); x <= Math.min(x1, cx + pr); x++) {
        const nx = (x + 0.5 - cx) / pr;
        const ny = (y + 0.5 - cy) / pr;
        const q = 1 - nx * nx - ny * ny;
        if (q <= 0) continue;
        const i = y * W + x;
        const z = pz + Math.sqrt(q) * pr;
        if (z <= zbuf[i]) continue;
        zbuf[i] = z;
        // Flat body tone by height; each puff adds a lit upper crescent and a soft lower shade.
        const t = nx * lx + ny * ly + (noise((x - c.x + 500) / 5, (y - c.y + 300) / 3.5, 62) - 0.5) * 0.5;
        // The height tone follows each puff's round form, so no shade line runs level across the cloud.
        shade[i] = 0.2 + 0.44 * clamp((c.y - lerp(cy, y, 0.62) - pr * 0.4 * nx * nx) / c.h) + 0.36 * smooth(0.3, 0.8, t) - 0.13 * smooth(0.25, 0.9, -t);
      }
    }
  }
  const west = Math.min(...c.puffs.map((q) => c.x + q[0] - q[2]));
  const east = Math.max(...c.puffs.map((q) => c.x + q[0] + q[2]));
  for (let x = x0; x <= x1; x++) {
    const ends = 1 - smooth(0, 15, Math.min(x - west, east - x));
    const base = c.y + (BELLY(x - c.x) - 11 * ends) * Math.min(1, c.h / 34) + 2.4 * (noise((x - c.x + 400) / 4, 3, 61) - 0.5);
    for (let y = y0; y <= Math.min(y1, base); y++) {
      const i = y * W + x;
      if (zbuf[i] < 0) continue;
      const col = pick(r, clamp(shade[i], 0, 0.999));
      f[i] = alpha >= 1 ? col : mix(f[i], col, alpha);
    }
  }
}
drawCloud.shade = new Float32Array(N);

// Thin high strokes. Each filament is combed out, slides along the wind and dissolves again.
const CIRRUS = [[640, 30, 120], [508, 22, 150], [372, 34, 96], [262, 20, 120], [150, 38, 84], [40, 24, 130], [-120, 32, 120]];
function drawCirrus(f, S, p) {
  CIRRUS.forEach(([x0, y0, w], i) => {
    for (let k = 0; k < 5; k++) {
      const age = frac(p + hash(i, k, 74));
      const len = w * (0.25 + 0.55 * hash(i, k, 71)) * smooth(0, 0.3, age) * (1 - smooth(0.7, 1, age));
      const sx = x0 + (hash(i, k, 72) - 0.5) * w * 0.7 + 30 * (0.5 - age);
      const sy = y0 + [-6, -2, 0, 4, 7][k];
      const bow = hash(i, k, 73) * 3.4 - 0.6;
      for (let x = Math.round(sx - len / 2); x < sx + len / 2; x++) {
        const u = (x - sx) / (len / 2);
        const e = 1 - Math.abs(u);
        // Each filament arches and flicks up where the wind combs its tail.
        const yy = Math.round(sy + bow * u * u - 2.2 * Math.max(0, u - 0.45));
        blend(f, x, yy, S.P.cirrus[k & 1], e > 0.35 ? 0.62 : 0.34);
        if (e > 0.6 && k % 2 === 0) blend(f, x, yy + 1, S.P.cirrus[0], 0.4);
      }
    }
  });
}

// ---------------------------------------------------------------- distant coast

function paintFar(L, P, ap) {
  const ridge = (top, r, seed, x0, haze) => {
    for (let x = x0; x < W; x++) {
      const y0 = Math.round(top(x) + jag(x / 7, seed) * 1.6 + jag(x / 2.5, seed + 1) * 0.7);
      for (let y = y0; y <= HZ; y++) {
        const v = 0.25 + (noise(x / 5 + y / 6, y / 4, seed + 2) - 0.4) * 0.5 + ((y - y0) / (HZ - y0 + 6)) * haze;
        L.set(x, y, pick(r, clamp(v, 0, 0.999)));
      }
    }
  };
  ridge(line([[196, 168], [200, 165], [205, 165], [209, 162], [216, 161], [220, 163], [226, 159], [233, 159], [238, 162], [246, 161], [250, 164], [258, 163], [262, 166], [271, 165], [280, 168]]), P.far, 81, 190, 0.7);
  ridge(line([[318, 168], [324, 166], [329, 163], [337, 163], [341, 160], [349, 158], [354, 161], [361, 156], [369, 157], [375, 152], [384, 154], [390, 149], [398, 148], [404, 152], [412, 151], [419, 156], [427, 152], [434, 146], [444, 146], [450, 142], [459, 144], [466, 138], [478, 140], [487, 135], [500, 134], [512, 131]]), P.far, 84, 316, 0.7);
  ridge(line([[398, 169], [403, 166], [410, 165], [414, 161], [421, 163], [427, 158], [437, 160], [442, 155], [449, 152], [457, 153], [462, 149], [471, 150], [480, 146], [490, 147], [500, 143], [512, 142]]), P.mid, 87, 396, 0.55);
  if (ap === "night") {
    // A small harbour town on the far shore.
    for (const [x, y, c] of [[436, 164, 1], [441, 163, 2], [444, 164, 1], [449, 162, 1], [453, 164, 2], [419, 165, 0], [462, 163, 1]]) L.set(x, y, P.window[c]);
  }
}

// ---------------------------------------------------------------- sea

// [wavelength, heading degrees off "toward the viewer", whole cycles per loop, amplitude]
const SWELL = [
  [78, 22, 5, 1], [47, 40, 7, 0.75], [31, 8, 9, 0.6], [21, 52, 11, 0.5],
  [13.5, -14, 14, 0.42], [9, 34, 17, 0.36], [6.2, 4, 21, 0.3],
];

// Waterlines where rock meets sea, used for shoals, foam and backwash.
const HEADLAND_SHORE = [[-6, 277], [18, 273], [44, 276], [70, 271], [98, 275], [126, 270], [152, 273], [178, 266], [204, 265], [228, 259], [250, 253], [256, 247], [244, 240], [234, 233], [226, 226]];
const STACK_SHORE = [[414, 197], [426, 200], [446, 203], [470, 205], [496, 204], [514, 206]];

function shoreDistance(lines) {
  // Chamfer distance in screen pixels, with rows weighted for the foreshortened sea plane.
  const d = new Float32Array(N).fill(999);
  for (const pts of lines) {
    for (let i = 0; i + 1 < pts.length; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[i + 1];
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2;
      for (let k = 0; k <= n; k++) {
        const x = Math.round(lerp(x0, x1, k / n));
        const y = Math.round(lerp(y0, y1, k / n));
        if (x >= 0 && x < W && y < H) d[y * W + x] = 0;
      }
    }
  }
  const V = 2.6;
  const D = 2.85;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (x > 0) d[i] = Math.min(d[i], d[i - 1] + 1);
    if (y > 0) d[i] = Math.min(d[i], d[i - W] + V, x > 0 ? d[i - W - 1] + D : 999, x < W - 1 ? d[i - W + 1] + D : 999);
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const i = y * W + x;
    if (x < W - 1) d[i] = Math.min(d[i], d[i + 1] + 1);
    if (y < H - 1) d[i] = Math.min(d[i], d[i + W] + V, x > 0 ? d[i + W - 1] + D : 999, x < W - 1 ? d[i + W + 1] + D : 999);
  }
  return d;
}

let seaCache;
function seaField() {
  if (seaCache) return seaCache;
  const rows = H - HZ - 1;
  const n = rows * W;
  const waves = SWELL.map(([len, deg, cyc, amp], k) => {
    const S = new Float32Array(n);
    const C = new Float32Array(n);
    const a = (deg * Math.PI) / 180;
    const kx = (TAU / len) * Math.sin(a);
    const kz = (TAU / len) * Math.cos(a);
    for (let y = 0; y < rows; y++) {
      const dy = y + 1.5;
      const Z = (F * EYE) / dy;
      // Drop wavelengths that fall under about three rows: they would only sparkle.
      const rowsPerWave = (len * dy * dy) / (F * EYE);
      const fade = smooth(0.7, 2.4, rowsPerWave * (1 + 0.6 / Math.cos(a)));
      for (let x = 0; x < W; x++) {
        const X = ((x - CX) * Z) / F;
        const bend = (noise(X / 60 + 40, Z / 90, 90 + k) - 0.5) * 5;
        const ph = kx * X + kz * Z + bend + k * 1.7;
        S[y * W + x] = Math.sin(ph) * amp * fade;
        C[y * W + x] = Math.cos(ph) * amp * fade;
      }
    }
    return { S, C, cyc };
  });
  return (seaCache = { rows, n, waves, h: new Float32Array(n), s: new Float32Array(n), g: new Float32Array(n) });
}

// Fills the swell height h, facing slope s and small-ripple slope g for phase p.
function solveSea(p) {
  const F0 = seaField();
  const { n, waves, h, s, g } = F0;
  h.fill(0);
  s.fill(0);
  g.fill(0);
  waves.forEach(({ S, C, cyc }, k) => {
    // Crests travel toward the viewer, so phase grows with time as Z shrinks.
    const c = Math.cos(TAU * cyc * p);
    const d = Math.sin(TAU * cyc * p);
    if (k < 5) for (let i = 0; i < n; i++) {
      h[i] += S[i] * c + C[i] * d;
      s[i] += C[i] * c - S[i] * d;
    }
    if (k > 2) for (let i = 0; i < n; i++) g[i] += C[i] * c - S[i] * d;
  });
  return F0;
}

// How far the far water's color bands rise and dip, in rows. Two drawn profiles, blended by depth.
const LULL = line([[0, 0], [34, 2], [71, -1], [118, 1], [166, 3], [203, 0], [237, -2], [268, 1], [301, 3], [329, 1], [352, -2], [389, 0], [421, 2], [447, -1], [483, 2], [512, 0]]);
const HEAVE = line([[0, 3], [48, -2], [93, 1], [139, -3], [181, 1], [222, 4], [257, 1], [284, -3], [318, 0], [347, 4], [376, 1], [408, -3], [452, 2], [490, -2], [512, 1]]);
// Where distant crests lift the horizon by a pixel, and where a trough lets the sky or the shore dip.
const CRESTS = [[146, 9], [163, 5], [186, 14], [207, 6], [221, 4], [243, 11], [268, 7], [289, 16], [316, 5], [334, 9], [351, 4], [371, 12], [404, 6], [419, 10], [431, 5]];
const TROUGHS = [[156, 5], [176, 7], [214, 4], [232, 8], [259, 6], [281, 5], [309, 6], [326, 6], [345, 4], [361, 7], [398, 4], [412, 5], [427, 3]];

function makeSeaBase(ap, P) {
  const o = ORB[ap];
  const rows = H - HZ - 1;
  const base = new Float32Array(rows * W);
  const path = new Float32Array(rows * W);
  const calm = new Float32Array(rows * W);
  const top = P.sea.length;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const ride = y + lerp(LULL(x), HEAVE(x), clamp(y / 40)) * clamp(0.35 + y / 26);
      const t = clamp(ride / rows);
      const stroke = (noise(x / 38, (ride + HZ) / 2.2, 95) - 0.5) * 0.9;
      const near = Math.exp(-Math.abs(x - o.x) / (90 + y));
      base[i] = lerp(ap === "day" ? top - 2.6 : top - 4.4, ap === "day" ? 2.2 : 1.5, Math.pow(t, 0.44)) + stroke + near * (ap === "day" ? 1.3 : 1.5) * (1 - t * 0.6);
      const half = 5 + y * 0.34 + (noise(3, y / 5, 97) - 0.5) * 10;
      path[i] = Math.max(0, 1 - Math.abs(x - o.x) / (half * 1.9)) * (1 - 0.45 * t);
      // Quieter water behind the conversation column.
      calm[i] = 1 - 0.38 * smooth(150, 230, x) * (1 - smooth(300, 390, x));
    }
  }
  return { base, path, calm };
}

function drawSea(f, S, p) {
  const { P, sea, shore } = S;
  const { rows, h, s, g } = solveSea(p);
  const top = P.sea.length - 1;
  const wash = 7 + 5 * wave(p, 4, 0.892); // surges just after each impact
  for (let y = 0; y < rows; y++) {
    const amp = 0.95 + 0.75 * (y / rows);
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const at = i + (HZ + 1) * W;
      if (S.solid[at]) continue;
      const swell = s[i] * 0.62 + h[i] * 0.42;
      const v = sea.base[i] + swell * amp * sea.calm[i];
      let c = P.sea[clamp(Math.floor(v), 0, top)];
      const d = shore[at];
      if (d < 46) {
        // Shoal water over pale rock, then lace foam that breathes with the backwash.
        const k = d + (noise(x / 9, y / 3, 101) - 0.5) * 22;
        if (k < 30) c = pick(P.shoal, clamp(0.72 - k / 52 + swell * 0.13, 0, 0.999));
        const lace = noise(x / 6.5 + s[i] * 0.5, y / 1.9 + h[i] * 0.4, 103);
        const front = Math.abs(d - wash * 1.7 - 5 - (noise(x / 14, y / 5, 104) - 0.5) * 12);
        if (d < 2.5 + wash * 0.45 + (lace - 0.5) * 9) c = P.foam[lace > 0.42 ? 3 : 2];
        else if (front < 2.1 && lace > 0.4) c = P.foam[2];
        else if (d < wash * 1.7 + 6 && lace > 0.66) c = P.foam[1];
      }
      const pw = sea.path[i];
      if (pw > 0) {
        const fine = 1 - smooth(32, 60, y);
        const dash = noise(x / (2.6 + y * 0.12) + 7 * wave(p, 3 + (y % 3), hash(y, 1, 96)), y * 2.7, 98) - 0.5;
        const q = g[i] * 0.62 + pw * (1.5 - 0.35 * fine) + dash * 1.5 * fine;
        if (q > 1.32) c = P.glint[2];
        else if (q > 1.02) c = P.glint[1];
        else if (q > 0.76) c = P.glint[0];
      } else if (h[i] > 2.02 && g[i] > 0.3 && d > 30) c = P.foam[y > 40 ? 2 : 1]; // whitecaps
      f[at] = c;
    }
  }
  const above = HZ * W;
  for (const [x, len] of CRESTS) for (let i = x; i < x + len; i++) if (!S.solid[above + i]) f[above + i] = f[above + W + i];
  for (const [x, len] of TROUGHS) for (let i = x; i < x + len; i++) if (!S.solid[above + W + i]) f[above + W + i] = f[above + i];
}

// ---------------------------------------------------------------- rock

// One crag: a jagged pillar with a lit plane, a shadow plane and a zigzag ridge between them,
// broken into flat facets. Painted back to front, crags build a cliff.
function crag(L, r, o) {
  const { l, r: rr, bl, br, top, base, ridge = 0.45, seed, slope = 0.25, wet = null, bright = 0, haze = 0 } = o;
  const h = base - top;
  const x0 = Math.floor(Math.min(l, bl) - 6);
  const x1 = Math.ceil(Math.max(rr, br) + 6);
  const mid = lerp(l, rr, ridge);
  for (let x = x0; x <= x1; x++) {
    const crown = top + Math.abs(x - mid) * slope + (jag(x / 5, seed) + 0.5) * 2.4 + jag(x / 2, seed + 9) * 0.8;
    // The foot rounds off toward both sides, so no rock ends on a level line.
    const foot = base - Math.round(5 * Math.max(0, Math.abs((2 * x - bl - br) / (br - bl)) - 0.3) + 0.8 * jag(x / 3, seed + 12));
    for (let y = Math.max(0, Math.round(crown)); y <= foot; y++) {
      const t = clamp((y - top) / h);
      const ease = Math.pow(t, 0.8);
      const xl = lerp(l, bl, ease) + jag(y / 7, seed + 1) * 3 + jag(y / 2.6, seed + 2) * 1.1;
      const xr = lerp(rr, br, ease) + jag(y / 6, seed + 3) * 3 + jag(y / 2.6, seed + 4) * 1.1;
      if (x < xl || x > xr) continue;
      const zig = lerp(xl, xr, ridge + 0.1 * jag(y / 9, seed + 5)) + jag(y / 4, seed + 6) * 2;
      const lit = x > zig;
      const [id, crack] = facet((x + y * 0.36) / 10.5, (y - x * 0.22) / 17, seed + 7);
      const [id2] = facet((x - y * 0.25) / 4, y / 6, seed + 8);
      let v = (lit ? 0.62 - 0.2 * ((x - zig) / (xr - zig + 1)) : 0.27) + (id - 0.5) * (lit ? 0.3 : 0.2) + (id2 - 0.5) * 0.13;
      v += bright + (0.1 - 0.24 * t);
      if (crack < 0.06) v -= lit ? 0.16 : 0.12;
      // Bedding planes: long thin ledges that dip toward the sea.
      const bed = frac((y - x * 0.2 + jag(x / 9, 199) * 2) / 15.5);
      if (bed < 0.07) v += 0.14;
      else if (bed > 0.93) v -= 0.1;
      if (y - crown < 2.2) v += lit ? 0.26 : 0.14;
      else if (x - zig >= 0 && x - zig < 1.4) v += 0.17;
      if (xr - x < 1.3) v += 0.1;
      if (x - xl < 1.6) v -= 0.12;
      let c = pick(r, clamp(v, 0, 0.999));
      if (wet) {
        const w = foot - y + jag(x / 4, seed + 11) * 2;
        if (w < 8) c = pick(wet, clamp(v * 0.95 + (w < 1.6 ? -0.2 : 0), 0, 0.999));
      }
      if (haze) c = mix(c, o.hazeColor, haze);
      L.set(x, y, c);
    }
  }
}

// Turf between a top line and a ragged front edge, brushed in horizontal clusters.
function turf(L, r, x0, x1, topAt, edgeAt, seed, tilt = 0) {
  for (let x = x0; x <= x1; x++) {
    const y0 = Math.round(topAt(x) + jag(x / 3, seed) * 0.8);
    const y1 = Math.round(edgeAt(x) + hash(x >> 1, 3, seed) * 3.5 + jag(x / 6, seed + 1) * 1.6);
    for (let y = y0; y <= y1; y++) {
      const t = (y - y0) / Math.max(1, y1 - y0);
      let v = 0.72 - t * 0.38 + (noise(x / 8, y / 2.1, seed + 2) - 0.5) * 0.5 + (noise(x / 3, y / 1.6, seed + 3) - 0.5) * 0.18 + tilt * (x - x0) / (x1 - x0);
      if (y === y0) v += 0.2;
      if (y >= y1 - 1) v -= 0.26;
      L.set(x, y, pick(r, clamp(v, 0, 0.999)));
    }
  }
}

const PLATEAU = line([[-1, 187], [22, 184], [52, 182], [100, 182], [136, 183], [156, 186], [172, 192], [184, 200]]);
const TURF_EDGE = line([[-1, 211], [20, 207], [44, 212], [66, 205], [92, 209], [118, 204], [140, 208], [160, 203], [176, 206], [186, 204]]);

function paintHeadland(L, P) {
  const r = P.rock;
  const w = P.wet;
  const c = (l, rr, bl, br, top, base, seed, extra) => crag(L, r, { l, r: rr, bl, br, top, base, seed, wet: w, ...extra });
  // Seaward flank, stepping down to the point.
  c(168, 188, 164, 214, 196, 238, 201, { ridge: 0.3 });
  c(186, 200, 178, 226, 208, 240, 202, { ridge: 0.35 });
  c(204, 215, 196, 238, 219, 246, 203, { ridge: 0.4 });
  c(226, 234, 216, 248, 229, 250, 204, { ridge: 0.42 });
  // Upper cliff wall under the turf: broad masses of uneven width.
  c(-12, 30, -14, 38, 198, 268, 211, { ridge: 0.62, slope: 0.05 });
  c(26, 48, 22, 58, 201, 268, 212, { ridge: 0.3, slope: 0.05 });
  c(44, 96, 42, 104, 198, 266, 213, { ridge: 0.44, slope: 0.05 });
  c(92, 118, 88, 124, 201, 268, 214, { ridge: 0.7, slope: 0.05 });
  c(112, 158, 108, 166, 199, 266, 215, { ridge: 0.34, slope: 0.05 });
  c(152, 178, 148, 200, 199, 264, 216, { ridge: 0.3, slope: 0.12 });
  // Buttresses standing proud of the wall.
  c(2, 16, -8, 30, 226, 275, 221, { ridge: 0.4 });
  c(34, 44, 26, 58, 236, 276, 222, { ridge: 0.5 });
  c(62, 88, 52, 104, 213, 274, 223, { ridge: 0.36, slope: 0.12 });
  c(110, 118, 100, 132, 240, 276, 224, { ridge: 0.45, slope: 0.5 });
  c(130, 156, 120, 172, 221, 273, 225, { ridge: 0.42, slope: 0.16 });
  c(172, 184, 160, 206, 214, 271, 226, { ridge: 0.38 });
  c(192, 206, 184, 228, 230, 267, 227, { ridge: 0.4 });
  c(216, 230, 208, 250, 238, 262, 228, { ridge: 0.45 });
  c(236, 246, 230, 258, 244, 257, 229, { ridge: 0.5 });
  // Boulders at the waterline.
  c(-4, 8, -8, 16, 262, 280, 231, { slope: 0.5, bright: 0.04 });
  c(50, 60, 46, 66, 265, 279, 232, { slope: 0.5, bright: 0.04 });
  c(84, 92, 80, 98, 267, 278, 233, { slope: 0.6, bright: 0.05 });
  c(150, 160, 146, 166, 263, 276, 234, { slope: 0.5, bright: 0.05 });
  c(196, 204, 192, 210, 260, 270, 235, { slope: 0.6, bright: 0.05 });
  // Turf cap and two green ledges.
  turf(L, P.grass, -1, 185, PLATEAU, TURF_EDGE, 241, 0.06);
  turf(L, P.grass, 194, 204, line([[194, 217], [199, 214], [204, 217]]), line([[194, 219], [204, 219]]), 242);
  turf(L, P.grass, 64, 86, line([[64, 217], [74, 213], [86, 216]]), line([[64, 219], [86, 218]]), 243);
}

// Tussocks and bent grass along the skyline and the lip of the cliff.
const HUMMOCKS = [[0, "1223322110"], [13, "11223321"], [24, "0112222110"], [133, "112332110011"], [147, "0122110"], [157, "01223332100"], [170, "0122321100"]];
const LIP = [[4, 5], [15, 3], [29, 6], [47, 4], [58, 7], [73, 3], [89, 5], [101, 7], [113, 4], [127, 6], [143, 3], [152, 6], [168, 5], [179, 7]];

function paintCrest(L, P) {
  const r = P.grass;
  for (const [x0, heights] of HUMMOCKS) [...heights].forEach((h, i) => {
    const y = Math.round(PLATEAU(x0 + i));
    for (let k = 0; k <= +h; k++) L.set(x0 + i, y - k, r[k === +h ? 6 : k > 0 ? 5 : 4]);
  });
  for (const [x, y, h] of [
    [3, 184, 5], [8, 185, 4], [17, 182, 5], [30, 181, 4], [139, 180, 4], [146, 185, 5], [159, 186, 6],
    [162, 187, 5], [165, 188, 7], [173, 191, 5], [176, 193, 6], [181, 197, 5],
  ]) bent(L, r, x, y, h);
  // Roots and turf that have slipped over the edge.
  for (const [x, len] of LIP) for (let k = 0; k < len; k++) {
    const y = Math.round(TURF_EDGE(x)) + k;
    L.set(x + (k > 3 ? 1 : 0), y, r[k > len - 3 ? 2 : 1]);
    if (k < len - 2) L.set(x + 1 + (k > 3 ? 1 : 0), y, r[k === 0 ? 3 : 0]);
  }
}

function paintPath(L, P) {
  // A worn sandy path links the cottage door, the tower door and the lookout.
  const mid = line([[58, 184], [70, 187], [96, 189], [118, 188], [136, 190], [152, 193], [166, 198]]);
  for (let x = 58; x <= 166; x++) {
    const w = 1.4 + noise(x / 9, 1, 251) * 1.6;
    for (let y = Math.round(mid(x) - w * 0.4); y <= mid(x) + w * 0.6; y++) L.set(x, y, pick(P.sand, noise(x / 4, y, 252) * 0.9));
  }
}

// ---------------------------------------------------------------- lighthouse

const bowAt = (y, r) => ((HZ - y) * r) / Z0; // rise of a ring's near edge above its sides
const towerHalf = (y) => 12.6 + 8.2 * Math.pow((y - 78) / 106, 1.15) + 2.2 * Math.pow(clamp((y - 78) / 106), 9);

// Hand-cut paint lines: [from this column off the axis, rows the edge drops]. One list per band joint.
const PAINT = [
  null,
  [[-22, 0], [-12, 1], [-9, 2], [-7, 0], [-2, -1], [2, 0], [5, 2], [7, 1], [9, -1], [12, 0]],
  [[-22, 1], [-13, 0], [-8, -2], [-6, -1], [-3, 0], [0, 1], [3, 0], [8, 1], [10, 3], [11, 1], [13, 0]],
  [[-22, 0], [-14, -1], [-11, 0], [-5, 1], [-2, 2], [0, 0], [4, -1], [9, 0], [12, -2], [14, 0]],
  [[-22, 0], [-15, 2], [-13, 1], [-10, 0], [-4, -1], [-1, 0], [2, 1], [6, 3], [8, 1], [11, 0], [15, -1]],
  [[-22, 1], [-13, 0], [-10, 1], [6, 0], [8, -1], [11, 1], [14, 2], [16, 0]],
];
const cutAt = (runs, dx) => runs.findLast(([from]) => dx >= from)?.[1] ?? 0;

// Each course of blocks was laid a little proud or shy, which steps the round shading.
const LAID = [0, 1, 0, -1, 0, 0, 1, -1, 0, 1, 1, 0, -1, 0, 1, 0, -1, -1, 0, 1, 0, 0, -1, 1, 0];

// Flaked paint: [columns off the axis, height on the axis, shape].
const FLAKES = [
  [7, 91, ["xx.", ".xx", "..x"]], [-6, 88, ["x.", "xx"]], [9, 104, ["xx", "xx", ".x"]], [1, 111, ["xxx", ".xx"]],
  [-10, 109, ["x", "x"]], [10, 121, [".x", "xx"]], [-9, 128, ["xx.", ".xx"]], [11, 137, ["xx.", "xxx", ".x."]],
  [-1, 146, [".xx", "xx."]], [-12, 143, ["x", "xx", ".x"]], [13, 158, ["x.", "xx"]], [-13, 164, ["xxx", ".x."]],
  [5, 166, [".xx", "xx."]], [13, 175, ["xx.", ".xx", ".x."]],
];
// Rust and damp that have run down from the ironwork and the sills: [column off the axis, height, length].
const RUNS = [[-8, 80, 9], [3, 80, 6], [8, 81, 12], [-1, 116, 7], [8, 143, 8], [2, 144, 5], [-6, 171, 6]];

function paintTower(L, P) {
  const top = 78;
  const base = 187;
  // Round shading: light from the right, a cool bounce on the far left edge.
  const round = (nx) => {
    const nz = Math.sqrt(Math.max(0, 1 - nx * nx));
    return clamp(0.2 + 0.78 * Math.max(0, nx * 0.74 + nz * 0.5) + (nx < -0.8 ? 0.1 : 0) - (nx > 0.93 ? 0.1 : 0));
  };
  for (let y = top - 6; y <= base; y++) {
    const hw = towerHalf(Math.max(top, y));
    for (let x = Math.floor(LX - hw); x <= LX + hw; x++) {
      const nx = (x + 0.5 - LX - 0.5) / hw;
      if (Math.abs(nx) >= 1) continue;
      const bow = bowAt(y, hw) * Math.sqrt(1 - nx * nx);
      const yc = y + bow; // height on the axis plane of this ring
      if (yc < top) continue;
      if (yc > 186 - 1.5 * Math.abs(nx)) continue;
      const joint = clamp(Math.round((yc - top) / 18.2), 0, PAINT.length - 1);
      const cutY = joint ? cutAt(PAINT[joint], x - LX) : 0;
      const band = Math.floor((yc - top - cutY) / 18.2);
      const red = band % 2 === 1;
      const course = Math.floor(yc / 4.5);
      let v = round(clamp(nx + (LAID[course % LAID.length] * 1.15) / hw, -0.99, 0.99)) + (noise(x / 2.2, y / 13, 261) - 0.5) * 0.1;
      // Brick courses: short broken dashes, denser near the shaded side.
      if (Math.floor(yc) % 5 === 0 && hash((x + course * 3) >> 2, course, 262) < 0.24) v -= 0.12;
      // Rain streaks under the gallery and at the band joins.
      const drip = noise(x / 1.7, 3, 263);
      if (yc - top < 13 * drip) v -= 0.1;
      if (yc - top < 5 + 3 * (nx + 1)) v -= 0.17; // cast by the gallery
      if (frac((yc - top - cutY) / 18.2) < 0.06) v -= 0.1;
      L.set(x, y, pick(red ? P.red : P.white, clamp(v, 0, 0.999)));
    }
  }
  const onTower = (dx, yc) => Math.round(yc - bowAt(yc, towerHalf(yc)) * Math.sqrt(1 - Math.min(1, (dx / towerHalf(yc)) ** 2)));
  for (const [dx, yc, shape] of FLAKES) {
    // Red flakes down to the old whitewash, white flakes down to a grayer coat.
    const red = Math.floor((yc - top) / 18.2) % 2 === 1;
    shape.forEach((row, j) => [...row].forEach((ch, i) => {
      if (ch !== "x") return;
      const v = round((dx + i) / towerHalf(yc));
      L.set(LX + dx + i, onTower(dx + i, yc) + j, red ? pick(P.white, clamp(v - 0.12, 0, 0.999)) : pick(P.white, clamp(v - 0.34, 0, 0.999)));
    }));
  }
  for (const [dx, yc, len] of RUNS) for (let k = 0; k < len; k++) L.tint(LX + dx + (k > len * 0.6 ? 1 : 0), onTower(dx, yc) + k, P.wood[2], 0.34 - 0.2 * (k / len));
  // Footing: two courses of rough granite, no two blocks alike, settling into the turf.
  for (let y = 180; y <= 186; y++) for (let x = LX - 23; x <= LX + 23; x++) L.set(x, y, P.slate[1]);
  for (const [dx, y, w, h, t] of [
    [-23, 180, 7, 4, 0.3], [-16, 179, 6, 5, 0.42], [-10, 180, 4, 4, 0.36], [6, 180, 5, 4, 0.62], [11, 179, 4, 5, 0.72], [15, 180, 9, 4, 0.6],
    [-23, 184, 4, 3, 0.32], [-19, 183, 7, 5, 0.46], [-12, 184, 6, 4, 0.34], [6, 184, 4, 4, 0.56], [10, 183, 7, 5, 0.7], [17, 184, 8, 4, 0.54],
  ]) stone(L, P.slate, LX + dx, y, w, h, t);
  // Stair windows climb the tower in a slow spiral.
  for (const [dx, y] of [[-3, 160], [5, 133], [-4, 107]]) towerWindow(L, P, LX + dx, y);
  // Door with steps and a stone hood, on the plinth.
  // Jambs of long and short blocks under a rough arch.
  L.rect(LX - 5, 169, 11, 18, P.slate[2]);
  for (const [dx, y, w, h, t] of [
    [-7, 170, 4, 4, 0.66], [-6, 174, 3, 3, 0.74], [-7, 177, 4, 5, 0.6], [-6, 182, 3, 5, 0.7],
    [5, 170, 3, 3, 0.84], [5, 173, 4, 5, 0.76], [5, 178, 2, 3, 0.86], [5, 181, 4, 6, 0.72],
    [-6, 167, 4, 3, 0.62], [-3, 166, 3, 3, 0.76], [0, 165, 3, 4, 0.86], [3, 167, 4, 3, 0.8],
  ]) stone(L, P.slate, LX + dx, y, w, h, t);
  L.rect(LX - 4, 170, 9, 17, P.iron[0]);
  L.rect(LX - 3, 171, 7, 16, P.door[1]);
  for (const k of [0, 3, 6]) L.rect(LX - 3 + k, 171, 1, 16, P.door[0]);
  L.rect(LX - 3, 174, 7, 1, P.door[2]);
  L.rect(LX - 3, 182, 7, 1, P.door[2]);
  L.set(LX + 2, 179, P.yellow[1]);
  // The step is hollowed by two centuries of boots.
  stamp(L, ["eed.......dee.", "ddeeedccdeeedd", ".bccccbbcccccb"], LX - 7, 186, { b: P.slate[1], c: P.slate[2], d: P.slate[3], e: P.slate[4] });

  // Gallery: corbels, a dark soffit seen from below, and the deck edge.
  for (let y = 70; y <= 82; y++) {
    for (let x = LX - 21; x <= LX + 21; x++) {
      const R = 21;
      const nx = (x - LX) / R;
      const lift = Math.sqrt(1 - nx * nx) * 3.6;
      const yc = y + lift;
      const under = 13 + (R - 13) * clamp((82 - yc) / 7);
      if (yc < 73) continue;
      if (yc < 76) L.set(x, y, pick(P.white, round(nx) * 0.98 + (yc < 74 ? 0.12 : -0.12)));
      else if (Math.abs(x - LX) <= under && yc <= 82) {
        const rib = ((x - LX + 60) % 5) < 2;
        L.set(x, y, pick(rib ? P.white : P.iron, rib ? round(nx) * 0.72 : 0.12 + round(nx) * 0.3));
      }
    }
  }
  // Service room below the glass, with round vents.
  for (let y = 60; y <= 71; y++) {
    for (let x = LX - 13; x <= LX + 13; x++) {
      const nx = (x - LX) / 13.5;
      const yc = y + 2.6 * Math.sqrt(1 - nx * nx);
      if (yc < 63) continue;
      L.set(x, y, pick(yc < 64.6 ? P.white : P.red, clamp(round(nx) + (yc < 64.6 ? 0.1 : 0))));
    }
  }
  for (const [dx, y] of [[-8, 66], [0, 65], [8, 66]]) L.rect(LX + dx - 1, y, 2, 2, P.iron[1]);

  // Glazing is filled per frame (the lens turns); here only the dark room behind it.
  for (let y = 43; y <= 62; y++) for (let x = LX - 12; x <= LX + 12; x++) L.set(x, y, P.glass[0]);

  // Dome: verdigris copper with ribs, a gutter, a ventilator ball and a lightning rod.
  for (let y = 30; y <= 45; y++) {
    const t = clamp((y - 30) / 12);
    const hw = y > 42 ? 15 : 3.5 + 10.5 * Math.sqrt(1 - (1 - t) * (1 - t));
    for (let x = Math.ceil(LX - hw); x <= LX + hw; x++) {
      const nx = (x - LX) / (hw + 0.5);
      const bow = y > 42 ? Math.round(2.2 * (1 - Math.sqrt(1 - nx * nx))) : 0;
      let v = round(nx) * 0.86 + 0.1 * (1 - t);
      if (y > 42) v = round(nx) * 0.7 + (y === 43 ? 0.26 : y === 45 ? -0.18 : 0);
      else for (const rib of [-0.72, -0.3, 0.2, 0.62]) if (Math.abs(nx - rib) < 0.6 / hw) v -= 0.16;
      L.set(x, y + bow, pick(P.dome, clamp(v, 0, 0.999)));
    }
  }
  L.rect(LX - 3, 27, 7, 3, P.dome[2]);
  L.rect(LX - 1, 27, 4, 2, P.dome[4]);
  L.rect(LX - 4, 30, 9, 1, P.dome[1]);
  L.rect(LX - 1, 23, 3, 4, P.yellow[1]);
  L.set(LX + 1, 23, P.yellow[2]);
  L.set(LX + 1, 24, P.yellow[2]);
  L.rect(LX - 1, 26, 3, 1, P.yellow[0]);
  L.rect(LX, 15, 1, 8, P.iron[2]);
}

function towerWindow(L, P, x, y) {
  // Uneven surround stones, a sill that has tipped, and a damp streak under its low end.
  L.rect(x - 2, y - 6, 5, 11, P.white[2]);
  for (const [dx, dy, w, h] of [[-3, -5, 2, 3], [-4, -2, 3, 3], [-3, 1, 2, 4], [2, -5, 2, 2], [3, -3, 2, 4], [2, 1, 2, 4]]) stone(L, P.white, x + dx, y + dy, w, h, 0.5);
  L.rect(x - 2, y - 6, 3, 1, P.white[3]);
  L.rect(x, y - 7, 2, 1, P.white[2]);
  L.rect(x - 2, y - 4, 5, 9, P.iron[1]);
  L.rect(x - 1, y - 5, 3, 1, P.iron[1]);
  L.rect(x - 1, y - 4, 4, 8, P.window[1]);
  L.rect(x - 1, y - 4, 2, 4, P.window[2]);
  L.rect(x + 1, y - 4, 1, 8, P.iron[1]);
  L.rect(x - 1, y, 4, 1, P.iron[1]);
  stamp(L, ["4444.....", "2244444..", "..1224444", ".....1221", "......1..", "......1.."], x - 4, y + 5, { 1: P.white[1], 2: P.white[2], 4: P.white[4] });
}

// Glazing, lens, mullions and railings. The Fresnel lens turns, so its prisms slide sideways.
function drawLantern(f, S, p, facing) {
  const { P, ap } = S;
  const night = ap === "night";
  const turn = p * 2 + 0.21; // same rotation as the beam
  for (let y = 44; y <= 62; y++) {
    for (let x = LX - 12; x <= LX + 12; x++) {
      const nx = (x - LX) / 12.5;
      const top = 45 + 1.8 * (1 - Math.sqrt(1 - nx * nx));
      const bot = 62.4 - 2.2 * Math.sqrt(1 - nx * nx) + 0.6;
      if (y < top || y > bot) continue;
      const ax = Math.abs(x - LX);
      let c;
      if (night) c = pick(P.glass, clamp(1.02 - ax / 15 - Math.abs(y - LAMP_Y) / 26));
      else c = pick(P.glass, clamp(0.18 + (nx + 1) * 0.28 + ((x + y) % 11 < 3 ? 0.24 : 0)));
      const lw = 6.4 - Math.abs(y - LAMP_Y) * 0.38;
      if (ax <= lw && y > 45) {
        const a = Math.asin(clamp((x - LX) / (lw + 0.5), -1, 1)) / TAU + turn;
        const bull = frac(a * 2);
        const ringRow = Math.abs(y - LAMP_Y) % 3 === 2;
        let v = 0.5 + 0.42 * Math.cos(TAU * bull) - (ringRow ? 0.22 : 0) + (night ? 0.12 : 0);
        if (Math.abs(y - LAMP_Y) + ax * 0.6 < 2.5) v = 0.99;
        c = pick(P.lens, clamp(v, 0, 0.999));
      }
      put(f, x, y, c);
    }
  }
  // Mullions of an octagonal lantern, then a thin transom.
  for (const dx of [-12, -9, -4, 4, 9, 12]) {
    const nx = dx / 12.5;
    const t = Math.round(45 + 1.8 * (1 - Math.sqrt(1 - nx * nx)));
    const b = Math.round(62.8 - 2.2 * Math.sqrt(1 - nx * nx));
    for (let y = t; y <= b; y++) put(f, LX + dx, y, P.iron[dx > 0 ? 2 : 1]);
  }
  for (let x = LX - 12; x <= LX + 12; x++) {
    const nx = (x - LX) / 12.5;
    if (Math.abs(x - LX) > 6) put(f, x, Math.round(54.4 - 1.6 * Math.sqrt(1 - nx * nx)), P.iron[1]);
  }
  // Sun glint that travels over the glass by day.
  if (!night) {
    const gx = Math.round(LX - 11 + 22 * smooth(0, 1, facing));
    for (let k = 0; k < 5; k++) if (facing > 0.04) blend(f, gx - k + 2, 48 + k, P.orb[2], 0.7);
  }
  // Railings in front of the service room.
  for (let x = LX - 21; x <= LX + 21; x++) {
    const nx = (x - LX) / 21.5;
    const lift = Math.sqrt(1 - nx * nx) * 4.4;
    const deck = Math.round(73.4 - lift);
    const rail = deck - 11;
    const c = P.iron[nx > 0.3 ? 3 : 2];
    put(f, x, rail, P.iron[nx > 0 ? 4 : 3]);
    put(f, x, rail + 5, c);
    if ((x - LX + 42) % 4 === 1 || Math.abs(x - LX) === 21) for (let y = rail; y <= deck; y++) put(f, x, y, P.iron[nx > 0.3 ? 2 : 1]);
  }
}

// ---------------------------------------------------------------- cottage and yard

// The cottage roof: a ridge that has settled between its chimneys, and eaves worn by salt wind.
const RIDGE = line([[45, 145], [50, 145], [55, 147], [63, 148], [70, 149], [77, 148], [82, 146], [88, 145]]);
const EAVE = line([[39, 167], [47, 166], [54, 167], [60, 169], [67, 169], [73, 167], [80, 166], [86, 168], [94, 166]]);
const RAKE = [86, 86, 87, 86, 88, 88, 89, 88, 89, 90, 91, 90, 91, 92, 91, 92, 93, 92, 93, 93, 94, 93, 92]; // right edge, from row 145
// Courses from ridge to eave. Every slate is its own three digits: width, tone (4 is plain), drop.
const SLATES = [
  [46, "440 350 561 430 340 550 421 360 440 530 350"],
  [44, "340 561 330 450 641 420 350 460 331 540 450 340"],
  [45, "551 340 460 420 530 362 440 550 331 460 340 450"],
  [43, "430 540 361 450 320 550 440 302 460 531 340 450 430"],
  [42, "560 331 440 550 460 340 421 530 450 362 440 330 540"],
  [40, "341 450 560 332 440 551 420 460 341 550 432 360 541 440"],
];

function paintRoof(L, P) {
  const s = P.slate;
  for (let c = SLATES.length - 1; c >= 0; c--) {
    let x = SLATES[c][0];
    for (const [w, tone, drop] of SLATES[c][1].split(" ").map((d) => [...d].map(Number))) {
      for (let i = 0; i < w; i++, x++) {
        const at = (row) => lerp(RIDGE(x), EAVE(x), row / SLATES.length);
        const y0 = Math.round(at(c));
        // Lower corners are rounded off, some more than others.
        const y1 = Math.round(at(c + 1)) + drop - ((i === 0 && tone % 2) || (i === w - 1 && drop === 1) ? 1 : 0);
        for (let y = y0; y <= y1; y++) {
          if (x > RAKE[clamp(y - 145, 0, RAKE.length - 1)]) continue;
          let v = 0.62 - 0.02 * c + (x > 80 ? 0.1 : 0) + (tone - 4) * 0.07;
          if (i === w - 1) v -= 0.09;
          if (y === y1) v -= 0.25; // the slate's own shadow on the course below
          L.set(x, y, tone === 0 ? s[1] : pick(s, clamp(v, 0, 0.999)));
        }
      }
    }
  }
  // Half-round ridge tiles, each bedded at its own height.
  for (const [x, w, lift] of [[47, 5, 0], [52, 4, 1], [56, 4, 0], [66, 5, 0], [71, 4, 1], [75, 5, 0], [87, 2, 0]]) {
    for (let i = 0; i < w; i++) {
      const y = Math.round(RIDGE(x + 2)) - lift;
      L.set(x + i, y - 1, s[i === w - 1 ? 3 : 5]);
      L.set(x + i, y, s[i === w - 1 ? 1 : 3]);
    }
  }
  // Lichen and moss where the damp sits.
  const ink = { m: P.grass[3], g: P.grass[4] };
  stamp(L, [".gg", "mmgm"], 60, 165, ink);
  stamp(L, ["mg.", ".mm"], 86, 162, ink);
  stamp(L, ["gg"], 66, 150, ink);
}

// Gable verge: columns out from the peak, row by row. The feet kick out, the right one is broken.
const VERGE_L = [0, 1, 2, 2, 3, 4, 5, 6, 6, 7, 8, 9, 9, 10, 11, 12, 14, 15];
const VERGE_R = [1, 2, 2, 3, 4, 5, 5, 6, 7, 8, 8, 9, 10, 11, 11, 12, 13, 13];
// The limewashed corners lean out toward their footings.
const WALL_L = line([[150, 38], [160, 37], [166, 36], [172, 37], [179, 36], [184, 35], [188, 34]]);
const WALL_R = line([[150, 57], [164, 58], [171, 58], [178, 59], [188, 59]]);

const CHIMNEYS = [
  [58, 135, [
    "...233...", "...1232..", ".ddeeeff.", "cdddeeeed", ".aaabbbb.", ".1112333.", ".1001330.", ".1112333.", "..112334.",
    ".0011003.", ".1112333.", ".1112343.", ".1100330.", ".1112333.", ".111.....",
  ]],
  [79, 133, [
    "...332...", "..1232...", ".deeeeff.", "ddeeeefee", ".aabbbbb.", ".1112333.", ".0011003.", ".1112334.", ".111233..",
    ".1100330.", ".1112333.", ".1112343.", ".0012003.", ".112.....",
  ]],
];

function paintCottage(L, P, info) {
  const w = P.white;
  const s = P.slate;
  const plaster = (x, y, v) => L.set(x, y, pick(w, clamp(v + (noise(x / 5, y / 4, 271) - 0.5) * 0.14, 0, 0.999)));
  // Link corridor to the tower, under its own sagging lean-to.
  for (let y = 171; y <= 186; y++) for (let x = 87; x <= 97; x++) plaster(x, y, 0.42);
  for (let x = 86; x <= 98; x++) {
    const y0 = Math.round(line([[86, 169], [91, 167], [98, 166]])(x));
    const y1 = [173, 172, 172, 172, 173, 173, 172, 172, 172, 173, 172, 172, 171][x - 86];
    for (let y = y0; y <= y1; y++) L.set(x, y, pick(s, clamp(0.5 + ([1, 0, 0, 2, 1, 1, 0, 0, 1, 2, 2, 0, 1][x - 86] - 1) * 0.1 - (y === y1 ? 0.2 : y === y0 + 2 ? 0.14 : 0), 0, 0.999)));
  }

  // Main house: long front, ridge parallel to the viewer.
  for (let y = 165; y <= 187; y++) for (let x = 44; x <= 88; x++) plaster(x, y, 0.8 - (y < EAVE(x) + 3 ? 0.32 : 0) - (y > 183 ? 0.1 : 0));
  paintRoof(L, P);
  // Front gable wing on the left.
  for (let y = 147; y <= 187; y++) {
    const k = Math.min(y - 146, VERGE_L.length - 1);
    const x0 = Math.max(48 - VERGE_L[k], Math.round(WALL_L(y)));
    const x1 = Math.min(46 + VERGE_R[k], Math.round(WALL_R(y)));
    for (let x = x0; x <= x1; x++) plaster(x, y, 0.9 - (y > 184 ? 0.12 : 0) - (x < x0 + 2 && y > 158 ? 0.13 : 0));
  }
  VERGE_L.forEach((o, k) => {
    const y = 145 + k;
    // Slate ends show along the verge; every few rows one is chipped back.
    L.rect(47 - o - (k % 5 === 3 ? 0 : 1), y, 3, 2, s[k % 4 === 1 ? 2 : 1]);
    L.set(47 - o, y + 2, s[0]);
    if (k === 16) return; // broken foot of the right verge
    L.rect(47 + VERGE_R[k] - 1, y, k % 6 === 4 ? 2 : 3, 2, s[k % 5 === 2 ? 4 : 5]);
    L.rect(47 + VERGE_R[k] + 2, y, 1, 2, s[1]); // its shadow on the main roof
  });
  stamp(L, ["ede", ".c."], 45, 143, { c: s[2], d: s[4], e: s[5] });
  // The wing's shaded return, bowed like the wall it stands against.
  for (let y = 169; y <= 186; y++) L.tint(Math.round(WALL_R(y)) + 1, y, w[2], 0.8);

  // Footing stones where the limewash has worn off, some still white.
  for (const [r, x, y, ww, h, t] of [
    [s, 34, 184, 5, 4, 0.5], [w, 39, 185, 4, 3, 0.52], [s, 43, 184, 6, 4, 0.62], [w, 49, 185, 3, 3, 0.6], [s, 52, 185, 5, 3, 0.56], [w, 57, 184, 4, 4, 0.5],
    [w, 72, 185, 4, 3, 0.6], [s, 76, 184, 5, 4, 0.64], [s, 81, 185, 3, 3, 0.52], [w, 84, 184, 5, 4, 0.56],
  ]) stone(L, r, x, y, ww, h, t);
  // Frames are off square: `tilt` drops the lintel's right half, the shutters hang unevenly.
  const win = (x, y, ww, hh, tilt, shutters) => {
    L.rect(x - 1, y - 1, ww + 2, hh + 2, w[1]);
    L.rect(x - 2, y - 2, ww + 1 - tilt, 1, w[2]);
    L.rect(x - 1, y - 2, ww - 2, 1, w[1]);
    L.set(x + ww + 1, y - 1, w[2]);
    L.rect(x, y, ww, hh, P.window[1]);
    L.rect(x, y, Math.ceil(ww / 2), Math.ceil(hh / 2), P.window[2]);
    L.rect(x, y + hh - 1, ww, 1, P.window[0]);
    L.rect(x + (ww >> 1), y, 1, hh, w[4]);
    L.rect(x, y + (hh >> 1), ww, 1, w[4]);
    L.rect(x - 2, y + hh + 1, 4, 1, s[4]);
    L.rect(x + 2, y + hh + 1, ww - 1, 1, s[3]);
    if (shutters) {
      const ink = { a: P.door[0], b: P.door[1], c: P.door[2] };
      stamp(L, ["b..", "bbb", "ccb", "bbb", "ccc", "bbb", "bcc", "bbb", "ccc", "bbb", ".aa"].slice(0, hh + 3), x - 4, y - 2 + shutters[0], ink);
      stamp(L, [".bb", "bbb", "ccc", "bbb", "bcc", "bbb", "ccc", "bbb", "ccb", "bbb", "aa."].slice(0, hh + 3), x + ww + 1, y - 2 + shutters[1], ink);
      // A window box that sags in the middle, with flowers at every height.
      const box = { w: P.wood[1], d: P.wood[0], p: P.pink[1], q: P.pink[2], g: P.grass[3], h: P.grass[4], y: P.yellow[1] };
      stamp(L, [".q...y..q", "pghq.ghpg", "wwgpgggww", "dwwwwwwwd", "..ddwwd.."].map((row) => row.slice(0, ww + 2)), x - 1, y + hh - 1, box);
    }
    info.windows.push({ x, y, w: ww, h: hh });
  };
  win(44, 172, 7, 8, 1, [0, 1]);
  win(45, 157, 5, 5, 0);
  win(78, 171, 6, 7, 2, [1, 0]);
  // Door with a lit fanlight, in a frame that has moved with the wall.
  L.rect(63, 169, 9, 18, w[1]);
  L.rect(62, 176, 1, 6, w[1]);
  L.rect(72, 171, 1, 5, w[1]);
  L.rect(62, 168, 6, 1, w[2]);
  L.rect(67, 169, 6, 1, w[2]);
  L.rect(64, 170, 7, 17, P.red[1]);
  L.rect(65, 171, 5, 3, P.window[2]);
  L.rect(65, 176, 2, 4, P.red[2]);
  L.rect(68, 176, 2, 4, P.red[2]);
  L.rect(65, 182, 2, 4, P.red[2]);
  L.rect(68, 182, 2, 4, P.red[2]);
  L.set(66, 185, P.red[1]);
  L.set(69, 180, P.yellow[2]);
  stamp(L, ["eee.....eee.", "deeedddeeeed", ".ccccbbcccc."], 61, 186, { b: s[1], c: s[2], d: s[3], e: s[4] });
  info.windows.push({ x: 65, y: 171, w: 5, h: 3 });
  // An old rose climbs the corner and leans over the door.
  const leaf = Object.fromEntries([...P.grass.entries(), ["p", P.pink[1]], ["q", P.pink[2]]]);
  stamp(L, [
    "..............44......", "..34....4.45.4q43..4..", ".3443p443443343344343.", "3243233q4323p3423.23p4", ".232.22.3...2...2..3..", ".23p................2.",
    "..32..................", "..243.................", ".q34..................", "..23..................", "..322.................", ".342..................",
    ".23p..................", "..43..................", "..23..................", ".342..................", ".23...................", "..32..................",
    ".3q43.................", ".2343.................", "323342................",
  ], 57, 167, leaf);
  // Chimneys, brick by brick. The pots keep their places under the smoke.
  const brick = { a: s[1], b: s[2], c: s[3], d: s[3], e: s[4], f: s[5], 0: P.red[0], 1: P.red[1], 2: P.red[2], 3: P.red[3], 4: P.red[4] };
  for (const [x, y, rows] of CHIMNEYS) stamp(L, rows, x, y, brick);
  // Rain barrel with swollen staves.
  stamp(L, [".bbbb.", "122343", "122334", "iiiiij", "1223344", "1123334", "1223343", "jiiiiii", "122334", ".12233", ".1122."], 86, 177,
    { b: P.door[2], i: P.iron[1], j: P.iron[2], 1: P.wood[1], 2: P.wood[2], 3: P.wood[3], 4: P.wood[4] });
}

function paintYard(L, P, late) {
  // Dry-stone wall: rubble of every size, tumbling downhill from the cat's end.
  for (let x = 129; x <= 151; x++) for (let y = 184 + Math.floor((x - 129) / 8); y < 190; y++) L.set(x, y, P.slate[1]);
  for (const [x, y, w, h, t] of [
    [128, 187, 5, 4, 0.36], [133, 188, 4, 3, 0.46], [137, 187, 6, 4, 0.38], [143, 188, 5, 3, 0.44], [148, 188, 5, 3, 0.34],
    [129, 184, 6, 4, 0.5], [135, 185, 4, 3, 0.4], [139, 184, 4, 4, 0.54], [143, 186, 6, 3, 0.46], [149, 186, 3, 3, 0.4],
    [128, 182, 4, 3, 0.6], [132, 181, 5, 4, 0.66], [137, 183, 6, 3, 0.58], [144, 183, 4, 4, 0.66], [148, 185, 3, 2, 0.56],
  ]) stone(L, P.slate, x, y, w, h, t);
  stamp(L, ["g.", "mg"], 141, 183, { g: P.grass[4], m: P.grass[3] });
  // Turf creeps over the foot of the wall.
  stamp(L, ["......4.........5.......", "4....434..4....454...4..", "34.3433343.44.43344.3434", "3343323334333433333433.."], 128, 187, P.grass);
  // Driftwood pickets on two bowed rails: [column, top, foot, lean at the head].
  const upper = line([[1, 189], [12, 188], [24, 188], [33, 186], [40, 186]]);
  const lower = line([[2, 192], [15, 192], [27, 191], [40, 189]]);
  for (let x = 2; x <= 40; x++) {
    L.set(x, Math.round(upper(x)), P.white[4]);
    if (x < 21 || x > 23) L.set(x, Math.round(lower(x)), P.white[3]);
  }
  for (const [x, y0, y1, lean] of [[2, 186, 194, 0], [6, 185, 194, 0], [10, 186, 195, 0], [14, 185, 194, -1], [18, 184, 194, 0], [22, 186, 191, 1], [27, 184, 193, 0], [31, 183, 192, 0], [35, 184, 192, -1], [39, 183, 191, 0]]) {
    for (let y = y0; y <= y1; y++) L.set(x + (y < y0 + 2 ? lean : 0), y, P.white[y === y0 ? 5 : y > y1 - 2 ? 3 : 4]);
  }
  // Clothes-line posts of crooked driftwood.
  for (const [x, foot, kink] of [[6, 187, 1], [34, 185, -1]]) {
    for (let y = foot - 21; y <= foot; y++) {
      const dx = y > foot - 13 && y < foot - 4 ? kink : 0;
      L.set(x + dx, y, P.wood[3]);
      L.set(x + 1 + dx, y, P.wood[1]);
    }
    L.rect(x - 1, foot - 21, 2, 1, P.wood[3]);
    L.rect(x + 1, foot - 22, 2, 1, P.wood[4]);
  }
  // Flagstaff on the lookout: a topmast strapped to a lower mast, worn paint, and a small cairn at the foot.
  for (let y = 138; y <= 190; y++) {
    const x = y > 171 ? 154 : 153;
    const worn = (y > 149 && y < 153) || (y > 163 && y < 168) || y === 181 || y === 182;
    L.set(x, y, P.white[worn ? 3 : 5]);
    L.set(x + 1, y, P.white[worn ? 1 : 2]);
  }
  L.rect(153, 169, 3, 1, P.iron[2]);
  L.rect(153, 173, 3, 1, P.iron[2]);
  L.rect(152, 136, 4, 2, P.yellow[1]);
  L.set(155, 136, P.yellow[2]);
  for (const [x, y, w, h, t] of [[149, 190, 5, 4, 0.5], [156, 190, 4, 4, 0.56], [152, 191, 5, 3, 0.62], [151, 188, 3, 3, 0.66], [156, 188, 2, 2, 0.7]]) stone(L, P.slate, x, y, w, h, t);
  // Grass has grown up against everything that stands still.
  late.push(
    [35, 190, 5], [38, 189, 3], [42, 190, 4], [50, 190, 3], [53, 190, 5], [76, 190, 4], [79, 190, 3], [85, 190, 4], [91, 190, 6], [94, 190, 4],
    [99, 190, 4], [123, 190, 3], [127, 191, 6], [135, 192, 4], [142, 192, 5], [150, 193, 4], [158, 194, 6], [160, 195, 4],
  );
}

// ---------------------------------------------------------------- sea stack

function paintStack(L, P, sky) {
  const c = (l, rr, bl, br, top, base, seed, extra) =>
    crag(L, P.rock, { l, r: rr, bl, br, top, base, seed, wet: P.wet, haze: 0.2, hazeColor: sky, ...extra });
  c(500, 520, 488, 530, 128, 205, 301, { ridge: 0.3, slope: 0.1 });
  c(474, 502, 466, 512, 118, 205, 318, { ridge: 0.42, slope: 0.12 });
  c(450, 480, 450, 488, 130, 178, 303, { ridge: 0.4 });
  c(440, 460, 434, 462, 139, 204, 304, { ridge: 0.4 });
  c(478, 494, 470, 504, 160, 207, 305, { ridge: 0.45 });
  c(415, 424, 410, 430, 176, 200, 306, { ridge: 0.45, slope: 0.6 });
  c(428, 434, 424, 440, 190, 202, 307, { ridge: 0.45, slope: 0.6 });
  // Arch through the stack, with its dark inner wall.
  for (let y = 170; y <= 206; y++) {
    for (let x = 452; x <= 476; x++) {
      const e = Math.hypot((x - 464 + jag(y / 5, 311) * 1.4) / 9.5, Math.min(0, (y - 184) / 13));
      if (e >= 1) continue;
      const i = y * W + x;
      if (e > 0.66 && x < 464) L.set(x, y, mix(P.rock[y > 196 ? 0 : 1], sky, 0.12));
      else L.m[i] = 0;
    }
  }
  // Wind-domed turf that hangs in tongues over the edge.
  const r = P.grass.map((g) => mix(g, sky, 0.18));
  const cap = (top, edge, seed) => {
    turf(L, r, top[0][0], top.at(-1)[0], line(top), line(edge), seed);
    for (const [x, y] of top.slice(1, -1)) bent(L, r, x + 1, y, 3);
  };
  cap([[475, 122], [478, 118], [484, 116], [488, 118], [494, 115], [499, 117], [503, 122]], [[475, 122], [479, 120], [484, 124], [488, 120], [493, 122], [497, 119], [503, 123]], 312);
  cap([[499, 130], [504, 127], [508, 125], [512, 126]], [[499, 130], [505, 133], [509, 129], [512, 131]], 313);
  cap([[439, 139], [443, 134], [449, 131], [455, 133], [461, 130], [468, 132], [473, 135], [478, 139]], [[439, 139], [445, 141], [450, 136], [457, 139], [462, 135], [468, 139], [473, 136], [478, 140]], 314);
}

// ---------------------------------------------------------------- foreground bank

const BANK = line([[392, 292], [404, 281], [420, 275], [440, 266], [458, 262], [476, 252], [494, 247], [513, 241]]);

function paintBank(L, P) {
  for (const [l, r, bl, br, top, base, seed] of [
    [404, 424, 384, 432, 277, 300, 321], [424, 450, 410, 456, 268, 300, 322], [446, 480, 436, 488, 260, 300, 323], [478, 520, 470, 530, 249, 300, 324],
  ]) crag(L, P.rock, { l, r, bl, br, top, base, seed, slope: 0.12, ridge: 0.35, bright: -0.06 });
  turf(L, P.grass, 398, 511, BANK, (x) => BANK(x) + 21 + 8 * jag(x / 17, 325), 326, 0.1);
}

// Flowers are drawn per frame so their heads can lean with the gusts.
function makeFlora() {
  const near = [];
  for (let i = 0; i < 74; i++) {
    const x = 402 + hash(i, 1, 331) * 110;
    const y = BANK(x) + 2 + hash(i, 2, 331) * 24;
    if (y > 291) continue;
    // Drifts of one species, not confetti.
    const drift = noise(x / 22, y / 14, 332);
    const kind = drift < 0.36 ? "thrift" : drift < 0.52 ? "daisy" : drift < 0.7 ? "lupin" : "gorse";
    near.push({ x: Math.round(x), y: Math.round(y), h: 6 + Math.floor(hash(i, 3, 331) * 8), kind, ph: hash(i, 4, 331) });
  }
  near.sort((a, b) => a.y - b.y);
  const far = [];
  for (let i = 0; i < 44; i++) {
    const cx = hash(i, 1, 341) * 184;
    const cy = lerp(PLATEAU(cx) + 6, TURF_EDGE(cx) - 2, hash(i, 2, 341));
    const kind = ["pink", "yellow", "daisy", "pink", "violet"][Math.floor(hash(i, 3, 341) * 5)];
    for (let j = 0; j < 5; j++) {
      const x = Math.round(cx + (hash(i, j, 343) - 0.5) * 11);
      const y = Math.round(cy + (hash(i, j, 344) - 0.5) * 5);
      if (x < 0 || x > 182 || y < PLATEAU(x) + 4 || (x > 52 && y < 193 && x < 160)) continue;
      far.push({ x, y, kind, ph: hash(i, 4, 341) });
    }
  }
  far.sort((a, b) => a.y - b.y);
  const tufts = [];
  for (let i = 0; i < 74; i++) {
    const near = i > 50;
    const x = near ? 398 + hash(i, 5, 351) * 114 : hash(i, 5, 351) * 186;
    const y = near ? BANK(x) + 2 + hash(i, 6, 351) * 16 : lerp(PLATEAU(x), TURF_EDGE(x), 0.25 + 0.8 * hash(i, 6, 351));
    if (!near && x > 52 && y < 194 && x < 160) continue;
    tufts.push({ x: Math.round(x), y: Math.round(y), h: near ? 8 + hash(i, 7, 351) * 7 : 4 + hash(i, 7, 351) * 3, n: near ? 4 : 2, ph: hash(i, 8, 351) });
  }
  tufts.sort((a, b) => a.y - b.y);
  return { near, far, tufts };
}

// Wind lean in pixels for a blade of height h. Gusts travel right to left across the scene.
const gust = (p, x, ph) => 0.62 + 0.28 * wave(p, 5, x / 210 + ph * 0.12) + 0.2 * wave(p, 11, x / 90 + ph * 0.3);

function drawTuft(f, r, t, p) {
  const g = gust(p, t.x, t.ph);
  for (let b = 0; b < t.n; b++) {
    const h = t.h * (0.6 + 0.4 * hash(b, t.x, 361));
    const spread = (b - (t.n - 1) / 2) * 0.32;
    for (let k = 0; k < h; k++) {
      const u = k / h;
      const x = Math.round(t.x + (b - (t.n - 1) / 2) * 2 + spread * k * 0.7 - g * u * u * h * 0.55);
      put(f, x, t.y - k, r[clamp(2 + Math.round(u * 3.4) + (b & 1), 0, 6)]);
    }
  }
}

function drawFlower(f, P, q, p) {
  const g = gust(p, q.x, q.ph);
  const lean = Math.round(-g * q.h * 0.34);
  const hx = q.x + lean;
  const hy = q.y - q.h;
  for (let k = 0; k < q.h; k++) {
    const u = k / q.h;
    put(f, q.x + lean * u * u, q.y - k, P.grass[u > 0.55 ? 4 : 2]);
  }
  put(f, q.x - 1, q.y - 2, P.grass[4]);
  put(f, q.x + 1, q.y - 3, P.grass[3]);
  const dab = (dx, dy, c) => put(f, hx + dx, hy + dy, c);
  if (q.kind === "thrift") {
    for (const [dx, dy, c] of [[-1, 0, 0], [0, 0, 0], [1, 0, 1], [-2, -1, 0], [-1, -1, 1], [0, -1, 1], [1, -1, 2], [2, -1, 1], [-1, -2, 1], [0, -2, 2], [1, -2, 2], [0, -3, 1]]) dab(dx, dy, P.pink[c]);
  } else if (q.kind === "daisy") {
    for (const [dx, dy] of [[-2, -1], [2, -1], [0, -3], [0, 1], [-1, -2], [1, -2], [-1, 0], [1, 0]]) dab(dx, dy, P.daisy[dy > -1 ? 0 : 1]);
    dab(0, -1, P.daisy[2]);
    dab(-1, -1, P.daisy[1]);
    dab(1, -1, P.daisy[1]);
    dab(0, -2, P.daisy[1]);
  } else if (q.kind === "lupin") {
    for (let k = 0; k < 7; k++) {
      const w = k < 2 ? 1 : k < 5 ? 1 : 0;
      for (let dx = -w; dx <= w; dx++) dab(dx - (k > 4 ? 1 : 0), 2 - k, P.violet[clamp(1 + dx + (k > 4 ? 1 : 0) - ((k + dx) & 1), 0, 2)]);
    }
  } else {
    for (const [dx, dy, c] of [[0, 0, 1], [1, 0, 1], [-1, -1, 1], [0, -1, 2], [1, -1, 2], [0, -2, 1], [-2, 1, 1], [-1, 1, 2], [2, 2, 1], [1, 2, 0]]) dab(dx, dy, P.yellow[c]);
  }
}

// ---------------------------------------------------------------- breakers

// Four swells per loop roll in, steepen, throw a lip and burst on the point.
const WAVES = 4;
const LIFE = 1.35; // in slots, so one wave forms while the last one drains away
const SIZES = [1, 0.7, 0.88, 0.62];
const POINT = { X: -2, Z: 286 }; // impact point in world units
const DIR = [-0.87, -0.49]; // travel: left and toward the viewer
const ALONG = [0.49, -0.87]; // crest line, far to near
const HIT = 0.7; // fraction of the wave's life when it reaches the rock

// Loop fraction since wave k was born. The offset puts the biggest curl on frame 0, because frame 0
// doubles as the still image for reduced motion.
const sinceWave = (p, k) => frac(p + 0.203 - k / WAVES);

const depth = new Float32Array(N);

function drawBreakers(f, S, p) {
  const { P } = S;
  depth.fill(1e9);
  for (let k = 0; k < WAVES; k++) {
        const t = sinceWave(p, k) * WAVES;
    if (t > LIFE) continue;
    const run = t / LIFE;
    const size = SIZES[k];
    const dist = 128 * (1 - Math.pow(run / HIT, 0.92));
    const grow = smooth(0, 0.42, run) * (0.72 + 0.28 * smooth(0.3, 0.66, run));
    const fall = 1 - smooth(HIT - 0.02, HIT + 0.15, run);
    const curl = smooth(0.4, HIT, run);
    if (fall <= 0) continue;
    for (let q = -120; q <= 124; q += 0.34) {
      const env = smooth(lerp(-120, -60, smooth(0.2, 0.6, run)), 4, q) * (1 - smooth(10, 124, q + 96 * smooth(0.6, 0.92, run)));
      const ragged = 0.94 + 0.07 * Math.sin(q * 0.09 + k * 2) + 0.04 * Math.sin(q * 0.31 + TAU * p * 8);
      const hgt = 20 * size * grow * fall * env * ragged;
      if (hgt < 0.9) continue;
      // The lip peels from the rocks outward along the crest.
      const b = clamp(curl * 1.6 - Math.abs(q - 4) / 62 - 0.12 + 0.08 * Math.sin(q * 0.23 + k));
      const X0 = POINT.X - DIR[0] * dist + ALONG[0] * q;
      const Zq = POINT.Z - DIR[1] * dist + ALONG[1] * q;
      profile(f, P, S, hgt, b, X0, Zq, q, k, p, smooth(1.5, 9, hgt));
    }
  }
}

function profile(f, P, S, h, b, X0, Zq, q, k, p, body) {
  // solid 0..1: below 1 the wave breaks up into ripple-shaped clusters of the sea already behind it.
  const plot = (a, z, c, solid = 1) => {
    const Z = Zq + DIR[1] * a;
    const x = Math.floor(CX + (F * (X0 + DIR[0] * a)) / Z);
    const y = Math.floor(HZ + (F * (EYE - z)) / Z);
    if (x < 0 || x >= W || y < 0 || y >= H) return;
    const i = y * W + x;
    if (Z > depth[i] + 0.4) return;
    if (solid < 1 && noise(x / 6, y / 1.4, 380) > solid * 1.15) return;
    depth[i] = Z;
    f[i] = c;
  };
  const streak = noise(q / 3.2, k * 9 + 3, 371);
  const back = 3.2 * h;
  // Back slope: open-sea color that lifts toward the crest, with foam left hanging behind the lip.
  for (let a = -back; a <= 0; a += 0.5) {
    const u = 1 + a / back;
    const z = h * u * u * (3 - 2 * u);
    const v = 0.12 + 0.36 * u * u + (noise(q / 9, a / 4 + k * 5, 372) - 0.5) * 0.26;
    const lace = b > 0.3 && u > 0.4 && noise(q / 4.5, a / 2.6, 373) > 0.98 - 0.4 * b * u;
    if (z > 1.1) plot(a, z, lace ? P.foam[u > 0.8 ? 2 : 1] : pick(P.curl, clamp(v, 0, 0.999)), body * smooth(0.05, 0.75, u) + (lace ? 0.4 : 0));
  }
  // Face: deep water at the foot, light shining through only just under the crest.
  const reach = lerp(1.7, 1.0, b) * h;
  const lipTip = b * (2.2 + 0.9 * Math.max(0, b - 0.6) + 1.3 * (noise(q / 2.3, k * 7, 377) - 0.5)); // ragged edge of the falling lip
  for (let u = 0; u <= 1; u += 0.5 / Math.max(6, h * 1.6)) {
    const a = reach * lerp(u, u * u * u, b * 0.75);
    const z = h * lerp(0.5 + 0.5 * Math.cos(Math.PI * u), Math.pow(1 - u, 1.25), b);
    let v = 0.06 + 0.84 * Math.pow(1 - u, 1.9) + (streak - 0.5) * 0.3 * (1 - u) + (noise(q / 6, u * 5 - p * 40, 374) - 0.5) * 0.14;
    // The lip shades the hollow below it.
    v -= 0.42 * b * smooth(0.1, 0.32, u) * (1 - smooth(0.5, 0.85, u));
    if (z > 0.5) plot(a, z, pick(P.curl, clamp(v, 0, 0.999)), body * (1 - 0.95 * smooth(0.45, 1, u) * (1 - 0.35 * b)));
  }
  // Foam churned along the foot.
  if (b > 0.45) for (let a = reach * 0.62; a < reach * 1.05 + 9 * b; a += 0.5) {
    const n = noise(q / 4.4 + k, a / 2.6 - p * 60, 375);
    if (n > 0.98 - b * 0.44) plot(a, 0.6 + n * 2.6 * b, P.foam[n > 0.74 ? 3 : n > 0.6 ? 2 : 1]);
  }
  // Crest and throwing lip: a thin sheet that arcs over the face and breaks into fingers.
  const rl = 0.4 * h;
  const thick = (0.9 + 1.7 * b) * smooth(2, 12, h);
  if (b < 0.1 && streak < 0.62) return;
  for (let g = -0.6; g <= lipTip; g += 0.5 / Math.max(2, rl)) {
    for (let d = 0; d <= thick; d += 0.5) {
      const rr = rl + d - thick * 0.5;
      const a = 0.08 * h + rr * Math.sin(g) * (1 + 0.5 * b);
      const z = h - rl + rr * Math.cos(g) + 0.5;
      // Falling water hangs in strands: bright ropes with aqua gaps, brightest along the crest.
      const n = noise(q / 1.9 + g * 0.5 + k * 4, g * 0.9 - p * 40, 376);
      const heavy = noise(q / 7 + k, g * 1.3 - p * 30, 378);
      const v = 0.9 - 0.42 * smooth(0.4, 2.4, g) + (n - 0.5) * 0.66 * smooth(0, 0.8, g) + (heavy - 0.56) * 1.1 * smooth(-0.3, 0.5, g) + (noise(q / 1.25, g * 0.55 - p * 34 + k, 382) - 0.5) * 0.7 * smooth(0.1, 0.7, g) - (d < thick * 0.3 && g > 0.8 ? 0.25 : 0);
      if (noise(q / 1.7, g * 2 + k, 379) > 0.2 + body * 1.2) continue;
      if (g > lipTip - 0.7 && n < 0.45) continue;
      if (z > 0) plot(a, z, v < 0.2 ? P.curl[4] : P.foam[clamp(Math.floor(v * 4.2) - (b < 0.1 ? 1 : 0), 0, 3)]);
    }
  }
}

// Bursts: a plume of soft puffs plus ballistic droplets, thrown from the point on each impact.
function drawBurst(f, S, p, front) {
  const { P } = S;
  for (let k = 0; k < WAVES; k++) {
    const t = frac(sinceWave(p, k) - (HIT * LIFE) / WAVES + 0.004) * BEATS;
    if (t > 3) continue;
    const size = SIZES[k];
    if (!front) {
      const puffs = [];
      for (let j = 0; j < 64; j++) {
        const born = hash(j, k, 381) * 0.42;
        const a = t - born;
        const life = 0.7 + hash(j, k, 382) * 0.9;
        if (a <= 0 || a >= life) continue;
        const u = a / life;
        // A fan of jets: the fastest rise near the middle, the wind leans everything left.
        const fan = hash(j, k, 383) * 2 - 1;
        const vx = fan * 30 - 6;
        const vy = -(26 + 104 * hash(j, k, 384) * (1 - 0.6 * fan * fan)) * (0.35 + 0.65 * size);
        const r = (1.6 + 4.4 * hash(j, k, 385)) * (0.45 + 0.55 * size) * Math.min(1, u * 7) * Math.pow(1 - u, 1.5) + 0.5;
        if (r < 0.8) continue;
        puffs.push([249 + (hash(j, k, 386) - 0.5) * 22 + vx * a - 9 * a * a, 248 + (hash(j, k, 387) - 0.5) * 8 + vy * a + 52 * a * a, r, hash(j, k, 388) * 5]);
      }
      if (puffs.length) drawPlume(f, P.foam, puffs, p);
    }
    for (let j = 0; j < 90; j++) {
      if ((j % 3 === 0) !== front) continue;
      const a = t - hash(j, k, 391) * 0.4;
      const life = 0.9 + hash(j, k, 392) * 1.3;
      if (a <= 0 || a >= life) continue;
      const vx = (hash(j, k, 393) - 0.66) * 74;
      const vy = -(46 + 96 * Math.pow(hash(j, k, 394), 1.4)) * size;
      const x = 246 + (hash(j, k, 395) - 0.5) * 30 + vx * a - 8 * a * a;
      const y = 247 + vy * a + 46 * a * a;
      if (y > 262) continue;
      const c = P.foam[a / life > 0.7 ? 1 : a / life > 0.4 ? 2 : 3];
      put(f, x, y, c);
      if (a / life < 0.45 && j % 4 < 2) {
        put(f, x + 1, y, c);
        put(f, x, y + 1, P.foam[2]);
      }
    }
  }
}

function drawPlume(f, r, puffs, p) {
  let x0 = W;
  let x1 = 0;
  let y0 = H;
  let y1 = 0;
  for (const [x, y, q] of puffs) {
    x0 = Math.min(x0, x - q);
    x1 = Math.max(x1, x + q);
    y0 = Math.min(y0, y - q);
    y1 = Math.max(y1, y + q);
  }
  for (let y = Math.floor(y0); y <= Math.min(262, y1); y++) {
    for (let x = Math.floor(x0); x <= x1; x++) {
      let best = -1;
      let v = 0;
      for (const [cx, cy, q, z] of puffs) {
        const nx = (x + 0.5 - cx) / q;
        const ny = (y + 0.5 - cy) / q;
        const d = 1 - nx * nx - ny * ny;
        if (d <= 0) continue;
        const nz = Math.sqrt(d);
        if (z + nz * q > best) {
          best = z + nz * q;
          v = 0.66 + 0.44 * Math.min(1, q / 5) * (nx * 0.55 - ny * 0.7 + nz * 0.3 - 0.2);
        }
      }
      if (best < 0) continue;
      const tear = noise(x / 3, y / 3.4 + p * 180, 389);
      put(f, x, y, pick(r, clamp(v + (tear - 0.5) * 0.45, 0, 0.999)));
    }
  }
}

// Water draining down ledges after each hit.
const RUNNELS = [[[240, 246], [243, 250], [246, 256]], [[229, 232], [232, 240], [235, 248]], [[218, 240], [220, 248], [223, 258]], [[206, 232], [209, 242], [211, 252]]];
function drawRunnels(f, S, p) {
  for (let k = 0; k < WAVES; k++) {
    const t = frac(sinceWave(p, k) - (HIT * LIFE + 0.1) / WAVES) * BEATS;
    if (t > 4.4) continue;
    RUNNELS.forEach((pts, j) => {
      const at = t - j * 0.18;
      const y0 = pts[0][1];
      const y1 = pts.at(-1)[1];
      const xAt = line(pts.map(([x, y]) => [y, x]));
      const head = y0 + at * 16;
      const tail = y0 + (at - 1.2 - SIZES[k] * 1.4) * 9;
      for (let y = Math.max(y0, Math.ceil(tail)); y <= Math.min(y1, head); y++) {
        const x = xAt(y) + jag(y / 2.4, 401 + j) * 1.2;
        const g = frac(y * 0.23 - p * 60 + j * 0.3);
        put(f, x, y, S.P.foam[g < 0.4 ? 3 : 2]);
        if (g < 0.6) put(f, x + 1, y, S.P.foam[1]);
      }
    });
  }
}

// ---------------------------------------------------------------- beam

const LAMP = { X: ((LX - CX) * Z0) / F, Y: EYE + ((HZ - LAMP_Y) * Z0) / F, Z: Z0 };
const beamMap = new Float32Array(N);
const BEAM = hex("#ffebb6");
const BEAM_FAR = hex("#bfe0dc");
const EMBER = hex("#ffd09a");

// Two opposite beams, two turns per loop. Angle 0 points right, a quarter turn points out to sea.
const beamAngle = (p, i) => TAU * (2 * p + i / 2 + 0.21);

// How squarely a beam faces the viewer, 0..1. Drives the lamp bloom, slowly.
function facing(p) {
  const view = Math.atan2(-LAMP.Z, -LAMP.X);
  let best = 0;
  for (const i of [0, 1]) best = Math.max(best, Math.cos(beamAngle(p, i) - view));
  return Math.pow(clamp(best), 7);
}

function quadFill(pts, v) {
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const [, y] of pts) {
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(H - 1, Math.ceil(y1)); y++) {
    const cy = y + 0.5;
    let a = Infinity;
    let b = -Infinity;
    for (let i = 0; i < 4; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[(i + 1) % 4];
      if ((ay <= cy && by > cy) || (by <= cy && ay > cy)) {
        const x = ax + ((cy - ay) / (by - ay)) * (bx - ax);
        a = Math.min(a, x);
        b = Math.max(b, x);
      }
    }
    for (let x = Math.max(0, Math.ceil(a - 0.5)); x < Math.min(W, Math.ceil(b - 0.5)); x++) {
      const i = y * W + x;
      if (v > beamMap[i]) beamMap[i] = v;
    }
  }
}

// Fills beamMap with the volumetric intensity of the beams on one side of the tower.
function traceBeams(p, away) {
  beamMap.fill(0);
  let any = false;
  for (const i of [0, 1]) {
    const th = beamAngle(p, i);
    const dx = Math.cos(th);
    const dz = Math.sin(th);
    if (dz >= 0 !== away) continue;
    any = true;
    const pts = [];
    for (let s = 7; s < 2600; s *= 1.09) {
      const Z = LAMP.Z + dz * s;
      if (Z < 46) break;
      const X = LAMP.X + dx * s;
      const x = CX + (F * X) / Z;
      const y = HZ + (F * (EYE - LAMP.Y)) / Z;
      const r = (F * (3.4 + s * 0.034)) / Z;
      pts.push([x, y, r, s]);
      if (x < -160 || x > W + 160 || y < -120) break;
    }
    // A straight beam projects to a straight line: one shared direction makes the pieces meet exactly.
    let ux = pts.at(-1)[0] - pts[0][0];
    let uy = pts.at(-1)[1] - pts[0][1];
    const n = Math.hypot(ux, uy) || 1;
    ux /= n;
    uy /= n;
    for (let j = 0; j + 1 < pts.length; j++) {
      const [x0, y0, r0, s0] = pts[j];
      const [x1, y1, r1] = pts[j + 1];
      const I = Math.exp(-s0 / 420) * (away ? 0.96 : 0.82);
      for (const [w, g] of [[1, 0.42], [0.62, 0.7], [0.28, 1]]) {
        quadFill([[x0 - uy * r0 * w, y0 + ux * r0 * w], [x1 - uy * r1 * w, y1 + ux * r1 * w], [x1 + uy * r1 * w, y1 - ux * r1 * w], [x0 + uy * r0 * w, y0 - ux * r0 * w]], I * g);
      }
    }
  }
  return any;
}

// Quantize the beam to a few flat steps whose edges are torn by still haze, then lay it over f.
function applyBeam(f, S, water) {
  const { haze } = S;
  for (let i = 0; i < N; i++) {
    const v = beamMap[i];
    if (v <= 0) continue;
    const q = Math.floor(v * 7 + haze[i]);
    if (q > 0) glow(f, i, q > 3 ? BEAM : BEAM_FAR, Math.min(q, 7) * 0.08);
  }
  if (!water) return;
  // The sea mirrors the beam about the horizon, broken up by the ripples.
  const { h, g } = seaField();
  for (let y = HZ + 1; y < H; y++) {
    const ry = 2 * HZ - y;
    if (ry < 0) break;
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (S.solid[i]) continue;
      const j = (y - HZ - 1) * W + x;
      const sx = clamp(Math.round(x + g[j] * 5), 0, W - 1);
      const sy = clamp(Math.round(ry + h[j] * 3), 0, H - 1);
      if (g[j] < 0.35) continue;
      const v = beamMap[sy * W + sx] * (0.4 + 0.6 * g[j]) * (1 - smooth(36, 78, y - HZ));
      const q = Math.floor(v * 5 + 0.3);
      if (q > 0) f[i] = mix(f[i], S.P.glint[1], Math.min(q, 5) * 0.11);
    }
  }
}

function drawBloom(f, S, p) {
  // Stepped rings with torn edges. The swell of the bloom is slow and shallow, never a flash.
  const k = 0.62 + 0.38 * facing(p);
  const R = 58;
  const steps = Math.round(k * 10) / 10;
  for (let y = LAMP_Y - R; y <= LAMP_Y + R; y++) {
    for (let x = LX - R; x <= LX + R; x++) {
      if (x < 0 || y < 0) continue;
      const i = y * W + x;
      const d = 1 - Math.hypot(x - LX, y - LAMP_Y) / R;
      if (d <= 0) continue;
      const q = Math.floor(d * d * 7 * steps + S.haze[i]);
      if (q > 0) glow(f, i, q > 2 ? BEAM : EMBER, Math.min(q, 6) * 0.058);
    }
  }
}

function drawWarmth(f, S, p) {
  // Lit windows spill onto the wall and turf. Each flickers through three close steps.
  const { info, P } = S;
  info.windows.forEach((w, j) => {
    const flick = Math.round(0.8 * wave(p, 3 + (j % 4), j * 0.31) + 0.7 * wave(p, 11 + j, j * 0.7));
    for (let y = w.y; y < w.y + w.h; y++) {
      for (let x = w.x; x < w.x + w.w; x++) {
        const i = y * W + x;
        if (f[i] === P.window[1] || f[i] === P.window[2] || f[i] === P.window[0]) f[i] = pick(P.window, clamp(0.75 - ((y - w.y) / w.h) * 0.45 + flick * 0.09, 0, 0.999));
      }
    }
  });
}

function warmGround(L, S) {
  // Static light pools, baked into the night layer.
  const pool = (cx, cy, rx, ry, a) => {
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const d = 1 - Math.hypot((x - cx) / rx, (y - cy) / ry);
      if (d <= 0) continue;
      const q = Math.ceil((d + (noise(x / 4, y / 2, 411) - 0.5) * 0.25) * 4);
      if (q > 0) L.tint(x, y, S.P.window[1], q * a);
    }
  };
  pool(48, 190, 16, 7, 0.11);
  pool(68, 190, 12, 8, 0.13);
  pool(82, 189, 12, 6, 0.1);
  pool(48, 176, 13, 11, 0.05);
  pool(81, 175, 13, 11, 0.05);
  pool(48, 159, 8, 8, 0.05);
}

// ---------------------------------------------------------------- boat

function drawBoat(f, S, p) {
  // A ketch tacks to and fro across the bay at her own length every eight seconds. She rounds up at
  // each end, so the hull and sails narrow before they open on the other side.
  const { P, ap, solid } = S;
  const x0 = Math.round(364 + 27 * Math.asin(0.985 * wave(p, 1)));
  // The drawing has its bow to the left. Scale it to -1 when she heads right.
  const heading = -wave(p, 1, 0.25);
  const scale = Math.sign(heading || 1) * Math.max(0.22, smooth(0, 0.34, Math.abs(heading)));
  const across = (dx) => x0 + Math.round(dx * scale);
  const wl = 188;
  const bob = Math.round(0.9 * wave(p, 9, 0.2) + 0.5 * wave(p, 14, 0.6));
  const heel = 0.05 + 0.035 * wave(p, 8, 0.4);
  const base = wl + bob;
  const px = (x, y, c) => {
    const X = across(x - x0 + (base - y) * -heel);
    const i = y * W + X;
    if (X >= 0 && X < W && y < wl + 1 && !solid[i]) f[i] = c;
  };
  const sail = (mx, foot, head, chord, lean, tone) => {
    for (let y = head; y <= foot; y++) {
      const t = (y - head) / (foot - head);
      const w = chord * Math.pow(t, 0.72) + 1;
      const belly = Math.sin(Math.PI * t) * lean;
      for (let k = 0; k <= w; k++) {
        const v = tone + 0.6 - 0.5 * (k / w) + (t > 0.93 ? -0.2 : 0) + ((y - head) % 7 === 5 ? -0.1 : 0);
        px(x0 + mx - k - belly, base - 5 - (foot - y), pick(P.sail, clamp(v, 0, 0.999)));
      }
    }
  };
  // Masts and rigging first, sails over them.
  for (let y = base - 34; y < base - 4; y++) px(x0 + 1, y, P.wood[1]);
  for (let y = base - 24; y < base - 4; y++) px(x0 + 12, y, P.wood[1]);
  sail(0, 24, 0, 11, 2.2, 0.55);
  sail(11, 16, 0, 7, 1.6, 0.42);
  // Jib, coral, ahead of the main.
  for (let k = 0; k < 19; k++) for (let j = 0; j < k * 0.42; j++) px(x0 - 15 + (18 - k) * 0.55 + j * 0.8, base - 6 - (18 - k), P.red[j < k * 0.18 ? 3 : 4]);
  // Hull.
  const hull = ["ggggggggggggggggggggggggggggg", ".hhhhhhhhhhhhhhhhhhhhhhhhhhhl", "..hhhhhhhhhhhhhhhhhhhhhhhhhl.", "...ddddddddddddddddddddddd..."];
  const ink = { g: P.white[4], h: P.door[0], l: P.door[1], d: P.red[1] };
  hull.forEach((row, j) => [...row].forEach((ch, i) => ch !== "." && px(x0 - 13 + i, base - 4 + j, ink[ch])));
  px(x0 - 15, base - 5, P.wood[3]);
  px(x0 - 14, base - 5, P.wood[3]);
  px(x0 - 16, base - 6, P.wood[3]);
  for (let i = 5; i < 9; i++) px(x0 + i, base - 5, P.wood[3]);
  // Pennant.
  for (let i = 0; i < 4; i++) px(x0 - i, base - 34 + Math.round(0.6 * wave(p, 40, i * 0.2)), P.red[3]);
  // Bow wave and wake.
  const water = (x, y, c, a) => {
    const i = y * W + x;
    if (x >= 0 && x < W && !solid[i]) f[i] = mix(f[i], c, a);
  };
  for (let i = -16; i < 34; i++) {
    const n = noise((x0 + i) / 3, wl, 421) + 0.24 * wave(p, 24, i * 0.13);
    if (n > (i < -9 ? 0.2 : i < 15 ? 0.62 : 0.5 + i * 0.012)) water(across(i), wl + (i > 14 ? 1 : 0), P.foam[i < -9 ? 3 : 2], 1);
  }
  // Mirrored sails and hull, broken into dashes that slide with the swell.
  for (let y = 1; y < 17; y++) {
    const slip = Math.round(1.6 * wave(p, 12, y * 0.23));
    const w = y < 4 ? 13 : 11 - y * 0.55;
    for (let i = -Math.round(w); i <= w * 0.9; i++) {
      if (noise((i + 40) / 5, y / 1.2 + 3 * wave(p, 4, y * 0.08), 422) < 0.42 + y * 0.012) continue;
      water(across(i) + slip, wl + 1 + y, y < 4 ? P.door[0] : P.sail[ap === "day" ? 2 : 1], 0.5 - y * 0.018);
    }
  }
  if (ap === "night") {
    // Masthead and stern lamps, with a warm ladder on the water.
    px(x0 + 1, base - 35, P.lens[2]);
    px(x0 + 14, base - 7, P.window[2]);
    px(x0 + 15, base - 7, P.window[1]);
    px(x0 + 14, base - 6, P.window[1]);
    for (let y = 2; y < 16; y += 1) {
      const slip = Math.round(1.4 * wave(p, 13, y * 0.31));
      if ((y + Math.round(wave(p, 6))) % 3 === 0) continue;
      const half = y < 6 ? 1 : 2;
      for (let i = -half; i <= half; i++) water(across(14) + i + slip, wl + y, P.window[y < 6 ? 1 : 0], 0.72 - y * 0.034);
    }
  }
}

// ---------------------------------------------------------------- gulls

const GULL_L = [
  ["k...........k", ".ss.......ss.", "..ss.....ss..", "..sss...sss..", "...swwwwws...", "....wwwwwwo..", ".....www....."],
  [".............", "kk.........kk", ".sss.....sss.", "..ssss.ssss..", "...swwwwws...", "....wwwwwwo..", ".....www....."],
  [".............", ".............", ".............", "kssss...ssssk", ".sssswwwssss.", "....wwwwwwo..", ".....www....."],
  [".............", ".............", ".............", "....swwws....", "..ssswwwsss..", ".sss.wwwwwso.", "ks...www...sk"],
];
const GULL_S = [
  ["k.....k", ".s...s.", "..sws..", "...wo.."],
  [".......", "kss.ssk", "..sws..", "...wo.."],
  [".......", ".......", ".ssws..", "k.sw.sk"],
];
const FLIGHTS = [
  // center, radii, laps, phase, size, wingbeats per loop, day only
  { x: 194, y: 96, ax: 62, ay: 14, laps: 1, ph: 0.02, big: true, beats: 38 },
  { x: 196, y: 44, ax: 52, ay: 10, laps: -1, ph: 0.4, big: true, beats: 41, day: true },
  { x: 222, y: 118, ax: 46, ay: 12, laps: 1, ph: 0.55, big: false, beats: 46 },
  { x: 214, y: 112, ax: 52, ay: 13, laps: 1, ph: 0.47, big: false, beats: 49, day: true },
  { x: 462, y: 110, ax: 34, ay: 9, laps: -1, ph: 0.2, big: false, beats: 47 },
  { x: 472, y: 104, ax: 38, ay: 11, laps: 1, ph: 0.7, big: false, beats: 52, day: true },
];

function drawGulls(f, S, p) {
  for (const g of FLIGHTS) {
    if (g.day && S.ap === "night") continue;
    const a = TAU * (g.laps * p + g.ph);
    const x = Math.round(g.x + g.ax * Math.cos(a) + g.ax * 0.18 * Math.cos(2 * a + 1));
    const y = Math.round(g.y + g.ay * Math.sin(a) + g.ay * 0.5 * Math.sin(2 * a + g.ph * 9));
    const right = -Math.sin(a) * g.laps > 0;
    // Beat for part of the lap, then glide.
    const glide = wave(p, 5, g.ph * 3) > 0.15;
    const set = g.big ? GULL_L : GULL_S;
    const cyc = g.big ? [0, 1, 2, 3, 2, 1] : [0, 1, 2, 1];
    const fr = glide ? (g.big ? 2 : 1) : cyc[Math.floor(frac(p * g.beats + g.ph) * cyc.length)];
    sprite(f, set[fr], x - (g.big ? 6 : 3), y - 3, S.P.gull, !right);
  }
}

const PERCHED = ["...ww.", "..wwwo", ".www..", "swwww.", "kssww.", "...o.."];
const PERCHED_BACK = [".ww...", "owww..", "..www.", ".wwwws", ".wwssk", "..o..."];

// ---------------------------------------------------------------- cloth, smoke, cat

function drawFlag(f, S, p) {
  // A long coral wind pennant streams left from the lookout staff.
  const { P } = S;
  const len = 21;
  for (let k = 0; k < len; k++) {
    const u = k / len;
    const cyc = 28 * p - u * 0.95;
    const dy = Math.round(Math.sin(TAU * cyc) * (0.4 + u * 1.5) + u * 1.6);
    const slope = Math.cos(TAU * cyc);
    const tall = Math.round(8 * (1 - u) + 2);
    for (let j = 0; j < tall; j++) {
      const v = 0.6 + slope * 0.26 * (0.4 + u) + (j === 0 ? 0.16 : j === tall - 1 ? -0.14 : 0);
      put(f, 152 - k, 139 + dy + j + Math.round(u * 3), pick(P.red, clamp(v, 0, 0.999)));
    }
  }
}

function drawLaundry(f, S, p) {
  const { P } = S;
  const sag = (x) => 165 + Math.round(3.2 * Math.sin((Math.PI * (x - 6)) / 28) - ((x - 6) / 28) * 2);
  for (let x = 6; x <= 34; x++) put(f, x, sag(x), P.iron[3]);
  const items = [[9, 6, 8, P.white, 4], [16, 5, 10, P.door.concat(P.white[4]), 1], [22, 4, 7, P.red, 3], [27, 6, 9, P.white, 4]];
  items.forEach(([x0, w, h, r, tone], n) => {
    for (let j = 0; j < h; j++) {
      const u = j / h;
      const push = Math.round(-(0.9 + 0.75 * wave(p, 16, n * 0.27 - u * 0.25) + 0.4 * wave(p, 9, n * 0.2)) * u * h * 0.42);
      for (let i = 0; i < w; i++) {
        const fold = Math.sin(i * 1.9 + n + u * 1.2) > 0.4 ? -1 : 0;
        const tail = n === 1 && j > 6 && i === 2;
        if (tail) continue;
        put(f, x0 + i + push, sag(x0 + i) + 1 + j - Math.round(Math.abs(push) * 0.3 * u), r[clamp(tone + fold, 0, r.length - 1)]);
      }
    }
  });
}

function drawSmoke(f, S, p) {
  // Each puff's age wraps, so the column is continuous across the seam.
  const { P } = S;
  for (const [sx, sy, n, cyc] of [[63, 134, 8, 3], [84, 132, 6, 3]]) {
    for (let j = n - 1; j >= 0; j--) {
      const u = frac(p * cyc + j / n);
      const x = sx - 62 * Math.pow(u, 1.3) + 2.4 * wave(p, 5, u * 1.4 + j * 0.13) * u;
      const y = sy - 26 * Math.pow(u, 0.72) - 3 * u;
      const r = 1.4 + 4.4 * Math.sin(Math.PI * Math.pow(u, 0.75)) * (n > 7 ? 1 : 0.75);
      const a = Math.round((1 - u) * 5) / 5 * 0.72;
      if (a <= 0) continue;
      for (let dy = -Math.ceil(r); dy <= r; dy++) for (let dx = -Math.ceil(r); dx <= r; dx++) {
        const d = (dx * dx) / (r * r) + (dy * dy) / (r * r * 0.72);
        if (d > 1) continue;
        if (noise(dx / 2.4 + j * 9, dy / 2 + 50, 431) < u * 0.55 - 0.1) continue;
        blend(f, Math.round(x) + dx, Math.round(y) + dy, P.smoke[dx + -dy > r * 0.3 ? 2 : dx + -dy < -r * 0.6 ? 0 : 1], a);
      }
    }
  }
}

function drawCat(f, S, p) {
  // The keeper's cat sits on the dry-stone wall and watches the boat.
  const k = S.ap === "day" ? S.P.iron[0] : S.P.rock[0];
  const lit = S.ap === "day" ? S.P.iron[2] : S.P.rock[4];
  const x = 131;
  const y = 175;
  sprite(f, ["....k.k", "....kkl", "....kkk", "...kkl.", "..kkkl.", "..kkkl.", "..kkkk."], x, y, { k, l: lit });
  const t = wave(p, 6, 0.1);
  const tip = Math.round(t * 1.4);
  for (const [dx, dy] of [[1, 6], [0, 7], [-1, 7], [-2, 6]]) put(f, x + dx, y + dy, k);
  put(f, x - 2 + (tip > 0 ? 0 : -1), y + 5, k);
  put(f, x - 2 + tip, y + 4, k);
}

// ---------------------------------------------------------------- scene

const scenes = {};

function scene(ap) {
  if (scenes[ap]) return scenes[ap];
  const P = PAL[ap];
  if (!P) throw new Error(`appearance must be day or night, got ${ap}`);
  const S = { ap, P, info: { windows: [] } };
  S.sky = paintSky(ap, P);
  S.stars = ap === "night" ? makeStars() : [];
  S.far = new Layer();
  paintFar(S.far, P, ap);
  S.stack = new Layer();
  paintStack(S.stack, P, P.sky[ap === "day" ? 9 : 8]);
  S.stack.clean();
  const land = new Layer();
  paintHeadland(land, P);
  land.clean();
  paintCrest(land, P);
  paintPath(land, P);
  const late = []; // grass that overlaps walls painted after the yard
  paintYard(land, P, late);
  paintTower(land, P);
  paintCottage(land, P, S.info);
  for (const blade of late) bent(land, P.grass, ...blade);
  if (ap === "night") warmGround(land, S);
  S.land = land;
  S.bank = new Layer();
  paintBank(S.bank, P);
  S.bank.clean();
  S.flora = makeFlora();
  S.solid = new Uint8Array(N);
  for (let i = 0; i < N; i++) S.solid[i] = land.m[i] | S.stack.m[i] | S.bank.m[i];
  S.sea = makeSeaBase(ap, P);
  S.shore = shoreDistance([HEADLAND_SHORE, STACK_SHORE]);
  S.haze = new Float32Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) S.haze[y * W + x] = noise(x / 7, y / 3.4, 441) * 0.9;
  return (scenes[ap] = S);
}

function renderFrame(ap, phase) {
  if (!Number.isFinite(phase)) throw new TypeError(`phase must be a finite number, got ${phase}`);
  const p = frac(phase);
  const S = scene(ap);
  const { P } = S;
  const night = ap === "night";
  const f = S.sky.slice();
  if (night) {
    drawStars(f, S, p);
    drawMeteor(f, S, p);
  }
  drawCirrus(f, S, p);
  paintOrb(f, ap, P);
  for (const c of farBand(p)) drawCloud(f, c, P.cloudFar, ORB[ap]);
  for (const c of cloudBand(p)) drawCloud(f, c, P.cloud, ORB[ap]);
  S.far.over(f);
  drawSea(f, S, p);
  if (night && traceBeams(p, true)) applyBeam(f, S, true);
  drawBoat(f, S, p);
  S.stack.over(f);
  drawBreakers(f, S, p);
  drawSmoke(f, S, p);
  S.land.over(f);
  drawRunnels(f, S, p);
  drawBurst(f, S, p, false);
  drawBurst(f, S, p, true);
  const face = facing(p);
  drawLantern(f, S, p, face);
  if (night) drawWarmth(f, S, p);
  drawLaundry(f, S, p);
  drawFlag(f, S, p);
  drawCat(f, S, p);
  for (const q of S.flora.tufts) if (q.x < 300) drawTuft(f, P.grass, q, p);
  for (const q of S.flora.far) {
    const r = P[q.kind === "daisy" ? "daisy" : q.kind];
    const dx = gust(p, q.x, q.ph) > 0.78 ? -1 : 0;
    put(f, q.x + dx, q.y - 1, r[q.kind === "daisy" ? 1 : 2]);
    put(f, q.x, q.y, r[q.kind === "daisy" ? 0 : 1]);
  }
  sprite(f, wave(p, 2, 0.3) > 0.35 ? PERCHED_BACK : PERCHED, LX + 13, 57, P.gull);
  if (night) {
    drawBloom(f, S, p);
    if (traceBeams(p, false)) applyBeam(f, S, false);
  }
  drawGulls(f, S, p);
  S.bank.over(f);
  const plants = [...S.flora.tufts.filter((q) => q.x >= 300).map((q) => [q, drawTuft, P.grass]), ...S.flora.near.map((q) => [q, drawFlower, P])];
  plants.sort((a, b) => a[0].y - b[0].y);
  for (const [q, draw, r] of plants) draw(f, r, q, p);
  return f;
}

export function renderRGB(appearance, phase) {
  const f = renderFrame(appearance, phase);
  const out = Buffer.allocUnsafe(N * 3);
  for (let i = 0; i < N; i++) {
    out[i * 3] = f[i] >> 16;
    out[i * 3 + 1] = (f[i] >> 8) & 255;
    out[i * 3 + 2] = f[i] & 255;
  }
  return out;
}

// ---------------------------------------------------------------- CLI

function png(rgb, s) {
  const w = W * s;
  const raw = Buffer.alloc((w * 3 + 1) * H * s);
  for (let y = 0; y < H * s; y++) {
    const o = y * (w * 3 + 1) + 1;
    for (let x = 0; x < w; x++) rgb.copy(raw, o + x * 3, (Math.floor(y / s) * W + Math.floor(x / s)) * 3, (Math.floor(y / s) * W + Math.floor(x / s)) * 3 + 3);
  }
  const chunk = (type, data) => {
    const b = Buffer.alloc(12 + data.length);
    b.writeUInt32BE(data.length, 0);
    b.write(type, 4, "ascii");
    data.copy(b, 8);
    b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)) >>> 0, 8 + data.length);
    return b;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(H * s, 4);
  head[8] = 8;
  head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

function check(appearances) {
  const n = SECONDS * 30;
  const report = {};
  for (const ap of appearances) {
    const first = renderRGB(ap, 0);
    let prev = first;
    const changed = [];
    const luma = [];
    for (let i = 1; i <= n; i++) {
      const cur = renderRGB(ap, i / n);
      let c = 0;
      let s = 0;
      for (let k = 0; k < cur.length; k += 3) {
        if (cur[k] !== prev[k] || cur[k + 1] !== prev[k + 1] || cur[k + 2] !== prev[k + 2]) c++;
        s += 0.2126 * cur[k] + 0.7152 * cur[k + 1] + 0.0722 * cur[k + 2];
      }
      changed.push((c / N) * 100);
      luma.push(s / N);
      prev = cur;
    }
    const steps = luma.map((v, i) => Math.abs(v - luma[(i + n - 1) % n]));
    report[ap] = {
      loopIdentical: prev.equals(first),
      repeatable: renderRGB(ap, 0).equals(first),
      changedPctAvg: +(changed.reduce((a, b) => a + b) / n).toFixed(2),
      changedPctMax: +Math.max(...changed).toFixed(2),
      changedPctAtSeam: +changed.at(-1).toFixed(2),
      lumaRange: [+Math.min(...luma).toFixed(2), +Math.max(...luma).toFixed(2)],
      lumaMaxStep: +Math.max(...steps).toFixed(3),
      lumaStepAtSeam: +steps.at(-1).toFixed(3),
    };
  }
  return report;
}

if (import.meta.main) {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === "previews") for (const ap of ["day", "night"]) writeFileSync(new URL(`${ap}.png`, import.meta.url), png(renderRGB(ap, Number(arg ?? 0)), 2));
  else if (cmd === "raw") for (let i = 0; i < SECONDS * 30; i++) process.stdout.write(renderRGB(arg, i / (SECONDS * 30)));
  else if (cmd === "check") console.log(JSON.stringify(check(arg ? [arg] : ["day", "night"]), null, 2));
  else {
    console.error("usage: node lighthouse.mjs previews [phase] | raw day|night | check [day|night]");
    process.exitCode = 2;
  }
}
