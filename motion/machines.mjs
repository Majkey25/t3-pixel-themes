// Hand-painted layers for four machine worlds: signal-city, lunar-relay, prism-rift, ember-foundry.
//
// enhance(slug, canvas, mode, t) repaints one 384x216 frame in place. Still art is painted once per
// slug and mode, then reused. Everything that moves is a function of the loop phase t: whole-cycle
// sines, patterns that turn into their neighbour, or events that start and end invisible. The phase
// is wrapped first, so t = 1 equals t = 0.
import { canvas, mix, phase, sine } from "./pixel.mjs";

const W = 384;
const H = 216;
const TAU = Math.PI * 2;

// ---------------------------------------------------------------- tools

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, v) => {
  const k = clamp((v - a) / (b - a));
  return k * k * (3 - 2 * k);
};
// Rises over [a, b], holds, falls over [c, d].
const gate = (v, a, b, c, d) => smooth(a, b, v) * (1 - smooth(c, d, v));

// Covers 0 to 1 at an even pace, with a soft start and stop that each take the share e.
const cruise = (v, e = 0.15) => {
  const k = clamp(v);
  if (k > 0.5) return 1 - cruise(1 - k, e);
  return (k < e ? (k * k) / (2 * e) : k - e / 2) / (1 - e);
};

// Holds a phase for a few frames, to save bytes where one step moves less than a pixel or a shade.
// steps must divide the 1080 frames of the loop, or the motion judders.
const hold = (t, steps) => Math.floor(t * steps + 1e-6) / steps;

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
  fx *= fx * (3 - 2 * fx);
  fy *= fy * (3 - 2 * fy);
  return lerp(lerp(hash(ix, iy, s), hash(ix + 1, iy, s), fx), lerp(hash(ix, iy + 1, s), hash(ix + 1, iy + 1, s), fx), fy);
}

// Straight-edged 1D noise in [-1, 1] for broken rock outlines.
const jag = (v, s) => {
  const i = Math.floor(v);
  return lerp(hash(i, 7, s), hash(i + 1, 7, s), v - i) * 2 - 1;
};

// Voronoi cell: [id, distance to the crack, offset from the cell centre].
function facet(x, y, s) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let d1 = 9;
  let d2 = 9;
  let id = 0;
  let ox = 0;
  let oy = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const dx = x - ix - i - hash(ix + i, iy + j, s);
    const dy = y - iy - j - hash(ix + i, iy + j, s + 1);
    const d = dx * dx + dy * dy;
    if (d < d1) {
      d2 = d1;
      d1 = d;
      id = hash(ix + i, iy + j, s + 2);
      ox = dx;
      oy = dy;
    } else if (d < d2) d2 = d;
  }
  return [id, Math.sqrt(d2) - Math.sqrt(d1), ox, oy];
}

const knots = (pts) => (x) => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) {
    const [a, b] = [pts[i - 1], pts[i]];
    return lerp(a[1], b[1], (x - a[0]) / (b[0] - a[0]));
  }
  return pts.at(-1)[1];
};

// Hand-set marks along an edge: [start, length, offset]. The edge stays put between them.
const still = () => 0;
const marks = (list) => (v) => {
  for (const [at, n, d] of list) if (v >= at && v < at + n) return d;
  return 0;
};
// Uneven cells in a fixed order, repeated: [index, offset inside, size].
const cells = (sizes) => {
  const sum = sizes.reduce((a, b) => a + b);
  return (v) => {
    const turn = Math.floor(v / sum);
    let rest = v - turn * sum;
    let i = 0;
    while (rest >= sizes[i]) rest -= sizes[i++];
    return [turn * sizes.length + i, rest, sizes[i]];
  };
};

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16 - 0.5);
const dither = (x, y) => BAYER[(y & 3) * 4 + (x & 3)];
const R = (s) => s.split(" ").map((c) => parseInt(c, 16));
const pick = (r, v) => r[clamp(Math.floor(v * r.length), 0, r.length - 1)];
const tone = (r, v, x, y, d = 1) => pick(r, v + (dither(x, y) * d) / r.length);

// A transparent canvas. KEY never appears in a palette.
const KEY = 0x010203;
function layer() {
  const rgb = new Uint8Array(W * H * 3);
  for (let i = 0; i < rgb.length; i += 3) rgb.set([1, 2, 3], i);
  return canvas(rgb, W, H);
}
function bake(l) {
  const at = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = l.get(x, y);
    if (c !== KEY) at.push(x, y, c);
  }
  return Int32Array.from(at);
}
function stamp(c, baked, dx = 0, dy = 0) {
  for (let i = 0; i < baked.length; i += 3) c.set(baked[i] + dx, baked[i + 1] + dy, baked[i + 2]);
}

const cache = new Map();
function once(key, make) {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}

// Fill a polygon. shade(x, y) returns a color, or null to leave the pixel.
function poly(c, pts, shade) {
  const ys = pts.map((p) => p[1]);
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(H - 1, Math.ceil(Math.max(...ys))); y++) {
    const hit = [];
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[(i + 1) % pts.length];
      if (ay <= y + 0.5 !== by <= y + 0.5) hit.push(ax + ((y + 0.5 - ay) / (by - ay)) * (bx - ax));
    }
    hit.sort((a, b) => a - b);
    for (let i = 0; i + 1 < hit.length; i += 2) for (let x = Math.ceil(hit[i] - 0.5); x < hit[i + 1] - 0.5; x++) {
      const col = typeof shade === "number" ? shade : shade(x, y);
      if (col != null) c.set(x, y, col);
    }
  }
}

// Soft light in four steps, so it stays pixel art.
function glow(c, x, y, r, color, a, squash = 1) {
  const ry = r * squash;
  for (let j = -Math.ceil(ry); j <= ry; j++) for (let i = -Math.ceil(r); i <= r; i++) {
    const d = Math.hypot(i / r, j / ry);
    if (d < 1) c.set(x + i, y + j, color, (a * Math.ceil((1 - d) * 4 + dither(Math.round(x + i), Math.round(y + j)) * 0.9)) / 4);
  }
}

// Broad brushed sky: horizontal strokes over a vertical ramp.
function brushSky(L, ramp, bottom, seed, streak = 0.12) {
  for (let y = 0; y < bottom; y++) for (let x = 0; x < W; x++) {
    const v = clamp(y / bottom + (noise(x / 46, y / 2.4, seed) - 0.5) * streak + (noise(x / 17, y / 1.3, seed + 1) - 0.5) * streak * 0.5, 0, 0.999);
    const i = Math.floor(v * (ramp.length - 1) * 2) / 2;
    L.set(x, y, mix(ramp[Math.floor(i)], ramp[Math.ceil(i)], i % 1));
  }
}

// Clouds keep their place. Each puff grows, drifts downwind and dissolves on its own clock, so the
// bank billows and its texture travels, but no whole cloud has to cross the sky.
function cloudBank(seed, { gap, y, w, h, n = 34, dir = 1, reach = 36 }) {
  const slot = (i) => {
    const big = 0.7 + 0.3 * hash(i, 0, seed);
    return Array.from({ length: n }, (_, j) => {
      const small = j / n > 0.45;
      const u = hash(j, i * 31 + 1, seed) * 2 - 1;
      const env = Math.pow(1 - u * u, 0.6) * (0.5 + 0.5 * noise(u * 2.2 + 9, i, seed + 1)) * big;
      const r = h * (small ? 0.1 + 0.09 * hash(j, i, seed + 2) : 0.2 + 0.15 * hash(j, i, seed + 2)) * (0.6 + env * 0.5) + 1.3;
      const lift = small ? 0.45 + 0.3 * hash(j, i, seed + 3) : hash(j, i, seed + 3) * 0.85;
      return [u * w * 0.5 * (0.7 + big * 0.35), -lift * Math.max(0, h * env - r * (small ? 0.3 : 1)), r, small ? h * 0.25 : (1 - lift) * h * 0.4];
    });
  };
  const last = Math.ceil((W + w) / gap) + 2;
  const slots = Array.from({ length: last + 1 }, (_, i) => slot(i));
  const z = new Float32Array(W * H);
  const s = new Float32Array(W * H);
  return (c, ramp, t, lx, alpha = 1) => {
    for (let k = 0; k <= last; k++) {
      const cx = (k - 1) * gap;
      const x0 = clamp(cx - w, 0, W);
      const x1 = clamp(cx + w, 0, W);
      const y0 = clamp(Math.floor(y - h * 1.8), 0, H);
      const y1 = Math.min(H - 1, y + 2);
      for (let j = y0; j <= y1; j++) z.fill(-1, j * W + x0, j * W + x1);
      const side = clamp((lx - cx) / 110, -0.8, 0.8);
      for (let q = 0; q < n; q++) {
        const [home, top, full, pz] = slots[k][q];
        const age = phase(t, 1, hash(q, k, seed + 4));
        const go = dir * reach * (age - 0.5);
        const px = home + go;
        // Rising as it grows keeps a young puff attached to the bank.
        const grown = gate(age, 0, 0.3, 0.7, 1);
        const pr = full * grown;
        const py = top * (0.5 + 0.5 * grown);
        if (pr < 0.5) continue;
        for (let j = Math.max(y0, Math.floor(y + py - pr)); j <= Math.min(y1, y + py + pr); j++) {
          for (let x = Math.max(x0, Math.floor(cx + px - pr)); x < Math.min(x1, cx + px + pr); x++) {
            const nx = (x + 0.5 - cx - px) / pr;
            const ny = (j + 0.5 - y - py) / pr;
            const d = 1 - nx * nx - ny * ny;
            const i = j * W + x;
            if (d <= 0 || pz + Math.sqrt(d) * pr <= z[i]) continue;
            z[i] = pz + Math.sqrt(d) * pr;
            const lit = nx * side - ny * 0.75 + (noise((x - cx - go + 400) / 5, j / 3.2, 62) - 0.5) * 0.5;
            s[i] = 0.22 + 0.42 * clamp((y - j) / h) + 0.36 * smooth(0.25, 0.8, lit) - 0.14 * smooth(0.25, 0.9, -lit);
          }
        }
      }
      for (let j = y0; j <= y1; j++) for (let x = x0; x < x1; x++) {
        const i = j * W + x;
        if (z[i] < 0 || (j > y - 3 && noise((x - cx + 400) / 7, j / 1.3, 61) < (j - y + 4) / 7)) continue;
        c.set(x, j, pick(ramp, clamp(s[i], 0, 0.999)), alpha);
      }
    }
  };
}

// Rock between a top line and a bottom line: big facets, small chips, cracks, bedding and a lit crown.
function rock(L, ramp, x0, x1, topAt, botAt, o = {}) {
  const { seed = 1, light = 1, base = 0.42, size = 13, crown = 0.26, depth = 0.3, bed = 14, under = 0, tall = 1.5 } = o;
  for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) {
    const top = topAt(x) + jag(x / 4.5, seed) * 1.6 + jag(x / 1.8, seed + 9) * 0.7;
    const bot = botAt(x);
    for (let y = Math.max(0, Math.round(top)); y <= Math.min(H - 1, bot); y++) {
      const bend = jag(y / (size * 0.7), seed + 5) * 0.35;
      const [id, crack, ox, oy] = facet((x + y * 0.34) / size + bend, (y - x * 0.24) / (size * tall), seed + 3);
      const [id2, crack2] = facet((x - y * 0.3) / (size * 0.4), y / (size * 0.5), seed + 7);
      const u = x / (size * 1.7) + jag(y / (size * 1.3), seed + 13) * 0.4;
      const plane = jag(u + 0.12, seed + 15) - jag(u - 0.12, seed + 15);
      let v = base + (id - 0.5) * 0.32 + clamp(plane * light, -0.4, 0.4) * 0.42 + (ox * light - oy) * 0.09 + (id2 - 0.5) * 0.2;
      v -= depth * smooth(0, 46, y - top);
      const split = noise(x / 9, y / 9, seed + 17);
      if (crack < 0.05 + split * 0.05) v -= split > 0.35 ? 0.2 : 0.06;
      else if (crack < 0.16 && ox * light - oy > 0.1) v += 0.11;
      if (crack2 < 0.09) v -= 0.06;
      if (under && bot - y < 1.6) v += under;
      else if (under && bot - y < 5) v += under * 0.4;
      const strata = phase((y - x * 0.14 + jag(x / 9, seed + 11) * 2.4) / bed);
      if (strata < 0.08) v += 0.1;
      else if (strata > 0.92) v -= 0.1;
      if (y - top < 1.2) v += crown;
      else if (y - top < 3.2) v += crown * 0.45;
      L.set(x, y, tone(ramp, clamp(v, 0, 0.999), x, y, 0.45));
    }
  }
}

// Loose dust or ash banked against a wall: a crest line down to a floor.
function drift(L, ramp, crest, floor, seed) {
  const top = knots(crest);
  for (let x = crest[0][0]; x <= crest.at(-1)[0]; x++) for (let y = Math.round(top(x)); y <= floor; y++)
    L.set(x, y, tone(ramp, clamp(0.72 - (y - top(x)) * 0.08 + (hash(x >> 1, y, seed) - 0.5) * 0.18, 0, 0.99), x, y, 0.6));
}
function boulder(L, ramp, x, y, w, h) {
  for (let j = 0; j < h; j++) {
    const a = j === 0 ? 1 + (w > 5 ? 1 : 0) : j === h - 1 ? 0 : (x + j) % 2;
    const b = j === 0 ? w - 2 : w - (j === 1 ? 1 : 0);
    for (let i = a; i < b; i++) L.set(x + i, y + j, pick(ramp, clamp(0.78 - j * 0.15 - (i < w / 3 ? 0.16 : 0) - ((i * 3 + j) % 7 === 0 ? 0.12 : 0), 0, 0.99)));
  }
}
// A slack line between two points.
function cable(L, x1, y1, x2, y2, slack, col) {
  const n = Math.ceil(Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1) + slack * 2));
  for (let i = 0; i <= n; i++) L.set(lerp(x1, x2, i / n), lerp(y1, y2, i / n) + 4 * slack * (i / n) * (1 - i / n), col);
}

// A leafy or flowering clump. Tips lean with the wind, roots stay put.
function makeTufts(seed, n, place) {
  return Array.from({ length: n }, (_, i) => {
    const [x, y, hgt] = place(hash(i, 1, seed), hash(i, 2, seed), i);
    return { x, y, h: hgt * (0.6 + 0.7 * hash(i, 3, seed)), k: hash(i, 4, seed), lean: (hash(i, 5, seed) - 0.5) * 0.9, ph: hash(i, 6, seed) };
  }).sort((a, b) => a.y - b.y);
}
function drawTufts(c, tufts, green, blooms, t, wind = 1.6) {
  for (const q of tufts) {
    const sway = (sine(t, 5, -q.x / 90) * 0.7 + sine(t, 11, q.ph) * 0.3) * wind;
    let x = q.x;
    for (let i = 0; i <= q.h; i++) {
      const k = i / q.h;
      x = q.x + q.lean * i + sway * k * k;
      c.set(x, q.y - i, pick(green, clamp(0.12 + k * 0.72 + (q.k - 0.5) * 0.24, 0, 0.999)));
      if (i % 3 === 1 && k < 0.8) c.set(x + (i % 2 ? 1 : -1), q.y - i, pick(green, clamp(0.3 + k * 0.5, 0, 0.99)));
    }
    if (q.k > 0.68) {
      const b = blooms[Math.floor(q.ph * blooms.length)];
      const y = q.y - q.h;
      c.set(x, y - 1, b[2]);
      c.set(x - 1, y, b[1]);
      c.set(x + 1, y, b[1]);
      c.set(x, y, b[2]);
      c.set(x, y + 1, b[0]);
    }
  }
}

// People, 4 x 8 pixels, on a four-step walk.
const WALK = [
  [" hh ", " hf ", " cc ", "ccca", " cc ", " ll ", "l l ", "l  l"],
  [" hh ", " hf ", " cc ", " cca", " cc ", " ll ", " ll ", " l  "],
  [" hh ", " hf ", " cc ", "acc ", " cc ", " ll ", " ll ", "l  l"],
  [" hh ", " hf ", " cc ", " ca ", " cc ", " ll ", " l  ", " l  "],
];
// One cycle is two steps of three pixels. Driven by distance, the feet hold their ground.
const stride = (d) => WALK[Math.floor(phase(d / 6) * 4)];
const STAND = [" hh ", " hf ", " cc ", " ccc", " cc ", " ll ", " ll ", " ll "];

// ---------------------------------------------------------------- signal city

const CITY = {
  light: {
    sky: R("58abbd 68b6c2 7cc2c7 93cdcb acd8cf c5e2d2 dbe9d2 ecebc8 f7e2b5 fcd3a0 fbc391"),
    cloud: R("93b3bf aec6c8 cbd8cd e6e4cf f7f0d8 fffbe9"),
    orb: 0xfffbea,
    halo: 0xfff0c0,
    far: R("93bcbf a2c7c4 b6d2c8 cbdecd e0e7cd"),
    mid: R("5f9298 6fa1a2 86b3ae a0c4b7 bfd6c1 dfe5c8"),
    stone: R("2d4a52 41646a 5b8079 7c9b8c a2b79f c7cfb0 e6e2c4 fbf4db"),
    green: R("234650 315d62 457874 5f948a 83afa0 abc8b2 d2dec2 f0eed2"),
    brick: R("43303a 623f42 88544a ab6e55 c88d69 dfae87 f1d0a8"),
    glass: R("1d4655 285d6b 387884 53969b 79b4b1 a4d0c5 d2e8d5"),
    trim: R("33525a 7d9b91 c6d1b6 f4eed3"),
    iron: R("1c333c 2c4a52 47686b 79968f b4c3ac"),
    copper: R("6a4035 9f6240 cf955a f4cd8c"),
    wood: R("4b3438 734e41 9f7050 c99a6a"),
    leaf: R("1f4d47 2f6a54 4d8a5c 78a862 abc46e dbdc8a"),
    water: R("1f5d6b 2c7280 3e8a92 5aa3a4 7fbcb3 abd3c0 dbe7c7 fbeec4"),
    screen: R("123038 1b4a4f 2f7e74 58b99a a6f0c4"),
    pulse: 0xcffff0,
    signal: 0x1e7a70,
    lamp: 0xffe2a0,
    roll: R("c7bda5 e6dcc0 fbf3da"),
    quay: R("3b4a55 556a6e 758984 9aa795 c2c6a6 e5debd"),
    blooms: [R("b0405a de6a74 ffb0a0"), R("c98a30 f2bf4a ffe894"), R("c9c4bd f5efdc ffffff")],
  },
  dark: {
    sky: R("030817 050d1f 071428 0a1d33 0d293f 11384b 174b57 206063 30786e 4a937e"),
    cloud: R("0b1f36 11304f 1b4566 2a5e7c 46829a 82b4b8"),
    orb: 0xf2f7dc,
    halo: 0x9fe0c8,
    far: R("0b2537 0e2d40 13394a 1a4853 25605f"),
    mid: R("071a2b 0a2234 0f2e40 163e4c 20555a 337a70"),
    stone: R("060f1d 0a1a2a 102938 193c49 25525a 3b7470 689f8c a9d1ad"),
    green: R("050f1c 091b2a 0e2a38 164049 215759 377a70 63a68a a4d5aa"),
    brick: R("0b0b1a 171626 262235 3a3044 55444f 7d6763 b0987f"),
    glass: R("050f1d 081b2c 0d2c3d 144050 1e5963 34807d 66b19c"),
    trim: R("0a1928 1d3f4c 3f7473 86b89c"),
    iron: R("030914 07131f 10222f 21404b 45706f"),
    copper: R("1c2a35 2b5a58 3f9581 7fe6b8"),
    wood: R("0f0f1c 1d1a29 33293a 544452"),
    leaf: R("06182a 0a2a35 124340 206050 3f8564 7ab587"),
    water: R("030b1a 06152a 0a2238 103448 184b59 28696a 4a9583 96d3a8"),
    screen: R("04121c 08262f 10514f 27a07f 8dffc4"),
    pulse: 0xd8ffe6,
    signal: 0x3fdca0,
    lamp: 0xffc873,
    roll: R("37616a 6a9c95 b6dcc0"),
    quay: R("060d1b 0d1b2b 182d3c 28454f 426562 6e9180"),
    blooms: [R("3c2448 7a3d62 c26a80"), R("4d4a3a 96834c e0c878"), R("3c5566 7da0a0 cfe6cc")],
  },
};
const GLASS_LIT = R("e08a4a ffb65e ffd488 fff0be");

// One wall on uneven bays and floors. left and right push single courses of the outline in or out,
// sag bends the floor lines, plan names the odd windows: x walled up, b blind, a awning, p plants.
function wall(L, P, o, live) {
  const { x, w, y, h, ramp, v: base, style, seed, dark, dens = 0.34, cols, rows, sag = still, lean = still, left = still, right = still, plan = [], bare = [] } = o;
  const bay = cells(cols);
  const floor = cells(rows);
  for (let j = 0; j < h; j++) for (let i = left(j); i < w + right(j); i++) {
    const X = x + i + Math.round(lean(j));
    const Y = y + j;
    const [cx, a, cw] = bay(i);
    const [cy, b, fh] = floor(Math.max(0, j + Math.round(sag(i))));
    const kind = plan[cy]?.[cx] ?? "#";
    const id = hash(cx, cy, seed);
    const on = dark && id < dens;
    const lamp = () => pick(GLASS_LIT, clamp(0.25 + hash(cx, cy, seed + 4) * 0.6 + (b < 3 ? 0.14 : -0.1)));
    const pane = (k = 0) => pick(P.glass, clamp((dark ? 0.16 : 0.2) + id * 0.22 + k, 0, 0.99));
    const course = Y >> 1;
    const brick = (hash((X + (course & 1) * 2) >> 2, course, seed + 5) < 0.2 ? -0.1 : hash((X + (course & 1) * 2) >> 2, course, seed + 6) < 0.12 ? 0.1 : 0);
    let v = base + 0.1 - (0.24 * j) / h + (noise(X / 6, Y / 14, seed) - 0.5) * 0.16;
    let col = null;
    // Where render has fallen away the old brick shows.
    const worn = bare.some(([bx, by, rx, ry]) => Math.max(Math.abs(i - bx) / rx, Math.abs(j - by) / ry) + (hash(i >> 2, (j / 3) | 0, seed + 20) - 0.5) * 0.55 < 0.9);
    if (worn) v += brick * 1.4 + (Y % 3 === 0 ? -0.1 : 0);
    if (style === "deco") {
      if (a < 2) v += a ? 0.02 : 0.15;
      else if (b < fh - 2 && j > 2) {
        if (kind === "x") v -= 0.12 - brick;
        else if (kind === "b" && b < 3) col = pick(P.trim, b === 2 ? 0.3 : 0.62);
        else col = on ? lamp() : pane(b === 0 ? -0.12 : a === 2 && b === 1 ? 0.42 : a + b === cw ? 0.2 : 0);
      } else v += b === fh - 2 ? -0.24 : -0.1;
      if (kind === "p" && b >= fh - 3 && a > 1) col = pick(P.leaf, 0.3 + hash(X, Y, seed) * 0.6);
    } else if (style === "glass") {
      const sheen = phase((X * 0.8 + Y * 0.62 + seed * 7) / 46);
      const g = base - 0.06 + (sheen < 0.2 ? 0.26 : sheen < 0.3 ? 0.13 : 0) + (id - 0.5) * 0.22 - (0.2 * j) / h;
      if (b === fh - 1) v -= 0.16;
      else if (a === 0) v = g + 0.16;
      else if (kind === "p") col = pick(P.leaf, clamp(0.2 + hash(X, Y, seed) * 0.5 + (b === 0 ? 0.3 : 0), 0, 0.99));
      else if (kind === "b" && b < 2) col = pick(P.trim, 0.6);
      else col = on ? lamp() : pick(P.glass, clamp(g + (b === 0 ? -0.08 : 0), 0, 0.99));
    } else if (style === "brick") {
      if (!worn) v += brick;
      if (a > 1 && a < cw - 1 && b > 1 && b < fh - 1 && j > 3) {
        if (b === 2) v += 0.2 + (a === 2 ? 0.1 : 0);
        else if (b === fh - 2) v += 0.26;
        else if (kind === "x") v -= 0.16;
        else col = on ? lamp() : pane(b === 3 ? -0.12 : a === 2 ? 0.34 : hash(cx, cy, seed + 8) < 0.4 && b < 5 ? 0.5 : 0);
        if (kind === "b" && b === 3) col = P.trim[2];
        if (col && a === 4 && b > 3 && !on) col = pane(-0.1);
        if (kind === "p" && b >= fh - 3) col = pick(P.leaf, 0.35 + hash(X, Y, seed) * 0.6);
      } else if (b === fh - 1 && a > 1 && a < cw - 1) v -= 0.14;
      if (kind === "a" && (b === 1 || b === 2) && a > 0) col = (a + b) % 3 === 0 ? P.trim[3] : P.blooms[0][b === 1 ? 1 : 0];
    } else {
      // Flats: balcony slab, railing, a door behind it.
      if (b === fh - 1) v += 0.24;
      else if (b === 0) v -= 0.22;
      else if (a > 1 && a < cw - 1) {
        if (b < fh - 4) col = kind === "x" ? null : on ? lamp() : pane(b === 1 ? -0.1 : a === 2 ? 0.3 : 0);
        else col = a % 2 ? pick(P.trim, 0.3) : on ? mix(lamp(), P.trim[0], 0.4) : pane(0.05);
        if (b === fh - 4) col = kind === "a" ? P.blooms[1][1] : P.trim[1];
        if (kind === "b" && b < 3) col = P.trim[2];
        if (kind === "p" && b > fh - 5 && hash(X, Y, seed + 9) < 0.72) col = tone(P.leaf, 0.3 + hash(X, Y, seed) * 0.6, X, Y);
      } else v += a === 0 ? 0.1 : -0.04;
    }
    if (j < 2) v -= 0.18;
    // Rain has run down from sills and ledges for years.
    if (!col && hash(X, cy, seed + 21) < 0.16 && b < 4) v -= 0.09;
    const fill = tone(ramp, clamp(v, 0, 0.999), X, Y, 0.4);
    L.set(X, Y, col ?? (worn ? mix(fill, tone(P.brick, clamp(v, 0, 0.999), X, Y, 0.4), 0.42) : fill));
    // Remember the top-left pixel of a few panes that switch during the loop.
    if (live && kind === "#" && a === (style === "glass" ? 1 : 2) && b === (style === "brick" ? 3 : 1) && j > 4 && hash(cx, cy, seed + 12) < 0.07)
      live.push({ x: X, y: Y, w: Math.min(cw - 2, style === "glass" || style === "brick" ? 3 : 4), h: Math.min(fh - 3, style === "glass" ? 3 : 4), ph: hash(cx, cy, seed + 13), col: pick(GLASS_LIT, 0.4 + 0.5 * id) });
  }
}

// Front wall, the wall that faces the light, and a roof line drawn as [offset, height] points.
// side: +1 lit wall on the right.
function building(L, P, o, live) {
  const { x, w, y, side, depth, base = 152, roof, outer = still, lean = still } = o;
  const sx = side > 0 ? x + w : x - depth;
  // The far edge of the lit wall carries the visible outline.
  wall(L, P, { ...o, x: sx, w: depth, h: base - y, v: o.v + 0.3, seed: o.seed + 40, dens: (o.dens ?? 0.34) * 0.7, plan: [], bare: [], cols: o.sideCols ?? [depth], sag: (i) => (side > 0 ? -i : i - depth) * 0.22, left: side > 0 ? still : (j) => -outer(j), right: side > 0 ? outer : still }, null);
  wall(L, P, { ...o, h: base - y }, live);
  const edge = side > 0 ? x + w - 1 : x;
  for (let j = y; j < base; j++) if ((j * 7) % 11 > 1) L.set(edge + Math.round(lean(j - y)), j, pick(o.ramp, 0.9), 0.5);
  const from = side > 0 ? -1 : -depth - 1;
  const top = knots(roof);
  for (let i = from; i <= from + w + depth + 1; i++) {
    const h = Math.round(top(i));
    const lit = side > 0 ? i >= w : i < 0;
    const X = x + i + Math.round(lean(0));
    const low = Math.round((o.sag ?? still)(clamp(i, 0, w))) ? 0 : 1;
    for (let j = low; j <= h; j++) {
      const joint = (i * 5 + j * 3) % 17 === 0 ? -0.16 : 0;
      L.set(X, y - j, pick(o.ramp, j === h ? ((i + o.seed) % 13 === 4 ? 0.7 : 0.93) : clamp((lit ? 0.78 : 0.5) + joint - (j === 1 ? 0.1 : 0))));
    }
    const gone = (i * 7 + o.seed) % 19 < 3;
    if (!gone) L.set(X, y + 1 - low, pick(o.ramp, (i + o.seed) % 11 < 4 ? 0.24 : 0.1));
  }
}

function waterTower(L, P, x, y) {
  const s = x < 200 ? 1 : -1;
  for (const [a, b] of [[-5, -4], [0, 1], [5, 3]]) L.line(x + a, y, x + b, y - 7, P.iron[1]);
  L.line(x - 4, y - 1, x + 3, y - 6, P.iron[2]);
  L.line(x + 4, y - 2, x - 3, y - 5, P.iron[1]);
  const plank = [9, 10, 10, 11, 10, 10, 9, 10, 10, 11, 9];
  for (let i = -5; i <= 5; i++) for (let j = 0; j < plank[i + 5]; j++) {
    const v = 0.35 + (i / 5) * 0.3 * s + (hash(i, 1, 5) - 0.5) * 0.26;
    const hoop = j === 2 + (i > 2 ? 1 : 0) || j === 7;
    L.set(x + i, y - 7 - j - (i === 4 ? 1 : 0), hoop ? P.iron[1] : pick(P.wood, clamp(v, 0, 0.99)));
  }
  // The cone settled to one side and lost a shingle.
  for (const [j, a, b] of [[0, -7, 6], [1, -6, 6], [2, -4, 5], [3, -3, 3], [4, -1, 3], [5, 0, 1], [6, 1, 1]])
    for (let i = a; i <= b; i++) if (!(j === 1 && i === 4)) L.set(x + i, y - 17 - j, pick(P.wood, clamp((i * s) / 14 + 0.45 + ((i + j) % 3 === 0 ? -0.12 : 0))));
}

// Rooftop plant: slumped top, uneven louvres, a bent pipe.
function roofBox(L, r, x, y, w, h, v = 0.45) {
  for (let i = 0; i < w; i++) {
    const up = h + (i < w * 0.4 ? 0 : -1);
    for (let j = 0; j < up; j++) L.set(x + i, y - 1 - j, pick(r, j === up - 1 ? 0.9 : j % 2 && i > 0 && i < w - 1 && (i + j) % 7 ? v - 0.22 : v));
  }
  L.line(x + w - 2, y - h, x + w - 2, y - h - 3, pick(r, 0.3));
  L.line(x + w - 2, y - h - 3, x + w + 1, y - h - 2, pick(r, 0.7));
}

// Ivy in hand-set strands: [x, y, length, drift]. Negative lengths climb.
function ivy(L, P, strands) {
  strands.forEach(([x, y, n, drift = 0], k) => {
    const len = Math.abs(n);
    for (let j = 0; j < len; j++) {
      const X = Math.round(x + (drift * j) / len + Math.sin(j * 0.75 + k * 1.7) * 0.9);
      const Y = y + j * Math.sign(n);
      const lit = 0.24 + 0.5 * hash(X, Y, 701) + (j < 2 ? 0.14 : 0);
      L.set(X, Y, pick(P.leaf, lit));
      if (j < len - 2) L.set(X + (j % 3 === 0 ? -1 : 1), Y, pick(P.leaf, clamp(lit - 0.16)));
      if (j % 4 === 1 && j < len - 3) L.set(X + (j % 8 === 1 ? 2 : -2), Y, pick(P.leaf, clamp(lit + 0.12, 0, 0.99)));
    }
  });
}

function balcony(L, P, x, y, w, green) {
  L.rect(x, y, w, 1, P.trim[2]);
  L.rect(x, y + 1, w - 1, 1, P.trim[0]);
  L.rect(x, y - 3, w, 1, P.trim[1]);
  for (let i = 0; i < w; i += 2) L.rect(x + i, y - 2, 1, 2, P.trim[1]);
  if (green) for (let i = 0; i < w; i++) L.rect(x + i, y - 4 + (i % 2), 1, 2 + (i % 3), pick(P.leaf, 0.4 + 0.5 * hash(x + i, y, 702)));
}

const CONDUITS = [
  [[5, 60], [5, 69], [7, 72], [13, 72], [15, 75], [15, 94], [14, 96], [14, 115], [17, 118], [21, 118], [22, 121], [22, 148]],
  [[53, 62], [53, 75], [56, 78], [68, 79], [70, 82], [70, 97], [71, 99], [71, 115], [74, 118], [80, 118], [82, 121], [82, 137], [81, 139], [81, 150]],
  [[92, 56], [92, 73], [93, 75], [93, 87], [96, 90], [104, 91], [107, 94], [107, 128], [106, 130], [106, 150]],
  [[277, 84], [277, 95], [279, 98], [284, 98], [286, 101], [286, 121], [283, 124], [274, 125], [272, 128], [272, 150]],
  [[305, 78], [305, 87], [308, 90], [315, 90], [317, 93], [317, 114], [320, 117], [328, 118], [331, 121], [331, 150]],
  [[336, 46], [336, 60], [335, 62], [335, 75], [332, 78], [328, 78], [326, 81], [326, 101], [329, 104], [335, 105], [337, 108], [337, 150]],
  [[366, 70], [366, 89], [363, 92], [356, 92], [354, 95], [354, 150]],
];
const RAIL = 151;
const SHORE = 182;
// The viaduct was built and mended over a century, so no two spans agree: left, right, rise, crown shift.
const SPANS = [[-16, 27, 14, 1], [39, 73, 12, -2], [84, 131, 16, 3], [143, 169, 13, 0], [181, 226, 16, -4], [237, 268, 11, 2], [281, 330, 16, 2], [341, 374, 13, -2]];
const inSpan = (x, y, grow = 0) => SPANS.findIndex(([a, b, rise, shift]) => {
  if (x <= a - grow || x >= b + grow) return false;
  const mid = (a + b) / 2 + shift;
  const u = x < mid ? (mid - x) / (mid - a + grow) : (x - mid) / (b + grow - mid);
  return y > 176 - (rise + grow) * Math.sqrt(1 - u * u);
});
// Masts: x, top, lean. Lamps: x, height, lean.
const MASTS = [[11, 121, 1], [60, 119, 0], [98, 122, -1], [156, 118, 1], [209, 121, 0], [248, 122, -1], [303, 119, 1], [347, 120, 0], [392, 121, 0]];
const LAMPS = [[33, 15, 0], [78, 13, 1], [136, 16, -1], [175, 14, 0], [231, 15, 1], [274, 13, 0], [336, 16, -1], [379, 14, 0]];
const quayAt = knots([[0, 183], [18, 183], [19, 181], [40, 181], [41, 184], [52, 184], [53, 182], [96, 182], [97, 180], [112, 180], [113, 183], [139, 183], [140, 182], [172, 182], [173, 185], [181, 185], [182, 182], [213, 182], [214, 181], [240, 181], [241, 183], [262, 183], [263, 180], [277, 180], [278, 182], [309, 182], [310, 184], [324, 184], [325, 182], [352, 182], [353, 181], [384, 181]]);

// Distant blocks: x, width, top, roof, near. Every roof is a small silhouette of its own.
const FAR = [
  [119, 12, 112, "step", 0], [131, 9, 104, "gable", 0], [140, 13, 110, "dome", 0], [152, 8, 100, "spire", 0], [163, 11, 113, "shed", 0], [186, 10, 108, "twin", 0], [195, 13, 101, "step", 0], [207, 9, 95, "crown", 0], [216, 12, 106, "shed", 0], [228, 10, 98, "dome", 0], [238, 9, 111, "gable", 0], [247, 13, 104, "step", 0], [260, 12, 113, "notch", 0], [271, 13, 109, "shed", 0],
  [122, 12, 121, "shed", 1], [135, 10, 116, "notch", 1], [146, 9, 126, "gable", 1], [156, 12, 119, "step", 1], [167, 17, 131, "notch", 1], [183, 11, 123, "dome", 1], [195, 8, 131, "gable", 1], [202, 11, 118, "twin", 1], [214, 8, 127, "spire", 1], [222, 13, 121, "step", 1], [235, 9, 130, "shed", 1], [243, 9, 117, "crown", 1], [253, 11, 126, "gable", 1], [265, 14, 121, "notch", 1], [279, 12, 128, "step", 1],
];
const ROOFS = {
  notch: (k) => (k < 0.24 ? 0 : k < 0.6 ? 2 : 1),
  step: (k) => (k < 0.3 ? 6 : k < 0.62 ? 0 : k < 0.8 ? 3 : 5),
  gable: (k, w) => Math.abs(k - 0.42) * w * 0.8,
  dome: (k) => 5 * (1 - Math.sqrt(Math.max(0, 1 - (2 * k - 1) ** 2))),
  spire: (k, w) => Math.abs(k - 0.5) * w * 1.7,
  shed: (k) => 1 + k * 5,
  crown: (k, w) => (Math.floor(k * w) % 3 === 1 ? 2 : 0) + (k > 0.75 ? 2 : 0),
  twin: (k) => (k < 0.36 ? 0 : k < 0.62 ? 5 : 2),
};

function cityBuild(mode) {
  const P = CITY[mode];
  const dark = mode === "dark";
  const live = [];
  const sky = layer();
  brushSky(sky, P.sky, 160, 11);

  const far = layer();
  FAR.forEach(([x, w, y, roof, near], n) => {
    const r = near ? P.mid : P.far;
    for (let i = 0; i < w; i++) {
      const top = y + Math.round(ROOFS[roof](i / (w - 1), w));
      for (let Y = top; Y < 172; Y++) {
        // Upper floors step back on one side or the other.
        if (Y < y + 13 + (n % 4) * 3 && i === (n % 2 ? 0 : w - 1)) continue;
        let v = (near ? 0.34 : 0.5) + (i > w - 4 ? 0.22 : 0) + (Y - y) / 260 + (Y === top ? 0.3 : 0);
        const pane = i % 3 === 1 && (Y - y) % 4 === 2 && Y > top + 2 && hash(i, Y, n + 20) > 0.18;
        if (pane) v -= 0.18;
        if ((Y - y) % 19 === 11) v += 0.1;
        far.set(x + i, Y, pick(r, clamp(v, 0, 0.99)));
        if (dark && pane && hash(x + i, Y, 21) < 0.4) far.set(x + i, Y, pick(GLASS_LIT, hash(Y, x + i, 22) * 0.6), 0.75);
      }
    }
    if (n % 3 === 0) far.line(x + w * 0.4, y + 2, x + w * 0.4 + (n % 2), y - 5 - (n % 5), pick(r, 0.2));
  });
  // The signal mast: a lattice tower on splayed legs.
  for (let y = 58; y < 168; y++) {
    const k = (y - 58) / 110;
    const half = 1 + 1.6 * k + 13 * Math.pow(k, 3.2);
    const r = P.mid;
    for (const s of [-1, 1]) {
      far.set(178 + s * half, y, pick(r, s > 0 ? 0.62 : 0.08));
      if (y > 100) far.set(178 + s * (half - 1), y, pick(r, s > 0 ? 0.3 : 0.05));
    }
    const zig = Math.abs(phase(y / (5 + k * 9)) * 2 - 1) * 2 - 1;
    if (y < 140) {
      far.set(178 + zig * half, y, pick(r, 0.2));
      far.set(178 - zig * half, y, pick(r, 0.32));
    }
  }
  for (const [y, half] of [[74, 5], [100, 7], [128, 11]]) {
    far.rect(178 - half, y, half * 2 + 1, 3, pick(P.mid, 0.12));
    far.rect(178 - half, y, half * 2 + 1, 1, pick(P.mid, 0.9));
  }
  far.rect(176, 66, 5, 8, pick(P.mid, 0.3));
  far.line(178, 42, 178, 66, pick(P.mid, 0.1));

  const town = layer();
  const B = (o) => building(town, P, { dark, ...o }, live);
  // Second row, softened by distance.
  const back = { depth: 5, ramp: P.mid, v: 0.12, style: "deco", dens: 0.2 };
  B({ ...back, x: 18, w: 22, y: 67, side: 1, seed: 51, cols: [6, 7, 5], rows: [8, 7, 9], roof: [[-1, 1], [4, 1], [5, 5], [9, 7], [13, 5], [14, 2], [23, 2], [27, 4]] });
  B({ ...back, x: 82, w: 20, y: 76, side: 1, seed: 52, cols: [5, 7, 6], rows: [7, 9, 8], roof: [[-1, 2], [12, 2], [13, 6], [17, 8], [21, 6], [22, 1], [26, 1]], outer: marks([[4, 2, 1], [12, 3, -1]]) });
  B({ ...back, x: 262, w: 20, y: 93, side: -1, seed: 53, cols: [7, 6, 5], rows: [8, 7], roof: [[-6, 1], [2, 1], [3, 4], [8, 4], [9, 2], [20, 3]], outer: marks([[5, 3, 1]]) });
  B({ ...back, x: 340, w: 26, y: 70, side: -1, seed: 54, cols: [6, 5, 7, 6], rows: [7, 8, 9], roof: [[-6, 3], [0, 3], [1, 1], [9, 1], [10, 6], [12, 8], [14, 6], [15, 2], [26, 2]] });
  // Left bank. The brick house keeps a slumped slate roof between two taller neighbours.
  B({ x: 20, w: 25, y: 95, side: 1, depth: 4, ramp: P.brick, v: 0.42, style: "brick", seed: 61, cols: [6, 6, 7, 6], rows: [9, 10, 8, 9, 11, 10], sag: knots([[0, 0], [9, 1], [18, 1], [25, 0]]), roof: [[-1, 1], [29, 1]], plan: ["##b#", "p##x", "#a##", "#x#b", "##p#", "###a"], bare: [] });
  for (const [i, h] of [[4, 2], [5, 3], [6, 4], [7, 6], [8, 7], [9, 8], [10, 10], [11, 11], [12, 12], [13, 13], [14, 13], [15, 14], [16, 13], [17, 12], [18, 12], [19, 10], [20, 9], [21, 8], [22, 6], [23, 5], [24, 4], [25, 3], [26, 1]])
    for (let j = 0; j < h; j++) town.set(20 + i, 94 - j, pick(P.stone, clamp((i > 15 ? 0.5 : 0.24) + (j === h - 1 ? 0.3 : 0) - ((j + (i >> 2)) % 3 === 0 ? 0.12 : 0) + (hash(i >> 1, j >> 1, 703) - 0.5) * 0.18)));
  town.rect(32, 85, 5, 5, P.brick[1]);
  town.rect(33, 86, 3, 3, dark ? GLASS_LIT[1] : P.glass[3]);
  town.line(31, 85, 34, 82, P.brick[5]);
  town.line(34, 82, 37, 85, P.brick[4]);
  for (const [x, h] of [[27, 6], [28, 7], [29, 6]]) town.rect(x, 90 - h, 1, h, pick(P.brick, x === 29 ? 0.7 : 0.45));
  B({ x: -8, w: 27, y: 62, side: 1, depth: 6, ramp: P.green, v: 0.4, style: "flat", seed: 62, dens: 0.4, cols: [9, 8, 10], rows: [9, 8, 10, 9, 11, 8, 9, 10], sag: knots([[0, 0], [11, 1], [20, 1], [27, 0]]), roof: [[-1, 2], [7, 2], [8, 3], [15, 3], [16, 6], [21, 5], [22, 2], [28, 2], [29, 4], [33, 3]], plan: ["#p#", "a#b", "##p", "#x#", "pa#", "##b", "#p#", "b##"], bare: [[11, 34, 4, 6], [24, 58, 3, 8]], outer: marks([[7, 2, 1], [16, 2, 2], [26, 2, 1], [41, 3, -1], [55, 2, 1]]) });
  for (const [y, w, g] of [[78, 5, 1], [96, 4, 0], [113, 5, 1], [131, 4, 1]]) balcony(town, P, 25, y, w, g);
  // Deco tower. Terraces have weathered at different rates and the fins no longer line up.
  const deco = { side: 1, ramp: P.stone, style: "deco" };
  B({ ...deco, x: 45, w: 42, y: 64, depth: 9, v: 0.44, seed: 63, cols: [6, 5, 7, 6, 6, 5, 7], rows: [8, 7, 7, 6, 8, 7, 9, 6, 7, 8, 7, 8], sideCols: [4, 5], sag: knots([[0, 0], [10, 0], [16, 1], [30, 1], [42, 0]]), roof: [[-1, 3], [2, 5], [4, 5], [5, 2], [11, 2], [12, 1], [17, 1], [18, 3], [27, 3], [28, 2], [35, 2], [36, 1], [40, 2], [41, 4], [45, 4], [46, 2], [51, 3]], plan: ["#b#x###", "##p#b##", "#######", "x##b#p#", "", "", "b##x###", "#p####b", "###b#x#", "##x####", "#b##p##"], bare: [[7, 60, 5, 7]], left: marks([[0, 5, -1], [18, 3, 1]]), outer: marks([[0, 3, 1], [9, 4, -1], [22, 3, 1], [23, 9, 0], [37, 2, -1], [45, 3, 1], [62, 4, 1]]) });
  B({ ...deco, x: 50, w: 32, y: 44, depth: 8, v: 0.48, seed: 64, base: 62, sag: knots([[0, 1], [6, 1], [7, 0], [32, 0]]), cols: [5, 7, 6, 8, 6], rows: [7, 6, 5], sideCols: [4, 4], roof: [[-1, 2], [3, 2], [4, 4], [6, 4], [7, 2], [14, 2], [15, 3], [21, 3], [22, 1], [26, 1], [27, 2], [30, 2], [31, 4], [34, 3], [35, 2], [40, 2]], plan: ["##b##", "#p##x"], left: marks([[3, 3, 1], [11, 3, -1]]), outer: marks([[4, 3, 1], [10, 3, -1]]) });
  B({ ...deco, x: 56, w: 20, y: 33, depth: 6, v: 0.52, seed: 65, base: 42, cols: [6, 8, 6], rows: [6, 5], roof: [[-1, 1], [5, 1], [6, 2], [19, 2], [20, 1], [26, 1]], outer: marks([[3, 2, 1]]) });
  // Swept copper roof with a dormer; one hip has slipped.
  [[-14, 13], [-13, 13], [-12, 11], [-10, 10], [-9, 8], [-7, 8], [-6, 6], [-5, 5], [-4, 4], [-3, 3], [-2, 2], [-1, 2], [-1, 1]].forEach(([a, b], j) => {
    for (let i = a; i <= b; i++) town.set(69 + i, 31 - j, pick(P.green, clamp(0.35 + i / 30 + ((i + 20) % 4 === 0 ? -0.2 : 0) + (i > b - 1 || (i === a && j % 3) ? 0.22 : 0))));
  });
  town.rect(66, 25, 4, 4, P.iron[1]);
  town.rect(67, 26, 2, 3, dark ? GLASS_LIT[2] : P.glass[4]);
  town.line(65, 25, 68, 22, P.green[6]);
  town.line(68, 22, 70, 25, P.green[4]);
  town.line(69, 3, 69, 19, P.iron[2]);
  town.line(70, 9, 70, 19, P.iron[4]);
  for (const [x, y, h] of [[46, 59, 5], [94, 60, 3], [51, 40, 4], [87, 41, 5]]) {
    town.rect(x, y - h + 1, 2, h, pick(P.stone, 0.7));
    town.set(x + (h % 2), y - h, pick(P.stone, 0.95));
  }
  ivy(town, P, [[48, 63, 9, 1], [51, 62, 6], [84, 62, 13, 2], [87, 63, 7, -1], [54, 43, 6], [89, 63, 18, 1]]);
  // Winter garden: bowed glass under a cracked barrel roof.
  B({ x: 96, w: 18, y: 90, side: 1, depth: 6, ramp: P.glass, v: 0.42, style: "glass", seed: 66, cols: [4, 5, 4, 5], rows: [5, 6, 5, 4, 6], roof: [[-1, 1], [1, 4], [4, 6], [8, 8], [12, 8], [16, 7], [19, 5], [22, 3], [25, 1]], plan: ["pp#p", "#p##", "##b#", "####", "b##p"], outer: marks([[4, 5, 1], [9, 6, 1], [20, 3, -1]]) });
  for (const [x, h] of [[99, 6], [103, 8], [108, 8], [113, 6]]) town.line(x, 90, x + 1, 90 - h, pick(P.glass, 0.95));
  B({ x: 112, w: 17, y: 114, side: 1, depth: 6, ramp: P.brick, v: 0.46, style: "brick", seed: 67, cols: [8, 9], rows: [9, 8, 10, 11], sideCols: [6], sag: knots([[0, 0], [8, 1], [17, 0]]), roof: [[-1, 2], [3, 2], [4, 4], [6, 4], [7, 2], [15, 1], [16, 3], [20, 3], [21, 2], [23, 2]], plan: ["#b", "x#", "#a", "p#"], outer: marks([[2, 2, 1], [6, 2, 1], [10, 2, 1], [14, 2, 1], [19, 3, -1], [24, 2, 1], [29, 2, 1]]) });
  ivy(town, P, [[132, 151, -21, 2], [134, 151, -13, 1], [129, 151, -9, -1], [135, 138, 8, 1]]);
  waterTower(town, P, 118, 110);
  roofBox(town, P.green, 126, 111, 6, 5);
  roofBox(town, P.green, 3, 59, 9, 5);
  // Right bank. An oriel hangs off the corner of the old exchange.
  B({ x: 270, w: 22, y: 82, side: -1, depth: 6, ramp: P.stone, v: 0.42, style: "deco", seed: 71, cols: [5, 6, 5, 6], rows: [8, 7, 9, 7, 8, 10], sag: knots([[0, 1], [7, 1], [13, 0], [22, 0]]), roof: [[-7, 2], [-3, 2], [-2, 4], [2, 5], [5, 4], [6, 2], [15, 2], [16, 3], [22, 3]], plan: ["#p#b", "b##x", "##b#", "#x##", "p##b"], bare: [[15, 24, 4, 5]], outer: marks([[6, 3, 1], [30, 3, -1]]) });
  for (const [y, w] of [[96, 2], [97, 3], [98, 4], [109, 4], [110, 3], [111, 2]]) town.rect(265 - w, y, w, 1, pick(P.stone, y < 100 ? 0.92 : 0.36));
  for (let y = 99; y < 109; y++) for (let i = 0; i < 4; i++) town.set(261 + i, y, i === 0 || i === 3 || y === 103 ? pick(P.stone, 0.8) : dark ? GLASS_LIT[2] : pick(P.glass, i === 1 ? 0.7 : 0.4));
  B({ x: 254, w: 16, y: 113, side: -1, depth: 6, ramp: P.brick, v: 0.46, style: "brick", seed: 72, cols: [8, 8], rows: [10, 8, 9, 12], sideCols: [6], sag: knots([[0, 0], [5, 1], [16, 1]]), roof: [[-7, 1], [-4, 3], [-1, 4], [1, 4], [2, 2], [9, 2], [10, 3], [12, 5], [14, 3], [16, 2]], plan: ["##", "xb", "p#", "#a"], outer: marks([[3, 2, 1], [8, 2, 1], [15, 4, -1], [22, 2, 1], [27, 2, 1], [32, 3, 1]]) });
  ivy(town, P, [[249, 151, -25, -1], [252, 151, -16, 2], [247, 151, -11, -1], [250, 126, -8, 2]]);
  waterTower(town, P, 263, 109);
  // Glass tower. It flares at the foot, and two sky gardens break the corner.
  B({ x: 300, w: 38, y: 48, side: -1, depth: 9, ramp: P.glass, v: 0.44, style: "glass", seed: 73, dens: 0.3, cols: [4, 5, 4, 4, 6, 4, 5, 6], rows: [5, 6, 5, 5, 7, 5, 6, 4], sideCols: [4, 5], sag: knots([[0, 0], [13, 0], [14, 1], [27, 1], [28, 0], [38, 0]]), roof: [[-10, 2], [-4, 2], [-3, 1], [9, 1], [10, 2], [24, 2], [25, 1], [38, 1]], plan: ["", "", "", "b######p", "#######p", "", "#b####b#", "", "p#####b#", "", "#####b##", "", "##b#####", "", "#b####p#", "#####b##"], outer: marks([[13, 7, -3], [20, 2, 1], [46, 7, -2], [53, 14, 1], [67, 20, 2], [87, 20, 3]]), right: marks([[22, 6, -3], [28, 2, 1], [70, 3, 1]]) });
  for (const [x, y, w] of [[291, 67, 4], [334, 75, 5], [292, 100, 3]]) for (let i = 0; i < w; i++) town.rect(x + i, y - 1 - ((i * 5) % 3), 1, 2 + ((i * 5) % 3), pick(P.leaf, 0.35 + 0.5 * hash(x + i, y, 704)));
  // Its sail of glass was never finished: panels stop at different heights.
  const sail = knots([[291, 1], [295, 1], [296, 3], [301, 4], [302, 6], [309, 7], [310, 10], [315, 11], [316, 14], [322, 15], [323, 17], [327, 19], [328, 22], [333, 23], [334, 20], [338, 21]]);
  for (let x = 291; x < 338; x++) {
    const top = 47 - Math.round(sail(x));
    for (let y = top; y < 47; y++) {
      if (x > 318 && x < 322 && y < 39 && y > top) continue;
      const seam = x === 296 || x === 302 || x === 310 || x === 316 || x === 323 || x === 328 || x === 334;
      town.set(x, y, y === top ? pick(P.glass, 0.95) : pick(P.glass, clamp((x < 300 ? 0.7 : 0.42) + (seam ? 0.24 : 0) - ((y + (x >> 3)) % 6 === 0 ? 0.2 : 0) + (phase((x + y) / 23) < 0.25 ? 0.2 : 0))));
    }
  }
  town.line(317, 32, 322, 28, P.iron[2]);
  town.line(330, 8, 330, 28, P.iron[2]);
  town.rect(326, 21, 9, 1, P.iron[3]);
  town.rect(328, 15, 5, 1, P.iron[3]);
  B({ x: 350, w: 40, y: 75, side: -1, depth: 7, ramp: P.green, v: 0.4, style: "flat", seed: 74, dens: 0.42, cols: [10, 8, 9, 11], rows: [8, 10, 9, 8, 11, 9], sag: knots([[0, 1], [9, 0], [22, 0], [30, 1]]), roof: [[-8, 2], [-2, 2], [-1, 3], [6, 3], [7, 2], [12, 2], [13, 7], [15, 8], [20, 8], [21, 3], [34, 2]], plan: ["#a#p", "p##b", "#bx#", "##p#", "a###", "#p##", "##b#"], bare: [[16, 27, 5, 5]], outer: marks([[8, 2, 1], [17, 2, 1], [27, 2, 1], [33, 3, -1]]) });
  for (const [y, w, g] of [[84, 5, 1], [103, 4, 1]]) balcony(town, P, 342 - w, y, w, g);
  B({ x: 344, w: 24, y: 121, side: -1, depth: 5, ramp: P.brick, v: 0.42, style: "brick", seed: 75, cols: [7, 9, 8], rows: [10, 9, 13], roof: [[-6, 1], [-3, 3], [1, 5], [4, 7], [8, 8], [11, 7], [15, 5], [19, 3], [24, 1]], plan: ["#b#", "a#p", "#x#"], outer: marks([[3, 2, 1], [9, 2, 1], [16, 2, 1], [23, 3, 1]]) });
  roofBox(town, P.green, 373, 72, 9, 6);
  town.rect(360, 110, 3, 7, pick(P.brick, 0.5));
  town.rect(359, 109, 5, 1, pick(P.brick, 0.85));
  // Roof gardens grow where someone carried soil up.
  for (const [a, b, y, n] of [[-2, 7, 59, 4], [12, 16, 58, 2], [346, 361, 72, 4], [275, 284, 79, 6], [286, 290, 79, 3], [101, 107, 81, 0]])
    for (let x = a; x < b; x++) for (let j = 0; j < 1 + noise(x / 2.3, 1, 31) * n; j++) town.set(x, y - j, tone(P.leaf, clamp(0.25 + j * 0.13 + hash(x, j, 32) * 0.3), x, y));
  // Fire escape on the left brick block; the lowest flight has dropped.
  for (const [i, y, x, w] of [[0, 104, 33, 11], [1, 113, 33, 11], [2, 122, 34, 10], [3, 131, 33, 11], [4, 141, 33, 9]]) {
    town.line(x, y, x + w - 1, y + (i % 3 === 1 ? 1 : 0), P.iron[2]);
    town.rect(x, y - 3, w, 1, P.iron[1]);
    for (const d of [0, 4 + (i % 2), w - 1]) town.rect(x + d, y - 3, 1, 3, P.iron[1]);
    town.line(i % 2 ? 35 : 42, y, i % 2 ? 42 : 36, y + 8, P.iron[3]);
  }
  // Late sun, thrown back by the glass tower, lies across the walls opposite.
  const cast = (pts, a) => poly({ set: (x, y, col) => town.get(x, y) !== KEY && town.set(x, y, col, a) }, pts, dark ? P.pulse : P.orb);
  cast([[52, 70], [64, 66], [76, 112], [66, 116]], dark ? 0.07 : 0.2);
  cast([[70, 72], [75, 70], [84, 104], [80, 106]], dark ? 0.05 : 0.15);
  cast([[113, 116], [122, 115], [130, 139], [119, 143]], dark ? 0.06 : 0.17);
  cast([[354, 78], [362, 77], [370, 104], [363, 106]], dark ? 0.05 : 0.16);
  // Copper conduits carry the signal down to the line, bent round whatever was in the way.
  for (const path of CONDUITS) {
    for (let i = 1; i < path.length; i++) {
      const [ax, ay] = path[i - 1];
      const [bx, by] = path[i];
      town.line(ax + 1, ay + 1, bx + 1, by + 1, P.copper[0]);
      town.line(ax, ay, bx, by, P.copper[2]);
      if (Math.abs(by - ay) > 9) {
        for (let y = ay + 4 + (i % 3); y < by - 2; y += 9 + (i % 4)) town.rect(ax - 1, y, 3, 1, P.copper[1]);
        town.rect(bx - 1, by - 1, 3, 2, P.copper[1]);
        town.set(ax, ay + 1, P.copper[3]);
      }
    }
    const [x, y] = path[0];
    town.rect(x - 2, y - 2, 5, 5, P.copper[0]);
    town.rect(x - 1, y - 1, 3, 3, P.copper[3]);
  }
  // Billboard frames; their pictures move.
  for (const [x, y, w, h] of SCREENS) {
    town.rect(x - 2, y - 2, w + 4, h + 4, P.iron[1]);
    town.rect(x - 2, y - 2, w + 4, 1, P.iron[4]);
    town.rect(x - 1, y - 1, w + 2, h + 2, P.iron[0]);
    town.line(x + 2, y + h + 2, x, y + h + 6, P.iron[1]);
    town.line(x + w - 4, y + h + 2, x + w - 1, y + h + 4, P.iron[1]);
    town.rect(x - 3, y + 3, 1, 4, P.iron[2]);
  }

  // Viaduct. Only the steel stays true. Stone, brackets and parapets have moved with the ground.
  const line = layer();
  const stoneRow = cells([4, 3, 5, 4, 3]);
  const stoneCol = [cells([10, 7, 12, 8]), cells([8, 13, 6, 11]), cells([12, 9, 7, 10]), cells([7, 11, 9, 14]), cells([9, 6, 13, 8])];
  const settle = knots([[0, 0], [36, 1], [78, 0], [120, -1], [175, 1], [231, 0], [274, 2], [310, 0], [350, -1], [384, 0]]);
  const ashlar = (x, y, extra = 0) => {
    const [row, b, h] = stoneRow(y - 140 + Math.round(settle(x)));
    const [col, a, w] = stoneCol[row % 5](x + row * 3);
    let v = 0.5 + (hash(col, row, 41) - 0.5) * 0.3 + (noise(x / 5, y / 4, 42) - 0.5) * 0.16 + extra;
    if (b === h - 1 || a === w - 1) v -= hash(col, row, 43) < 0.2 ? 0.05 : 0.18;
    else if (b === 0) v += 0.08;
    if (hash(col, row, 45) < 0.07) v -= 0.2;
    return tone(P.quay, clamp(v, 0, 0.99), x, y, 0.4);
  };
  // Parapet behind the track: heights above the rail, with the gaps that repairs left.
  const wallTop = knots([[0, 3], [7, 3], [8, 5], [15, 4], [16, 1], [27, 1], [28, 6], [37, 5], [38, 2], [46, 2], [47, 0], [67, 0], [68, 3], [72, 3], [73, 6], [82, 6], [83, 3], [97, 2], [98, 0], [108, 0], [109, 2], [123, 3], [124, 1], [130, 1], [131, 7], [141, 6], [142, 2], [152, 2], [153, 4], [159, 3], [160, 0], [169, 0], [170, 5], [179, 6], [180, 1], [211, 1], [212, 3], [224, 2], [225, 6], [236, 7], [237, 4], [244, 1], [252, 1], [253, 3], [268, 2], [269, 6], [279, 5], [280, 0], [296, 0], [297, 3], [309, 4], [310, 2], [328, 1], [329, 6], [340, 7], [341, 3], [357, 2], [358, 0], [370, 0], [371, 5], [384, 6]]);
  const under = knots([[0, 157], [25, 157], [26, 160], [40, 159], [41, 156], [69, 157], [70, 160], [86, 159], [87, 157], [112, 158], [129, 157], [130, 161], [145, 160], [146, 157], [165, 157], [166, 160], [183, 160], [184, 157], [205, 158], [224, 157], [225, 160], [238, 161], [239, 158], [250, 160], [262, 158], [263, 161], [283, 160], [284, 157], [306, 158], [327, 157], [328, 161], [343, 160], [344, 157], [368, 158], [369, 160], [384, 160]]);
  for (let x = 0; x < W; x++) {
    const up = Math.round(wallTop(x));
    for (let j = 1; j <= up; j++) line.set(x, RAIL - j, j === up ? pick(P.quay, 0.92) : ashlar(x, RAIL - j, 0.02));
    const low = Math.round(under(x));
    // Riveted plates over the three wide spans, stone corbels elsewhere.
    const plate = (x > 86 && x < 130) || (x > 183 && x < 225) || (x > 283 && x < 328);
    for (let y = RAIL + 1; y < low; y++) {
      const joint = [86, 99, 116, 130, 184, 196, 213, 225, 284, 293, 312, 328].includes(x);
      if (plate) line.set(x, y, pick(P.iron, y === low - 1 ? 0.7 : joint ? 0.1 : y === RAIL + 1 ? 0.45 : (x * 3 + y * 5) % 13 === 0 && y > RAIL + 2 ? 0.66 : 0.28));
      else line.set(x, y, y === low - 1 ? pick(P.quay, 0.74) : ashlar(x, y, y < RAIL + 3 ? -0.18 : 0.04));
    }
    line.set(x, low, P.iron[0]);
  }
  // Rust and lime have run down from the joints.
  for (const [x, n, warm] of [[99, 5, 1], [116, 8, 1], [196, 6, 1], [213, 4, 1], [293, 7, 1], [312, 5, 1], [31, 11, 0], [76, 9, 0], [135, 13, 0], [172, 8, 0], [230, 12, 0], [271, 10, 0], [334, 12, 0]])
    for (let j = 0; j < n; j++) line.set(x + (j > n / 2 ? 1 : 0), RAIL + 4 + j, warm ? P.copper[1] : P.quay[5], 0.5 * (1 - j / n));
  for (let x = 0, k = 0; x < W; k++, x += [4, 5, 4, 6, 3, 5, 4][k % 7]) line.rect(x, RAIL + 1, 2 + (k % 3 === 0 ? 1 : 0), 1, P.wood[k % 4 === 0 ? 0 : 1]);
  line.rect(0, RAIL, W, 1, P.iron[4]);
  for (let x = 0; x < W; x++) for (let y = Math.round(under(x)) + 1; y < 177; y++) {
    const k = inSpan(x, y);
    if (k >= 0) {
      const [a, b, rise] = SPANS[k];
      const off = (x - 192) * 0.02;
      const mid = (a + b) / 2 + SPANS[k][3];
      const reach = (b - a) / 2 - 7 - (k % 3);
      const u = (x - mid + off) / reach;
      const deep = Math.abs(u) < 1 && y > 176 - (rise - 4.5) * Math.sqrt(1 - u * u);
      const lit = (x - mid) * (x < 192 ? -1 : 1) > reach * 0.8;
      if (k === 3) {
        // This arch became a workshop long ago: boards, a door, a lamp in the window.
        const board = (x - a) % 5;
        let col = pick(P.wood, clamp(0.4 + (hash((x - a) / 5, 1, 46) - 0.5) * 0.3 - (board === 0 ? 0.28 : 0), 0, 0.99));
        if (x > 146 && x < 153 && y > 168) col = x === 147 || x === 152 || y === 169 ? P.wood[0] : mix(P.signal, P.wood[1], 0.4);
        if (x > 155 && x < 165 && y > 167 && y < 174) col = x === 160 || y === 170 ? P.wood[0] : dark ? GLASS_LIT[2] : P.glass[3];
        line.set(x, y, col);
      } else line.set(x, y, deep ? tone(P.water, 0.42 + (y - 165) / 40, x, y, 0.5) : tone(P.quay, 0.06 + (y > 172 ? 0.12 : 0) + (lit ? 0.12 : 0) + (noise(x / 4, y / 3, 47) - 0.5) * 0.12, x, y, 0.4));
      continue;
    }
    const near = inSpan(x, y, 4);
    if (near >= 0) {
      // Voussoirs of uneven length, some proud of the wall, a few gone.
      const [a, b, , shift] = SPANS[near];
      const th = Math.atan2(176 - y, x - (a + b) / 2 - shift) * 11 + near * 2.3;
      const [n, f, size] = cells([3, 4, 3, 5, 3, 4])(th < 0 ? 0 : th);
      if (inSpan(x, y, [3, 2, 4, 3, 3, 2, 4][n % 7]) >= 0 && hash(n, near, 48) > 0.08) {
        line.set(x, y, tone(P.quay, clamp(0.64 + (hash(n, near, 49) - 0.5) * 0.3 - (f > size - 0.9 ? 0.26 : 0) - (y > 173 ? 0.12 : 0), 0, 0.99), x, y, 0.4));
        continue;
      }
    }
    line.set(x, y, ashlar(x, y, y < under(x) + 3 ? -0.2 : 0));
  }
  // Timber props and a tie bar hold the tired sixth span.
  for (const [a, b, c2, d] of [[244, 176, 246, 167], [259, 176, 256, 167]]) for (const k of [0, 1]) line.line(a + k, b, c2 + k, d, P.wood[k ? 1 : 3]);
  line.line(242, 167, 261, 166, P.wood[3]);
  line.line(242, 168, 261, 167, P.wood[0]);
  // Awning over the workshop.
  for (let i = 0; i < 20; i++) line.rect(147 + i, 165 + (i % 7 === 3 ? 1 : 0), 1, 2 + (i % 4 === 0 ? 1 : 0), i % 4 < 2 ? P.blooms[0][1] : P.trim[3]);
  ivy(line, P, [[30, 150, 15, 1], [34, 152, 9, -1], [37, 149, 19, 2], [74, 151, 11], [80, 150, 17, -2], [133, 149, 22, 1], [139, 152, 12, 2], [173, 151, 9, -1], [227, 149, 16, -2], [234, 150, 23, 1], [270, 151, 13, 1], [277, 150, 8, 2], [332, 149, 20, -1], [338, 151, 11, 2], [377, 150, 18, 1], [381, 151, 10]]);
  // Halt for the hill district: a patched shelter with its bench.
  line.line(187, 141, 207, 139, P.copper[1]);
  line.line(186, 142, 208, 140, P.copper[0]);
  for (const [x, y] of [[188, 142], [196, 141], [205, 141]]) line.line(x, y, x + (x === 205 ? 1 : 0), 150, P.iron[1]);
  line.rect(190, 146, 5, 1, P.wood[2]);
  line.rect(190, 147, 1, 3, P.wood[1]);
  line.rect(194, 147, 1, 3, P.wood[1]);
  line.rect(198, 143, 6, 5, dark ? P.screen[3] : P.trim[2]);
  // Masts stand where there was rock to hold them. The wires sag to suit each gap.
  MASTS.forEach(([x, top, lean], k) => {
    line.line(x, 150, x + lean, top, P.iron[2]);
    line.line(x + 1, 150, x + 1 + lean, top + 1, P.iron[0]);
    const arm = k % 2 ? 6 : -7;
    line.line(x + lean, top + 3, x + lean + arm, 129, P.iron[2]);
    line.set(x + lean + arm, 130, P.iron[4]);
    const next = MASTS[k + 1];
    if (!next) return;
    const [x2, y2, l2] = next;
    const gap = x2 + l2 - x - lean;
    for (let i = 0; i <= gap; i++) {
      const u = i / gap;
      const hang = top + 1 + (y2 - top) * u + (gap / 8) * 4 * u * (1 - u);
      const wire = 130 + (gap > 50 ? 1 : 0.4) * 4 * u * (1 - u);
      line.set(x + lean + i, hang, P.iron[1], 0.85);
      line.set(x + lean + i, wire, P.iron[1], 0.6);
      if ([7, 16, gap - 14, gap - 6].includes(i)) line.line(x + lean + i, hang, x + lean + i, wire, P.iron[1], 0.4);
    }
  });
  // Promenade: worn coping slabs on a wall that has settled into the water.
  const slab = cells([9, 14, 11, 17, 8, 13]);
  for (let x = 0; x < W; x++) for (let y = 177; y < Math.max(SHORE, Math.round(quayAt(x)) + 1); y++) {
    const [n, a, size] = slab(x);
    const lip = 178 + (n % 4 === 1 ? 1 : 0);
    let v = y === 177 ? 0.86 - (n % 5 === 2 ? 0.16 : 0) : y <= lip ? 0.62 : 0.34 - (y - 179) * 0.08;
    if (a === size - 1) v -= 0.3;
    line.set(x, y, tone(P.quay, clamp(v + (hash(x >> 3, y, 44) - 0.5) * 0.12, 0, 0.99), x, y, 0.4));
  }
  for (const [x, w] of [[22, 3], [70, 2], [123, 4], [207, 3], [288, 2], [316, 4]]) line.rect(x, 177, w, 1, P.quay[1]);
  for (const x of [45, 47, 176, 178, 318]) for (let j = 0; j < 4; j++) line.set(x + (j % 2), 180 + j, pick(P.leaf, 0.2 + j * 0.12));
  for (const [x, h, lean] of LAMPS) {
    line.line(x, 176, x + lean, 177 - h, P.iron[0]);
    line.rect(x + lean - 1, 175 - h, 3, 3, P.lamp);
    line.rect(x + lean - 1, 174 - h, 3, 1, P.iron[1]);
    line.rect(x - 1, 176, 3 + (h % 2), 1, P.iron[0]);
  }
  // Moorings and worn steps.
  for (const [x, n] of [[100, 3], [264, 4]]) for (let i = 0; i < n; i++) line.rect(x + i, 177 + i, 11 - i * 2, 1, pick(P.quay, 0.75 - i * 0.12));
  for (const x of [58, 193, 299]) {
    line.rect(x, 175, 2, 3, P.iron[1]);
    line.rect(x - 1, 175, 4, 1, P.iron[3]);
  }

  // Near side of the track. The train passes behind these stones.
  const kerb = layer();
  for (const [x, w, h] of [[29, 9, 3], [74, 8, 2], [132, 10, 3], [171, 8, 2], [227, 9, 3], [270, 10, 2], [331, 9, 3], [375, 9, 2]]) for (let i = 0; i < w; i++) {
    const up = h - (i === 0 || i === w - 1 ? 1 : 0) - (i === 3 && h === 3 ? 1 : 0);
    for (let j = -1; j < up; j++) kerb.set(x + i, RAIL - j, j === up - 1 ? pick(P.quay, 0.95) : tone(P.quay, 0.6 - (i === (w >> 1) ? 0.2 : 0), x + i, RAIL - j, 0.4));
  }
  for (const [x, h] of [[14, 3], [21, 2], [48, 3], [50, 2], [65, 4], [90, 2], [111, 3], [126, 4], [146, 2], [163, 3], [165, 5], [185, 2], [217, 3], [240, 4], [242, 2], [259, 3], [286, 2], [300, 4], [321, 3], [323, 2], [348, 3], [361, 5], [363, 3]]) {
    kerb.line(x, RAIL, x + (h % 2 ? 1 : -1), RAIL - h, pick(P.leaf, 0.5));
    kerb.set(x + 1, RAIL - 1, pick(P.leaf, 0.3));
    kerb.set(x + (h % 2 ? 1 : -1), RAIL - h, pick(P.leaf, 0.85));
  }

  // Foreground terrace, bottom left and bottom right.
  const near = layer();
  rock(near, P.quay, 0, 96, knots([[0, 198], [14, 200], [22, 203], [39, 204], [46, 208], [63, 209], [72, 212], [88, 213], [96, 217]]), () => H, { seed: 81, base: 0.5, size: 9, crown: 0.3, light: 1 });
  rock(near, P.quay, 303, 383, knots([[303, 217], [313, 213], [325, 212], [333, 208], [348, 207], [356, 203], [372, 202], [384, 198]]), () => H, { seed: 86, base: 0.5, size: 9, crown: 0.3, light: -1 });
  const tufts = [
    ...makeTufts(91, 105, (a, b) => [a * 84 - 2, 201 + a * 84 * 0.17 + b * 7, 7 - a * 2]),
    ...makeTufts(92, 95, (a, b) => [312 + a * 74, 213 - a * 74 * 0.19 + b * 7, 5 + a * 3]),
  ];
  // Follow the chipped edge of the stone quay, including its little hollows.
  for (const tuft of tufts) {
    while (near.get(tuft.x, tuft.y) === KEY) tuft.y++;
  }
  tufts.sort((a, b) => a.y - b.y);
  const stars = Array.from({ length: 120 }, (_, i) => ({ x: hash(i, 1, 95) * W, y: hash(i, 2, 95) ** 1.4 * 120, m: hash(i, 3, 95), ph: hash(i, 4, 95) }));
  return { P, dark, sky: bake(sky), far: bake(far), town: bake(town), line: bake(line), kerb: bake(kerb), near: bake(near), ferry: ferryBuild(P, dark), live, tufts, stars };
}
const SCREENS = [[48, 90, 17, 14], [303, 56, 25, 18], [348, 124, 14, 9]];
const cityClouds = cloudBank(120, { gap: 96, y: 133, w: 132, h: 76, n: 76 });
const cityFar = cloudBank(140, { gap: 64, y: 84, w: 74, h: 11, n: 20, reach: 24 });
// Invented 3 x 5 marks, one row per octal digit. They are not letters.
const GLYPH = ["70207", "25052", "57075", "27072", "50705", "02720", "25752", "72527", "52025", "05250"].map((g) => [...g].map(Number));

function train(c, S, x, y) {
  const { P, dark } = S;
  const [low, body, top] = P.roll;
  for (let k = 0; k < 3; k++) {
    const l = x + k * 37;
    const nose = k === 2;
    const w = nose ? 45 : 35;
    if (l > W || l + w < 0) continue;
    if (k) c.rect(l - 2, y + 4, 2, 8, P.iron[0]);
    for (let j = 0; j < 12; j++) for (let i = 0; i < w; i++) {
      const cut = nose ? Math.max(0, i - 31) : 0;
      if (nose && j < cut * 0.9 - 1) continue;
      let col = j === 0 || (nose && j < cut * 0.9) ? top : j < 3 ? body : j < 8 ? body : j === 8 ? P.signal : j === 9 ? mix(P.signal, 0, 0.3) : low;
      if (j === 11) col = P.iron[1];
      if (j > 2 && j < 8 && i > 1 && i < 31) {
        const u = (i - 2) % 7;
        if (u < 5) col = dark ? pick(GLASS_LIT, 0.95 - j * 0.07) : pick(P.glass, j === 3 ? 0.3 : u === 0 || u + j === 7 ? 0.8 : 0.5);
        if (u > 0 && u < 4 && j > 4 && hash(k, (i - 2 - u) / 7, 9) < 0.55) col = P.iron[u === 2 || j > 5 ? 1 : 2];
      }
      if (nose && i > 33 && i < 41 && j > 2 && j < 8) col = dark ? P.glass[4] : pick(P.glass, 0.45 + (i + j > 43 ? 0.35 : 0));
      if ((i === 0 || i === 15) && j > 1 && j < 11) col = low;
      c.set(l + i, y + j, col);
    }
    c.rect(l + 6, y - 1, 8, 1, low);
    c.rect(l + 20, y - 1, 6, 1, low);
    c.rect(l + 4, y + 12, 8, 2, P.iron[0]);
    c.rect(l + 23, y + 12, 8, 2, P.iron[0]);
    c.set(l + 5, y + 13, P.iron[3]);
    c.set(l + 10, y + 13, P.iron[3]);
    c.set(l + 24, y + 13, P.iron[3]);
    c.set(l + 29, y + 13, P.iron[3]);
  }
  // Pantograph and its spark.
  c.line(x + 55, y - 1, x + 59, y - 5, P.iron[2]);
  c.line(x + 59, y - 5, x + 56, y - 7, P.iron[2]);
  c.rect(x + 53, y - 8, 7, 1, P.iron[3]);
  c.rect(x - 1, y + 6, 1, 3, 0xe85a48);
  c.rect(x + 117, y + 7, 2, 2, 0xfff3c0);
  if (dark) {
    for (let i = 0; i < 44; i++) for (let j = -Math.floor(i * 0.16); j <= i * 0.12; j++) c.set(x + 119 + i, y + 8 + j, P.lamp, 0.34 * (1 - i / 44));
    glow(c, x + 118, y + 8, 7, 0xfff3c0, 0.5);
  }
}

function drawScreens(c, S, t) {
  const r = S.P.screen;
  // Oscilloscope.
  let [x, y, w, h] = SCREENS[0];
  c.rect(x, y, w, h, r[0]);
  for (let i = 0; i < w; i += 4) c.rect(x + i, y, 1, h, r[1]);
  for (let i = 0; i < w; i++) {
    const a = Math.sin(TAU * (i / w - 8 * t)) * 3 * Math.sin((Math.PI * i) / w) + Math.sin(TAU * ((2 * i) / w + 6 * t)) * 1.6;
    c.set(x + i, y + h / 2 + a, r[4]);
    c.set(x + i, y + h / 2 + a + 1, r[3], 0.7);
  }
  // Spectrum with peaks above a slow skyline.
  [x, y, w, h] = SCREENS[1];
  c.rect(x, y, w, h, r[0]);
  for (let i = 0; i < w - 2; i += 3) {
    const v = 0.5 + 0.24 * sine(t, 5, i / 17) + 0.2 * sine(t, 9, i / 7);
    const top = Math.round(clamp(v) * (h - 4)) + 1;
    for (let j = 0; j < top; j++) c.rect(x + 1 + i, y + h - 2 - j, 2, 1, pick(r, 0.3 + (j / h) * 0.75));
    c.rect(x + 1 + i, y + h - 4 - top + Math.round(sine(t, 4, i / 9)), 2, 1, r[4]);
  }
  // Radar.
  [x, y, w, h] = SCREENS[2];
  c.rect(x, y, w, h, r[0]);
  const cx = x + w / 2 - 0.5;
  const cy = y + h / 2 - 0.5;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const dx = (x + i - cx) / 1.4;
    const dy = y + j - cy;
    const d = Math.hypot(dx, dy);
    if (d > 4.6) continue;
    const sweep = phase(Math.atan2(dy, dx) / TAU - 6 * t);
    c.set(x + i, y + j, pick(r, d > 3.8 ? 0.45 : 0.2 + 0.7 * smooth(0.5, 1, sweep)));
  }
  if (S.dark) for (const [a, b, m, n] of SCREENS) glow(c, a + m / 2, b + n / 2, m * 1.15, r[3], 0.22);
}

// Slides out from behind the left tower and in behind the glass one, both wide enough to hide it.
function drawAirship(c, S, t) {
  const { P, dark } = S;
  const x = Math.round(lerp(80, 326, phase(t, 1, 0.141)));
  const y = Math.round(84 + 2.5 * sine(t, 2));
  for (let j = -8; j <= 8; j++) for (let i = -27; i <= 27; i++) {
    const d = (i / 27) ** 2 + (j / 8) ** 2;
    if (d > 1) continue;
    let v = 0.55 - j * 0.055 + (228 - x) * i * 0.00005;
    if (Math.abs(Math.abs(j) - 3) < 1) v -= 0.12;
    if (d > 0.86) v += j < 0 ? 0.2 : -0.16;
    c.set(x + i, y + j, tone(P.stone, clamp(v, 0, 0.99), x + i, y + j, 0.5));
  }
  poly(c, [[x - 20, y - 3], [x - 31, y - 9], [x - 31, y - 1]], P.copper[2]);
  poly(c, [[x - 20, y + 4], [x - 31, y + 10], [x - 31, y + 2]], P.copper[1]);
  c.rect(x - 32, y - 1, 9, 2, P.copper[2]);
  c.rect(x - 8, y + 9, 15, 3, P.iron[1]);
  c.rect(x - 7, y + 9, 13, 1, dark ? GLASS_LIT[2] : P.glass[5]);
  // A band of light runs along the hull.
  for (let i = -16; i <= 16; i++) {
    const k = phase(i / 33 - 4 * t);
    c.rect(x + i, y - 1, 1, 3, pick(P.screen, 0.2 + 0.79 * smooth(0.55, 1, k)));
  }
  c.set(x - 10, y + 10, P.iron[3]);
  c.rect(x - 12, y + 9 + Math.round(sine(t, 144)), 1, 2, P.iron[4]);
  if (dark) glow(c, x, y + 10, 9, P.lamp, 0.3);
}

// The ferry shuttles between the two landings, swings round on the spot and sails back.
// way is -1 with the bow to the left, 1 with the bow to the right.
const ferryAt = (t) => {
  const q = phase(t, 1, 0.26);
  const turn = smooth(0.415, 0.495, q) - smooth(0.915, 0.995, q);
  return { x: 236 - 108 * (cruise(q / 0.41) - cruise((q - 0.5) / 0.41)), way: -Math.cos(Math.PI * turn) };
};

// Hull and cabins with the bow to the left, centred on 100, 100.
function ferryBuild(P, dark) {
  const c = layer();
  const x = 100;
  const y = 100;
  for (let j = 0; j < 6; j++) c.rect(x - 24 + j, y - 2 + j, 47 - j * 2, 1, j === 0 ? P.roll[2] : j < 3 ? P.signal : j === 3 ? mix(P.signal, 0, 0.35) : P.iron[0]);
  // Sheer: bow and stern lift clear of the deck line.
  c.rect(x - 26, y - 3, 6, 1, P.roll[2]);
  c.rect(x - 27, y - 4, 3, 1, P.roll[2]);
  c.rect(x + 18, y - 3, 6, 1, P.roll[2]);
  c.rect(x - 15, y - 8, 32, 6, P.roll[1]);
  c.rect(x - 15, y - 8, 32, 1, P.roll[2]);
  for (let i = 0; i < 30; i++) if (i % 5 < 3) c.rect(x - 14 + i, y - 6, 1, 3, dark ? GLASS_LIT[2] : pick(P.glass, i % 5 ? 0.35 : 0.8));
  c.rect(x - 12, y - 13, 13, 5, P.roll[1]);
  c.rect(x - 13, y - 14, 15, 1, P.roll[2]);
  for (let i = 0; i < 11; i++) if (i % 4 < 3) c.rect(x - 11 + i, y - 12, 1, 2, dark ? GLASS_LIT[3] : P.glass[2]);
  c.rect(x + 6, y - 14, 5, 6, 0xc65a48);
  c.rect(x + 6, y - 14, 5, 2, P.iron[0]);
  c.line(x - 6, y - 20, x - 6, y - 14, P.iron[1]);
  for (let i = 0; i < 5; i++) {
    c.set(x + 13 + i * 2, y - 9, P.iron[1]);
    c.set(x + 13 + i * 2, y - 10, P.iron[i % 2 ? 1 : 2]);
  }
  return c;
}

function drawFerry(c, S, t) {
  const { P, dark, ferry } = S;
  const at = ferryAt(t);
  const x = Math.round(at.x);
  const y = 193 + Math.round(0.6 * sine(t, 6));
  // Foam stays where the stern left it, spreads and fades within five seconds.
  for (let i = 0; i < 240; i++) {
    const age = phase(t - i / 240) * 7;
    if (age >= 1) continue;
    const was = ferryAt(i / 240);
    const speed = Math.abs(ferryAt((i + 1) / 240).x - was.x);
    for (const s of [0, 1]) if (hash(i, s, 15) < 0.8 - age * 0.4) c.rect(was.x - 22 * Math.sign(was.way), 196 + s * Math.round(1 + age * 5), 2, 1, P.water[7], 0.7 * (1 - age) * clamp(speed));
  }
  // Seen from the bow the ferry is still as wide as its beam.
  const wide = (at.way < 0 ? 1 : -1) * Math.max(0.3, Math.abs(at.way));
  const reach = Math.abs(wide);
  for (let i = -Math.ceil(27 * reach); i <= 27 * reach; i++) for (let j = -20; j <= 3; j++) {
    const col = ferry.get(100 + i / wide, 100 + j);
    if (col !== KEY) c.set(x + i, y + j, col);
  }
  for (let i = 0; i < 4; i++) c.rect(x + wide * (i - 5), y - 20 + Math.round((i / 4) * Math.sin(TAU * (i / 9 - 27 * t))), 1, 2, P.blooms[1][1]);
  // Smoke leaves the funnel and then belongs to the wind.
  for (let k = 0; k < 54; k++) {
    const q = phase(t - k / 54) * 8;
    if (q >= 1) continue;
    const was = ferryAt(k / 54);
    c.disk(was.x - 8 * was.way + q * 11, 177 - q * 10, 1 + q * 2.6, P.cloud[3], 0.5 * (1 - q));
  }
  for (let j = 0; j < 6; j++) c.rect(x - (22 - j * 2) * reach, y + 4 + j, (42 - j * 4) * reach, 1, P.water[j % 2 ? 1 : 0], 0.5);
  if (dark) {
    glow(c, x, y - 5, 26, P.lamp, 0.16, 0.6);
    for (let j = 0; j < 9; j++) c.rect(x - 13 * reach + Math.round(sine(t, 8, j / 5) * 1.4), y + 5 + j * 2, (27 - j * 2) * reach, 1, GLASS_LIT[1], 0.42 - j * 0.04);
  }
}

function drawCity(c, S, t) {
  const { P, dark } = S;
  stamp(c, S.sky);
  const ox = 228;
  const oy = 36;
  if (dark) for (const s of S.stars) {
    const a = 0.25 + 0.55 * s.m + 0.2 * Math.round(sine(t, 3 + Math.floor(s.ph * 6), s.ph));
    c.set(s.x, s.y, P.orb, a);
    if (s.m > 0.93) for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) c.set(s.x + i, s.y + j, P.halo, a * 0.4);
  }
  for (const [r, a] of [[34, 0.07], [26, 0.12], [19, 0.2]]) c.disk(ox, oy, r + 0.6 * sine(t, 2), P.halo, a);
  c.disk(ox, oy, 12.4, P.orb);
  if (dark) for (const [i, j, r] of [[-4, -3, 3.2], [3, 2, 4.2], [-2, 6, 2.2], [6, -5, 1.6]]) c.disk(ox + i, oy + j, r, 0xcfdcc4, 0.75);
  cityFar(c, P.cloud, t, ox, 0.55);
  cityClouds(c, P.cloud, t, ox);

  // Signal rain falls behind the skyline and fades before it lands.
  for (const [x, n] of [[24, 0.3], [108, 0.75], [133, 0.1], [149, 0.55], [160, 0.86], [196, 0.35], [262, 0.05], [275, 0.42], [352, 0.6], [372, 0.9]]) {
    const head = Math.floor(phase(t, 2, n) * 27);
    for (let k = 0; k < 11; k++) {
      const row = head - k;
      const a = (dark ? 0.75 : 0.42) * (1 - k / 11) * (1 - smooth(50, 112, row * 7));
      if (row < 0 || a <= 0) continue;
      const g = GLYPH[Math.floor(hash(row, x, 96) * GLYPH.length)];
      for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) if ((g[j] >> (2 - i)) & 1) c.set(x + i, row * 7 + j - 5, k || !dark ? P.signal : P.pulse, a);
    }
  }
  stamp(c, S.far);
  // The mast calls out: rings open from its tip, lights climb the legs.
  for (let k = 0; k < 3; k++) {
    const q = phase(t, 6, k / 3);
    const r = 4 + q * 44;
    for (let a = 0; a < r * 7; a++) {
      const th = (a / (r * 7)) * TAU;
      if (Math.abs(Math.sin(th)) < 0.72) c.set(178 + Math.cos(th) * r, 45 + Math.sin(th) * r, dark ? P.signal : P.orb, 0.6 * (1 - q) ** 1.5);
    }
  }
  for (let k = 0; k < 7; k++) {
    const y = 150 - phase(t, 4, k / 7) * 92;
    const m = (y - 58) / 110;
    const half = 1 + 1.6 * m + 13 * m ** 3.2;
    for (const s of [-1, 1]) c.set(178 + s * half, y, dark ? P.pulse : P.orb, 0.9);
  }
  c.disk(178, 43, 1.5, 0xff6a5a);
  if (dark) glow(c, 178, 43, 9, 0xff6a5a, 0.24 + 0.2 * sine(t, 12));
  drawAirship(c, S, t);
  // A small flock crosses high up, and glides between short bouts of flapping.
  for (let k = 0; k < 5; k++) {
    const x = phase(t, 1, 0.12) * (W + 60) - 30 - Math.abs(k - 2) * 7;
    const y = 22 + (k - 2) * 4 + 3 * sine(t, 2, k / 9);
    const up = sine(t, 7, k / 11) > -0.3 ? Math.round(sine(t, 60, k / 5)) : 0;
    c.line(x - 3, y - up * 1.5, x, y, P.iron[dark ? 4 : 2]);
    c.line(x, y, x + 3, y - up * 1.5, P.iron[dark ? 4 : 2]);
  }

  stamp(c, S.town);
  for (const q of S.live) {
    const a = gate(phase(t, 1, q.ph), 0.1, 0.13, 0.55, 0.58);
    if (dark) c.rect(q.x, q.y, q.w, q.h, a > 0.5 ? q.col : P.glass[1]);
    else if (a > 0) c.rect(q.x, q.y, q.w, q.h, P.roll[2], a * 0.5);
  }
  for (const path of CONDUITS) {
    let total = 0;
    for (let i = 1; i < path.length; i++) total += Math.abs(path[i][0] - path[i - 1][0]) + Math.abs(path[i][1] - path[i - 1][1]);
    for (let k = 0; k < 3; k++) for (let m = 0; m < 7; m++) {
      let d = phase(t, 3, path[0][0] / 77 + k / 3) * (total + 7) - m;
      if (d < 0 || d > total) continue;
      for (let i = 1; i < path.length; i++) {
        const len = Math.abs(path[i][0] - path[i - 1][0]) + Math.abs(path[i][1] - path[i - 1][1]);
        if (d <= len) {
          c.set(lerp(path[i - 1][0], path[i][0], d / len), lerp(path[i - 1][1], path[i][1], d / len), P.pulse, 1 - m / 7);
          break;
        }
        d -= len;
      }
    }
  }
  drawScreens(c, S, t);
  // Window cleaners on the glass tower ride down, work, and ride back up.
  const gy = Math.round(112 + 20 * gate(phase(t, 1, 0.2), 0.05, 0.33, 0.55, 0.83));
  c.line(311, 48, 311, gy - 6, P.iron[2]);
  c.line(327, 48, 327, gy - 6, P.iron[2]);
  c.rect(308, gy, 23, 3, P.blooms[1][1]);
  c.rect(308, gy + 2, 23, 1, P.blooms[1][0]);
  c.rect(308, gy - 5, 23, 1, P.iron[3]);
  for (const [x, col, ph] of [[312, 0xe07a4e, 0], [322, 0x4f9fc0, 0.4]]) {
    c.sprite(x, gy - 8, STAND, { h: 0xf0c050, f: 0xe0a884, c: col, l: P.iron[1] });
    c.line(x + 3, gy - 5, x + 5, gy - 6 + Math.round(2 * sine(t, 18, ph)), P.roll[2]);
  }
  // Beacons, steam and a turning dish.
  for (const [x, y, ph] of [[69, 3, 0], [330, 8, 0.5]]) {
    const a = smooth(0.2, 1, sine(t, 12, ph));
    c.rect(x, y - 1, 2, 2, mix(0x8a3440, 0xff7a62, a));
    glow(c, x, y, 7, 0xff7a62, 0.42 * a);
  }
  for (const [x, y, n] of [[103, 80, 5], [28, 82, 6], [357, 111, 5]]) for (let k = 0; k < 7; k++) {
    const q = phase(t, n, k / 7);
    c.disk(x + q * q * 13 + sine(t, 3, k / 7) * q, y - q * 19, 0.9 + q * 2.8, P.cloud[4], 0.62 * (1 - q) * smooth(0, 0.1, q));
  }
  const spin = Math.cos(TAU * 6 * t);
  c.rect(376, 58, 1, 7, P.iron[2]);
  for (let j = -3; j <= 3; j++) c.line(376.5 - spin * 5 * Math.sqrt(1 - (j / 4) ** 2), 57 + j, 376.5 + spin * 2, 57 + j, P.roll[1 + (j < 0)]);
  // Laundry on the left block.
  c.line(0, 53, 18, 52, P.iron[2]);
  for (const [x, w, col] of [[2, 3, 0xe07a5e], [7, 4, P.roll[2]], [13, 3, P.blooms[1][1]]]) for (let j = 0; j < 5; j++) c.rect(x + Math.round(sine(t, 8, x / 20 - j / 9) * j * 0.28), 53 + j, w, 1, j === 4 ? mix(col, 0, 0.18) : col, dark ? 0.6 : 1);

  stamp(c, S.line);
  const nose = 135 + 1028 * t;
  for (let k = -3; k <= 1; k++) {
    const x = Math.round(nose + k * 514 - 119);
    if (x < W && x > -165) train(c, S, x, 137);
  }
  stamp(c, S.kerb);
  // Light thrown up by the river plays under the arches.
  SPANS.forEach(([a, b, rise], k) => {
    if (k !== 3) for (let i = 0; i < 4; i++) {
      const v = sine(t, 5 + (i % 3), k * 0.23 + i * 0.31);
      const x = lerp(a, b, 0.2 + i * 0.19) + 2 * sine(t, 3, i / 4 + k / 8);
      const y = 178 - rise * 0.86 + Math.abs(i - 1.5) * 2;
      if (v > 0 && inSpan(x, y) === k) c.rect(x, y, 3 + 2 * v, 1, P.water[dark ? 6 : 7], 0.5 * v);
    }
  });
  // Commuters step out of one arch and into another; cyclists cross the whole quay.
  const coats = [0xc85a4a, 0x3f7f96, 0xe0a848, 0x6a5a92, 0x4a8a62, 0xd9d2bc];
  for (let i = 0; i < 9; i++) {
    const q = phase(t, 1, hash(i, 1, 97));
    const dir = i % 2 ? 1 : -1;
    const from = Math.floor(hash(i, 2, 97) * 5) + (dir > 0 ? 0 : 3);
    const door = ([a, b]) => (a + b) / 2;
    const x = lerp(door(SPANS[from]), door(SPANS[from + dir * 3]), q);
    const a = gate(q, 0, 0.03, 0.97, 1);
    c.sprite(Math.round(x) - 2, 170, stride(x * dir), { h: 0x3a2f38, f: 0xe0b08c, c: coats[i % 6], a: mix(coats[i % 6], 0, 0.3), l: 0x27343c }, dir < 0, a * (dark ? 0.85 : 1));
    if (dir > 0 && i % 4 === 1) c.sprite(Math.round(x) + 5, 175, ["  n", "nnn", phase(x / 4) < 0.5 ? "n n" : " n "], { n: 0x6a4a3a }, false, a);
  }
  const bx = Math.round(phase(t, 1, 0.7) * (W + 30) - 15);
  for (const d of [-4, 4]) for (let a = 0; a < 8; a++) c.set(bx + d + 2.3 * Math.cos((a / 8) * TAU + bx / 2.3), 175.5 + 2.3 * Math.sin((a / 8) * TAU + bx / 2.3), P.iron[1]);
  c.line(bx - 4, 175, bx + 1, 172, 0xd2574a);
  c.line(bx + 1, 172, bx + 4, 175, 0xd2574a);
  c.sprite(bx - 2, 165, [" hh ", " hf ", " cc ", " ccc", " cc ", " ll "], { h: 0xe9d9a0, f: 0xe0b08c, c: 0x3f8f86, l: 0x27343c });
  if (dark) for (const [x, h, lean] of LAMPS) {
    glow(c, x + lean, 176 - h, 13, P.lamp, 0.34);
    glow(c, x, 178, 12, P.lamp, 0.22, 0.25);
  }

  // Water: the painted city, folded at the quay, pulled into strips by the swell.
  const w = P.water;
  for (let y = 180; y < H; y++) {
    const d = Math.max(0, y - SHORE);
    const amp = 0.5 + d * 0.11;
    const shift = Math.round(Math.sin(TAU * (y / 5.3 + 5 * t)) * amp + Math.sin(TAU * (y / 13 - 3 * t)) * amp);
    for (let x = 0; x < W; x++) {
      if (y < Math.round(quayAt(x))) continue;
      const bend = Math.sin(TAU * (x / 71 + y / 9 - 2 * t));
      const sx = (((x + shift) >> 2) << 2) + 1;
      const sy = SHORE - 2 - d * 2.6 - bend * 1.5;
      const src = mix(c.get(clamp(sx, 0, W - 1), sy), c.get(clamp(sx + 2, 0, W - 1), sy - 1), 0.5);
      const body = pick(w, clamp(0.46 - d * 0.0085 + (noise((x + shift) / 26, y / 1.5, 98) - 0.5) * 0.22));
      c.set(x, y, mix(body, src, 0.6 - d * 0.009));
    }
  }
  for (let i = 0; i < 150; i++) {
    const y = SHORE + 1 + Math.floor(hash(i, 1, 99) ** 1.25 * 33);
    const len = 2 + hash(i, 2, 99) * (4 + (y - SHORE) * 0.45);
    const a = sine(t, 4 + (i % 4), hash(i, 3, 99));
    if (a < 0.1) continue;
    const x = hash(i, 4, 99) * W + sine(t, 1, hash(i, 5, 99)) * 5;
    c.rect(x - (len * a) / 2, y, len * a, 1, w[i % 3 ? 5 : 1], 0.55);
  }
  for (let i = 0; i < 46; i++) {
    const y = SHORE + 1 + (i % 33);
    const a = sine(t, 5 + (i % 3), hash(i, 6, 99));
    const len = (2 + (y - SHORE) * 0.24) * (0.6 + 0.5 * a);
    c.rect(ox - len / 2 + (hash(i, 7, 99) - 0.5) * (5 + (y - SHORE) * 0.6), y, len, 1, dark ? P.orb : 0xfff5cf, 0.5 + 0.3 * a);
  }
  drawFerry(c, S, t);
  // Ducks paddle by the terrace.
  for (let k = 0; k < 4; k++) {
    const x = 112 + 18 * sine(t, 1, -k * 0.07);
    const flip = sine(t, 1, 0.25 - k * 0.07) < 0;
    c.sprite(x, 207 + (k % 2) + Math.round(0.5 * sine(t, 12, k / 4)), k ? ["  y", "yyb", " y "] : ["   gg", "w  go", "wwww ", " www "], { y: 0xe8c860, b: 0xc07a3a, g: 0x2f7a5a, o: 0xe8a040, w: P.roll[1] }, flip);
    c.rect(x - 2, 211 + (k % 2), 7, 1, w[5], 0.5);
  }

  stamp(c, S.near);
  drawTufts(c, S.tufts, P.leaf, P.blooms, t);
  // A cat keeps watch on the wall.
  const tail = Math.round(1.6 * sine(t, 7));
  c.sprite(64, 201, ["k  k  ", "kkkk  ", "kgkg  ", "kkkk  ", " kkkk ", " kkkkk", " kkkkk", " k kkk"], { k: dark ? 0x1d3346 : 0x2c2f3c, g: phase(t, 3) < 0.03 ? (dark ? 0x1d3346 : 0x2c2f3c) : 0xf2d060 });
  c.line(69, 208, 72, 207, dark ? 0x1d3346 : 0x2c2f3c);
  c.line(72, 207, 73 + tail, 203, dark ? 0x1d3346 : 0x2c2f3c);
}

// ---------------------------------------------------------------- lunar relay

const MOON = {
  light: {
    sky: R("5478c4 6488d0 7a9cdc 93b0e8 aec3ee c8cce4 dfcdd2 f0cbba fccda6 ffd9a8"),
    neb: R("8a98e2 a0a8f0 b8b6fa d2c8ff ecd8fb fbeaf0"),
    star: 0xffffff,
    halo: 0xf6e6ff,
    moon: R("4a4a84 5a5a98 7474b0 9693c4 b8b0d0 d8cdd6 f2e4d8 fff6e2"),
    warm: R("33244a 4b2d55 6b3c61 904f68 b56a6c d88f72 f5bb86 ffe2b0"),
    cool: R("222a52 2b3d68 345780 41778f 5a9ba2 88c0b4 bbdec6 eef5d8"),
    ridge: R("8d86b4 a596bd c0a8c0 dcbdc0"),
    metal: R("4b507c 6c739b 939bb6 bbc1cd dedfd8 fff9ea"),
    iron: R("24264a 393e66 565f86 808aa6"),
    gold: R("8a5638 cb8e48 f6d37e"),
    glass: R("26406e 3c6a94 62a0b4 a2d6d0 e2f6e4"),
    leaf: R("245a50 3d8a5c 74b868 bfe08a"),
    ember: 0xff9a4e,
    ice: 0x8ff5dc,
    lamp: 0xfff0b8,
    red: 0xe8604e,
    suit: 0xfffaf0,
  },
  dark: {
    sky: R("04050f 070a1c 0b1029 111838 192148 252c5a 363768 4e4376 6b4f7e 8a5f7e"),
    neb: R("10183c 1b2352 2a3068 41407f 625492 8f72a4"),
    star: 0xfff8ec,
    halo: 0xa8b8f0,
    moon: R("1a1f48 262d5c 3a4274 565f90 7c84ac a6abc4 cfd0d6 f4f0e2"),
    warm: R("0a081c 170f2c 29183a 442644 6b3a4e 9b5852 d4875a ffc684"),
    cool: R("060a1e 0b1732 112747 19405e 276074 438b8c 78b9a0 bde6c4"),
    ridge: R("161a40 20244e 2d2f5e 41396c"),
    metal: R("10143a 1d2550 334170 566a92 8a9db4 cddad4"),
    iron: R("05071a 0d1232 1a2349 334468"),
    gold: R("3c2c3c 8a6244 eebb6a"),
    glass: R("0a1838 143a5a 2a7080 62bba6 c2f6d4"),
    leaf: R("0f3a3e 1f6a54 4faa6a a8ea94"),
    ember: 0xff8a42,
    ice: 0x6ff0d4,
    lamp: 0xffcf80,
    red: 0xff6a54,
    suit: 0xd2dce6,
  },
};
const HORIZON = knots([[0, 179], [50, 174], [120, 169], [180, 171], [192, 175], [203, 171], [270, 170], [330, 174], [384, 182]]);
const CRATERS = [[36, 200, 30, 8], [104, 184, 17, 4], [150, 203, 34, 9], [92, 211, 22, 6], [172, 181, 10, 2.5], [236, 204, 38, 10], [212, 185, 13, 3], [300, 192, 26, 6], [352, 208, 30, 8], [276, 181, 9, 2], [128, 176, 9, 1.8], [196, 212, 14, 4]];
const CRACKS = [
  [[186, 178], [178, 183], [180, 188], [165, 192], [158, 197], [140, 199], [131, 206], [124, 216]],
  [[165, 192], [142, 190], [120, 196], [98, 199], [84, 206], [60, 210]],
  [[196, 178], [206, 183], [216, 188], [240, 189], [258, 194], [276, 200], [296, 199], [320, 204]],
  [[276, 200], [288, 208], [304, 216]],
];
const MX = 338;
const MY = 58;
const MR = 56;
const MOON_CRATERS = [[-18, -30, 9], [6, -40, 8], [28, -34, 6], [-36, -26, 8], [20, -12, 15], [-8, -10, 8], [6, 14, 14], [40, 12, 9], [-32, 12, 11], [14, 38, 7], [44, -18, 7], [-14, -42, 4], [-46, 4, 5], [28, 30, 4], [-14, 34, 6], [34, -2, 3], [-24, -4, 3], [48, 26, 5]];

function lunarBuild(mode) {
  const P = MOON[mode];
  const dark = mode === "dark";
  const sky = layer();
  brushSky(sky, P.sky, 186, 201, 0.07);
  // The star river runs from the left edge over the relay.
  for (let y = 0; y < 150; y++) for (let x = 0; x < 330; x++) {
    const axis = 62 - x * 0.24;
    const d = Math.abs(y - axis) / (46 - x * 0.09);
    const f = noise(x / 34, y / 17, 210) * 0.5 + noise(x / 15, y / 8, 211) * 0.3 + noise(x / 6, y / 4, 212) * 0.2;
    const lane = smooth(0.12, 0, Math.abs(noise(x / 40, y / 14, 213) - 0.5)) * 0.24;
    const v = f * 1.5 - d * 0.62 - lane - 0.1;
    if (v > 0.16) sky.set(x, y, tone(P.neb, clamp((v - 0.16) * 1.45, 0, 0.99), x, y, 0.45), dark ? 0.9 : 0.85);
  }
  for (let i = 0; i < 330; i++) {
    const x = hash(i, 1, 214) * W;
    const band = i % 2;
    const y = band ? 62 - x * 0.24 + (hash(i, 2, 214) + hash(i, 5, 214) - 1) * 46 : hash(i, 2, 214) * 165;
    const m = hash(i, 3, 214);
    if (y > 0) sky.set(x, y, m > 0.8 ? 0xffd9b0 : m < 0.2 ? 0xbfe6ff : P.star, (0.16 + 0.6 * hash(i, 4, 214) ** 2) * (dark ? 1 : 0.75 * (1 - y / 190)));
  }
  // Ringed giant.
  for (const front of [0, 1]) {
    for (let a = 0; a < 720; a++) for (const [r, k, al] of [[23, 0.86, 0.9], [21.6, 0.7, 0.8], [20, 0.42, 0.7], [18, 0.76, 0.85]]) {
      const th = (a / 720) * TAU;
      const u = Math.cos(th) * r;
      const v = Math.sin(th) * r * 0.24;
      if (v > 0 === !!front) sky.set(214 + u * 0.95 + v * 0.3, 60 + v - u * 0.3, pick(P.moon, k), al * (dark ? 0.75 : 0.7));
    }
    if (!front) for (let j = -12; j <= 12; j++) for (let i = -12; i <= 12; i++) if (i * i + j * j < 148) {
      const band = Math.sin((j + i * 0.3) * 0.9) * 0.08 + (noise(i / 6, (j + i * 0.3) / 1.4, 215) - 0.5) * 0.16;
      sky.set(214 + i, 60 + j, tone(P.warm, clamp((dark ? 0.5 : 0.68) + (i - j) / 44 + band, 0, 0.99), i + 20, j + 20, 0.7), dark ? 0.95 : 0.72);
    }
  }
  // Moon: a lit sphere with raised rims, then colony lights on its dark limb.
  const orb = layer();
  for (let j = -MR; j <= MR; j++) for (let i = -MR; i <= MR; i++) {
    const d2 = (i * i + j * j) / (MR * MR);
    if (d2 >= 1) continue;
    const nz = Math.sqrt(1 - d2);
    let v = 0.16 + 0.78 * smooth(-0.35, 0.95, (i / MR) * 0.62 - (j / MR) * 0.5 + nz * 0.42);
    v += (noise(i / 13 + 20, j / 11 + 20, 216) - 0.5) * 0.22 + (noise(i / 4 + 20, j / 4 + 20, 217) - 0.5) * 0.08;
    for (const [a, b, r] of MOON_CRATERS) {
      const u = (i - a) / r;
      const w = (j - b) / r;
      const d = Math.hypot(u, w * (1 + 0.25 * d2));
      if (d < 0.84) v += (-u * 0.72 + w * 0.6) * 0.24 - 0.09;
      else if (d < 1.04) v += 0.13 + (u * -0.2 + w * 0.2);
      else if (d < 1.35) v += (u * 0.7 - w * 0.6) * 0.13 * (1.35 - d) * 3;
    }
    if (d2 > 0.93 && i - j > 0) v += 0.12;
    orb.set(MX + i, MY + j, tone(P.moon, clamp(v, 0, 0.99), MX + i, MY + j, 0.55));
  }

  const ground = layer();
  // Two hazy ranges on the horizon.
  for (const [k, amp, lift, seed] of [[0, 15, 2, 220], [1, 9, -3, 224]]) for (let x = 0; x < W; x++) {
    const top = HORIZON(x) - lift - amp * (0.35 + 0.65 * noise(x / 44, 1, seed)) - jag(x / 9, seed + 1) * 4 - jag(x / 3, seed + 2) * 1.3;
    for (let y = Math.round(top); y < 190; y++) {
      const lit = jag(x / 9, seed + 1) < jag((x + 1) / 9, seed + 1);
      ground.set(x, y, tone(P.ridge, clamp(0.72 - k * 0.36 + (lit ? -0.12 : 0.12) + (y === Math.round(top) ? 0.2 : 0) + (noise(x / 5, y / 4, seed + 3) - 0.5) * 0.3), x, y, 0.6));
    }
  }
  for (let x = 0; x < W; x++) {
    const top = Math.round(HORIZON(x) + jag(x / 7, 230) * 1.2);
    for (let y = top; y < H; y++) {
      const near = (y - 160) / 56;
      const [id, crack, ox, oy] = facet(x / (7 + near * 15), y / (1.6 + near * 6), 231);
      let v = 0.47 + (id - 0.5) * 0.2 + ox * 0.1 - oy * 0.16 + (noise(x / 19, y / 5, 233) - 0.5) * 0.24 - near * 0.12;
      if (crack < 0.06) v -= 0.13;
      if (y - top < 1) v += 0.42;
      else if (y - top < 3) v += 0.2;
      for (const [cx, cy, rx, ry] of CRATERS) {
        const a = (x - cx) / rx;
        const b = (y - cy) / ry;
        const d = Math.hypot(a, b) + jag((a * 3 + b * 5) * 1.3, cx) * 0.05;
        if (d < 0.86) v += -a * 0.24 + b * 0.1 - 0.17;
        else if (d < 1.02) v += b > 0 ? 0.24 : 0.1 - a * 0.14;
        else if (d < 1.22) v += a * 0.12 + (b > 0 ? 0.05 : 0);
      }
      const warm = x + jag(y / 5, 235) * 12 < 192;
      ground.set(x, y, tone(warm ? P.warm : P.cool, clamp(v, 0, 0.99), x, y, 0.55));
    }
  }
  // Pebbles and boulders with cast shadows.
  for (let i = 0; i < 130; i++) {
    const x = Math.round(hash(i, 1, 240) * W);
    const y = Math.round(HORIZON(x) + 4 + hash(i, 2, 240) * 40);
    const r = x < 192 ? P.warm : P.cool;
    const s = 1 + Math.floor(hash(i, 3, 240) ** 3 * 3 * ((y - 160) / 40));
    ground.rect(x - s - 1, y, s * 2, 1, r[0]);
    for (let j = 0; j < s; j++) ground.rect(x - s + 1 + j, y - j, s * 2 - 1 - j, 1, pick(r, 0.42 + j * 0.16));
    if (s > 1) ground.set(x + s - 1, y - s + 1, pick(r, 0.92));
  }
  for (let i = 0; i < CRACKS.length; i++) {
    const r = i < 2 ? P.warm : P.cool;
    for (let k = 1; k < CRACKS[i].length; k++) {
      const [a, b] = [CRACKS[i][k - 1], CRACKS[i][k]];
      ground.line(a[0], a[1] - 1, b[0], b[1] - 1, r[0]);
      ground.line(a[0], a[1] + 1, b[0], b[1] + 1, r[5]);
    }
  }
  // Launch pad: four slabs that have heaved apart, scorched in the middle, dusted at the rim.
  const base = layer();
  const padTop = knots([[203, 188], [206, 186], [210, 184], [212, 181], [221, 181], [222, 182], [230, 182], [231, 181], [241, 181], [242, 182], [249, 182], [253, 184], [255, 184], [259, 187], [264, 188]]);
  const padLow = knots([[203, 188], [213, 189], [224, 187], [237, 189], [250, 188], [264, 189]]);
  for (let x = 203; x < 264; x++) for (let y = Math.round(padTop(x)); y <= padLow(x); y++) {
    const top = y - Math.round(padTop(x));
    let v = top < 1 ? 0.92 : top < 2 ? 0.62 : 0.34 + (hash(x >> 2, y, 241) - 0.5) * 0.16;
    if ([213, 221, 231, 242, 250].includes(x)) v -= 0.26;
    v -= 0.22 * Math.exp(-(((x - PAD) / 11) ** 2)) * (top < 3 ? 1 : 0.4);
    base.set(x, y, pick(P.metal, clamp(v, 0, 0.99)));
  }
  for (const [x, w] of [[208, 2], [214, 4], [223, 3], [233, 2], [238, 4], [246, 3], [254, 2]]) base.rect(x, 185 + (x % 3 === 0 ? 1 : 0), w, 1, P.gold[x % 4 ? 1 : 0]);
  // Gantry: the frame is true, everything hung on it is not.
  for (let y = 137; y < 182; y++) {
    base.set(245, y, P.iron[2]);
    base.set(251, y, P.iron[1]);
    const z = Math.abs(((y - 137) % 12) - 6);
    base.set(245 + z, y, P.iron[2]);
  }
  for (const [y, x, w] of [[137, 244, 9], [148, 245, 7], [149, 252, 3], [161, 243, 9], [172, 245, 10], [173, 253, 2]]) base.rect(x, y, w, 1, P.metal[y % 2 ? 4 : 3]);
  base.line(248, 129, 248, 137, P.iron[1]);
  for (const [x, y, w] of [[243, 181, 4], [250, 180, 4], [251, 179, 2]]) base.rect(x, y, w, 2, P.metal[2]);
  cable(base, 252, 148, 263, 183, 9, P.iron[1]);
  cable(base, 252, 161, 260, 184, 6, P.iron[2]);
  cable(base, 253, 139, 284, 150, 8, P.iron[1]);
  // Hangar: plates of several ages on a bowed frame, a lean-to and vents.
  const rib = cells([5, 4, 7, 3, 6]);
  const plate = cells([8, 6, 9, 7]);
  const eaves = marks([[9, 4, -1], [17, 6, 1], [29, 3, -1], [36, 6, 1]]);
  const roofAt = knots([[282, 144], [284, 141], [287, 140], [288, 137], [291, 137], [292, 139], [298, 139], [302, 140], [303, 138], [305, 139], [308, 143]]);
  for (let y = 136; y < 183; y++) for (let x = 282 - Math.max(0, eaves(y - 138)); x < 308 + eaves(y - 144); x++) {
    const top = Math.round(roofAt(x));
    if (y < top) continue;
    const [n, a, size] = rib(x - 282);
    const [m, b, high] = plate(y - 137 + (n % 2) * 3);
    let v = 0.42 + (x - 282) / 60 + (hash(n, m, 242) - 0.5) * 0.24 - (y - 138) / 300;
    if (y === top) v = 0.95;
    else if (y < top + 3) v += 0.18;
    if (a === size - 1) v -= 0.16;
    if (b === high - 1) v -= hash(n, m, 243) < 0.4 ? 0.04 : 0.12;
    if (x < 284) v = 0.16;
    if (a === 1 && b === 1) v += 0.2;
    base.set(x, y, tone(P.metal, clamp(v, 0, 0.99), x, y, 0.4));
  }
  base.rect(288, 154, 14, 5, P.iron[0]);
  for (const [x, w, h] of [[289, 2, 3], [292, 2, 3], [295, 2, 2], [298, 3, 3]]) base.rect(x, 155, w, h, dark ? P.lamp : P.glass[3]);
  base.line(287, 153, 302, 152, P.metal[5]);
  base.rect(293, 171, 7, 12, P.iron[0]);
  base.rect(294, 172, 5, 11, P.iron[1]);
  for (const y of [174, 177, 179]) base.rect(294, y, 5, 1, P.iron[2]);
  for (const [x, w] of [[286, 3], [290, 2], [294, 3], [299, 2], [302, 2]]) base.rect(x, 165 + (x > 298 ? 1 : 0), w, 2, P.gold[x % 3 ? 1 : 0]);
  base.rect(289, 133, 2, 4, P.metal[2]);
  base.rect(288, 132, 4, 1, P.metal[4]);
  base.line(304, 130, 303, 138, P.iron[2]);
  poly(base, [[308, 163], [313, 166], [313, 184], [308, 184]], (x, y) => pick(P.metal, y < 168 ? 0.8 : y % 5 === 0 ? 0.22 : 0.36));
  // Observatory drum, riveted from salvaged plates and stood on boulders.
  const ring = (n) => Math.round(1.8 * Math.sqrt(Math.max(0, 1 - n * n)));
  const sheet = cells([6, 4, 7, 5, 8, 5, 6]);
  const tier = cells([7, 5, 8, 6]);
  const bulge = marks([[4, 5, 1], [12, 3, -1], [18, 5, 1]]);
  for (let y = 158; y < 184; y++) for (let x = 312 - bulge(y - 158); x <= 352 + bulge(y - 155); x++) {
    const n = clamp((x - 332) / 20.5, -1, 1);
    const [i, a, wide] = sheet(x - 310);
    const [j, b, high] = tier(y - 158 + (i % 3) * 2);
    let v = 0.48 + n * 0.3 - (y - 158) / 130 + (y < 160 ? 0.3 : 0) + (hash(i, j, 245) - 0.5) * 0.2;
    if (a === wide - 1 || b === high - 1) v -= hash(i, j, 246) < 0.3 ? 0.04 : 0.13;
    else if (a === 0 && b === 0) v += 0.18;
    if (Math.abs(n) > 0.94) v -= 0.12;
    base.set(x, y + ring(n), tone(P.metal, clamp(v, 0, 0.99), x, y, 0.4));
  }
  for (const [x, y, w, h, shut] of [[315, 168, 4, 6, 0], [321, 169, 5, 6, 0], [338, 169, 4, 6, 1], [344, 167, 5, 6, 0]]) {
    base.rect(x, y, w, h, P.iron[0]);
    base.rect(x + 1, y + 1, w - 2, h - 2, shut ? P.metal[2] : dark ? P.lamp : P.glass[2]);
    base.rect(x - 1, y - 1, w + 1, 1, P.metal[5]);
    base.set(x + w - 1, y + h, P.metal[1]);
  }
  base.rect(328, 172, 8, 14, P.iron[0]);
  base.rect(329, 174, 6, 12, P.glass[1]);
  base.rect(331, 174, 1, 12, P.glass[3]);
  base.line(327, 172, 337, 171, P.metal[5]);
  for (const [x, y, w] of [[327, 186, 11], [325, 187, 9], [331, 188, 9]]) base.rect(x, y, w, 1, P.metal[y === 187 ? 3 : 4]);
  // Gallery rail: bent posts, one bay missing, following the curve of the drum.
  for (const [x, lean] of [[309, 0], [313, 0], [316, 1], [322, 0], [327, 0], [334, 0], [338, -1], [347, 0], [351, 0], [355, 1]]) base.line(x, 157 + ring((x - 332) / 24), x + lean, 154 + ring((x - 332) / 24), P.iron[2]);
  for (let x = 309; x < 356; x++) {
    const y = ring((x - 332) / 24);
    if (x < 339 || x > 346) base.set(x, 154 + y, P.metal[3]);
    base.set(x, 157 + y, P.metal[(x * 5) % 17 < 3 ? 3 : 5]);
    if ((x * 7) % 23 < 15) base.set(x, 158 + y, P.metal[1]);
  }
  // Pipes strapped to the outside, a ladder, a drooping power line.
  base.line(341, 159, 341, 166, P.metal[1]);
  base.line(341, 166, 343, 168, P.metal[1]);
  base.line(343, 168, 343, 183, P.metal[1]);
  for (const y of [162, 171, 178]) base.rect(340 + (y > 167 ? 2 : 0), y, 3, 1, P.metal[4]);
  for (let y = 160; y < 184; y += 3) base.rect(318, y + (y % 2), 2, 1, P.iron[1]);
  cable(base, 304, 143, 311, 156, 4, P.iron[1]);
  // Connecting tube to the garden, in corrugated lengths on uneven trestles.
  for (let x = 352; x < 362; x++) {
    const y = 177 + [0, 0, 1, 1, 1, 2, 2, 2, 3, 3][x - 352];
    for (let j = 0; j < 5; j++) base.set(x, y + j, pick(P.metal, 0.9 - j * 0.17 - (x % 3 === 0 ? 0.24 : 0)));
    if (x === 355 || x === 360) base.rect(x, y + 5, 1, 3, P.iron[1]);
  }
  // Wind-blown regolith has banked up against every wall.
  drift(base, P.cool, [[206, 187], [212, 187], [218, 189], [224, 190]], 191, 247);
  drift(base, P.cool, [[250, 188], [257, 185], [262, 186], [270, 189]], 190, 248);
  drift(base, P.cool, [[278, 186], [283, 180], [286, 181], [290, 184], [294, 186]], 187, 249);
  drift(base, P.cool, [[299, 186], [304, 183], [309, 180], [313, 182], [319, 185], [325, 187]], 188, 250);
  drift(base, P.cool, [[336, 188], [343, 185], [349, 181], [355, 182], [361, 186], [366, 189]], 190, 251);
  for (const [x, y, w, h] of [[310, 184, 7, 4], [319, 186, 5, 3], [346, 184, 8, 4], [281, 184, 5, 3], [305, 185, 5, 3]]) boulder(base, P.cool, x, y, w, h);

  const near = layer();
  rock(near, P.warm, 0, 118, knots([[0, 183], [12, 184], [18, 187], [34, 187], [46, 190], [61, 188], [78, 190], [86, 194], [98, 199], [106, 207], [118, 216]]), () => H, { seed: 251, base: 0.42, size: 9, tall: 2.6, crown: 0.34 });
  rock(near, P.cool, 334, 383, knots([[334, 216], [340, 210], [346, 205], [355, 203], [362, 199], [383, 197]]), () => H, { seed: 256, base: 0.42, size: 9, tall: 2.6, crown: 0.34 });
  // Big dish footing: three pours of concrete on broken ground, one corner gone.
  const footTop = knots([[25, 188], [29, 185], [33, 183], [47, 183], [48, 184], [66, 184], [67, 182], [83, 182], [84, 184], [91, 185], [94, 188], [99, 190]]);
  const footLow = knots([[25, 188], [35, 191], [48, 189], [58, 191], [73, 190], [88, 192], [99, 190]]);
  for (let x = 25; x < 99; x++) for (let y = Math.round(footTop(x)); y <= footLow(x); y++) {
    const top = y - Math.round(footTop(x));
    let v = top < 1 ? 0.95 : 0.6 - top * 0.07 + (hash(x >> 2, y >> 1, 252) - 0.5) * 0.18;
    if ([33, 47, 48, 66, 67, 83, 91].includes(x)) v -= 0.28;
    if ((x === 57 || x === 58 + (y % 2)) && top > 1) v -= 0.3;
    near.set(x, y, tone(P.metal, clamp(v, 0, 0.99), x, y, 0.4));
  }
  for (let y = 142; y < 185; y++) {
    const half = 6 + (y - 142) * 0.42;
    for (let x = Math.round(61 - half); x <= 61 + half; x++) {
      const n = (x - 61) / half;
      const cell = (y - 142) % 14;
      const strut = Math.abs(Math.abs(n) - Math.abs(cell / 7 - 1)) < 1.3 / half;
      if (Math.abs(n) > 1 - 2.2 / half) near.set(x, y, pick(P.metal, n > 0 ? 0.85 : 0.3));
      else if (cell === 0) near.set(x, y, pick(P.metal, 0.66));
      else if (strut) near.set(x, y, pick(P.metal, 0.5));
      else if (Math.abs(n) < 0.34) near.set(x, y, pick(P.iron, 0.3 + n));
    }
  }
  for (const [x, y, w] of [[40, 181, 7], [41, 180, 4], [76, 180, 7], [77, 179, 4]]) near.rect(x, y, w, 2, pick(P.metal, y % 2 ? 0.7 : 0.45));
  // Service hut: slumped roof, a prop, a mended wall.
  for (let x = 74; x < 91; x++) {
    const top = 172 + (x < 79 ? 1 : x > 87 ? 1 : 0);
    for (let y = top; y < 184; y++) near.set(x, y, pick(P.metal, y === top ? 0.95 : x > 87 ? 0.72 : (x === 80 && y > 175) || (y === 180 && x < 81) ? 0.3 : 0.5 + (hash(x >> 2, y >> 2, 253) - 0.5) * 0.2));
  }
  near.line(91, 184, 88, 174, P.gold[0]);
  near.rect(76, 176, 4, 4, dark ? P.lamp : P.glass[2]);
  near.rect(75, 175, 6, 1, P.metal[1]);
  near.rect(83, 175, 4, 9, P.iron[1]);
  near.rect(83, 174, 5, 1, P.metal[4]);
  near.rect(76, 169, 6, 4, P.metal[2]);
  near.rect(77, 168, 4, 1, P.metal[4]);
  near.line(86, 164, 85, 172, P.iron[2]);
  cable(near, 66, 176, 76, 171, 4, P.iron[1]);
  cable(near, 90, 180, 112, 197, 4, P.warm[0]);
  drift(near, P.warm, [[22, 190], [28, 187], [34, 188], [42, 190], [50, 192]], 193, 254);
  drift(near, P.warm, [[70, 192], [79, 189], [87, 187], [95, 188], [103, 193]], 194, 255);
  for (const [x, y, w, h] of [[53, 188, 6, 3], [90, 187, 6, 4], [30, 187, 5, 3]]) boulder(near, P.warm, x, y, w, h);
  // Flag, equipment crates that were dropped rather than stacked.
  near.line(104, 188, 103, 201, P.metal[5]);
  poly(near, [[19, 181], [28, 180], [29, 188], [20, 189]], (x, y) => P.gold[y < 183 ? 2 : (x + y) % 9 === 0 ? 0 : 1]);
  near.line(24, 181, 25, 188, P.gold[0]);
  poly(near, [[10, 184], [18, 183], [19, 189], [11, 190]], (x, y) => pick(P.metal, y < 185 ? 0.9 : 0.42));
  near.line(9, 191, 21, 190, P.warm[1]);
  const stars = Array.from({ length: 70 }, (_, i) => ({ x: hash(i, 1, 260) * W, y: hash(i, 2, 260) * 160, m: hash(i, 3, 260), ph: hash(i, 4, 260) })).filter((s) => Math.hypot(s.x - MX, s.y - MY) > MR + 3);
  const lights = Array.from({ length: 34 }, (_, i) => ({ x: MX - 34 + (hash(i, 1, 261) - 0.5) * 32, y: MY + 26 + (hash(i, 2, 261) - 0.5) * 22, ph: hash(i, 3, 261) })).filter((s) => Math.hypot(s.x - MX, s.y - MY) < MR - 2);
  return { P, dark, sky: bake(sky), orb: bake(orb), ground: bake(ground), base: bake(base), near: bake(near), stars, lights };
}

// A parabolic reflector seen from its front side, pointing along (cos a, sin a).
function dish(c, P, x, y, r, a, detail) {
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  const m = 0.42;
  for (let j = -Math.ceil(r * 1.2); j <= r * 1.2; j++) for (let i = -Math.ceil(r * 1.2); i <= r * 1.2; i++) {
    const s = -i * uy + j * ux;
    const q = i * ux + j * uy;
    const k = s / r;
    if (Math.abs(k) > 1) continue;
    const face = Math.sqrt(1 - k * k) * r * m;
    const X = Math.round(x + i);
    const Y = Math.round(y + j);
    if (Math.abs(q) <= face) {
      const b = q / (r * m);
      const d = Math.hypot(k, b);
      const nx = -(k * -uy + b * ux);
      const ny = -(k * ux + b * uy);
      let v = 0.56 + (nx * 0.62 - ny * 0.5) * 0.36 * d;
      if (d > 0.93) v = 0.99;
      else if (detail && (Math.abs(d - 0.62) < 0.6 / r || Math.abs(d - 0.32) < 0.6 / r)) v -= 0.13;
      else if (detail && d > 0.3 && Math.abs(phase((Math.atan2(b, k) / TAU) * 14) - 0.5) * d * r * 0.3 < 0.42) v -= 0.09;
      c.set(X, Y, tone(P.metal, clamp(v, 0, 0.99), X, Y, 0.45));
    } else if (q < 0 && -q < face + r * 0.34 * (1 - k * k)) {
      const v = 0.3 - k * uy * -0.2 + (detail && Math.abs((((k + 1) * 5) % 1) - 0.5) < 0.12 ? 0.14 : 0);
      c.set(X, Y, tone(P.metal, clamp(v, 0, 0.99), X, Y, 0.4));
    }
  }
  const fx = x + ux * r * 0.82;
  const fy = y + uy * r * 0.82;
  for (const k of [-0.86, 0, 0.86]) c.line(x - uy * r * k + ux * (k ? 0 : -r * 0.38), y + ux * r * k + uy * (k ? 0 : -r * 0.38), fx, fy, P.metal[detail ? 1 : 2]);
  if (detail) {
    c.disk(fx, fy, 2.2, P.iron[1]);
    c.disk(fx - ux, fy - uy, 1.2, P.gold[2]);
  } else c.set(fx, fy, P.gold[2]);
  return [fx, fy];
}

// The relay keeps station over the dish in a slow figure of eight, like a real one on a tilted orbit.
const satellite = (t) => ({ x: 121 - 55 * sine(t, 1, 0.25), y: 28.6 - 5 * sine(t, 2) });
const DISH = [61, 128];

function drawSatellite(c, S, t) {
  const { P, dark } = S;
  const { x, y } = satellite(t);
  const a = -0.27;
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  const turn = 3.7 + 1.2 * sine(t, 2, 0.03);
  for (const s of [-1, 1]) {
    c.line(x, y, x + ux * 13 * s, y + uy * 13 * s, P.metal[4]);
    for (let i = 12; i < 35; i++) for (let j = -turn; j <= turn; j += 0.5) {
      const X = x + ux * i * s - uy * j;
      const Y = y + uy * i * s + ux * j;
      const seam = (i - 12) % 6 === 0 || Math.abs(j) < 0.3;
      c.set(X, Y, Math.abs(j) > turn - 0.6 ? P.metal[4] : seam ? P.iron[1] : pick(P.glass, 0.12 + 0.5 * smooth(0.6, 1, sine(t, 4, i / 60)) + (j < 0 ? 0.14 : 0)));
    }
  }
  for (let j = -7; j <= 7; j++) for (let i = -6; i <= 6; i++) {
    const v = 0.44 + i * 0.045 - j * 0.03 + (j === -7 ? 0.24 : 0) - (i === -6 ? 0.2 : 0);
    c.set(x + i, y + j, i > -4 && i < 2 && j > -4 && j < 5 ? pick(P.gold, 0.3 + (j % 3 === 0 ? 0 : 0.4) + i * 0.05) : tone(P.metal, clamp(v, 0, 0.99), i + 8, j + 8, 0.3));
  }
  c.rect(x - 4, y + 8, 8, 2, P.iron[2]);
  c.rect(x - 2, y + 10, 4, 2, P.gold[1]);
  c.line(x - 3, y - 7, x - 7, y - 13, P.metal[3]);
  poly(c, [[x - 15, y - 13], [x - 5, y - 17], [x - 6, y - 12]], P.metal[5]);
  c.line(x + 4, y - 7, x + 7, y - 14, P.metal[4]);
  const blink = smooth(0.4, 1, sine(t, 16));
  c.set(x + 7, y - 15, P.red);
  glow(c, x + 7, y - 15, 5, P.red, 0.5 * blink);
  if (dark) glow(c, x, y, 20, P.halo, 0.1);
}

const PAD = 226;
// Behind this spot the base hides the crawler, so it can take the next rocket on board.
const HANGAR = 297;
// Ready on the pad, ignition, liftoff, ten seconds of climb. The crawler goes home at walking pace
// and brings the next rocket out before the loop ends.
const IGNITE = 0.14;
const LIFTOFF = 0.17;
const CLIMB = 0.28;
function drawRocket(c, S, x, y, burn, t) {
  const { P } = S;
  // Flame first, then the hull.
  if (burn > 0) {
    const len = 26 * burn * (0.9 + 0.1 * sine(t, 90));
    for (let i = 0; i < len; i++) {
      const k = i / len;
      const half = (2.8 - 2.4 * k) * (0.9 + 0.2 * Math.sin(i * 1.3 - t * TAU * 120));
      for (let j = -Math.ceil(half + 1); j <= half + 1; j++) {
        const e = Math.abs(j) / (half + 0.5);
        if (e < 1.3) c.set(x + j, y + 2 + i, e < 0.45 && k < 0.6 ? 0xfffbe2 : e < 0.85 ? 0xffd27a : P.ember, (1 - k * 0.8) * (e > 1 ? 0.5 : 1));
      }
    }
    glow(c, x, y + 6, 26, P.ember, 0.34 * burn);
  }
  for (let j = 0; j < 31; j++) {
    const half = j < 9 ? 3.7 * Math.sqrt(j / 9) : 3.7;
    for (let i = -Math.round(half); i <= half; i++) {
      let col = pick(P.metal, clamp(0.72 + i * 0.09, 0, 0.99));
      if (j < 7) col = i > 0 ? P.red : mix(P.red, 0x20183a, 0.25);
      else if (j === 14 || j === 24) col = P.iron[1];
      else if (j > 24 && j < 28) col = (i + j) % 4 < 2 ? P.iron[1] : col;
      c.set(x + i, y - 30 + j, col);
    }
  }
  c.rect(x - 1, y - 19, 3, 3, P.iron[0]);
  c.set(x, y - 18, P.glass[4]);
  for (const s of [-1, 1]) poly(c, [[x + s * 3.5, y - 9], [x + s * 8, y + 1], [x + s * 3.5, y - 1]], s > 0 ? P.red : mix(P.red, 0x20183a, 0.3));
  c.rect(x - 2, y + 1, 5, 1, P.iron[0]);
}

function drawLaunch(c, S, t) {
  const { P, dark } = S;
  const crawler = PAD + (HANGAR - PAD) * (cruise((t - 0.25) / 0.32) - cruise((t - 0.6) / 0.33));
  const k = clamp((t - LIFTOFF) / CLIMB);
  const ry = 176 - 230 * k ** 2.1;
  const smoke = (q, x, y, r, a) => {
    if (q <= 0 || q >= 1) return;
    const hot = (dark ? 0.6 : 0.3) * (1 - q);
    const R0 = r * Math.sqrt(1 - q * q);
    const fade = a * (1 - q ** 3);
    c.disk(x, y + 1, R0, mix(P.metal[dark ? 2 : 3], P.ember, hot * 0.8), fade);
    c.disk(x, y, R0 * 0.88, mix(P.metal[dark ? 3 : 4], P.ember, hot * 0.6), fade);
    c.disk(x + R0 * 0.25, y - R0 * 0.35, R0 * 0.5, mix(P.metal[dark ? 4 : 5], 0xffd9a0, hot), fade);
  };
  for (let i = 0; i < 46; i++) {
    const s = i % 2 ? 1 : -1;
    const q = (t - IGNITE - (i / 46) * 0.12) / 0.2;
    const e = 1 - (1 - clamp(q)) ** 2;
    smoke(q, PAD + s * (4 + e * (18 + 40 * hash(i, 1, 270))), 181 - e * 14 * hash(i, 2, 270), 2 + e * (4 + 5 * hash(i, 3, 270)), 0.85);
  }
  for (let i = 0; i < 40; i++) {
    const at = i / 40;
    const born = LIFTOFF + CLIMB * (at * 0.95) ** (1 / 2.1);
    const q = (t - born) / 0.2;
    smoke(q, PAD + (hash(i, 4, 270) - 0.5) * 6 + q * 7 * (hash(i, 5, 270) - 0.3), 182 - 218 * at, 2 + q * 5, 0.62);
  }
  // Crawler: tracks, deck, warning lamps.
  const x = Math.round(crawler);
  c.rect(x - 13, 178, 27, 3, P.metal[3]);
  c.rect(x - 13, 178, 27, 1, P.metal[5]);
  for (const d of [-13, 5]) {
    c.rect(x + d, 181, 9, 4, P.iron[0]);
    for (let i = 0; i < 9; i++) if (phase((i - x) / 3) < 0.4) c.set(x + d + i, 184, P.iron[3]);
  }
  if (t < LIFTOFF || t > 0.58) drawRocket(c, S, x, 177, t < LIFTOFF ? 0.55 * smooth(IGNITE, LIFTOFF, t) : 0, t);
  else if (k < 1) drawRocket(c, S, PAD + sine(t, 70) * 0.3, ry, 0.55 + 0.45 * smooth(0, 0.2, k), t);
  // Gantry arm swings clear before ignition.
  const arm = 1 - smooth(IGNITE - 0.07, IGNITE, t) + smooth(0.93, 1, t);
  for (const y of [150, 162]) c.rect(245 - Math.round(14 * arm), y, Math.round(14 * arm), 2, P.metal[2]);
  const vent = gate(phase(t, 1, 0.07), 0, 0.03, IGNITE + 0.04, IGNITE + 0.07);
  if (vent > 0) for (let i = 0; i < 6; i++) {
    const q = phase(t, 8, i / 6);
    c.disk(PAD + 5 + q * 11, 170 + q * 6, 1 + q * 2.4, P.metal[5], 0.5 * (1 - q) * vent);
  }
}

function drawObservatory(c, S, t) {
  const { P, dark } = S;
  const turn = 0.42 * sine(t, 1, 0.15) - 0.04;
  const x0 = 332;
  const y0 = 158;
  for (let j = 0; j <= 21; j++) for (let i = -20; i <= 20; i++) {
    const d2 = (i * i + j * j) / 420;
    if (d2 > 1) continue;
    const nz = Math.sqrt(1 - d2);
    const lon = Math.atan2(i / 20.5, nz) - turn;
    let v = 0.42 + (i / 20.5) * 0.34 + (j / 20.5) * 0.2 + nz * 0.06;
    if (Math.abs(phase(lon / (Math.PI / 7)) - 0.5) > 0.42) v -= 0.13;
    if (j % 7 === 0) v -= 0.07;
    if (j < 2 + ((i + 40) % 9 < 2 ? 1 : 0)) v -= 0.18;
    for (const [a, b, w, h, d] of [[-0.9, 3, 0.34, 5, 0.12], [-0.2, 9, 0.28, 4, -0.1], [0.75, 5, 0.3, 6, -0.12], [1.3, 2, 0.4, 4, 0.1], [-1.5, 8, 0.4, 5, -0.08]]) if (lon > a && lon < a + w && j >= b && j < b + h) v += lon < a + 0.05 || j === b ? -0.16 : d;
    let col = tone(P.metal, clamp(v, 0, 0.99), x0 + i, y0 - j, 0.45);
    // The slit and the warm instrument room.
    const slit = Math.abs(i - 20.5 * Math.sin(turn) * Math.sqrt(1 - (j / 21) ** 2));
    if (j > 3 && slit < 3.4) col = slit > 2.4 ? P.iron[1] : dark ? mix(P.gold[1], P.lamp, clamp(1 - j / 18)) : P.iron[0];
    c.set(x0 + i, y0 - j, col);
  }
  const bx = x0 + 20.5 * Math.sin(turn) * 0.75;
  const dx = Math.sin(turn) * 0.75;
  c.line(bx, y0 - 8, bx + dx * 16, y0 - 24, P.iron[0]);
  c.line(bx + 1, y0 - 8, bx + 1 + dx * 16, y0 - 24, P.metal[2]);
  c.line(bx + 2, y0 - 8, bx + 2 + dx * 16, y0 - 24, P.metal[5]);
  // Guide laser: dashes climb the beam.
  for (let i = 0; i < 140; i++) {
    const a = (dark ? 0.62 : 0.4) * (1 - i / 140) * (phase(i / 13 - 16 * t) < 0.55 ? 1 : 0.45);
    c.set(bx + 1 + dx * (16 + i), y0 - 25 - i, P.ice, a);
  }
}

const ASTRO = [
  [" www ", "wwvv ", "wwvv ", " www ", "bwwww", "bwww ", "bwww ", " w w ", " w  w"],
  [" www ", "wwvv ", "wwvv ", " www ", "bwww ", "bwwww", "bwww ", " ww  ", " ww  "],
];
function drawLunar(c, S, t) {
  const { P, dark } = S;
  stamp(c, S.sky);
  for (const s of S.stars) {
    const tw = 0.45 + 0.4 * Math.round(sine(t, 2 + Math.floor(s.ph * 7), s.ph)) * 0.6;
    const a = tw * (0.4 + 0.6 * s.m) * (dark ? 1 : 0.8);
    c.set(s.x, s.y, P.star, a);
    if (s.m > 0.86) for (const [i, j, k] of [[1, 0, 0.6], [-1, 0, 0.6], [0, 1, 0.6], [0, -1, 0.6], [2, 0, 0.2], [-2, 0, 0.2], [0, 2, 0.2], [0, -2, 0.2]]) c.set(s.x + i, s.y + j, P.halo, a * k);
  }
  // Solar wind folds over the horizon as an aurora.
  for (let x = 0; x < W; x++) for (const [k, col, y0, amp] of [[0, P.ember, 158, 34], [1, P.ice, 156, 42]]) {
    const here = k ? smooth(150, 260, x) : 1 - smooth(130, 230, x);
    const fold = 0.5 + 0.5 * Math.sin(TAU * (x / 87 + k * 0.3 + t)) * Math.sin(TAU * (x / 37 - 2 * t));
    const h = amp * (0.75 + 0.25 * fold);
    for (let j = 0; j < h; j++) c.set(x, y0 - j + 5 * Math.sin(TAU * (x / 120 + t)), col, (dark ? 0.34 : 0.2) * here * (1 - j / h) * (0.25 + 0.75 * fold * fold));
  }
  for (const [r, a] of [[MR + 13, 0.06], [MR + 8, 0.08], [MR + 4, 0.12]]) c.disk(MX, MY, r, P.halo, a);
  // A shuttle circles the moon, passing behind it for half of each orbit.
  const orbit = (behind) => {
    for (let k = 0; k < 16; k++) {
      const th = TAU * (t - k * 0.006);
      const z = Math.sin(th);
      if (z < 0 !== behind) continue;
      const x = MX + 72 * Math.cos(th);
      const y = MY + 20 * z + 26 * Math.cos(th);
      if (k) c.set(x, y, P.ice, 0.6 * (1 - k / 16));
      else c.rect(x - 1, y - 1, 3, 2, dark ? P.star : P.metal[5]);
    }
  };
  orbit(true);
  stamp(c, S.orb);
  for (const q of S.lights) c.set(q.x, q.y, P.lamp, (dark ? 0.85 : 0.55) * (0.55 + 0.45 * Math.round(sine(t, 3, q.ph))));
  orbit(false);
  // Paired meteors, twice per loop, as in the first version; three far ones between them.
  const streak = (t0, len, x0, y0, dx, dy, tail, hot, cold) => {
    const q = phase(t - t0) / len;
    if (q >= 1) return;
    const a = Math.sin(Math.PI * Math.min(1, q * 1.06)) ** 0.6;
    const n = Math.hypot(dx, dy);
    for (let i = 0; i < tail; i++) {
      const k = i / tail;
      c.set(x0 + dx * q - (dx / n) * i, y0 + dy * q - (dy / n) * i, mix(hot, cold, k), a * (1 - k));
      if (i < 6) c.set(x0 + dx * q - (dx / n) * i, y0 + dy * q - (dy / n) * i - 1, hot, a * 0.6 * (1 - k * 3));
    }
  };
  for (const at of [0.97, 0.47]) {
    streak(at, 0.13, 404, 102, -150, 64, 44, 0xfff0c4, P.ember);
    streak(at + 0.012, 0.13, 440, 108, -150, 64, 44, 0xeafff6, P.ice);
  }
  for (const [at, x, y] of [[0.2, 150, 30], [0.36, 90, 78], [0.8, 250, 66]]) streak(at, 0.05, x, y, -70, 34, 22, P.star, P.halo);
  drawSatellite(c, S, t);

  stamp(c, S.ground);
  // Heat runs through the cracks.
  CRACKS.forEach((path, i) => {
    let d = 0;
    const col = i < 2 ? P.ember : P.ice;
    for (let k = 1; k < path.length; k++) {
      const [a, b] = [path[k - 1], path[k]];
      const n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
      for (let j = 0; j < n; j++, d++) {
        const v = 0.35 + 0.65 * smooth(0.2, 1, sine(t, 4, -d / 46));
        const x = lerp(a[0], b[0], j / n);
        const y = lerp(a[1], b[1], j / n);
        c.set(x, y, mix(col, 0xfffbe0, v * 0.5), 0.45 + 0.5 * v);
        c.set(x, y - 1, col, 0.3 * v);
        c.set(x, y + 1, col, 0.22 * v);
      }
    }
  });
  // The array on the ridge turns with the main dish.
  const sat = satellite(t);
  const aim = Math.atan2(sat.y - DISH[1], sat.x - DISH[0]);
  for (const x of [112, 131, 149, 166]) {
    const y = Math.round(HORIZON(x));
    c.rect(x, y - 7, 1, 9, P.metal[2]);
    c.line(x - 3, y + 2, x, y - 4, P.metal[1]);
    c.line(x + 3, y + 2, x, y - 4, P.metal[3]);
    dish(c, P, x, y - 10, 6.5, aim, false);
  }
  drawLaunch(c, S, t);
  stamp(c, S.base);
  const warn = smooth(0.3, 1, sine(t, 16));
  c.set(248, 128, P.red);
  glow(c, 248, 128, 6, P.red, 0.5 * warn);
  if (dark) {
    glow(c, PAD, 180, 34, P.lamp, 0.2, 0.3);
    glow(c, 332, 186, 26, P.lamp, 0.22, 0.24);
    glow(c, 295, 183, 16, P.lamp, 0.2, 0.3);
  }
  drawObservatory(c, S, t);

  // Rover patrol: out, turn, home, dust behind the wheels.
  const at = sine(t, 1, 0.62);
  const left = sine(t, 1, 0.87) < 0;
  const s = left ? -1 : 1;
  const roll = 176 + 30 * at;
  const rx = Math.round(roll);
  const ry = 199 + Math.round(1.2 * Math.sin(rx / 5));
  const speed = Math.abs(sine(t, 1, 0.87));
  for (let i = 0; i < 10; i++) {
    const q = phase(t, 8, i / 10);
    c.disk(rx - s * (12 + q * 17), ry + 5 - q * 5, 1 + q * 2.2, pick(rx < 192 ? P.warm : P.cool, 0.8), 0.5 * (1 - q) * speed);
  }
  const col = (i, j, w, h, v) => c.rect(s > 0 ? rx + i : rx - i - w + 1, ry + j, w, h, v);
  for (const i of [-10, -3, 5]) {
    c.disk(rx + s * (i + 2), ry + 4, 2.4, P.iron[0]);
    c.set(rx + s * (i + 2) + Math.cos(roll / 2.4) * 1.4, ry + 4 + Math.sin(roll / 2.4) * 1.4, P.metal[4]);
  }
  col(-11, -1, 22, 3, P.metal[3]);
  col(-11, -1, 22, 1, P.metal[5]);
  col(-1, -7, 10, 6, P.metal[4]);
  col(2, -6, 6, 4, P.glass[2]);
  col(5, -6, 2, 2, P.glass[4]);
  col(-10, -4, 8, 3, P.gold[1]);
  col(-10, -4, 8, 1, P.gold[2]);
  c.line(rx - s * 8, ry - 5, rx - s * 8, ry - 13, P.metal[4]);
  c.rect(rx - s * 8 - 2, ry - 14, 5, 1, P.metal[5]);
  col(10, 0, 2, 2, P.lamp);
  if (dark) for (let i = 0; i < 30; i++) for (let j = -Math.floor(i * 0.12); j <= i * 0.2; j++) c.set(rx + s * (12 + i), ry + 1 + j, P.lamp, 0.3 * (1 - i / 30));

  stamp(c, S.near);
  // Garden dome: the only green thing on this world.
  for (let i = -13; i <= 13; i++) for (let j = 0; j <= 14; j++) if (i * i + j * j < 190) {
    const X = 366 + i;
    const Y = 197 - j;
    const n = noise(X / 3 + sine(t, 2, j / 40) * 0.5 * (j / 14), Y / 3, 280);
    const plant = j < 3 + n * 11;
    c.set(X, Y, plant ? tone(P.leaf, clamp(0.15 + n * 0.5 + j * 0.035), X, Y, 0.8) : P.glass[dark ? 1 : 3], plant ? 1 : 0.62);
    if (i * i + j * j > 160 || i % 9 === 0 || j === 7) c.set(X, Y, P.metal[5], i * i + j * j > 160 ? 0.85 : 0.35);
  }
  c.line(373, 187, 376, 191, 0xffffff, 0.8);
  for (const [x, y] of [[360, 189], [368, 191], [374, 193]]) c.rect(x, y, 2, 2, P.red);
  for (const [x, y, w] of [[351, 197, 5], [355, 198, 6], [360, 197, 5], [366, 198, 4], [369, 197, 6], [374, 198, 7]]) {
    c.rect(x, y, w, 2, P.cool[4]);
    c.rect(x + 1, y, w - 2, 1, P.cool[6]);
    c.set(x, y + 1, P.cool[1]);
  }
  if (dark) glow(c, 366, 190, 20, P.leaf[3], 0.22);

  // Main dish and its link to the satellite.
  c.disk(DISH[0], DISH[1] + 13, 5, P.metal[2]);
  c.rect(DISH[0] - 6, DISH[1] + 12, 13, 6, P.metal[1]);
  c.rect(DISH[0] - 6, DISH[1] + 12, 13, 1, P.metal[4]);
  const [fx, fy] = dish(c, P, DISH[0], DISH[1], 33, aim, true);
  const link = gate(phase(t + 0.1), 0.04, 0.1, 0.72, 0.8);
  if (link > 0) {
    const L = Math.hypot(sat.x - fx, sat.y - fy);
    // Teal calls go up. Warm replies come down between them.
    for (let k = 0; k < 6; k++) for (const back of [0, 1]) {
      const q = back ? 1 - phase(t, 3, k / 6) : phase(t, 4, k / 6);
      const px = lerp(fx, sat.x, q);
      const py = lerp(fy, sat.y, q);
      const nx = (sat.x - fx) / L;
      const ny = (sat.y - fy) / L;
      const a = link * Math.sin(Math.PI * q) * (dark ? 0.95 : 0.85);
      if (back) c.disk(px - ny * 5, py + nx * 5, 1.1, P.ember, a);
      else for (let i = -3.5; i <= 3.5; i += 0.5) c.set(px - ny * i - nx * i * i * 0.3, py + nx * i - ny * i * i * 0.3, dark ? P.ice : P.star, a);
    }
    glow(c, fx, fy, 8, P.ice, 0.4 * link);
  }
  // Flag and crew. Low gravity makes for long hops.
  for (let i = 0; i < 12; i++) for (let j = 0; j < 7; j++) {
    const v = Math.sin(TAU * (i / 11 - 5 * t));
    c.set(105 + i, 188 + j + Math.round(v * i * 0.12), j > 1 && j < 5 && i > 2 && i < 7 ? P.lamp : pick(P.cool, 0.45 + v * 0.12));
  }
  const crew = (x, y, q, flip, hop) => {
    const up = Math.abs(Math.sin(Math.PI * q)) * hop;
    c.rect(x, y + 9, 4, 1, 0x120f2a, 0.5);
    c.sprite(Math.round(x), Math.round(y - up), ASTRO[up > 1 ? 0 : 1], { w: P.suit, v: P.gold[1], b: P.metal[2] }, flip);
  };
  const walk = sine(t, 1, 0.1);
  crew(150 + 26 * walk, 200, phase(t, 10) * 1, sine(t, 1, 0.35) < 0, 5);
  crew(276 + 12 * sine(t, 1, 0.6), 188, phase(t, 8, 0.3), sine(t, 1, 0.85) < 0, 4);
  crew(96, 192, 0, false, 0);
  c.line(100, 196, 102, 193 + Math.round(1.5 * sine(t, 12)), P.suit);
  // Something small lives in the left crater. It looks around, then ducks.
  const peek = Math.round(5 * gate(phase(t, 2), 0.3, 0.36, 0.72, 0.78));
  if (peek) {
    c.rect(134, 207 - peek, 6, peek, pick(P.cool, 0.35));
    c.rect(135, 206 - peek, 4, 1, pick(P.cool, 0.5));
    const look = Math.round(sine(t, 6) * 0.6);
    c.set(135 + look, 208 - peek, P.ice);
    c.set(138 + look, 208 - peek, P.ice);
  }
}

// ---------------------------------------------------------------- prism rift

const RIFT = {
  light: {
    haze: R("7f8fe0 95a2ec abb2f4 c0c0f8 d4ccfb e6d5fa f4dff4 fdeaf0"),
    rock: R("2e2456 453874 604e96 7f68b4 a088cc c2a9e0 e2cdf2 f9ecfb"),
    back: R("5c56a8 746cbc 8f86d0 aca2e2 c8bdf0 e2d6f8"),
    deep: R("1c1440 2a1d5a 3f2a7c 5c3ca2"),
    stone: R("30264e 4c3e70 6d5c94 9180b2 b5a6cc d8cce2 f6eef6"),
    blue: R("1f3488 2d56b8 427ee2 66acf6 a0d8ff e8fbff"),
    pink: R("5e2078 922f98 c448b2 ee6cc6 ffa4dc ffe8f4"),
    teal: R("0e4e64 147680 24a09a 50ccb8 9cf0d6 ecfff2"),
    violet: R("3a2886 6042ba 8a66e2 b290f6 d6c0ff f7f0ff"),
    gold: R("9a5a4c d8945c ffd490 fff2cc"),
    water: R("3a3a86 5054a6 6c74c4 8c98de b0b8f0 d6d4fa f8ecfa"),
    cloth: R("8c3a3c d0603e f59a5a"),
    skin: 0xf0c4a0,
    dark: 0x2a1f48,
    spark: 0xffffff,
    leaf: R("2a3f86 3a68a4 4a9cb4 74ccba b4eecc"),
    blooms: [R("a03a9a ea6cc8 ffd2ee"), R("2a7ea0 52c8c8 d2fff0"), R("7a4ccc b08cf4 efe4ff")],
  },
  dark: {
    haze: R("080820 0d0c2c 15113c 20174e 2e1f64 402878 57348c 7446a0"),
    rock: R("05051a 0b0a28 14123a 21194e 332563 4e377e 7455a2 aa88d0"),
    back: R("0b0b2a 12103a 1b174c 272060 382c78 503e94"),
    deep: R("04041a 0a0828 140e3e 24165c"),
    stone: R("0a0820 151232 25204c 3c3468 5a5088 877cb0 c4b8dc"),
    blue: R("0f1b56 1c368e 3059c4 4c8eee 86ccff e0f8ff"),
    pink: R("3a1156 681e7c 9e329c d850b8 ff8ad4 ffe0f2"),
    teal: R("07303f 0d525e 188078 34b4a0 7ee8cc e2fff0"),
    violet: R("20155c 3c2890 6244c2 906ce8 c0a2ff f0e6ff"),
    gold: R("5e2f3a b46a44 ffc070 ffeebc"),
    water: R("05061c 0a0c30 121648 1e2464 323c88 5264b0 9aaae0"),
    cloth: R("5a2234 a04438 e88a52"),
    skin: 0xd8a488,
    dark: 0x07061a,
    spark: 0xfff4ff,
    leaf: R("0a1238 122a5a 1c5674 348c90 7cd8b4"),
    blooms: [R("6a2078 d850b8 ffc4ea"), R("145a78 38c0b8 c8fff0"), R("4a2c9c 9470ee e6d8ff")],
  },
};
const RX = 252;
const RY = 94;
const TILT = 1.021;
const POOL = 172;
// Pool edge, and the carved blocks: how far each one stands out, and where its joint slipped.
const bankAt = knots([[0, 176], [40, 175], [58, 173], [66, 176], [84, 177], [92, 173], [108, 172], [115, 175], [133, 176], [140, 172], [160, 171], [167, 174], [181, 175], [188, 172], [203, 171], [220, 173], [236, 174], [246, 171], [268, 172], [277, 175], [297, 176], [304, 173], [318, 172], [327, 175], [345, 177], [384, 178]]);
const PROUD = [0, 0.02, 0, -0.022, 0, 0.012, 0, -0.05, 0, 0.014, -0.018, 0.022, 0, 0, -0.06, -0.03, 0, 0.018, 0, 0.01, -0.024, 0, 0.022, 0, -0.042, 0, 0.012, 0];
const JOINT = [0, 0.14, 0.05, 0.2, 0, 0.1, 0.18, 0.02, 0.12, 0, 0.16, 0.08, 0.22, 0.04, 0, 0.18, 0.1, 0.02, 0.2, 0.06, 0.14, 0, 0.1, 0.2, 0.03, 0.15, 0.07, 0.12];
const carved = (a) => {
  const q = (a / TAU + 1) * 28;
  const i = Math.floor(q);
  const f = q - i - JOINT[i % 28];
  return f < 0 ? [i + 27, 1 + f] : [i, f];
};
// Portal space: radius 1 is the outer edge of the carved ring.
const portal = (x, y) => {
  const dx = x - RX;
  const dy = y - RY;
  const u = (dx * Math.cos(TILT) + dy * Math.sin(TILT)) / 78;
  const v = (-dx * Math.sin(TILT) + dy * Math.cos(TILT)) / 54;
  return [Math.hypot(u, v), Math.atan2(v, u)];
};
const onRing = (r, a) => {
  const u = Math.cos(a) * 78 * r;
  const v = Math.sin(a) * 54 * r;
  return [RX + u * Math.cos(TILT) - v * Math.sin(TILT), RY + u * Math.sin(TILT) + v * Math.cos(TILT)];
};

// A six-sided crystal: three visible faces, a cut tip, light trapped inside.
function crystal(L, x, y, len, w, deg, ramp, seed, o = {}) {
  const a = (deg * Math.PI) / 180;
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  const tip = w * (1.5 + 0.7 * hash(seed, 1, 300));
  const m1 = -0.42 + 0.3 * hash(seed, 2, 300);
  const m2 = 0.3 + 0.35 * hash(seed, 3, 300);
  const reach = len + w;
  for (let j = -Math.ceil(reach); j <= reach; j++) for (let i = -Math.ceil(reach); i <= reach; i++) {
    const p = i * ux + j * uy;
    const q = -i * uy + j * ux;
    if (p < 0 || p > len) continue;
    const step = Math.floor((p + seed * 3) / (8 + (seed % 4) * 3)) + (q > 0 ? 3 : 0) + seed;
    const ledge = [0, 0.8, 0, -0.9, 0.6, 0, -1.1][step % 7] * Math.min(1, w / 8);
    const half = p > len - tip ? (w * (len - p)) / tip : w * (0.86 + 0.14 * (p / len)) + ledge;
    if (Math.abs(q) > half) continue;
    const snapped = seed < 380 && seed % 5 === 2 && p > len - tip * (0.5 + (0.22 * q) / w);
    if (snapped) continue;
    const X = Math.round(x + i);
    const Y = Math.round(y + j);
    // Screen-right faces catch the portal unless the caller flips the light.
    const n = (q / w) * (uy < 0 ? 1 : -1) * (o.flip ? -1 : 1);
    const inTip = p > len - tip - (Math.abs(n) < 0.35 ? w * 0.3 : 0);
    let v = n < m1 ? 0.2 : n < m2 ? 0.44 : 0.66;
    if (inTip) v += 0.2;
    v += (p / len - 0.5) * 0.16;
    const streak = noise((q + p * 0.22) / 2.4, p / 15, seed + 310);
    if (streak > 0.72) v += 0.15;
    else if (streak < 0.24) v -= 0.1;
    if (Math.abs(n - m1) < 0.7 / w || Math.abs(n - m2) < 0.7 / w) v += 0.2;
    if (half - Math.abs(q) < 0.9) v += n > 0 ? 0.24 : -0.16;
    if (p < 9) v -= (9 - p) * 0.03;
    const col = pick(ramp, clamp(v, 0, 0.999));
    L.set(X, Y, o.haze ? mix(col, o.haze, o.fade) : col);
  }
}

const CLUSTER = [
  // x, base y, length, half width, angle, family
  [6, 216, 128, 15, -84, "blue"], [-6, 216, 84, 12, -68, "violet"], [40, 220, 88, 13, -76, "pink"], [26, 218, 62, 9, -98, "teal"],
  [62, 222, 52, 9, -58, "blue"], [14, 220, 44, 8, -72, "teal"], [54, 220, 36, 6, -88, "violet"], [78, 222, 34, 6, -46, "pink"],
  [382, 216, 122, 16, -98, "blue"], [392, 214, 90, 12, -112, "violet"], [352, 220, 78, 12, -106, "pink"], [368, 220, 58, 10, -82, "teal"],
  [334, 222, 50, 8, -122, "blue"], [378, 222, 44, 9, -104, "teal"], [322, 222, 34, 6, -134, "violet"],
];
const FAMILY = ["pink", "violet", "blue", "teal", "violet", "pink"];

function riftBuild(mode) {
  const P = RIFT[mode];
  const dark = mode === "dark";
  const back = layer();
  for (let y = 0; y < 176; y++) for (let x = 0; x < W; x++) {
    const d = Math.hypot(x - RX, (y - RY) * 1.15);
    const v = 1.02 - d / 285 + (noise(x / 40, y / 9, 320) - 0.5) * 0.2 + (noise(x / 13, y / 4, 321) - 0.5) * 0.07;
    back.set(x, y, tone(P.haze, clamp(v, 0, 0.99), x, y, 0.5));
  }
  // Far spires stand in the haze.
  for (let i = 0; i < 26; i++) {
    const k = hash(i, 1, 322);
    const x = 24 + i * 13.5 + hash(i, 2, 322) * 8;
    const near = i % 3 === 0;
    crystal(back, x, 180, 34 + k * (near ? 62 : 86) * (1 - Math.abs(x - 110) / 330), 4 + hash(i, 3, 322) * 5, -90 + (hash(i, 4, 322) - 0.5) * 26, P.back, i + 330, { haze: P.haze[5], fade: near ? 0.22 : 0.52, flip: x > RX });
  }
  const roof = layer();
  rock(roof, P.back, 0, 383, () => -8, (x) => knots([[0, 112], [30, 92], [62, 74], [92, 60], [122, 40], [160, 32], [188, 16], [250, 9], [310, 14], [344, 34], [384, 66]])(x) + jag(x / 7, 340) * 5 + jag(x / 2.6, 341) * 2, { seed: 342, base: 0.5, size: 19, depth: 0, crown: 0, bed: 21, under: 0.3 });
  rock(roof, P.rock, 0, 383, () => -8, (x) => knots([[0, 92], [18, 88], [40, 62], [58, 44], [84, 26], [120, 17], [168, 9], [220, 2], [300, 3], [340, 18], [384, 38]])(x) + jag(x / 8, 345) * 6 + jag(x / 2.6, 346) * 2, { seed: 347, base: 0.4, size: 15, depth: 0, crown: 0, bed: 18, under: 0.36 });
  // Hanging crystals and small stalactites.
  for (const [x, y, len, w, deg, f, k] of [[334, 6, 46, 9, 118, "pink", 1], [366, 14, 62, 12, 112, "blue", 2], [352, 16, 34, 6, 96, "violet", 3], [290, -4, 30, 5, 78, "blue", 4], [302, -2, 20, 4, 100, "teal", 5], [104, 14, 26, 5, 74, "violet", 6], [92, 18, 38, 6, 90, "blue", 7], [80, 22, 22, 4, 108, "pink", 8], [40, 54, 24, 5, 82, "teal", 9], [380, 22, 40, 7, 100, "teal", 10]])
    crystal(roof, x, y, len, w, deg, P[f], k + 350, { flip: x > RX });

  // Shore, banks and the carved ring.
  const shore = layer();
  rock(shore, P.rock, 0, 383, knots([[0, 158], [22, 162], [40, 166], [52, 161], [64, 165], [80, 168], [93, 163], [101, 167], [120, 169], [133, 165], [142, 168], [158, 170], [171, 166], [184, 169], [205, 171], [232, 170], [250, 171], [272, 170], [288, 166], [297, 169], [312, 165], [326, 168], [341, 160], [352, 164], [368, 157], [384, 154]]), bankAt, { seed: 361, base: 0.36, size: 9, crown: 0.36, depth: 0.2 });
  // Blocks that fell from the ring, and stones the pool has not covered.
  for (const [x, y, w, h] of [[208, 167, 7, 5], [213, 170, 9, 4], [297, 166, 6, 5], [304, 169, 8, 4]]) boulder(shore, P.stone, x, y, w, h);
  const stones = layer();
  for (const [x, y, w, h] of [[137, 183, 8, 4], [147, 188, 11, 5], [155, 186, 6, 3], [171, 179, 5, 2], [283, 183, 9, 4], [291, 187, 6, 3], [194, 177, 6, 2]]) {
    boulder(stones, P.rock, x, y, w, h);
    stones.rect(x + 1, y, w - 3, 1, P.rock[6]);
    stones.rect(x - 1, y + h, w + 1, 1, P.water[1]);
    stones.rect(x + 2, y + h + 1, w - 3, 1, P.water[0]);
    stones.set(x - 2, y + h, P.water[5]);
    stones.set(x + w, y + h, P.water[5]);
  }
  // Broken glints where the water laps, not a line round the pool.
  for (const [x, w, k] of [[62, 5, 4], [77, 3, 5], [99, 6, 4], [119, 4, 5], [146, 8, 5], [172, 3, 4], [187, 5, 6], [205, 9, 5], [230, 4, 4], [243, 7, 6], [264, 4, 5], [283, 6, 4], [308, 3, 5], [321, 6, 4]])
    for (let i = 0; i < w; i++) stones.set(x + i, Math.floor(bankAt(x + i)) + 1, P.water[i === 0 || i === w - 1 ? 4 : k]);
  // Side of the ring, then its face.
  const face = layer();
  for (let y = 8; y < 182; y++) for (let x = 170; x < 332; x++) {
    const [rs, as] = portal(x - 6, y - 2);
    if (rs < 1.045 + PROUD[carved(as)[0] % 28] && rs > 0.8) face.set(x, y, tone(P.stone, clamp(0.16 + (Math.floor((as / TAU) * 78) % 3 === 0 ? 0.12 : 0) + (rs > 1.02 ? 0.12 : 0)), x, y, 0.4));
  }
  const disc = [];
  for (let y = 8; y < 182; y++) for (let x = 170; x < 332; x++) {
    const [r, a] = portal(x, y);
    const [block, f] = carved(a);
    if (r > 1.045 + PROUD[block % 28]) continue;
    // Broken corners.
    if (r > 1.0 && [2, 9, 13, 19, 25].includes(block % 28) && f + (r - 1) * 9 > 1.08) continue;
    if (r < 0.885) {
      disc.push([x, y, r, a]);
      continue;
    }
    const k = (r - 0.885) / (0.16 + PROUD[block % 28]);
    const lit = -Math.sin(a + TILT) * 0.13 - Math.cos(a + TILT) * 0.05;
    let v = 0.52 + lit + (hash(block, 1, 365) - 0.5) * 0.18 + (noise(x / 4, y / 4, 366) - 0.5) * 0.2;
    if (f < 0.07) v -= 0.28;
    else if (f < 0.17) v += 0.12;
    if (k > 0.86) v += 0.26;
    else if (k < 0.12) v -= 0.22;
    else if (k > 0.24 && k < 0.3) v -= 0.16;
    if (hash(x, y, 367) < 0.02) v -= 0.2;
    if ([3, 8, 16, 21, 26].includes(block % 28) && Math.abs(k - 0.95 + f * (block % 2 ? 1.1 : 0.7) + (hash(x >> 1, y >> 1, 364) - 0.5) * 0.14) < 0.055) v -= 0.3;
    // Moss of tiny crystals grows on the lower stones.
    const moss = y > 120 && noise(x / 5, y / 3, 368) > 0.62 && k > 0.4;
    face.set(x, y, moss ? pick(P.teal, 0.3 + hash(x, y, 369) * 0.5) : tone(P.stone, clamp(v, 0, 0.99), x, y, 0.4));
  }
  const halo = [];
  for (let y = 0; y < POOL; y++) for (let x = 144; x < 360; x++) {
    const [r] = portal(x, y);
    if (r > 0.86 && r < 1.32) halo.push([x, y, r < 1.13 ? 0.25 : r < 1.22 ? 0.13 : 0.05]);
  }
  const near = layer();
  rock(near, P.rock, 0, 152, knots([[0, 175], [16, 176], [24, 180], [44, 179], [52, 176], [66, 180], [82, 183], [92, 185], [118, 186], [127, 189], [134, 191], [142, 198], [147, 207], [152, 217]]), () => H, { seed: 371, base: 0.36, size: 12, crown: 0.36 });
  rock(near, P.rock, 284, 383, knots([[284, 217], [291, 211], [296, 205], [307, 204], [314, 195], [327, 193], [338, 186], [352, 187], [360, 182], [384, 179]]), () => H, { seed: 376, base: 0.36, size: 12, crown: 0.36, light: -1 });
  const gems = layer();
  CLUSTER.forEach(([x, y, len, w, deg, f], i) => crystal(gems, x, y, len, w, deg, P[f], i + 380, { flip: x > 200 }));
  for (let i = 0; i < 16; i++) {
    const right = i % 2;
    const x = right ? 306 + hash(i, 1, 385) * 70 : 70 + hash(i, 1, 385) * 60;
    crystal(gems, x, right ? 214 - (x - 306) * 0.24 : 186 + (x - 70) * 0.28, 7 + hash(i, 2, 385) * 8, 2.2, -90 + (hash(i, 3, 385) - 0.5) * 60, P[FAMILY[i % 6]], i + 390, { flip: !!right });
  }
  const tufts = [
    ...makeTufts(401, 60, (a, b) => [66 + a * 72, 190 + a * a * 22 + b * 9, 7]),
    ...makeTufts(402, 54, (a, b) => [296 + a * 62, 210 - a * 17 + b * 8, 7]),
  ];
  ivy(face, P, [[191, 52, 15, -2], [195, 45, 9, 1], [230, 21, 8, -1], [299, 143, 13, 2], [305, 131, 8, 2]]);
  const isles = ISLES.map(([x, y, top, low], n) => {
    const L = layer();
    const crown = knots(top);
    const root = knots(low);
    for (let i = top[0][0]; i <= top.at(-1)[0]; i++) {
      const from = -Math.round(crown(i));
      const to = Math.round(root(i));
      for (let j = from; j <= to; j++) {
        const [id, crack] = facet((i + 60) / 5.5, (j + 20) / 6 + n, 436);
        // Beds of harder rock stand out as ledges.
        const bed = (j - Math.round(i * 0.16) + 40) % 7;
        let v = 0.52 + (id - 0.5) * 0.3 + i / 95 - j / 54 - (crack < 0.1 ? 0.14 : 0) + (bed === 0 ? 0.14 : bed === 1 ? -0.1 : 0);
        if (to - j < 2) v -= 0.16;
        L.set(x + i, y + j, tone(P.rock, clamp(v, 0, 0.99), x + i, y + j, 0.4));
      }
      // Turf hangs over the edge in clumps of different length.
      const turf = 2 + [1, 0, 2, 4, 1, 0, 3, 1, 5, 2, 0, 1][(i + 48 + n * 5) % 12];
      for (let j = 0; j < Math.min(turf, to - from); j++) L.set(x + i, y + from + j, pick(P.teal, clamp(0.76 - j * 0.12 + hash(i, j, 438) * 0.16, 0, 0.99)));
      if (hash(i, n, 439) < 0.5) L.set(x + i, y + from - 1, pick(P.teal, 0.5 + 0.4 * hash(i, 5, 439)));
      if (hash(i, 3, 439) < 0.2) L.rect(x + i, y + from - 3, 1, 2, P.pink[4]);
      // Roots and drips.
      if (hash(i, n, 440) < 0.13) for (let j = 1; j < 3 + 6 * hash(i, 6, 440); j++) L.set(x + i + (j > 3 ? 1 : 0), y + to + j, P.rock[j < 3 ? 2 : 1]);
    }
    return bake(L);
  });
  return { P, dark, back: bake(back), roof: bake(roof), shore: bake(shore), stones: bake(stones), face: bake(face), near: bake(near), gems: bake(gems), isles, disc, halo, tufts };
}

// x, y, crown (height above y) and root (depth below), each as [offset, value] points. The low
// place in each crown is where its water leaves.
const ISLES = [
  [112, 106, [[-23, -4], [-20, -1], [-17, 1], [-15, 0], [-14, -2], [-10, -2], [-9, 1], [-5, 3], [0, 2], [5, 1], [9, 2], [13, 4], [16, 3], [17, 0], [21, -1], [24, -4]], [[-23, 5], [-20, 6], [-16, 7], [-15, 13], [-11, 15], [-8, 12], [-4, 20], [-1, 24], [1, 22], [3, 15], [7, 18], [10, 16], [12, 9], [16, 11], [19, 6], [24, 5]]],
  [158, 47, [[-14, -3], [-11, 0], [-9, 1], [-8, -1], [-5, -1], [-4, 2], [0, 4], [4, 3], [6, 1], [10, 0], [14, -3]], [[-14, 4], [-10, 5], [-7, 4], [-5, 10], [-2, 12], [0, 9], [4, 14], [6, 8], [10, 6], [14, 4]]],
  [66, 122, [[-10, -3], [-7, 0], [-6, -1], [-3, -1], [-2, 1], [2, 3], [5, 2], [6, 0], [10, -3]], [[-10, 4], [-7, 5], [-4, 6], [-2, 11], [0, 8], [3, 9], [5, 5], [10, 4]]],
];

// Back and belly of the far swimmer, nose to the right.
const WHALE = [
  knots([[-30, -1], [-22, -3], [-17, -3], [-15, -6], [-12, -5], [-4, -8], [6, -10], [16, -9], [23, -7], [28, -3], [30, 0]]),
  knots([[-30, 1], [-20, 2], [-10, 5], [0, 8], [10, 10], [19, 9], [26, 6], [30, 2]]),
];

function drawPortal(c, S, t) {
  const { P, dark } = S;
  const rot = t / 2;
  const arms = [P.blue, P.violet, P.pink];
  const spin = t;
  for (const [x, y, r, a] of S.disc) {
    if (r > 0.735) {
      // Twelve crystal plates in two sets of six colors, so half a turn closes the loop.
      const q = phase(a / TAU - rot) * 12;
      const f = phase(q);
      const k = (r - 0.735) / 0.15;
      const ramp = P[FAMILY[Math.floor(q) % 6]];
      if (f < 0.09 || k < 0.07 || k > 0.95) {
        c.set(x, y, P.deep[f < 0.09 ? 0 : 1]);
        continue;
      }
      let v = 0.5 + (k - 0.5) * 0.34 - Math.sin(a + TILT) * 0.08;
      if (k > 0.8 || f < 0.17) v += 0.26;
      else if (k < 0.24 || f > 0.92) v -= 0.22;
      else if (Math.abs(f - 0.24 - k * 0.5) < 0.05) v += 0.2;
      c.set(x, y, pick(ramp, clamp(v, 0, 0.999)));
      continue;
    }
    // The world beyond: three spiral arms, stars drawn inward, a bright heart.
    const lr = Math.log(r + 0.045);
    const w = phase(a / TAU - spin - lr * 0.42);
    const arm = Math.pow(0.5 + 0.5 * Math.cos(w * 3 * TAU), 2.4);
    const ramp = arms[Math.floor(phase(w + 1 / 6) * 3)];
    const fall = clamp(1.12 - r * 1.2);
    let v = arm * (0.32 + 0.68 * fall) + 0.42 * Math.exp(-r * r * 60) + (noise(Math.cos(a - spin * TAU) * r * 15 + 40, Math.sin(a - spin * TAU) * r * 15 + 40, 410) - 0.5) * 0.3 * arm;
    let col = pick(P.deep, clamp(0.12 + fall * 0.5 + arm * 0.4, 0, 0.99));
    const lv = v + dither(x, y) * 0.12;
    if (lv > 0.3) col = mix(col, pick(ramp, clamp(lv * 0.95 - 0.1, 0, 0.99)), 0.86);
    if (r < 0.075 + 0.008 * sine(spin, 9)) col = 0xffffff;
    else if (r < 0.12) col = P.pink[5];
    // Stars: polar cells sliding toward the middle.
    const ring = lr * 7 + 60 + 18 * spin;
    const cell = Math.floor((a / TAU + 1) * 40);
    const star = hash(cell, ((Math.floor(ring) % 18) + 18) % 18, 411);
    if (star < 0.07 && phase(ring) < 0.26 && phase((a / TAU + 1) * 40) < 0.4) col = mix(col, P.spark, 0.9);
    c.set(x, y, col);
  }
  // Something vast swims past on the far side.
  const q = phase(t, 1, 0.87);
  if (q < 0.75) {
    const wx = 170 + q * 220;
    const wy = 127 - q * 16 + 2 * sine(t, 3);
    const a = 0.92 * gate(q, 0.03, 0.15, 0.6, 0.72);
    const wag = (i) => Math.sin(i / 13 - t * TAU * 5) * 3 * clamp((14 - i) / 44);
    const put = (x, y, col) => portal(x, y)[0] < 0.72 && c.set(x, y, col, a);
    for (let i = -30; i <= 30; i++) {
      const up = Math.round(WHALE[0](i) + wag(i));
      const down = Math.round(WHALE[1](i) + wag(i));
      for (let j = up; j <= down; j++) {
        const k = (j - up) / (down - up + 1);
        // Pale throat pleats, a mottled back, a lit spine.
        const pleat = i > 4 && k > 0.58 && (j - (i >> 2)) % 2 === 0;
        put(wx + i, wy + j, j === up ? P.violet[i % 7 === 0 ? 3 : 4] : pleat ? P.violet[3] : k > 0.66 ? P.violet[1] : hash(i >> 1, j >> 1, 412) < 0.16 ? P.violet[2] : P.violet[0]);
      }
    }
    const tail = wag(-30);
    const flap = 2 * Math.sin(-34 / 13 - t * TAU * 5);
    poly({ set: put }, [[wx - 29, wy + tail - 1], [wx - 36, wy + tail - 5 - flap], [wx - 43, wy + tail - 7 - flap], [wx - 38, wy + tail], [wx - 41, wy + tail + 6 + flap], [wx - 34, wy + tail + 3], [wx - 29, wy + tail + 2]], P.violet[1]);
    const row = 3 * sine(t, 4);
    poly({ set: put }, [[wx + 11, wy + 6], [wx + 5, wy + 8], [wx - 4, wy + 14 + row], [wx - 7, wy + 17 + row], [wx + 1, wy + 15 + row], [wx + 9, wy + 10]], P.violet[2]);
    put(wx + 22, wy + 1, P.gold[2]);
    put(wx + 23, wy + 1, P.gold[3]);
  }
}

// The two rift comets keep their paths. Up close they are ribbon eels made of light.
function eel(c, ramp, q, pass, path, t) {
  const n = 92;
  const show = 1 - smooth(0.84, 1, q);
  const at = (k) => {
    const s = q - k * 0.0036;
    const [x, y] = path(Math.max(0, s));
    return [x, y + (hash(pass, 1, 420) - 0.5) * 14 * clamp(s * 2) + Math.sin(k * 0.17 - t * TAU * 26) * (0.4 + k * 0.038), s];
  };
  for (let k = n; k >= 0; k--) {
    const [x, y, s] = at(k);
    if (s <= 0) continue;
    const u = k / n;
    const half = k < 8 ? 1.6 + k * 0.25 : 3.5 * Math.pow(1 - u, 0.75);
    const a = show * (1 - u * 0.75) * smooth(0, 0.05, s);
    // Dorsal and ventral fins ripple along the body.
    const fin = half + 3.4 * Math.sin(Math.PI * Math.min(1, u * 1.15)) * (0.62 + 0.38 * Math.sin(k * 0.42 - t * TAU * 32));
    if (k > 9) for (const s2 of [-1, 1]) for (let j = half; j <= fin; j++) c.set(x, y + s2 * j, ramp[j > fin - 1 ? 4 : 2], a * 0.42);
    for (let j = -half; j <= half; j++) {
      const e = j / (half + 0.3);
      c.set(x, y + j, pick(ramp, clamp(0.68 - e * 0.36 - u * 0.24 + (k % 12 < 3 && Math.abs(e) < 0.5 ? 0.16 : 0), 0, 0.99)), a);
    }
  }
  const [x, y] = at(0);
  if (q > 0.02) {
    c.disk(x + 1, y, 2.4, ramp[4], show);
    c.rect(x - 2, y, 2, 1, ramp[5], show);
    c.set(x, y - 1, 0x160c30, show);
    c.line(x - 1, y + 1, x - 6, y + 4 + Math.sin(t * TAU * 14), ramp[4], show * 0.7);
    c.line(x - 1, y - 1, x - 6, y - 4 - Math.sin(t * TAU * 14), ramp[4], show * 0.7);
  }
}

function jelly(c, x, y, r, ramp, t, ph, glowA) {
  const beat = sine(t, 6, ph);
  const w = r * (1 + 0.14 * beat);
  const h = r * (0.95 - 0.16 * beat);
  glow(c, x, y, r * 2.6, ramp[3], glowA);
  for (let k = -2; k <= 2; k++) for (let i = 0; i < r * 2.3; i++)
    c.set(x + k * w * 0.36 + Math.sin(i * 0.5 - t * TAU * 6 + k + ph * 9) * (0.3 + i * 0.12), y + 1 + i, ramp[k % 2 ? 3 : 4], 0.8 * (1 - i / (r * 2.3)));
  for (let j = -Math.ceil(h); j <= 1; j++) for (let i = -Math.ceil(w); i <= w; i++) {
    const d = (i / w) ** 2 + (j / h) ** 2;
    if (d > 1 && !(j > -1 && Math.abs(i) <= w)) continue;
    let v = 0.42 + (i / w) * 0.16 - (j / h) * 0.24;
    if (d > 0.72 && j < 0) v += 0.26;
    if (j === 1) v = Math.round(i + ph * 9) % 3 === 0 ? 0.9 : 0.55;
    c.set(x + i, y + j, pick(ramp, clamp(v, 0, 0.99)), 0.86);
  }
  c.rect(x - w * 0.4, y - h * 0.62, 2, 1, ramp[5]);
}

function mushroom(c, P, x, y, h, w, ramp, glowA, t) {
  const lean = 0.8 * sine(t, 2, x / 50);
  for (let j = 0; j < h; j++) c.rect(x + (lean * j) / h, y - j, 2, 1, pick(P.stone, 0.8 - (j / h) * 0.25));
  const X = x + lean;
  glow(c, X + 1, y - h, w * 2.6, ramp[3], glowA);
  for (let j = 0; j < w * 0.75; j++) {
    const half = w * Math.sqrt(1 - (j / (w * 0.75)) ** 2);
    for (let i = -half; i <= half; i++) c.set(X + 0.5 + i, y - h - j, pick(ramp, clamp(0.36 + j * 0.1 + i * 0.03, 0, 0.9)));
  }
  c.rect(X + 0.5 - w * 0.8, y - h + 1, w * 1.7, 1, ramp[4]);
  c.set(X - w * 0.4, y - h - 2, ramp[5]);
  c.set(X + w * 0.5, y - h - 1, ramp[5]);
}

function drawRift(c, S, t) {
  const { P, dark } = S;
  stamp(c, S.back);
  // Slow rays open from the rift.
  const slow = hold(t, 180);
  for (let k = 0; k < 9; k++) {
    const a = TAU * (k / 9) + 0.14 * sine(slow, 1, k / 5);
    const wide = 0.05 + 0.03 * hash(k, 1, 430);
    const pow = (dark ? 0.12 : 0.2) * (0.55 + 0.45 * sine(hold(t, 72), 2, k / 9));
    const [ax, ay] = onRing(1, a - wide);
    const [bx, by] = onRing(1, a + wide);
    const far = 2.7;
    poly({ set: (x, y, col) => c.set(x, y, col, pow * (1 - clamp((portal(x, y)[0] - 1) / 1.7))) }, [[ax, ay], [bx, by], [RX + (bx - RX) * far, RY + (by - RY) * far], [RX + (ax - RX) * far, RY + (ay - RY) * far]], dark ? P.violet[3] : 0xffffff);
  }
  stamp(c, S.roof);
  stamp(c, S.shore);
  const beat = Math.round((0.5 + 0.5 * sine(t, 6)) * 4) / 4;
  for (const [x, y, a] of S.halo) c.set(x, y, dark ? P.violet[3] : 0xfff4ff, a * (0.75 + 0.35 * beat));
  stamp(c, S.face);
  drawPortal(c, S, t);
  // Lights run round the carved stones.
  for (let i = 0; i < 28; i++) {
    const a = ((i + 0.5) / 28) * TAU;
    const [x, y] = onRing(0.985, a);
    const v = smooth(0.1, 1, Math.cos(TAU * (i / 14 - 2 * t)));
    const ramp = P[FAMILY[i % 6]];
    c.rect(x - 1, y - 1, 2, 3, mix(P.stone[1], ramp[4], 0.25 + 0.75 * v));
    c.set(x + 1, y, mix(P.stone[1], ramp[5], v));
    if (v > 0.5) glow(c, x, y, 5, ramp[3], 0.3 * v);
  }
  // Shards orbit the ring and tumble. Three equal sets of six let a third of an orbit close the loop.
  for (let n = 0; n < 18; n++) {
    const i = n % 6;
    const a = TAU * (t / 3 + n / 18) + hash(i, 1, 432) * 0.2;
    const [x, y] = onRing(1.2 + 0.12 * hash(i, 2, 432) + 0.02 * sine(t, 3, i / 7), a);
    const r = 1.6 + hash(i, 3, 432) * 3;
    const spin = TAU * (t * (2 + (i % 3)) + i / 5);
    const pts = [0, 1, 2, 3, 4].map((k) => [x + Math.cos(spin + (k * TAU) / 5) * r * (0.7 + 0.5 * hash(i, k, 433)), y + Math.sin(spin + (k * TAU) / 5) * r * (0.7 + 0.5 * hash(i, k, 433))]);
    if (y < POOL - 4) poly(c, pts, (X, Y) => pick(i % 4 ? P.rock : P[FAMILY[i % 6]], clamp(0.5 - (X - x) * (x > RX ? 0.12 : -0.12) - (Y - y) * 0.09, 0, 0.99)));
  }

  // Islands: lit turf, a pale tree, water that falls and turns to mist.
  for (const [n, [ix, iy, r, ph, tree]] of [[112, 106, 21, 0, 1], [158, 47, 13, 0.4, 0], [66, 122, 9, 0.7, 0]].entries()) {
    const y = Math.round(iy + 2.4 * sine(t, 2, ph));
    stamp(c, S.isles[n], 0, y - iy);
    const wx = ix - Math.round(r * 0.55);
    for (let j = 0; j < r * 1.9; j++) {
      const a = 1 - j / (r * 1.9);
      const v = noiseY(2, j / 3.4 - 420 * t, 440, 30);
      c.rect(wx - (j > r ? 1 : 0) + (j > r * 0.5 ? 1 : 0), y + 2 + j, j > r ? 4 : 2, 1, v > 0.5 ? P.teal[5] : P.blue[4], a * 0.85);
    }
    if (tree) {
      c.line(ix + 5, y - 1, ix + 6, y - 9, P.stone[4]);
      c.line(ix + 6, y - 1, ix + 7, y - 9, P.stone[2]);
      c.line(ix + 6, y - 7, ix + 11, y - 12, P.stone[3]);
      c.line(ix + 6, y - 8, ix + 1, y - 13, P.stone[4]);
      for (const [a, b, q] of [[0, -14, 4.6], [6, -17, 5.6], [12, -13, 4.4], [6, -12, 4]]) for (let j = -6; j <= 6; j++) for (let i = -6; i <= 6; i++)
        if (i * i + j * j < q * q - hash(i, j, 441) * 7) c.set(ix + a + i + 0.6 * sine(t, 4, a / 20), y + b + j, pick(P.pink, clamp(0.56 + i * 0.03 - j * 0.07 + (hash(i + a, j, 442) - 0.5) * 0.3, 0, 0.99)));
      for (let k = 0; k < 8; k++) {
        const q = phase(t, 3, k / 8);
        c.set(ix + 6 - q * 22 + 3 * Math.sin(q * 11 + k), y - 12 + q * 34, P.pink[4], Math.sin(Math.PI * q));
      }
    }
  }

  // White light from the rift meets a turning prism and splits.
  const px = 164;
  const py = 134 + 2 * sine(t, 2, 0.2);
  const [ex, ey] = onRing(0.9, 2.2);
  for (let i = 0; i <= 60; i++) for (let j = -1; j <= 1; j++) c.set(lerp(ex, px, i / 60), lerp(ey, py, i / 60) + j, 0xffffff, (j ? 0.24 : 0.6) * (0.8 + 0.2 * Math.sin(i / 3 - TAU * 14 * t)));
  const fan = 2.93 + 0.1 * sine(t, 1);
  [0xff6f8e, 0xffb06a, 0xffe98a, 0x7ff0b4, 0x6cc4ff, 0xb48cff].forEach((col, k) => {
    for (let i = 5; i < 150; i++) {
      const a = fan - k * 0.045;
      const half = i * 0.0225;
      for (let j = -half; j <= half; j++) c.set(px + Math.cos(a) * i, py + Math.sin(a) * i + j, col, (dark ? 0.34 : 0.42) * (1 - i / 150));
    }
  });
  const roll = phase(t, 3) * 3;
  for (let j = -10; j <= 10; j++) {
    const half = 5.5 * (1 - Math.abs(j) / 10.5);
    for (let i = -half; i <= half; i++) {
      const face = phase((i / (half + 0.5) + 1) / 2 / 1.5 + roll / 3);
      let v = face < 0.33 ? 0.95 : face < 0.66 ? 0.66 : 0.42;
      if (j > 0) v -= 0.16;
      c.set(px + i, py + j, pick(P.blue, clamp(v, 0, 0.99)), 0.94);
    }
  }
  glow(c, px, py, 13, 0xffffff, 0.22);

  const p1 = 3 * t + 0.2;
  const p2 = 3 * t + 0.66;
  eel(c, P.pink, phase(p1), Math.floor(p1) % 3, (s) => [236 - 206 * s, 63 + 34 * (1 - s) ** 3 + 5 * s * s], t);
  eel(c, P.teal, phase(p2), (Math.floor(p2) % 3) + 20, (s) => [236 - 190 * s, 99 + 42 * s], t);
  [[142, 82, 6, "violet"], [44, 104, 7, "pink"], [334, 112, 6.5, "teal"], [186, 26, 4.5, "blue"], [86, 74, 4.5, "teal"], [322, 58, 4, "violet"]].forEach(([x, y, r, f], i) =>
    jelly(c, Math.round(x + 6 * sine(t, 1, i / 6)), Math.round(y + 7 * sine(t, 2, i / 5)), r, P[f], t, i / 6, dark ? 0.22 : 0.16));

  // Pool: a still mirror until something touches it.
  const drops = [[214, 190, 0.1], [150, 184, 0.45], [262, 204, 0.72], [186, 206, 0.9]];
  const swell = hold(t, 540);
  for (let y = POOL - 1; y < H; y++) {
    const d = Math.max(0, y - POOL);
    const row = Math.round(Math.sin(TAU * (y / 6.1 + 5 * swell)) * (0.3 + d * 0.05));
    for (let x = 0; x < W; x++) {
      if (y <= Math.floor(bankAt(x))) continue;
      let push = 0;
      for (const [a, b, ph] of drops) {
        const q = phase(swell, 3, ph);
        const e = Math.hypot(x - a, (y - b) * 2.6) - q * 62;
        if (Math.abs(e) < 5) push += Math.cos((e / 5) * 1.57) * (1 - q) * 3.4;
      }
      const src = c.get(clamp(((x >> 1) << 1) + row + Math.round(push), 0, W - 1), clamp(Math.round(POOL - 3 - d * 2.7 - push), 0, H));
      const body = pick(P.water, clamp(0.5 - d * 0.007 + (noise(x / 30, y / 1.7, 445) - 0.5) * 0.2 + push * 0.05, 0, 0.99));
      c.set(x, y, mix(body, src, 0.66 - d * 0.006));
      if (push > 2.2) c.set(x, y, P.water[6], 0.45);
    }
  }
  for (let i = 0; i < 46; i++) {
    const a = sine(t, 3 + (i % 3), hash(i, 1, 446));
    const y = POOL + 2 + hash(i, 2, 446) * 42;
    if (a > 0.2) c.rect(120 + hash(i, 3, 446) * 180, y, 2 + a * 5, 1, P.water[5 + (i % 2)], 0.6 * a);
  }
  stamp(c, S.stones);
  // Koi circle under the surface.
  for (let k = 0; k < 5; k++) {
    const a = TAU * (t * (k % 2 ? 1 : -1) + k / 5);
    for (let j = 0; j < 7; j++) {
      const b = a - (k % 2 ? 1 : -1) * j * 0.05;
      c.rect(218 + Math.cos(b) * (34 + k * 6), 196 + Math.sin(b) * (8 + k), j < 4 ? 2 : 1, j < 4 ? 2 : 1, j < 2 ? P.gold[3] : k % 2 ? P.gold[2] : P.pink[4], 0.8 - j * 0.08);
    }
  }

  stamp(c, S.near);
  // Camp on the left bank: tent, lamp, one traveller who came to look.
  poly(c, [[84, 185], [95, 172], [106, 187]], (x, y) => pick(P.cloth, x < 95 ? 0.35 : 0.75));
  poly(c, [[95, 172], [101, 175], [107, 175], [112, 177], [115, 183], [119, 188], [113, 189], [106, 187]], (x, y) => pick(P.cloth, 0.5 + ((x - (y >> 2)) % 5 === 0 ? -0.2 : 0) + (x > 106 && x < 111 && y > 179 && y < 184 ? 0.3 : 0)));
  c.line(112, 177, 121, 190, P.stone[4], 0.7);
  c.line(95, 172, 81, 188, P.stone[4], 0.7);
  poly(c, [[91, 185], [95, 176], [99, 186]], P.dark);
  c.line(95, 170, 95, 173, P.gold[1]);
  const lamp = 0.8 + 0.2 * sine(t, 11);
  c.rect(121, 183, 2, 6, P.stone[1]);
  c.rect(120, 181, 4, 3, P.gold[2]);
  glow(c, 122, 182, 15, P.gold[2], (dark ? 0.46 : 0.3) * lamp);
  c.sprite(129, 182, [" hh ", " hf ", " cc ", "ccc ", "cccc", "ccc ", " ll ", " ll "], { h: P.dark, f: P.skin, c: P.teal[1], l: P.dark });
  for (let i = 0; i < 6; i++) c.rect(128 - i, 185 + Math.round(Math.sin(i * 0.8 - t * TAU * 9) * i * 0.24), 1, 4 - (i >> 1), P.cloth[1 + (i % 2)]);
  c.sprite(136, 190, ["n n", "nnn", " nn"], { n: P.gold[1] });
  stamp(c, S.gems);
  // Light climbs inside the crystals.
  CLUSTER.forEach(([x, y, len, w, deg, f], i) => {
    const a = (deg * Math.PI) / 180;
    const q = phase(t, 2, i * 0.37);
    for (let j = 0; j < 15; j++) {
      const p = q * (len + 22) - j;
      if (p < 6 || p > len - w * 1.4) continue;
      for (let k = -0.5; k <= 0.5; k += 0.5) c.set(x + Math.cos(a) * p - Math.sin(a) * k * w * 0.5, y + Math.sin(a) * p + Math.cos(a) * k * w * 0.5, P[f][5], 0.6 * (1 - j / 15));
    }
    const s = smooth(0.75, 1, sine(t, 3, i * 0.29));
    const tx = x + Math.cos(a) * (len - 2);
    const ty = y + Math.sin(a) * (len - 2);
    if (s > 0) for (let k = -3; k <= 3; k++) {
      c.set(tx + k, ty, P.spark, s * (1 - Math.abs(k) / 4));
      c.set(tx, ty + k, P.spark, s * (1 - Math.abs(k) / 4));
    }
  });
  drawTufts(c, S.tufts, P.leaf, P.blooms, t, 1.3);
  const pulse = (ph) => (dark ? 0.3 : 0.18) * (0.75 + 0.25 * sine(t, 4, ph));
  for (const [x, y, h, w, f] of [[104, 208, 13, 6, "teal"], [114, 212, 8, 4, "pink"], [92, 206, 7, 3.4, "violet"], [322, 208, 13, 5.5, "pink"], [312, 214, 7, 3.6, "teal"], [332, 206, 8, 4, "blue"]]) mushroom(c, P, x, y, h, w, P[f], pulse(x / 90), t);
  // A crystal fox listens on the right bank.
  const ear = phase(t, 3) < 0.05 ? 1 : 0;
  c.sprite(298, 197, [ear ? "  o   " : " oo   ", " oooo ", "oooow ", "ow oo ", "  oooo", "  oooo", "  owoo", "  o oo"], { o: P.blue[4], w: P.spark });
  c.set(300, 199, P.dark);
  for (let i = 0; i < 9; i++) {
    const b = Math.sin(i * 0.3 - 0.4 + 0.5 * sine(t, 5)) * i * 0.7;
    c.rect(304 + i * 0.8, 203 - b - 1, 2, i < 6 ? 3 : 2, P.blue[i < 6 ? 3 : 5]);
  }
  // Motes drift toward the rift.
  for (let i = 0; i < 64; i++) {
    const q = phase(t, 1 + (i % 2), hash(i, 1, 450));
    const a = hash(i, 2, 450) * TAU + q * 0.8;
    const [x, y] = onRing(2.3 - q * 1.5, a);
    if (y < POOL) c.set(x, y, P[FAMILY[i % 6]][dark ? 4 : 5], 0.9 * Math.sin(Math.PI * q));
  }
}

// ---------------------------------------------------------------- ember foundry

const FORGE = {
  light: {
    sky: R("e79a78 eda883 f2b68e f6c69c fad5ac fde2be fff0d4"),
    cloud: R("b98488 cf9c92 e4b69e f3d0b0 fce5c6 fff6e2"),
    far: R("c98f86 d8a390 e6b99e f2cfb0"),
    vol: R("8a5a6c a4707a bd8886 d6a494 ecc2a4"),
    rock: R("38213c 54304a 754459 975f64 b87d6e d69f7e efc698 fdeac0"),
    stone: R("35243a 54394c 755560 957268 b59280 d4b698 efdab6 fff4d8"),
    brick: R("3d1e30 662f38 8f4640 b5624a d28660 eab082"),
    iron: R("241a30 3c2e44 5c4a5c 82707a b4a096 e2d2ba"),
    bronze: R("4a2530 7a3e36 a96040 cf8a50 f0bd74 ffe9b0"),
    wood: R("3e2430 66403c 90604a b8865e deb284"),
    smoke: R("8a6474 a88088 c6a09c e2c4b2 f6e2ca"),
    lamp: 0xffe6a0,
    cloth: R("3f6f86 6aa3ac b8d8c8"),
    under: 0.3,
  },
  dark: {
    sky: R("07061a 0d0a22 160f2c 231536 361c3e 522742 773a44 a05448"),
    cloud: R("140e28 21152f 351d38 51283e 7a3d42 ac6246"),
    far: R("1a1230 271838 3b2140 582e46"),
    vol: R("120c24 1c1230 2a1938 3e2340 5c3344"),
    rock: R("07051a 100a20 1d122a 2f1c34 482a3c 6c4040 9c6448 dca064"),
    stone: R("0a0818 161022 271b30 3e2b3c 5a4146 7e5e50 ac8662 e6c288"),
    brick: R("12081a 260f20 421a26 65292a 8e4030 c0683e"),
    iron: R("06050f 100c1a 201828 382c3a 5c4a4c 947a62"),
    bronze: R("1e0f1e 3e1c22 6a3428 9c5832 d48e46 ffd488"),
    wood: R("120b18 26161e 442a28 684434 966a46"),
    smoke: R("1a1228 2a1c34 40293c 603c42 8c5a4a"),
    lamp: 0xffc873,
    cloth: R("16283e 2a4a5e 5c8486"),
    under: 0.5,
  },
};
const LAVA = R("4a0c22 7a1626 ab2626 d9431f f36a22 ff9334 ffbf50 ffe488 fffbd8");
const HUB = [206, 100];
const LAKE = 172;

// Noise that repeats every `per` rows, so a falling stream can loop.
function noiseY(x, y, s, per) {
  const iy = Math.floor(y);
  const f = y - iy;
  const a = ((iy % per) + per) % per;
  const b = (a + 1) % per;
  const ix = Math.floor(x);
  const g = x - ix;
  return lerp(lerp(hash(ix, a, s), hash(ix + 1, a, s), g), lerp(hash(ix, b, s), hash(ix + 1, b, s), g), f * f * (3 - 2 * f));
}

// Cut blocks in uneven courses that have settled. left and right push single courses of the outline,
// mend marks brick repairs, soot runs down from [x, y, length]. Lava warms the lower courses.
const COURSE = {
  stone: [cells([5, 4, 6, 5, 4, 5]), [[9, 7, 12, 8], [11, 6, 9, 13], [7, 10, 8, 12], [13, 9, 6, 10]].map(cells)],
  brick: [cells([3, 3, 2, 3, 4, 3]), [[6, 5, 7, 6], [5, 7, 6, 4], [7, 6, 4, 6]].map(cells)],
};
function masonry(L, P, ramp, x, y, w, h, o = {}) {
  const { v: base = 0.5, seed = 1, light = 1, hole = null, warm = 1, settle = still, lean = still, left = still, right = still, mend = [], soot = [] } = o;
  const [rows, cols] = COURSE[ramp === P.brick ? "brick" : "stone"];
  for (let j = 0; j < h; j++) for (let i = left(j); i < w + right(j); i++) {
    const X = x + i + Math.round(lean(j));
    const Y = y + j;
    if (hole?.(X, Y)) continue;
    const [row, b, high] = rows(j + 20 + Math.round(settle(X)));
    const [col, u, wide] = cols[(row + seed) % cols.length](i + 60 + (row % 5) * 3);
    let v = base + (hash(col, row, seed + 2) - 0.5) * 0.3 + (noise(X / 3, Y / 3, seed + 3) - 0.5) * 0.16 + ((i / w) - 0.5) * 0.22 * light;
    if (b === high - 1 || u === wide - 1) v -= hash(col, row, seed + 5) < 0.18 ? 0.04 : 0.22;
    else if (b === 0 || u === (light > 0 ? wide - 2 : 0)) v += 0.11;
    if (hash(X, Y, seed + 4) < 0.02) v -= 0.18;
    // A few blocks have dropped out.
    if (hash(col, row, seed + 6) < 0.025) v = 0.06 + (b === 0 ? 0 : 0.08);
    if (light > 0 ? i >= w - 1 : i <= 0) v += 0.2;
    if (light > 0 ? i <= 0 : i >= w - 1) v -= 0.16;
    for (const [sx, sy, n] of soot) {
      const d = Math.abs(X - sx - Math.sin(Y / 5) * 0.8);
      if (Y >= sy && Y < sy + n && d < 2.4 * (1 - (Y - sy) / n) + 0.6) v -= 0.18 * (1 - (Y - sy) / n);
    }
    const patch = mend.some(([cx, cy, rx, ry]) => Math.max(Math.abs(X - cx) / rx, Math.abs(Y - cy) / ry) + (hash(X >> 2, (Y / 3) | 0, seed + 7) - 0.5) * 0.55 < 0.9);
    let c = tone(patch ? P.brick : ramp, clamp(v, 0, 0.99), X, Y, 0.35);
    const heat = warm * P.under * smooth(120, LAKE, Y) * (b === high - 2 || u === 0 ? 1 : 0.55);
    if (heat > 0.04) c = mix(c, LAVA[4], heat);
    L.set(X, Y, c);
  }
}

// An arch between a and b, with its crown shifted by hand.
const archway = (a, b, spring, rise, shift, grow = 0) => (x, y) => {
  if (x <= a - grow || x >= b + grow) return false;
  if (y > spring) return true;
  const mid = (a + b) / 2 + shift;
  const u = x < mid ? (mid - x) / (mid - a + grow) : (x - mid) / (b + grow - mid);
  return y > spring - (rise + grow) * Math.sqrt(1 - u * u);
};
// Voussoirs of uneven size, some proud, some missing.
function voussoirs(L, P, a, b, spring, rise, shift, seed) {
  const inner = archway(a, b, spring, rise, shift);
  const size = cells([4, 5, 3, 6, 4, 5, 4]);
  for (let y = spring - rise - 6; y <= spring; y++) for (let x = a - 5; x <= b + 5; x++) {
    if (inner(x, y) || x > 119) continue;
    const [n, f, wide] = size(Math.max(0, Math.atan2(spring + 1 - y, x - (a + b) / 2 - shift) * rise));
    if (hash(n, 1, seed) < 0.06 || !archway(a, b, spring, rise, shift, [3, 4, 3, 5, 4, 3, 4][(n + seed) % 7])(x, y)) continue;
    const lip = archway(a, b, spring, rise, shift, 1)(x, y);
    L.set(x, y, pick(P.stone, clamp(0.72 + (hash(n, 2, seed) - 0.5) * 0.24 - (lip ? 0.34 : 0) - (f > wide - 0.9 ? 0.24 : 0), 0, 0.99)));
  }
}
// Slag that ran over an edge and froze: [x, y, length].
function drips(L, P, list) {
  for (const [x, y, n] of list) for (let j = 0; j < n; j++) {
    L.set(x, y + j, j === n - 1 && n > 4 ? LAVA[2] : P.iron[j < 2 ? 2 : 1]);
    if (j < n * 0.45) L.set(x + 1, y + j, P.iron[j === 0 ? 3 : 1]);
  }
}
const STRAPS = [[4, 4], [17, 3], [33, 4], [45, 3], [62, 4], [78, 3], [91, 4], [104, 3]];
const troughAt = knots([[0, 0], [12, 0], [13, 1], [38, 1], [39, 0], [70, 0], [71, 1], [97, 1], [98, 0], [118, 0]]);
const BRIDGE = (x) => 116 + 7 * (1 - ((x - 190) / 105) ** 2) + (x > 118 && x < 131 ? 1 : 0) - (x > 236 && x < 248 ? 1 : 0);

function forgeBuild(mode) {
  const P = FORGE[mode];
  const dark = mode === "dark";
  const sky = layer();
  brushSky(sky, P.sky, 150, 501, 0.14);
  const far = layer();
  // Ranges, then the volcano with its live vents (the glow is drawn per frame).
  for (let x = 0; x < W; x++) {
    const a = 126 - 16 * noise(x / 30, 1, 503) - jag(x / 8, 504) * 3;
    for (let y = Math.round(a); y < 190; y++) far.set(x, y, tone(P.far, clamp(0.5 + jag(x / 8 + y / 13, 505) * 0.24 + (y - a < 1 ? 0.3 : 0) + (y - 126) / 160, 0, 0.99), x, y, 0.5));
  }
  for (let x = 236; x < 384; x++) {
    const d = Math.abs(x - 306);
    const a = Math.max(63, 60 + Math.pow(d / 9, 1.42) * 5.2 + jag(x / 4, 506) * 1.4);
    for (let y = Math.round(a); y < 176; y++) {
      const [id, crack] = facet((x - 306) / (5 + (y - 60) / 11), y / 13, 507);
      far.set(x, y, tone(P.vol, clamp(0.46 + (x < 306 ? 0.16 : -0.12) + (id - 0.5) * 0.34 - (crack < 0.08 ? 0.1 : 0) + (y - a < 1.2 ? 0.24 : 0) + (y - 90) / 260, 0, 0.99), x, y, 0.45));
    }
  }

  const cave = layer();
  const roof = knots([[0, 150], [18, 132], [26, 108], [40, 78], [62, 52], [84, 34], [112, 18], [140, 4], [176, -8], [214, -8], [240, 6], [276, 22], [304, 36], [328, 52], [344, 76], [354, 104], [366, 128], [384, 150]]);
  rock(cave, P.rock, 0, 383, () => -8, (x) => roof(x) + jag(x / 9, 510) * 7 + jag(x / 3, 511) * 2.4 + 9, { seed: 512, base: 0.34, size: 20, depth: 0, crown: 0, bed: 22, under: 0.2 });
  rock(cave, P.rock, 0, 383, () => -8, (x) => roof(x) + jag(x / 7, 513) * 5 + jag(x / 2.6, 514) * 2 - 8, { seed: 515, base: 0.46, size: 15, depth: 0, crown: 0, bed: 17, under: 0.34 });
  // Lava light climbs the cave walls.
  for (let y = 60; y < H; y++) for (let x = 0; x < W; x++) {
    const c = cave.get(x, y);
    if (c !== KEY) cave.set(x, y, mix(c, LAVA[4], P.under * 0.6 * smooth(70, 170, y) * (0.5 + 0.5 * noise(x / 6, y / 5, 516))));
  }
  rock(cave, P.rock, 0, 383, (x) => 168 + jag(x / 10, 517) * 3, () => LAKE + 4, { seed: 518, base: 0.36, size: 8, crown: 0.24, depth: 0.1 });

  // Left bank: arcade, channel, furnace house. The two arches were built by different hands.
  const built = layer();
  rock(built, P.rock, 0, 122, knots([[0, 170], [14, 171], [27, 171], [28, 172], [66, 172], [67, 171], [90, 171], [99, 172], [106, 174], [122, 180]]), () => 183, { seed: 520, base: 0.42, size: 9, crown: 0.36, depth: 0.5 });
  const span = archway(28, 67, 88, 20, 3);
  const side = archway(88, 126, 88, 17, -4);
  const pierL = marks([[92, 4, 1], [103, 7, 2], [118, 4, 0], [131, 6, -1], [143, 9, 1], [156, 20, 3]]);
  const pierR = marks([[96, 5, -1], [110, 6, 1], [122, 3, -2], [133, 9, 1], [148, 24, 3]]);
  const pierM = marks([[94, 6, 1], [107, 4, -1], [119, 7, 1], [137, 5, -1], [152, 20, -2]]);
  masonry(built, P, P.stone, 0, 60, 122, 112, {
    seed: 521, v: 0.5, settle: knots([[0, 0], [24, 1], [47, 2], [66, 0], [80, -1], [104, 1], [122, 2]]),
    mend: [[14, 118, 8, 9], [79, 101, 6, 7], [96, 66, 9, 4]], soot: [[31, 64, 16], [58, 62, 22], [74, 63, 30], [9, 62, 26], [17, 66, 40]],
    hole: (x, y) => (y > 88 ? !(x < 28 + pierL(y) || (x > 67 + pierM(y) && x < 88 + pierR(y))) : span(x, y) || side(x, y)) || (x > 87 && x + y * 0.8 > 190 + (y % 7 < 3 ? 2 : 0)),
  });
  voussoirs(built, P, 28, 67, 88, 20, 3, 523);
  voussoirs(built, P, 88, 126, 88, 17, -4, 524);
  for (const [x, y, w] of [[22, 87, 6], [24, 89, 4], [66, 88, 5], [83, 87, 6], [82, 89, 4]]) built.rect(x, y, w, 2, pick(P.stone, y % 2 ? 0.9 : 0.62));
  // Two timbers hold the outer pier up.
  for (const [a, b, d, e] of [[101, 172, 89, 128], [95, 171, 90, 146]]) for (const k of [0, 1, 2]) built.line(a + k, b, d + k, e, P.wood[[3, 2, 0][k]]);
  built.line(89, 158, 100, 155, P.iron[3]);
  // Cornice: settled in the middle, broken in three places.
  for (let x = 0; x < 121; x++) {
    const y = 57 + troughAt(x);
    const gone = (x > 30 && x < 35) || (x > 72 && x < 76) || (x > 100 && x < 106);
    built.set(x, y + (gone ? 1 : 0), pick(P.stone, gone ? 0.44 : (x * 5) % 23 < 4 ? 0.76 : 0.95));
    if (!gone) built.set(x, y + 1, pick(P.stone, 0.66));
    built.set(x, y + 2, pick(P.stone, (x * 3) % 13 === 0 ? 0.3 : 0.55));
    if ((x * 7) % 17 > 2) built.set(x, y + 3, pick(P.stone, 0.12));
  }
  for (const [x, w, h] of [[3, 3, 3], [12, 4, 4], [20, 3, 3], [29, 3, 5], [39, 4, 3], [47, 3, 3], [55, 3, 4], [66, 4, 3], [77, 3, 3], [84, 3, 5], [94, 4, 3], [109, 3, 4]]) {
    const y = 60 + troughAt(x);
    built.rect(x, y, w, h, pick(P.stone, 0.72));
    built.rect(x, y + h - 1, w, 1, pick(P.stone, 0.2));
  }
  // Iron channel: plates of different depth, buckled where the heat was worst.
  const keel = knots([[0, 55], [16, 55], [17, 57], [32, 57], [33, 54], [44, 55], [45, 56], [61, 57], [62, 55], [77, 54], [78, 57], [103, 56], [104, 55], [118, 56]]);
  for (let x = 0; x < 118; x++) {
    const y0 = 47 + troughAt(x);
    const y1 = Math.round(keel(x)) + troughAt(x);
    for (let y = y0; y <= y1; y++) {
      const dent = Math.hypot((x - 55) / 5, (y - 52) / 3) < 1 || Math.hypot((x - 98) / 4, (y - 53) / 3) < 1;
      built.set(x, y, y === y0 ? P.iron[(x * 3) % 19 < 4 ? 3 : 4] : y >= y1 - 1 ? P.iron[0] : dent ? P.iron[2] : P.iron[1]);
    }
    if ((x * 11) % 29 < 3) built.set(x, 50 + (x % 4), P.bronze[1]);
  }
  for (const [x, w] of STRAPS) {
    const y = 46 + troughAt(x);
    const h = 10 + (x % 3);
    built.rect(x, y, w, h, P.iron[2]);
    built.rect(x, y, 1, h, P.iron[4]);
    built.set(x + 1 + (x % 2), y + 3, P.iron[5]);
    if (x !== 45) built.set(x + 2, y + 8, P.iron[5]);
  }
  drips(built, P, [[11, 56, 4], [13, 57, 7], [26, 58, 3], [40, 55, 6], [42, 56, 9], [57, 57, 4], [69, 56, 5], [71, 57, 8], [86, 57, 4], [99, 57, 6], [101, 57, 3], [109, 57, 5]]);
  poly(built, [[110, 42], [116, 41], [118, 44], [117, 59], [111, 59]], (x) => P.bronze[x > 114 ? 1 : 2]);
  built.line(110, 42, 116, 41, P.bronze[4]);
  built.line(111, 58, 117, 58, P.bronze[0]);
  // Furnace house under the first arch: slumped ridge, slipped tiles, a crooked stack.
  masonry(built, P, P.brick, 32, 118, 32, 54, { seed: 525, v: 0.5, settle: knots([[32, 0], [44, 1], [56, 1], [64, 0]]), left: marks([[4, 5, 1], [18, 3, -1], [33, 6, 1], [46, 8, -1]]), right: marks([[2, 6, -1], [15, 4, 1], [29, 5, -1], [44, 10, 1]]), hole: archway(39, 57, 144, 9, 1), soot: [[48, 120, 14], [37, 121, 20], [60, 122, 17]] });
  masonry(built, P, P.brick, 53, 92, 8, 20, { seed: 526, v: 0.52, lean: knots([[0, -1], [6, -1], [7, 0], [20, 0]]), left: marks([[3, 2, 1], [11, 3, -1]]), right: marks([[7, 3, -1]]) });
  const ridge = knots([[28, 119], [33, 116], [38, 113], [43, 108], [47, 105], [51, 106], [57, 110], [62, 115], [68, 119]]);
  for (let x = 28; x <= 68; x++) {
    const top = Math.round(ridge(x));
    for (let y = top; y < 119 + (x % 9 === 4 ? 1 : 0); y++) {
      const slipped = Math.hypot((x - 40) / 3, (y - 115) / 2) < 1 || Math.hypot((x - 60) / 2, (y - 116) / 2) < 1;
      const tile = (y - top + (x >> 2)) % 3;
      built.set(x, y, slipped ? P.brick[0] : pick(P.brick, clamp((x < 47 ? 0.32 : 0.62) + (tile === 0 ? -0.18 : 0) + (y === top ? 0.26 : 0) + (hash(x >> 1, y, 527) - 0.5) * 0.14)));
    }
  }
  for (const [x, y, w] of [[29, 119, 8], [38, 120, 11], [50, 119, 9], [60, 120, 8]]) built.rect(x, y, w, 1, P.stone[5]);
  for (const [x, y, w] of [[51, 91, 4], [55, 90, 5], [59, 91, 3]]) built.rect(x, y, w, 2, P.stone[y % 2 ? 4 : 5]);
  for (let a = 0; a < 40; a++) {
    const th = Math.PI + (a / 39) * Math.PI;
    for (let k = 0; k < ((a >> 3) % 2 ? 3 : 2); k++) built.set(48 + Math.cos(th) * (9 + k), 144 + Math.sin(th) * (9 + k), P.stone[k ? (a >> 3) % 2 ? 6 : 5 : 3]);
  }
  // Tool racks and barrels.
  built.line(70, 150, 83, 151, P.wood[2]);
  for (const [x, h] of [[71, 9], [74, 11], [77, 8], [80, 10]]) {
    built.rect(x, 151, 1, h, P.wood[3]);
    built.rect(x - 1, 151 + h, 3, 2, P.iron[3]);
  }
  for (const [x, y, h] of [[4, 160, 11], [14, 162, 9]]) {
    for (let j = 0; j < h; j++) for (let i = j === 0 || j === h - 1 ? 1 : 0; i < (j === 0 || j === h - 1 ? 7 : 8); i++) built.set(x + i, y + j, j === 2 || j === h - 3 ? P.iron[3] : pick(P.wood, clamp(0.25 + i * 0.09 + (i % 3 === 0 ? -0.14 : 0))));
  }
  drift(built, P.smoke, [[20, 171], [25, 168], [30, 169], [36, 171]], 172, 528);
  drift(built, P.smoke, [[60, 171], [66, 168], [73, 167], [80, 169], [88, 171]], 172, 529);

  // Right bank. The stack leans, has shed bricks and wears three bands of different age.
  masonry(built, P, P.brick, 274, 65, 20, 87, { seed: 531, v: 0.48, light: -1, lean: knots([[0, 2], [14, 2], [15, 1], [44, 1], [45, 0], [87, 0]]), settle: knots([[274, 0], [284, 1], [294, 0]]), left: marks([[5, 4, 1], [15, 6, -1], [29, 3, 1], [47, 7, -1], [70, 17, -2]]), right: marks([[3, 5, -1], [17, 4, 1], [33, 6, -1], [52, 5, 1], [71, 16, 2]]), soot: [[280, 66, 20], [289, 66, 32], [285, 90, 14]] });
  for (const [y, a, b, tilt] of [[84, 274, 296, 1], [106, 273, 295, -1], [128, 272, 289, 1]]) {
    for (let x = a; x < b; x++) {
      const Y = y + Math.round(((x - a) / (b - a)) * tilt);
      built.rect(x, Y, 1, 3, P.iron[2]);
      built.set(x, Y, P.iron[(x * 3) % 11 < 2 ? 3 : 4]);
    }
    for (const d of [2, 7, 13, 18]) if (a + d < b) built.set(a + d, y + 1, P.iron[5]);
  }
  built.line(289, 129, 293, 134, P.iron[3]);
  const cap = knots([[272, 64], [274, 62], [279, 62], [280, 61], [286, 61], [287, 63], [290, 63], [291, 61], [296, 62], [299, 64]]);
  for (let x = 272; x < 299; x++) for (let y = Math.round(cap(x)); y < 66 + (x % 6 === 2 ? 1 : 0); y++) built.set(x, y, pick(P.stone, y === Math.round(cap(x)) ? 0.95 : (x * 3 + y) % 11 === 0 ? 0.34 : 0.6));
  built.rect(277, 59, 7, 3, pick(P.stone, 0.42));
  built.rect(284, 58, 6, 3, pick(P.stone, 0.34));
  built.rect(278, 59, 5, 1, P.iron[0]);
  built.rect(285, 58, 4, 1, P.iron[0]);
  // Old brick and stone under the deck, two arches that do not match, and the chute between them.
  const low1 = archway(273, 303, 176, 16, 3);
  const low2 = archway(338, 369, 176, 14, -4);
  const chute = (x, y) => x > 306 + (y % 9 < 4 ? 1 : 0) && x < 334 - (y % 11 < 5 ? 1 : 0) && y > 157;
  masonry(built, P, P.stone, 262, 152, 122, 23, { seed: 532, v: 0.46, light: -1, settle: knots([[262, 0], [288, 2], [304, 0], [336, -1], [354, 1], [384, 0]]), left: marks([[5, 4, -1], [12, 11, -3]]), mend: [[268, 160, 5, 5], [378, 163, 6, 6]], soot: [[305, 152, 12], [335, 152, 14], [371, 152, 10]], hole: (x, y) => low1(x, y) || low2(x, y) || chute(x, y) });
  for (let y = 157; y < 176; y++) for (let x = 264; x < 384; x++) if (low1(x, y) || low2(x, y)) {
    const near = !low1(x - 1, y - 2) && !low2(x - 1, y - 2);
    built.set(x, y, mix(P.iron[near ? 1 : 0], LAVA[3], 0.14 + 0.42 * smooth(160, 176, y) + (noise(x / 4, y / 2, 533) - 0.5) * 0.12));
  }
  for (const [a, b, d, e] of [[260, 174, 270, 153], [335, 174, 337, 154]]) for (const k of [0, 1]) built.line(a + k, b, d + k, e, P.wood[k ? 1 : 3]);
  // Roller bed stays level for the billets. Everything bolted to it hangs as it was left.
  const hem = knots([[257, 149], [262, 150], [270, 151], [271, 153], [287, 152], [288, 150], [304, 151], [305, 154], [334, 154], [335, 152], [349, 151], [350, 153], [363, 153], [364, 150], [377, 151], [384, 152]]);
  for (let x = 257; x < 384; x++) {
    const plank = x > 346 && [352, 359, 360, 367, 374, 375, 381].includes(x);
    const y0 = 148 + (x > 346 && (x >> 3) % 3 === 1 ? 1 : 0) + (x < 260 ? 1 : 0);
    for (let y = y0; y <= Math.round(hem(x)); y++) built.set(x, y, y === y0 ? (plank ? P.iron[1] : P.iron[(x * 5) % 13 < 3 ? 3 : 5]) : y === Math.round(hem(x)) ? P.iron[0] : (x * 7) % 31 < 2 ? P.bronze[1] : P.iron[2]);
  }
  for (const x of [264, 269, 276, 281, 288, 295, 301, 313, 319, 326, 332, 339, 344]) built.set(x, 149, P.iron[4]);
  drips(built, P, [[276, 153, 5], [278, 153, 8], [299, 151, 4], [341, 152, 7], [343, 152, 4], [365, 151, 6], [378, 152, 5]]);
  cable(built, 290, 151, 305, 154, 7, P.iron[1]);
  cable(built, 346, 152, 372, 151, 6, P.iron[2]);
  // Blast furnace: a brick bottle that has bulged, been patched and cracked again.
  const belly = marks([[13, 5, 1], [27, 4, -1], [36, 7, 1], [52, 9, 1]]);
  for (let y = 88; y < 149; y++) {
    const k = (y - 88) / 60;
    const half = 11 + 14 * smooth(0.05, 0.72, k);
    const a = Math.round(362 - half) - belly(y - 88);
    for (let x = a; x <= Math.min(383, 362 + half); x++) {
      const n = (x - 362) / half;
      const [row, b, high] = COURSE.brick[0](y + Math.round(n * n * 2));
      const [col, u, wide] = COURSE.brick[1][row % 3](x + row * 2);
      let v = 0.44 - n * 0.26 + (hash(col, row, 536) - 0.5) * 0.28;
      if (b === high - 1 || u === wide - 1) v -= 0.14;
      if (x < a + 2) v += 0.2;
      if (hash(col, row, 537) < 0.03) v = 0.1;
      const mended = Math.hypot((x - 367) / 8, (y - 110) / 5) < 1;
      let col2 = tone(mended ? P.stone : P.brick, clamp(v, 0, 0.99), x, y, 0.35);
      for (const [by, tilt, end] of [[100, 1.2, 9], [118, -1, 2], [137, 1.4, 0.7]]) {
        const d = y - by - Math.round(n * tilt + n * n * 1.6);
        if ((d === 0 || d === 1) && n < end) col2 = pick(P.iron, clamp(0.62 - n * 0.4 + ((x * 7) % 5 === 0 ? 0.2 : 0)));
      }
      built.set(x, y, mix(col2, LAVA[4], P.under * 0.4 * smooth(130, 149, y)));
    }
  }
  for (const [ax, ay, bx, by] of [[366, 121, 369, 125], [369, 125, 367, 129], [367, 129, 371, 134], [343, 127, 341, 131]]) {
    built.line(ax, ay, bx, by, LAVA[3]);
    built.line(ax + 1, ay, bx + 1, by, P.brick[0]);
  }
  const lid = knots([[347, 86], [350, 84], [357, 84], [358, 83], [366, 83], [367, 85], [371, 85], [372, 84], [378, 87]]);
  for (let x = 347; x < 378; x++) for (let y = Math.round(lid(x)); y < 88 + (x % 7 === 3 ? 1 : 0); y++) built.set(x, y, pick(P.stone, y === Math.round(lid(x)) ? 0.95 : x % 9 === 5 ? 0.36 : 0.62));
  // Steam hammer frame on the deck. True where it works, braced and bolted where it wore.
  for (const x of [299, 317]) {
    built.rect(x, 112, 4, 36, P.iron[2]);
    built.rect(x, 112, 1, 36, P.iron[4]);
    built.rect(x - 1 - (x > 310 ? 0 : 1), 145, 7, 3, P.iron[3]);
    built.rect(x - 1, 144, 4, 1, P.iron[4]);
  }
  for (const [ax, ay, bx, by] of [[297, 147, 299, 131], [322, 147, 320, 126], [303, 119, 308, 113], [317, 118, 312, 113]]) built.line(ax, ay, bx, by, P.iron[3]);
  for (const [x, y] of [[300, 120], [301, 137], [318, 124], [319, 140]]) built.set(x, y, P.bronze[3]);
  poly(built, [[295, 107], [300, 106], [324, 106], [325, 112], [296, 113]], (x, y) => P.iron[y < 107 ? 5 : y > 111 ? 0 : 2]);
  built.rect(304, 94, 12, 12, P.bronze[2]);
  built.line(304, 94, 315, 94, P.bronze[5]);
  built.rect(303, 98, 14, 1, P.bronze[4]);
  built.rect(304, 95, 2, 11, P.bronze[4]);
  built.rect(314, 95, 2, 11, P.bronze[0]);
  for (const x of [298, 303, 311, 318, 322]) built.set(x, 109 + (x % 2), P.iron[5]);
  // Steam pipe with a sag, an odd length let in, and a clamp.
  for (const [ax, ay, bx, by] of [[310, 88, 310, 94], [304, 85, 310, 88], [299, 86, 304, 85], [292, 89, 299, 86]]) for (const k of [-1, 0, 1]) built.line(ax + (ax === bx ? k : 0), ay + (ax === bx ? 0 : k), bx + (ax === bx ? k : 0), by + (ax === bx ? 0 : k), P.bronze[[4, 2, 1][k + 1]]);
  for (const [x, y] of [[308, 91], [303, 83], [297, 85]]) built.rect(x, y, x === 308 ? 5 : 2, x === 308 ? 1 : 5, P.bronze[3]);
  // Crane rail: level to run on, braced off the stack and the furnace and tied to the rock once.
  built.rect(262, 76, 122, 2, P.iron[2]);
  built.rect(262, 76, 122, 1, P.iron[4]);
  for (const [x, top, lean, w] of [[268, 74, 0, 4], [298, 74, 0, 3], [322, 47, 2, 5], [343, 74, 0, 3], [372, 74, 0, 6]]) {
    if (top < 74) built.line(x, 75, x + lean, top, P.iron[1]);
    built.rect(x - 1, 74, 3, 2, P.iron[3]);
    built.rect(x - (w >> 1), 78, w, 1, P.iron[1]);
    built.set(x, 79, P.iron[1]);
  }
  for (const [ax, ay, bx, by] of [[295, 88, 304, 78], [295, 89, 305, 78], [348, 89, 339, 78], [348, 90, 338, 78]]) built.line(ax, ay, bx, by, P.iron[ay % 2 ? 1 : 3]);
  // Wheel cradle, on a plinth that has cracked, dropped at one end and been run over by slag.
  for (const s of [-1, 1]) poly(built, [[206 + s * 4, 100], [206 + s * 11, 100], [206 + s * 42, 172], [206 + s * 27, 172]], (x, y) => tone(P.iron, clamp(0.34 + (s > 0 ? -0.06 : 0.14) + (y % 12 < 2 ? 0.2 : 0), 0, 0.99), x, y, 0.4));
  const plinth = knots([[153, 170], [157, 166], [162, 164], [175, 164], [176, 163], [190, 163], [191, 166], [198, 166], [199, 164], [221, 164], [222, 165], [235, 165], [236, 168], [243, 168], [244, 165], [251, 166], [256, 169], [262, 173]]);
  masonry(built, P, P.stone, 153, 160, 109, 18, { seed: 540, v: 0.44, settle: knots([[153, 0], [190, 0], [191, 2], [235, 1], [236, 3], [262, 3]]), mend: [[213, 170, 9, 5]], hole: (x, y) => y < plinth(x) });
  for (let x = 153; x < 262; x++) if ((x * 5) % 19 > 2) built.set(x, Math.round(plinth(x)), pick(P.stone, (x * 3) % 13 < 3 ? 0.66 : 0.88));
  for (let x = 166; x < 189; x++) {
    const top = 162 + Math.abs(x - 177) * 0.14 + (x % 5 === 0 ? 1 : 0);
    const end = knots([[166, 168], [170, 174], [174, 171], [179, 177], [184, 173], [189, 168]])(x);
    for (let y = Math.round(top); y <= end; y++) {
      const [id, crack] = facet(x / 4.5, y / 4, 541);
      built.set(x, y, crack < 0.07 && y > 165 ? LAVA[2] : pick(P.iron, clamp(0.2 + id * 0.34 + (y - top < 1 ? 0.24 : 0))));
    }
  }
  drift(built, P.smoke, [[228, 172], [236, 169], [242, 170], [250, 173]], 177, 542);

  // Far haul bridge: ropes, uneven posts, planks gone.
  const bridge = layer();
  const post = cells([7, 9, 6, 11, 8, 10]);
  for (let x = 84; x < 276; x++) {
    const rope = 100 + 13 * (1 - ((x - 190) / 105) ** 2);
    const [n, a] = post(x);
    bridge.set(x, rope + (n % 3 === 1 ? 1 : 0), P.iron[dark ? 3 : 2]);
    if (![103, 104, 151, 224, 225, 262].includes(x)) bridge.rect(x, BRIDGE(x), 1, n % 4 === 2 ? 3 : 2, P.iron[dark ? 2 : 1]);
    if (a === 0) bridge.line(x, rope, x + (n % 3) - 1, BRIDGE(x) + (n % 4 === 1 ? 5 : 0), P.iron[2]);
  }

  const near = layer();
  rock(near, P.rock, 0, 118, knots([[0, 182], [11, 185], [33, 185], [41, 187], [56, 187], [63, 192], [76, 193], [85, 200], [97, 203], [106, 211], [118, 217]]), () => H, { seed: 551, base: 0.34, size: 13, crown: 0.4 });
  rock(near, P.rock, 270, 383, knots([[270, 217], [279, 210], [293, 207], [301, 200], [318, 197], [329, 195], [352, 194], [359, 187], [372, 186], [384, 180]]), () => H, { seed: 556, base: 0.34, size: 13, crown: 0.4, light: -1 });
  for (let y = 180; y < H; y++) for (let x = 0; x < W; x++) {
    const c = near.get(x, y);
    if (c !== KEY && near.get(x, y - 1) === KEY) {
      near.set(x, y, mix(c, LAVA[6], 0.55));
      near.set(x, y + 1, mix(near.get(x, y + 1), LAVA[5], 0.3));
    }
  }
  // Ingots, an anvil, a cold lantern hook.
  for (const [x, y] of [[8, 187], [18, 187], [13, 183]]) {
    near.rect(x, y, 9, 4, P.bronze[3]);
    near.rect(x + 1, y, 7, 1, P.bronze[5]);
    near.rect(x, y + 3, 9, 1, P.bronze[1]);
  }
  for (const [x, y, w] of [[34, 185, 14], [38, 187, 7], [38, 189, 6], [35, 191, 12]]) {
    near.rect(x, y + 2, w, 2, P.iron[y > 188 ? 1 : 2]);
    if (y === 185) near.rect(x, y + 2, w, 1, P.iron[5]);
  }
  near.line(42, 186, 51, 182, P.wood[3]);
  near.rect(49, 180, 5, 4, P.iron[3]);
  near.rect(49, 180, 5, 1, P.iron[5]);
  const wheel = [];
  for (let y = -68; y <= 68; y++) for (let x = -68; x <= 68; x++) {
    const r = Math.hypot(x, y);
    if (r < 67) wheel.push([x, y, r, Math.atan2(y, x)]);
  }
  const stars = Array.from({ length: 70 }, (_, i) => [hash(i, 1, 560) * W, hash(i, 2, 560) * 84, hash(i, 3, 560)]);
  return { P, dark, sky: bake(sky), far: bake(far), cave: bake(cave), built: bake(built), bridge: bake(bridge), near: bake(near), wheel, stars };
}
const forgeClouds = cloudBank(570, { gap: 96, y: 122, w: 120, h: 48, n: 46, dir: -1 });

function fire(c, x, y, w, h, now, seed, arch = false) {
  const t = hold(now, 540);
  for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) {
    if (arch && j > h - 1 - (1 - Math.sqrt(Math.max(0, 1 - (((i + 0.5) / w) * 2 - 1) ** 2))) * w * 0.5) continue;
    const n = noiseY((x + i) / 2.3, j / 3.4 - 48 * t, seed, 16);
    const v = 1.02 - (j / h) * 0.95 + (n - 0.5) * 0.9 - Math.abs(((i + 0.5) / w) * 2 - 1) * 0.2;
    c.set(x + i, y - j, v < 0.12 ? LAVA[0] : pick(LAVA, clamp(v, 0, 0.99)));
  }
}

function drawLava(c, S, now) {
  const t = hold(now, 540);
  // Crust plates drift left on a bright melt, four cells in a loop. On the way each plate slowly takes
  // the shape of the one four places ahead, so the pattern closes without repeating across the lake.
  const pass = 4;
  const cell = (ix, iy, s) => lerp(hash(ix, iy, s), hash(ix - pass, iy, s), t);
  const bank = knots([[0, 184], [72, 183], [100, 181], [120, 176], [128, LAKE], [330, LAKE], [340, LAKE + 3]]);
  const top = (x) => bank(x) + Math.sin(TAU * (x / 53 + 2 * t)) * 0.6;
  for (let y = LAKE - 1; y < H; y++) {
    const near = (y - LAKE) / 44;
    const sx = 17 + near * 18;
    const sy = 3.2 + near * 5.4;
    for (let x = 0; x < W; x++) {
      if (y < top(x)) continue;
      const u = (x + 1.6 * Math.sin(TAU * (y / 17 + 2 * t))) / sx + pass * t;
      const w = (y - LAKE) / sy;
      const ix = Math.floor(u);
      const iy = Math.floor(w);
      let d1 = 9;
      let d2 = 9;
      let id = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const d = (u - ix - i - cell(ix + i, iy + j, 571)) ** 2 + (w - iy - j - cell(ix + i, iy + j, 572)) ** 2;
        if (d < d1) {
          d2 = d1;
          d1 = d;
          id = cell(ix + i, iy + j, 573);
        } else if (d < d2) d2 = d;
      }
      const crack = Math.sqrt(d2) - Math.sqrt(d1);
      const hot = Math.exp(-(((x - 146) / 62) ** 2) - ((y - LAKE) / 30) ** 2) * 0.24 + Math.exp(-(((x - 320) / 30) ** 2) - ((y - LAKE) / 16) ** 2) * 0.2;
      let v = 0.27 + (id - 0.5) * 0.3 + hot + 0.1 * Math.sin(TAU * (x / 90 - y / 30 + 2 * t)) - near * 0.05;
      if (crack < 0.1) v = 0.64 + hot;
      else if (crack < 0.2) v = Math.max(v, 0.46 + hot * 0.8);
      else if (id < 0.3 && crack > 0.36) v -= 0.14;
      if (y - top(x) < 1.4) v = 0.7;
      c.set(x, y, pick(LAVA, clamp(v, 0, 0.99)));
    }
  }
}

function drawFall(c, S, t) {
  for (let y = 46; y < 180; y++) {
    const k = clamp((y - 48) / 20);
    const left = 116 + 8 * smooth(0, 1, k) + 1.2 * Math.sin(TAU * (y / 47 - 5 * t)) * k;
    const right = 117 + 35 * Math.sqrt(k) + 1.2 * Math.sin(TAU * (y / 39 - 5 * t + 0.3)) * k;
    const flare = 13 * smooth(156, 179, y) ** 2;
    if (y < 48) continue;
    for (let x = Math.round(left - flare); x <= right + flare; x++) {
      const u = ((x - left + flare) / (right - left + flare * 2 + 0.01)) * 2 - 1;
      const n = noiseY(x / 2.1, y / 11 - 72 * t, 580, 12) * 0.6 + noiseY(x / 4.6, y / 19 - 48 * t, 581, 12) * 0.4;
      let v = 0.8 - u * u * 0.5 + (n - 0.5) * 0.7;
      if (Math.abs(u) > 0.93) v = 0.3;
      if (y < 51) v = 0.88;
      c.set(x, y, pick(LAVA, clamp(v, 0, 0.99)));
    }
  }
}

function drawWheel(c, S, t) {
  const { P } = S;
  // One turn per loop: the rim keeps to about half the speed of the lava that drives it.
  const turn = t;
  const [cx, cy] = HUB;
  for (const [x, y, r] of S.wheel) if (r > 44 && r < 62.5) c.set(cx + x + 6, cy + y - 1, pick(P.iron, r > 60 ? 0.4 : 0.14));
  for (const [x, y, r, a] of S.wheel) {
    const q = a / TAU + turn;
    const glowing = Math.max(0, -Math.cos(a) * 0.62 + Math.sin(a) * 0.5);
    const sheen = Math.cos(a + 0.9) * 0.16;
    let col;
    if (r >= 62) {
      if (phase(q * 30) > 0.52) continue;
      col = pick(P.bronze, clamp(0.42 + sheen + (r > 65 ? 0.22 : 0), 0, 0.99));
    } else if (r >= 54) {
      const f = phase(q * 30);
      let v = 0.5 + sheen + (r > 61 ? 0.26 : r > 60 ? 0.1 : r < 55 ? -0.3 : 0);
      if (phase(q * 15) < 0.035) v -= 0.3;
      if (Math.hypot((f - 0.5) * r * (TAU / 30), r - 57.5) < 1.3) v += f < 0.5 ? 0.42 : 0.2;
      else if (Math.hypot((f - 0.5) * r * (TAU / 30), r - 57.5) < 2.2) v -= 0.16;
      col = pick(P.bronze, clamp(v, 0, 0.99));
    } else if (r >= 46.5) {
      // Buckets fill under the fall, stay bright on the way down, and empty into the lake.
      const f = phase(q * 15);
      const low = a > 0 ? a : a + TAU;
      const full = gate(low, 1.35, 1.75, 3.5, 3.72);
      if (f < 0.16) col = pick(P.wood, clamp(0.6 + sheen - (f < 0.05 ? 0.2 : 0), 0, 0.99));
      else if (full > 0.05) col = mix(P.iron[0], pick(LAVA, clamp(0.46 + 0.36 * full - Math.abs(f - 0.58) * 0.6 + 0.1 * Math.sin(x + TAU * 6 * t), 0, 0.99)), full);
      else col = pick(P.iron, r > 52 ? 0.1 : 0.26);
    } else if (r >= 42) col = pick(P.iron, clamp(0.5 + sheen + (r > 45 ? 0.24 : r < 43 ? -0.3 : 0) + (phase(q * 30) < 0.14 ? 0.24 : 0), 0, 0.99));
    else if (r >= 13) {
      const s = phase(q * 6 + 0.5) - 0.5;
      const d = Math.sin((s * TAU) / 6) * r;
      const half = 5.4 - (r - 13) * 0.035;
      // Tie rods cross between the spokes.
      const rod = Math.abs(Math.abs(s) * 6 - 0.55 - (r - 13) / 13) < 0.13 && r < 41;
      if (Math.abs(d) < half) {
        let v = 0.5 + (Math.abs(d) < 1.2 ? 0.02 : 0) - (Math.abs(d) > half - 1 ? 0.3 : 0) + (d * (Math.sin(a) > 0 ? 1 : -1) > half * 0.4 ? 0.2 : 0) + (noise(d + 20, r / 8, 591 + Math.floor(phase(q + 1 / 12) * 6)) - 0.5) * 0.26;
        col = pick(P.wood, clamp(v, 0, 0.99));
        if ((r > 18 && r < 21) || (r > 36 && r < 39)) col = pick(P.iron, clamp(0.55 + (Math.abs(d) < 1 ? 0.4 : 0), 0, 0.99));
      } else if (rod) col = P.iron[3];
      else continue;
    } else {
      const f = phase(q * 6);
      let v = 0.56 + sheen + (r > 12 ? -0.34 : r > 10.6 ? 0.22 : 0);
      if (Math.hypot((f - 0.5) * r * (TAU / 6), r - 8.6) < 1.2) v += 0.36;
      col = pick(P.bronze, clamp(v, 0, 0.99));
      if (r < 5.4) col = pick(P.iron, r > 4.4 ? 0.8 : 0.3);
      const sx = x * Math.cos(-TAU * q + a) - y * Math.sin(-TAU * q + a);
      const sy = x * Math.sin(-TAU * q + a) + y * Math.cos(-TAU * q + a);
      if (Math.max(Math.abs(sx), Math.abs(sy)) < 2.2) col = P.iron[5];
    }
    if (glowing > 0.1) col = mix(col, LAVA[5], glowing * P.under * (r > 54 ? 0.75 : 0.45));
    c.set(cx + x, cy + y, col);
  }
}

function gear(c, ramp, x, y, r, teeth, q) {
  for (let j = -r - 3; j <= r + 3; j++) for (let i = -r - 3; i <= r + 3; i++) {
    const d = Math.hypot(i, j);
    const a = Math.atan2(j, i) / TAU + q;
    if (d > r + 2.6 || (d > r && phase(a * teeth) > 0.5)) continue;
    const s = Math.abs(phase(a * 4) - 0.5) * d;
    if (d < r * 0.68 && d > r * 0.32 && s > d * 0.13 && s < d * 0.4) {
      c.set(x + i, y + j, ramp[0], 0.8);
      continue;
    }
    const v = 0.5 - (i + j) * (0.16 / r) + (d > r - 1.4 ? 0.2 : 0) - (Math.abs(d - r * 0.7) < 0.7 ? 0.24 : 0) + (d < r * 0.2 ? 0.34 : 0);
    c.set(x + i, y + j, pick(ramp, clamp(v, 0, 0.99)));
  }
}

const SMITH = [
  // Hammer up, then down.
  ["   mm  ", "   mm  ", " hh w  ", " hfw   ", " aaw   ", "aaaa   ", " aaa   ", " aa    ", " ll    ", " l l   ", " l l   "],
  ["       ", "       ", " hh    ", " hf    ", " aa    ", "aaaaw  ", " aaa ww", " aa  mm", " ll  mm", " l l   ", " l l   "],
];
function sparks(c, x, y, q, seed, n, reach) {
  for (let i = 0; i < n; i++) {
    const a = -Math.PI * (0.08 + 0.84 * hash(i, 1, seed));
    const v = reach * (0.4 + 0.6 * hash(i, 2, seed));
    for (let k = 0; k < 3; k++) {
      const s = q - k * 0.03;
      if (s < 0 || s > 1) continue;
      c.set(x + Math.cos(a) * v * s, y + Math.sin(a) * v * s * 1.1 + 22 * s * s, LAVA[k ? 6 : 8], (1 - s) * (1 - k * 0.3));
    }
  }
}

// Curled up, chin on the tail, one wing folded.
const DRAGON = [
  "              hd        ",
  "             hld        ",
  "    h  h    hlld        ",
  "    hh hh  hlmld        ",
  "   hllhll hlmmld hhh    ",
  "  hllllllhllmmldhlllhh  ",
  " hllkkllllmmmmdlslslllh ",
  " lllllllmhllllllllslllmh",
  "  bbblmmhllslllllllllmmm",
  "   dddmmmbbbbbbbbbmmmmmd",
  "  hhhhhhhhhllllllllmmmd ",
  " hdddddddddddddddddddd  ",
];

function drawForge(c, S, t) {
  const { P, dark } = S;
  const slow = hold(t, 270);
  stamp(c, S.sky);
  if (dark) for (const [x, y, m] of S.stars) c.set(x, y, 0xffe8d0, 0.2 + 0.5 * m + 0.2 * Math.round(sine(t, 3 + Math.floor(m * 5), m)));
  else {
    for (const [r, a] of [[26, 0.14], [19, 0.2], [13, 0.4]]) c.disk(178, 20, r, 0xfff6da, a);
    c.disk(178, 20, 9, 0xfffbea);
  }
  forgeClouds(c, P.cloud, slow, dark ? 306 : 178, 0.9);
  // The volcano breathes: ash column, vent glow, slow rivers.
  for (let i = 0; i < 26; i++) {
    const q = phase(slow, 1, i / 26);
    const x = 306 - q * q * 74 + Math.sin(q * 9 + i) * 3;
    const r = 3 + q * 15;
    const hot = (dark ? 0.7 : 0.45) * (1 - q) ** 3;
    const a = 0.9 * (1 - q ** 2) * smooth(0, 0.05, q);
    c.disk(x, 62 - q * 66, r, mix(P.smoke[1], LAVA[4], hot), a);
    c.disk(x + r * 0.2, 60 - q * 66 - r * 0.25, r * 0.6, mix(P.smoke[2], LAVA[6], hot), a);
  }
  stamp(c, S.far);
  glow(c, 306, 62, 24, LAVA[5], 0.42 + 0.04 * Math.round(3 * sine(t, 5)));
  c.rect(300, 62, 13, 2, LAVA[6]);
  for (const [dir, n, seed] of [[-1, 44, 1], [1, 38, 2], [0.24, 36, 3]]) {
    let x = 306;
    for (let j = 0; j < n; j++) {
      x += dir * (0.35 + 0.5 * hash(j >> 2, seed, 600));
      const v = 0.72 + 0.26 * Math.sin(TAU * (j / 15 - 4 * t)) - j / (n * 2);
      const a = 1 - smooth(0.6, 1, j / n);
      c.rect(x, 64 + j, j > 30 ? 2 : 1, 1, pick(LAVA, clamp(v, 0, 0.99)), a);
      c.set(x + 1, 64 + j, LAVA[3], 0.4 * a);
    }
  }
  for (let k = 0; k < 2; k++) sparks(c, 306, 60, phase(t, 6, k / 2), 601 + k, 12, 34);
  // Far haul bridge with ore carts.
  stamp(c, S.bridge);
  for (let k = 0; k < 8; k++) {
    const x = Math.round(280 - phase(t, 1, Math.floor(k / 4) / 2 + (k % 4) * 0.052) * 212);
    if (x < 82 || x > 270) continue;
    const y = Math.round(BRIDGE(x));
    c.rect(x, y - 5, 8, 4, P.iron[2]);
    c.rect(x, y - 5, 8, 1, P.iron[4]);
    c.rect(x + 1, y - 7, 6, 2, LAVA[5 + (k % 2)]);
    c.set(x + 3, y - 8, LAVA[7]);
    c.set(x + 1, y - 1, P.iron[5]);
    c.set(x + 6, y - 1, P.iron[5]);
    if (dark) glow(c, x + 4, y - 6, 8, LAVA[5], 0.3);
  }
  stamp(c, S.cave);

  // Stacks and vents.
  const plume = (x, y, n, rise, lean, size, ph) => {
    for (let i = 0; i < 24; i++) {
      const q = phase(slow, n, i / 24 + ph);
      const r = size * (0.3 + q * 0.8) * (0.55 + 0.7 * hash(i, 1, 605));
      const X = x + lean * q * q + (hash(i, 2, 605) - 0.5) * size * (0.5 + 2.2 * q);
      const a = 0.62 * (1 - q ** 1.4) * smooth(0, 0.06, q);
      c.disk(X, y - q * rise, r, P.smoke[1], a);
      c.disk(X - r * 0.25, y - q * rise - r * 0.3, r * 0.62, mix(P.smoke[2 + (i % 2)], LAVA[5], 0.3 * (1 - q)), a);
    }
  };
  plume(284, 58, 3, 58, -20, 8, 0);
  plume(362, 82, 2, 44, -26, 7, 0.3);
  stamp(c, S.built);
  plume(57, 89, 3, 30, 9, 3.4, 0.1);

  // Fire behind the doors.
  fire(c, 40, 170, 17, 34, t, 610, true);
  for (let x = 41; x < 57; x += 4) c.rect(x, 146, 1, 25, P.iron[1]);
  c.rect(39, 158, 19, 1, P.iron[2]);
  const roar = Math.round((0.5 + 0.28 * sine(t, 9) + 0.12 * sine(t, 23, 0.3)) * 6) / 6;
  glow(c, 48, 164, 30, LAVA[5], (dark ? 0.3 : 0.2) * (0.8 + roar * 0.4));
  poly(c, [[343, 148], [343, 134], [349, 128], [359, 128], [365, 134], [365, 148]], P.iron[1]);
  fire(c, 345, 147, 18, 17, t, 611, true);
  for (let x = 347; x < 363; x += 4) c.rect(x, 132, 1, 16, P.iron[2]);
  c.rect(343, 138, 22, 1, P.iron[3]);
  glow(c, 354, 142, 27, LAVA[5], (dark ? 0.32 : 0.2) * (0.8 + roar * 0.4));
  // Lava runs along the high channel.
  for (let x = 0; x < 118; x++) {
    const n = noiseY(9, x / 13 - 24 * t, 612, 12);
    const y = 46 + troughAt(x);
    c.set(x, y, pick(LAVA, clamp(0.72 + (n - 0.5) * 0.6, 0, 0.99)));
    c.set(x, y + 1, pick(LAVA, clamp(0.55 + (n - 0.5) * 0.6, 0, 0.99)));
    if (n > 0.6) c.set(x, y - 1, LAVA[5]);
  }
  for (const [x, w] of STRAPS) c.rect(x, 45 + troughAt(x), w, 3, P.iron[3]);
  for (const [x, w] of [[9, 5], [24, 6], [51, 4], [67, 7], [84, 4], [97, 5]]) for (let i = 0; i < w; i++) c.rect(x + i, 46 + troughAt(x) - (i > 0 && i < w - 1 ? 1 : 0), 1, 3, P.iron[i % 3 === 1 ? 2 : 1]);
  if (dark) glow(c, 60, 46, 66, LAVA[5], 0.2, 0.18);
  // A keeper walks the channel wall with a lamp.
  const walk = 62.5 + 22 * sine(t, 1, 0.4);
  const kx = Math.round(walk);
  const kl = sine(t, 1, 0.65) < 0;
  c.sprite(kx, 38 + troughAt(kx + 2), stride(walk), { h: P.iron[1], f: 0xd99a78, c: P.cloth[1], a: P.cloth[0], l: P.iron[0] }, kl);
  c.rect(kx + (kl ? -1 : 4), 42, 2, 2, P.lamp);
  glow(c, kx + (kl ? 0 : 5), 43, 8, P.lamp, 0.34);

  drawFall(c, S, t);
  drawWheel(c, S, t);
  // The wheel drives a pinion on the chimney, and the pinion drives the hammer.
  gear(c, P.bronze, 283, 131, 12, 8, -(30 * t) / 8 + 0.03);
  gear(c, P.iron, 283, 109, 7, 8, (30 * t) / 8);
  const beat = phase(t, 15);
  const drop = beat < 0.12 ? beat / 0.12 : 1 - smooth(0.2, 0.85, beat);
  const hy = Math.round(118 + 21 * drop * drop);
  c.rect(309, 112, 3, hy - 112, P.iron[4]);
  c.rect(304, hy, 13, 7, P.iron[2]);
  c.rect(304, hy, 13, 1, P.iron[5]);
  c.rect(304, hy + 5, 13, 2, P.iron[3]);
  c.rect(302, 114, 2, 30, P.iron[1]);
  c.rect(317, 114, 2, 30, P.iron[1]);
  // Billets step under the hammer and cool as they go.
  const step = 15 * t + smooth(0.3, 0.9, beat) - beat;
  for (let k = 0; k < 9; k++) {
    const x = 341 - (phase((step + k) / 9) * 9) * 9;
    const heat = clamp((x - 266) / 72);
    if (x > 262) {
      c.rect(x, 145, 6, 3, pick(LAVA, 0.12 + heat * 0.76));
      c.rect(x, 145, 6, 1, pick(LAVA, 0.24 + heat * 0.75));
    }
  }
  if (beat > 0.1 && beat < 0.7) sparks(c, 310, 145, (beat - 0.1) / 0.6, 620 + Math.floor(15 * t), 16, 25);
  glow(c, 310, 144, 13, LAVA[6], 0.5 * gate(beat, 0.08, 0.13, 0.15, 0.5));
  for (let i = 0; i < 5; i++) {
    const q = clamp((beat - 0.12 - i * 0.02) / 0.8);
    if (q > 0 && q < 1) c.disk(318 + q * 13, 98 - q * 8 - i, 1 + q * 3.4, P.smoke[4], 0.62 * (1 - q));
  }
  // Travelling crane and crucible.
  const tx = 334 + 9 * sine(t, 2, 0.1);
  const swing = 2.2 * sine(t, 8, 0.1) * Math.abs(sine(t, 2, 0.35));
  c.rect(tx - 5, 74, 11, 5, P.bronze[2]);
  c.rect(tx - 5, 74, 11, 1, P.bronze[5]);
  for (let j = 0; j < 22; j++) c.set(tx + (swing * j) / 22 + (j % 2 ? 0.6 : 0), 79 + j, P.iron[j % 2 ? 5 : 3]);
  const lx = Math.round(tx + swing);
  for (let j = 0; j < 10; j++) c.rect(lx - 6 + (j >> 2), 102 + j, 13 - (j >> 2) * 2, 1, pick(P.iron, j === 0 ? 0.95 : j === 3 ? 0.7 : 0.36));
  c.rect(lx - 5, 101, 11, 2, LAVA[7]);
  c.line(lx - 6, 102, lx, 98, P.iron[4]);
  c.line(lx + 6, 102, lx, 98, P.iron[4]);
  glow(c, lx, 102, 12, LAVA[6], dark ? 0.42 : 0.28);

  drawLava(c, S, t);
  // Side chute into the lake.
  for (let y = 153; y < 180; y++) {
    const half = 8 + 6 * smooth(168, 180, y);
    for (let x = -half; x <= half; x++) {
      const n = noiseY((x + 40) / 2.2, y / 9 - 60 * t, 630, 12);
      c.set(320 + x, y, pick(LAVA, clamp(0.78 - (x / half) ** 2 * 0.46 + (n - 0.5) * 0.7, 0, 0.99)));
    }
  }
  for (let x = 308; x < 333; x++) {
    const h = 4 + [0, 1, 0, 0, 2, 1, 0, 1][x % 8];
    c.rect(x, 151, 1, h, P.bronze[h > 5 ? 1 : 2]);
    c.set(x, 151 + (x < 311 || x > 330 ? 1 : 0), P.bronze[4]);
  }
  // Splash, foam and heat where the great fall lands.
  for (let i = 0; i < 28; i++) {
    const q = phase(t, 10 + (i % 5), hash(i, 1, 631));
    const s = hash(i, 2, 631) * 2 - 1;
    c.disk(142 + s * (15 + q * 24), 176 - Math.sin(Math.PI * q) * (6 + 15 * hash(i, 3, 631)), (1 - q) * 1.9, LAVA[7 + (i % 2)], 1 - q * q);
  }
  for (let k = 0; k < 4; k++) {
    const q = phase(t, 5, k / 4);
    for (let a = 0; a < 90; a++) {
      const th = (a / 90) * Math.PI;
      c.set(143 + Math.cos(th) * (24 + q * 52), 176 + Math.sin(th) * (3 + q * 15), LAVA[8], 0.6 * (1 - q));
    }
  }
  glow(c, 143, 174, 46, LAVA[6], 0.24 + 0.025 * Math.round(2 * sine(t, 7)), 0.6);
  // A salamander surfaces, swims a stretch and dives.
  const sq = phase(t, 1, 0.75);
  if (sq < 0.55) {
    const a = gate(sq, 0, 0.05, 0.48, 0.55);
    for (let k = 26; k >= 0; k--) {
      const x = 268 - sq * 150 + k * 1.5;
      const lift = Math.sin(k * 0.42 - TAU * 12 * t) * 2.6 * a + 2.2 * a - 1.6;
      if (lift < 0) continue;
      c.rect(x, 197 - lift, 2, lift + 1.5, k % 4 === 0 ? 0x6a1c30 : 0x34102a);
      c.set(x, 197 - lift, LAVA[k % 3 ? 5 : 7]);
    }
    const x = 266 - sq * 150;
    if (a > 0.4) {
      c.rect(x - 5, 193, 7, 4, 0x34102a);
      c.rect(x - 7, 195, 3, 2, 0x34102a);
      c.rect(x - 5, 192, 6, 1, LAVA[5]);
      c.set(x - 4, 194, LAVA[8]);
    }
    c.rect(x - 9, 198, 52, 1, LAVA[8], 0.35 * a);
  }

  // A smith works the anvil.
  const blow = phase(t, 18);
  const down = blow > 0.42 && blow < 0.72;
  c.rect(100, 166, 10, 2, P.iron[2]);
  c.rect(98, 166, 12, 1, P.iron[5]);
  c.rect(102, 168, 5, 2, P.iron[1]);
  c.rect(100, 170, 9, 2, P.iron[0]);
  c.rect(99, 172, 11, 2, P.wood[2]);
  c.rect(102, 165, 6, 1, LAVA[7]);
  c.sprite(92, 160, SMITH[down ? 1 : 0], { h: P.iron[1], f: 0xd89470, a: P.cloth[0], w: 0xc88464, l: P.iron[0], m: P.iron[5] });
  if (blow > 0.42) sparks(c, 104, 164, (blow - 0.42) / 0.58, 640 + Math.floor(18 * t), 13, 21);
  glow(c, 104, 165, 9, LAVA[6], 0.24 + 0.3 * gate(blow, 0.4, 0.45, 0.5, 0.8));
  // Bellows between the smith and the furnace.
  const squeeze = 0.5 + 0.5 * sine(t, 12);
  poly(c, [[66, 169], [80, 164 - squeeze * 4], [80, 171]], P.wood[2]);
  c.line(66, 169, 80, 164 - squeeze * 4, P.wood[4]);
  for (let i = 0; i < 4; i++) c.line(70 + i * 3, 168 - (i + 1) * (0.3 + squeeze * 0.7), 70 + i * 3, 170, P.brick[3]);
  // Stoker on the deck, and a hand with a barrow.
  const dig = 0.5 + 0.5 * sine(t, 12);
  c.sprite(370, 140, STAND, { h: P.iron[1], f: 0xd89470, c: P.brick[3], l: P.iron[0] }, true);
  c.line(371, 144, 366 - dig * 4, 146 - (1 - dig) * 4, P.wood[3]);
  c.rect(364 - dig * 4, 145 - (1 - dig) * 4, 3, 2, P.iron[4]);
  const push = 278 + 10 * sine(t, 1);
  const bx = Math.round(push);
  c.sprite(bx, 140, stride(push), { h: P.iron[0], f: 0xd89470, c: P.cloth[1], a: P.cloth[0], l: P.iron[0] }, sine(t, 1, 0.25) < 0);
  for (const [x, lean] of [[259, -1], [265, 0], [276, 1], [284, 0], [295, 1], [367, 0], [374, 1], [382, 0]]) c.line(x, 148, x + lean, 141, P.iron[3]);
  cable(c, 258, 141, 277, 141, 1.2, P.iron[4]);
  cable(c, 277, 141, 296, 142, 0.8, P.iron[4]);
  cable(c, 367, 142, 383, 141, 1, P.iron[4]);

  stamp(c, S.near);
  // A young dragon sleeps on the warm ledge.
  const breath = sine(t, 6);
  const D = dark ? R("12303c 1f5458 38866f 7cc49a") : R("24505a 3a7c78 66ac92 b6dea8");
  const ink = { d: D[0], m: D[1], l: D[2], h: D[3], b: P.bronze[4], s: LAVA[5], k: D[0] };
  const up = breath > 0.1 ? 1 : 0;
  c.sprite(334, 184 - up, DRAGON.slice(0, 6), ink);
  c.sprite(334, 190 - up, DRAGON.slice(5, 6), ink);
  c.sprite(334, 190, DRAGON.slice(6), ink);
  for (let k = 0; k < 3; k++) {
    const q = phase(t, 6, 0.1 + k * 0.07);
    c.disk(332 - q * 8, 190 - q * 12, 0.7 + q * 1.8, P.smoke[4], 0.6 * (1 - q) * smooth(0, 0.1, q));
  }
  // Lantern on the near ledge, and embers over everything.
  c.line(66, 198, 66, 184, P.iron[2]);
  c.line(66, 184, 71, 184, P.iron[2]);
  const sw = 1.3 * sine(t, 8);
  c.line(71, 184, 71 + sw, 187, P.iron[3]);
  c.rect(70 + sw, 187, 4, 5, P.iron[1]);
  c.rect(71 + sw, 188, 2, 3, P.lamp);
  glow(c, 72 + sw, 189, 14, P.lamp, dark ? 0.44 : 0.32);
  for (let i = 0; i < 74; i++) {
    const q = phase(t, 1 + (i % 3), hash(i, 1, 660));
    const x = 60 + hash(i, 2, 660) * 290 + Math.sin(TAU * (q * 1.5 + i / 9)) * (3 + q * 9);
    const y = 184 - q * (60 + 110 * hash(i, 3, 660));
    c.set(x, y, LAVA[q < 0.3 ? 8 : q < 0.6 ? 6 : 4], Math.sin(Math.PI * q ** 0.6) * 0.95);
    if (i % 5 === 0) c.set(x, y + 1, LAVA[5], 0.5 * (1 - q));
  }
}

// ---------------------------------------------------------------- entry

const SCENES = {
  "signal-city": [cityBuild, drawCity],
  "lunar-relay": [lunarBuild, drawLunar],
  "prism-rift": [riftBuild, drawRift],
  "ember-foundry": [forgeBuild, drawForge],
};

export function enhance(slug, c, mode, t) {
  if (!SCENES[slug]) return;
  const [build, draw] = SCENES[slug];
  draw(c, once(`${slug}/${mode}`, () => build(mode)), phase(t));
}
