// Sunflowers, seen from a few steps behind the easel: Vincent's studio in the Yellow House in Arles.
//
// A frame holds ink numbers, not colors. Every ink knows its color at each light level, so sun, lamp
// and cast shadows only move levels, and the pixels under them stay crisp. The view through the
// window has its own inks, which the light in the room does not touch.

import {
  H, Layer, N, SECONDS, TAU, W, blend, clamp, frac, glow, hash, hex, lerp, line, mix, noise, pick, put, rgb24, smooth, sprite, wave,
} from "./pixel.mjs";

const EYE = 104; // eye level, also the horizon outside
const FOOT = 212; // where the back wall meets the floor
const CX = 256;
const FLAME = { x: 138, y: 180 };
const PANE = { x0: 402, x1: 479, y0: 41, y1: 158 }; // what the window shows
const SEC = (p) => p * SECONDS;

// ---------------------------------------------------------------- inks

const LEVELS = 8;
const MOONLIT = LEVELS; // one more level: cold light from the window
const COLD = 99; // marks what only the window lights at night
const DAY = 2; // plain daylight in the room; 0 and 1 are shade, 3 to 5 are sun
const inks = [];
const WALL = 1;
const TABLE = 2;
const FLOOR = 3;
const CLOTH = 4;

function sunlit(c, level) {
  const [r, g, b] = [c >> 16, (c >> 8) & 255, c & 255];
  const m = [[0.6, 0.56, 0.74], [0.82, 0.79, 0.9], [1, 1, 1], [1.07, 1.06, 1], [1.13, 1.13, 1.02], [1.17, 1.2, 1.08]][Math.min(level, 5)];
  const add = [0, 0, 0, 8, 16, 26][Math.min(level, 5)];
  const ch = (v, k) => Math.round(clamp(v * k + add, 0, 255));
  return (ch(r, m[0]) << 16) | (ch(g, m[1]) << 8) | ch(b, m[2]);
}

// From the blue evening to the lamp. On the wall green arrives before red, so its yellow passes
// through teal and olive. Things keep their own warmth.
function lamplit(c, level, kind) {
  const [r, g, b] = [c >> 16, (c >> 8) & 255, c & 255];
  const join = (...v) => v.reduce((a, n) => (a << 8) | Math.round(clamp(n, 0, 255)), 0);
  if (level === MOONLIT) return join(r * 0.36 + 10, g * 0.46 + 18, b * 0.66 + 42);
  const t = level / (LEVELS - 1);
  const wall = kind === WALL;
  return join(
    r * (0.1 + 0.92 * t ** (wall ? 1.25 : 0.78)) + 8 * (1 - t),
    g * (0.17 + (wall ? 0.65 : 0.68) * t ** 0.95) + 12 * (1 - t),
    b * (0.42 + (wall ? 0.04 : -0.02) * t) + 32 * (1 - t) ** (wall ? 1 : 1.8),
  );
}

const ink = (light, dark, kind = 0) => inks.push({ light, dark, kind }) - 1;
const lit = (s, kind = 0) => s.split(" ").map((c) => ink(hex(c), null, kind));
const raw = (day, night) => day.split(" ").map((c, i) => ink(hex(c), hex(night.split(" ")[i])));

// Ramps run dark to light.
const C = {
  wall: lit("dcbf66 e9cf78 f1dc8b f6e69c faeeb2 fdf5ca", WALL),
  ground: lit("f1dc8b f6e69c faeeb2"),
  plaster: lit("cfbd98 e2d2ab efe3c1 f9f1d8", WALL),
  beam: lit("5d4138 7b5643 976d50 b48a65 cfa981"),
  skirt: lit("4c7c86 6a9899 8fb5a9 b8d2bc"),
  floor: lit("965649 b2664f c67758 d58a67 e2a077 efba93", FLOOR),
  table: lit("8d6420 b08326 c69a2c d5ae38 e2c04c efd36c", TABLE),
  wood: lit("4f3429 734b34 946640 b48550 d0a76c e7c993"),
  chair: lit("7d5124 a87428 c99634 e2b848 f2d36c fbe89c"),
  straw: lit("94733a b5913f cfae56 e3c978 f2e0a0"),
  blue: lit("1c4a80 2c6aa4 4a8cbc 84b4cc"),
  petal: lit("8a5514 b07416 cf961e e5b42a f2cd46 fae27a"),
  pom: lit("6a3a16 884c16 a66219 c07c21 d6972d e8b548"),
  disk: lit("571f16 86321a b2491e cf6526 e58d40"),
  seed: lit("2a1614 48241c 6c3a24"),
  green: lit("1d3b30 2c573a 417746 66974e 90b45e bbce7e"),
  olive: lit("3f4a1c 5f6c26 7f8a34 a3a94c"),
  teal: lit("2a5a62 478682 7aae9a"),
  glaze: lit("95571f b97226 d58e38 e7a952 f4c67a"),
  cream: lit("a5875c c8ad78 e2cd96 f2e4b6 fcf5d6"),
  linen: lit("b09b78 cdba95 e5d6b4 f5ebd0"),
  muslin: lit("b3ad9c cbc6b0 e0dbc4 f0ecd8 fcfaec", CLOTH),
  frame: lit("2b625c 418374 64a38c 96c5a8 c6e2c2"),
  smock: lit("263e6c 39598e 527dae 82a6c6"),
  iron: lit("22222e 393a4b 595b6d 8a8b97"),
  brass: lit("69481c 987028 c6983c e7c266 fbe7a2"),
  glass: lit("9ebdb4 c9ddca eff5e0"),
  red: lit("77291f a63b2d ca583c e7885c"),
  pink: lit("b56870 d6929a f0bdb6"),
  cat: raw("14141e 25273a 3d4259 666d8e", "0a0f24 182242 2f4069 7393bd"),
  white: lit("b9b2ac dad3c6 f4eee0"),
  sky: raw("4c9cc6 60accd 78bcd2 96cdd7 b6dcd8 d6e8d0 efeec8", "0a1238 0f1b4e 142a66 1c3d7e 29568f 3f789c 6a9f9f"),
  cloud: raw("a9b4cc c9cbd6 e8e0d8 fbf3e0 fffdf4", "1b3572 23437f 2f578c 41719a 5b8ea6"),
  hill: raw("7d93b8 95a8c4 b3c0cc", "14244f 1a2f5e 223d6d"),
  field: raw("3f6f3e 5c8a42 82a548 abba50 d0c653", "0c2138 113044 184150 235358 33665f"),
  bloom: raw("a8681a dca022 f4c52e ffe25e", "24344a 44543f 737542 a19f58"),
  heart: raw("4c2a1a 7a4522 a5662e", "131a30 222a3c 363c46"),
  road: raw("c3a98c dcc8a4 efe2c0", "24365e 304770 3f5a80"),
  cypress: raw("1c3f35 2b5a40 417648 6a944e", "060d22 0a182e 10253d 1a3a4c"),
  roof: raw("a64f3a c86c4a e29668", "1c2148 292d58 3a4168"),
  town: raw("a2909c d6c3ae f4e8cc", "17224c 223262 314a78"),
  walker: raw("232c48 3f5f92 6d8fb6 f2cf56 e0a878 f4ead0 6b4a34", "060a1c 0e1838 1c2c54 57603f 4a4650 3c5272 0a1024"),
  star: raw("fff6c8 ffe98a e8d870 9ac0a0", "fffbe0 ffe68a c9d27c 5d9c9a"),
  window: raw("5b5a70 5b5a70", "ffc85a ff9f3c"),
};

const luts = {};
for (const mode of ["light", "dark"]) {
  luts[mode] = Array.from({ length: LEVELS + 1 }, (_, l) =>
    Uint32Array.from(inks, (k) => (k.dark === null ? (mode === "light" ? sunlit : lamplit)(k.light, l, k.kind) : k[mode])));
}
const KIND = Uint8Array.from(inks, (k) => k.kind);

// ---------------------------------------------------------------- drawing

const inside = (pts, x, y) => {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};
function fill(L, pts, paint) {
  const xs = pts.map((q) => q[0]);
  const ys = pts.map((q) => q[1]);
  for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++)
    for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++)
      if (inside(pts, x + 0.5, y + 0.5)) {
        const c = typeof paint === "function" ? paint(x, y) : paint;
        if (c !== undefined) L.set(x, y, c);
      }
}
// A hand-cut stick through its knots [x, y, width]. `side` is where the light is: 1 right or up, -1 left.
function stick(L, r, knots, tone, side = 1) {
  for (let k = 1; k < knots.length; k++) {
    const [x0, y0, w0] = knots[k - 1];
    const [x1, y1, w1] = knots[k];
    const tall = Math.abs(y1 - y0) >= Math.abs(x1 - x0);
    const n = Math.round(tall ? Math.abs(y1 - y0) : Math.abs(x1 - x0));
    for (let i = 0; i <= n; i++) {
      const t = i / Math.max(1, n);
      const w = Math.max(1, Math.round(lerp(w0, w1, t)));
      const x = Math.round(lerp(x0, x1, t));
      const y = Math.round(lerp(y0, y1, t));
      const grain = (hash(i >> 2, k, x0 + y0 * 7) - 0.5) * 0.16;
      for (let j = 0; j < w; j++) {
        const edge = w === 1 ? 0 : (j / (w - 1)) * 2 - 1;
        const v = tone + grain + (tall ? edge * side : -edge) * 0.24;
        L.set(tall ? x + j - (w >> 1) : x, tall ? y : y + j - (w >> 1), pick(r, clamp(v, 0, 0.999)));
      }
    }
  }
}
// One loaded brush mark: base to tip along a bend, pointed, with a darker edge away from the light.
function petal(L, r, x, y, a, len, w, bend = 0, tone = 0.7) {
  for (const back of [1, 0]) {
    let px = x - back * 0.6;
    let py = y + back * 0.7;
    for (let s = 0; s <= len; s += 0.4) {
      const t = s / len;
      const d = a + bend * t;
      px += Math.cos(d) * 0.4;
      py += Math.sin(d) * 0.4;
      const hw = (w / 2) * (t < 0.4 ? 0.55 + 1.1 * t : 1 - ((t - 0.4) / 0.6) ** 1.6 * 0.9);
      for (let q = -hw; q <= hw; q += 0.4) {
        const lightSide = (-Math.sin(d) * 0.6 - Math.cos(d) * 0.8) * (q / (hw || 1));
        const v = back ? tone - 0.42 : tone + lightSide * 0.16 - (t < 0.22 ? 0.2 : 0) + (t > 0.7 ? 0.08 : 0);
        L.set(Math.round(px - Math.sin(d) * q), Math.round(py + Math.cos(d) * q), pick(r, clamp(v, 0, 0.999)));
      }
    }
  }
}
const stamp = (L, rows, x, y, map) => rows.forEach((row, j) => [...row].forEach((ch, i) => map[ch] !== undefined && L.set(x + i, y + j, map[ch])));
const wob = (v, seed, amp) => (noise(v / 11, seed, 71) - 0.5) * 2 * amp;

// ---------------------------------------------------------------- the room

// Where the walls meet the ceiling and the floor, as true as an old plasterer's eye.
const cornice = (x) => 24 + wob(x / 2, 1, 1.8);
const skirting = (x) => FOOT + Math.round(wob(x / 2, 5, 1.3));

function paintWall(L) {
  const top = cornice;
  for (let y = 22; y < FOOT; y++) for (let x = 0; x < W; x++) if (y >= top(x)) L.set(x, y, C.wall[3]);
  // The basket weave of the London canvas: patches of short strokes laid across each other.
  for (let i = 0; i < 5200; i++) {
    const x = Math.floor(hash(i, 1, 81) * (W + 8)) - 4;
    const y = 25 + Math.floor(hash(i, 2, 81) * (FOOT - 27));
    const across = noise(x / 15, y / 12, 82) > 0.5;
    const n = 4 + Math.floor(hash(i, 3, 81) * 6);
    const thick = hash(i, 4, 81) < 0.45 ? 2 : 1;
    const v = 0.56 + (noise(x / 34, y / 22, 83) - 0.5) * 0.7 + (hash(i, 5, 81) - 0.5) * 0.36 - 0.2 * smooth(50, 24, y);
    const c = pick(C.wall, clamp(v, 0.17, 0.999));
    for (let s = 0; s < n; s++) for (let t = 0; t < thick; t++) {
      const px = across ? x + s : x + t;
      const py = across ? y + t : y + s;
      if (py >= top(px) && py < FOOT) L.set(px, py, c);
    }
  }
  for (let x = 0; x < W; x++) {
    const y0 = Math.round(206 + wob(x, 2, 0.8));
    for (let y = y0; y < FOOT + 2; y++) L.set(x, y, C.skirt[y === y0 ? 3 : y === skirting(x) - 1 ? 0 : hash(x >> 3, y, 84) < 0.3 ? 1 : 2]);
  }
}

// Limewashed ceiling with rough beams that run away from us.
function paintCeiling(L, side) {
  for (let y = 0; y < 26; y++) for (let x = 0; x < W; x++) {
    if (y >= cornice(x)) continue;
    L.set(x, y, pick(C.plaster, clamp(0.62 + (noise(x / 13, y / 2.4, 91) - 0.5) * 0.7 - (y > 21 ? 0.25 : 0), 0, 0.999)));
  }
  [[-62, 9], [14, 10], [97, 8], [181, 10], [262, 9], [341, 8], [425, 10], [506, 9]].forEach(([xb, w], i) => {
    for (let y = 0; y < 24; y++) {
      const k = (EYE - y) / (EYE - 24);
      const x0 = CX + (xb - CX) * k + wob(y * 2, i + 3, 0.8);
      const wide = w * k;
      const deep = 4 * k; // the side of the beam that faces the middle of the room
      const right = xb > CX;
      for (let x = Math.round(x0 - (right ? deep : 0)); x < x0 + wide + (right ? 0 : deep); x++) {
        const face = x >= x0 && x < x0 + wide;
        const grain = (noise((x - x0) / 2.1 + i * 9, y / 9, 92) - 0.5) * 0.4;
        const facing = right ? -side : side;
        L.set(x, y, pick(C.beam, clamp((face ? 0.5 : 0.36 + facing * 0.24) + grain - (y > 22 ? 0.14 : 0), 0, 0.999)));
      }
    }
  });
}

// Six-sided Provençal tiles in one shared perspective.
function tileAt(x, y) {
  const d = y + 0.5 - EYE;
  const u = ((x + 0.5 - CX) * 1.6) / d / 0.25;
  const v = 720 / d / 0.25 / 0.866;
  const row = Math.floor(v);
  let best = 9;
  let id = 0;
  for (let j = row - 1; j <= row + 2; j++) {
    const off = j & 1 ? 0.5 : 0;
    const i = Math.round(u - off);
    const dx = u - off - i;
    const dy = (v - j) * 0.866;
    const e = dx * dx + dy * dy;
    if (e < best) {
      best = e;
      id = i * 1000 + j;
    }
  }
  return id;
}
function paintFloor(L) {
  for (let y = FOOT - 2; y < H; y++) for (let x = 0; x < W; x++) {
    if (y < skirting(x)) continue;
    const id = tileAt(x, y);
    const below = tileAt(x, y + 1) !== id;
    const right = tileAt(x + 1, y) !== id;
    const above = tileAt(x, y - 1) !== id;
    const far = (y - FOOT) / (H - FOOT);
    let v = 0.55 + (hash(id, 1, 95) - 0.5) * 0.5 + (noise(x / 40, y / 14, 96) - 0.5) * 0.3;
    if (below || right) v = far < 0.2 ? v - 0.16 : 0.2 + (hash(id, 2, 95) - 0.5) * 0.2;
    else if (above && far > 0.25) v += 0.15;
    else if (noise(x / 3, y / 1.4, id) > 0.78) v -= 0.12;
    if (y < FOOT + 3) v -= 0.18;
    L.set(x, y, pick(C.floor, clamp(v, 0, 0.999)));
  }
}

const framed = (L, x, y, w, h, r, side, art) => {
  // Mouldings that were mitred by hand: each side has its own thickness.
  for (let j = -3; j < h + 3; j++) for (let i = -3; i < w + 3; i++) {
    const outer = i < -2 + (hash(j >> 3, x, 97) < 0.3 ? 1 : 0) || j < -2 || i > w + 1 || j > h + 1;
    const lightEdge = side > 0 ? i > w - 1 || j < 0 : i < 0 || j < 0;
    L.set(x + i, y + j + Math.round(i / w), r[outer ? (lightEdge ? 3 : 1) : lightEdge ? 4 : 2]);
  }
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) L.set(x + i, y + j + Math.round(i / w), art(i, j));
  for (let i = -3; i < w + 2; i++) L.set(x + i - side, y + h + 3 + Math.round(i / w), C.wall[0]);
};

function paintPictures(L, side) {
  // Night over the Rhône.
  framed(L, 268, 58, 46, 31, C.wood, side, (i, j) => {
    const stars = [[6, 5], [15, 8], [24, 4], [33, 7], [40, 4], [28, 11]];
    if (stars.some(([a, b]) => a === i && b === j)) return C.brass[4];
    if (stars.some(([a, b]) => Math.abs(a - i) + Math.abs(b - j) === 1)) return C.brass[3];
    if (j === 15 || (j === 14 && i > 8 && i < 40)) return i % 7 === 3 ? C.brass[3] : C.smock[0];
    const lamp = [4, 11, 18, 25, 31, 38].findIndex((a) => Math.abs(a - i) < 1 + (hash(j, a, 98) < 0.4));
    if (j > 15 && j < 27 && lamp >= 0 && hash(j, lamp, 99) < 0.72) return C.brass[hash(j, lamp, 98) < 0.5 ? 2 : 3];
    if (j > 26 + i / 24) return C.green[1];
    return C.smock[hash(Math.floor((i + j * 2) / 5), j >> 1, 98) < 0.35 ? 2 : j > 15 ? 0 : 1];
  });
  // Wheat with a cypress.
  framed(L, 330, 48, 25, 31, C.chair, side, (i, j) => {
    const cyp = Math.abs(i - 17 - Math.sin(j / 3) * 0.7) < 0.6 + (j - 4) * 0.13 && j > 4 && j < 24;
    if (cyp) return C.green[(i + j) % 3 === 0 ? 2 : 1];
    if (j < 14) return hash(Math.floor((i + 3 * Math.sin(j / 2)) / 5), j >> 1, 101) < 0.42 ? C.white[2] : C.blue[3];
    if (j < 17) return C.teal[1];
    return C.petal[2 + Math.floor(hash((i + j) >> 2, j >> 1, 102) * 3)];
  });
  // A self-portrait in the straw hat.
  framed(L, 285, 105, 20, 25, C.wood, side, (i, j) => {
    const dx = i - 10;
    if (j > 3 && j < 8 && Math.abs(dx) < 3 + j * 0.3) return C.straw[j < 6 ? 3 : 2];
    if (j > 7 && j < 10 && Math.abs(dx) < 8) return C.straw[j === 8 ? 4 : 1];
    if (j > 9 && j < 18 && Math.abs(dx) < 4.6 - Math.max(0, j - 14) * 0.6) {
      if (j === 11 && (i === 8 || i === 12)) return C.green[1];
      return j > 13 ? C.red[2] : C.glaze[dx > 1 ? 4 : 3];
    }
    if (j > 17 && Math.abs(dx) < 3 + (j - 17) * 1.6) return C.smock[dx > 2 ? 2 : 1];
    return C.teal[hash(Math.floor((i + j) / 3), j >> 1, 103) < 0.4 ? 2 : 1];
  });
  // Pegs, his hat and the painter's smock.
  for (let x = 318; x <= 365; x++) for (let j = 0; j < 4; j++) L.set(x, 104 + j + Math.round(wob(x, 9, 0.7)), C.wood[j === 0 ? 4 : j === 3 ? 1 : 3]);
  for (const x of [329, 341, 353]) stamp(L, ["45", "34", "12"], x, 106, C.wood);
  for (let i = 0; i < 20; i++) L.set(319 + i + (side > 0 ? 0 : 2), 119 + (i > 4 && i < 16 ? 1 : 0), C.wall[0]);
  stamp(L, [
    ".......233443.......", "......23344443......", ".....1233444443.....", ".....1233444432.....", ".....0bbbbbbbb0.....", "...110bbbbbbcc0221..",
    ".112333300003334442.", "12333444433444444432", "02233334444444333321", "..001122222222110...",
  ], 319, 109, { 0: C.wood[1], 1: C.wood[2], 2: C.straw[0], 3: C.straw[1], 4: C.straw[2], b: C.blue[0], c: C.blue[1] });
}
function paintSmock(L, side) {
  const cloth = (pts, tone) => fill(L, pts, (x, y) => pick(C.smock, clamp(tone + 0.3 * Math.sin(x * 0.95 + y * 0.07) + (x - 353) * 0.018 * side - (y > 147 ? 0.2 : 0), 0, 0.999)));
  cloth([[346, 114], [341, 126], [342, 141], [347, 141], [350, 118]], 0.36);
  cloth([[359, 114], [363, 126], [365, 139], [360, 141], [356, 118]], 0.5);
  cloth([[351, 109], [355, 109], [361, 115], [361, 134], [363, 150], [357, 152], [350, 151], [343, 152], [346, 133], [346, 115]], 0.48);
  for (const [x, y] of [[342, 141], [343, 142], [361, 141], [362, 140]]) L.set(x, y, C.linen[2]);
  for (const y of [119, 126, 133]) L.set(354, y, C.white[1]);
  stamp(L, ["0..0", ".00."], 351, 110, C.smock);
}

// A reed-pen study of the boats at Saintes-Maries, held by one pin.
const SHEET = { x: 151, y: 96, w: 21, h: 26 };
function paintSketch(L, side) {
  const { x, y, w, h } = SHEET;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) L.set(x + i, y + j, C.linen[hash(i >> 2, j >> 1, 145) < 0.25 ? 2 : 3]);
  for (let i = 0; i < w; i++) L.set(x + i - side, y + h, C.wall[0]);
  stamp(L, [
    ".........2...........", "...2.....2....2......", "...21....21...21.....", "...211...2112.211....", "...2111..21112.2111..", "...2..11.2..11.2..1..", "...2.....2.....2.....",
    "..1222222.....1222221", "...11122.12222221111.", "..........1111122....", ".11.11...........11..", "...........11.1......", "..1.11.1.......11.1..", "......1..11..........", ".1.1......1.1...1.1..",
  ], x, y + 6, { 1: C.wood[2], 2: C.wood[0] });
  L.set(x + 10, y + 1, C.red[2]);
  L.set(x + 10, y + 2, C.red[0]);
}
function drawSketch(f, p) {
  // Its free corner lifts with each breath of air.
  const { x, y, w, h } = SHEET;
  const n = Math.round(3.4 + 2.6 * wave(p, 8, 0.3) * gust(p));
  for (let j = 0; j < n; j++) for (let i = 0; i < n - j; i++) {
    put(f, x + w - 1 - i, y + h - 1 - j, i + j === n - 1 ? C.linen[0] : C.wall[1]);
    if (i + j < n - 1) put(f, x + w - n + i, y + h - n + j, C.linen[1]);
  }
}


function paintWindow(L, side) {
  const f = C.frame;
  // Wall thickness around the opening: soffit, right cheek, then the painted frame.
  for (let y = 36; y <= 162; y++) {
    const x0 = Math.round(397 + wob(y, 13, 0.9));
    const x1 = Math.round(486 + wob(y, 12, 0.9));
    for (let x = x0; x <= x1; x++) {
      if (x >= PANE.x0 && x <= PANE.x1 && y >= PANE.y0 && y < PANE.y1) L.m[y * W + x] = 0;
      else if (x > PANE.x1 && x < 483 && y >= PANE.y0) L.set(x, y, C.plaster[x === 480 ? 0 : hash(y >> 2, x, 111) < 0.3 ? 1 : 2]);
      else {
        const v = 0.54 + (x === x0 || x === x1 || y === 36 ? 0.2 : 0) + (x === 401 || x === 483 || y === 40 ? -0.34 : 0) + (x > 440 ? -0.08 : 0.06) + (hash(x >> 3, y >> 3, 112) - 0.5) * 0.12;
        L.set(x, y, pick(f, clamp(v, 0, 0.999)));
      }
    }
  }
  // Fixed light above, with two bars, on a transom that has sagged a little.
  for (let x = PANE.x0; x <= PANE.x1; x++) {
    const y = 57 + Math.round(Math.sin(((x - 402) / 78) * Math.PI) * 0.8);
    L.set(x, y - 1, f[4]);
    L.set(x, y, f[2]);
    L.set(x, y + 1, f[1]);
    L.set(x, y + 2, f[0]);
  }
  for (const x of [427, 453]) for (let y = PANE.y0; y < 57; y++) {
    L.set(x, y, f[1]);
    L.set(x + 1, y, f[3]);
  }
  // Casements folded into the room. The near edge is taller, the panes catch the sky.
  for (const [hinge, dir] of [[396, -1], [487, 1]]) for (let i = 0; i < 11; i++) {
    const x = hinge + dir * i;
    const k = 1 + i * 0.011;
    const y0 = Math.round(EYE + (58 - EYE) * k);
    const y1 = Math.round(EYE + (161 - EYE) * k);
    for (let y = y0; y <= y1; y++) {
      const t = (y - y0) / (y1 - y0);
      const bar = i < 2 || i > 8 || y - y0 < 3 || y1 - y < 4 || Math.abs(t - 0.34) < 0.012 || Math.abs(t - 0.67) < 0.012;
      const shine = (y + i * 3) % 34 < 9;
      L.set(x, y, bar ? f[i > 8 ? 3 : i < 2 ? 1 : 2] : C.sky[shine ? 5 : t < 0.5 ? 4 : 3]);
    }
  }
  // Sill: a worn plank with a dished front edge.
  for (let x = 392; x <= 491; x++) {
    const d = Math.round(wob(x, 14, 0.9));
    for (let y = 158; y <= 167; y++) {
      if (y < 160 && (x < 398 || x > 485)) continue;
      if (y <= 167 + Math.min(0, d)) L.set(x, y, y < 162 ? f[y === 158 ? 3 : 4] : y < 165 + d ? f[hash(x >> 3, y >> 1, 113) < 0.3 ? 2 : 3] : f[1]);
      if (d > 0) L.set(x, 168, f[1]);
    }
    L.set(x - 1, 168 + d, C.wall[0]);
    if (x % 3) L.set(x - 1, 169 + d, C.wall[1]);
  }
  // Iron rod with turned ends.
  for (let x = 371; x <= 511; x++) L.set(x, 30 + (x > 420 && x < 470 ? 1 : 0), C.iron[side > 0 ? 2 : 1]);
  stamp(L, [".3.", "322", "221", ".1."], 368, 29, C.iron);
}

function paintLeaning(L) {
  // Canvases against the wall: one turned away, one orchard still drying, one rolled.
  fill(L, [[299, 159], [336, 157], [340, 219], [300, 221]], (x, y) => {
    const u = (x - 299) / 38;
    const v = (y - 158) / 62;
    const bar = u < 0.13 || u > 0.88 || v < 0.08 || v > 0.92 || Math.abs(v - 0.5) < 0.035;
    if (bar) return C.wood[hash(x >> 2, y >> 3, 121) < 0.4 ? 3 : 4];
    return C.linen[hash(x >> 1, y >> 2, 122) < 0.25 ? 1 : 2];
  });
  fill(L, [[318, 181], [359, 183], [357, 223], [315, 222]], (x, y) => {
    const u = (x - 316) / 42;
    const v = (y - 182) / 40;
    if (u < 0.04 || u > 0.97 || v < 0.04) return C.linen[3];
    if (v > 0.94) return C.linen[0];
    if (v > 0.68) return C.green[2 + Math.floor(hash(x >> 2, y, 123) * 3)];
    const tree = Math.hypot((u - 0.36) * 1.1, v - 0.36) < 0.27 + (noise(x / 3, y / 3, 124) - 0.5) * 0.2 || Math.hypot(u - 0.8, v - 0.42) < 0.17 + (noise(x / 3, y / 3, 125) - 0.5) * 0.2;
    if (tree) return hash(x >> 1, y >> 1, 126) < 0.3 ? C.pink[1] : hash(x >> 1, y >> 1, 127) < 0.5 ? C.pink[2] : C.white[2];
    if (Math.abs(u - 0.36 - (0.68 - v) * 0.1) < 0.03 || Math.abs(u - 0.8) < 0.024) return C.smock[0];
    return C.blue[hash(x >> 2, y >> 1, 128) < 0.3 ? 2 : 3];
  });
}

const SMALL = [ // the study on the easel, in canvas units; the last flag marks heads still only drawn
  [33, 11, 5], [19, 16, 5], [24, 23, 5], [9, 25, 4, 1], [33, 28, 4, 1], [41, 21, 4, 2], [47, 24, 4, 2], [43, 35, 5, 1], [35, 39, 5], [28, 42, 5], [27, 47, 4], [16, 36, 4, 1], [13, 51, 3, 2], [41, 49, 4, 2],
];
function paintEasel(L, side) {
  const w = C.wood;
  stick(L, w, [[221, 90, 2], [224, 160, 3], [226, 236, 3]], 0.3, side); // back leg
  stick(L, w, [[210, 90, 3], [204, 160, 3], [193, 251, 4]], 0.56, side);
  stick(L, w, [[226, 90, 3], [232, 160, 3], [246, 249, 4]], 0.56, side);
  stick(L, w, [[199, 206, 3], [239, 204, 3]], 0.5);
  stick(L, w, [[217, 61, 4], [218, 92, 4]], 0.6, side);
  stick(L, w, [[218, 150, 4], [219, 205, 4]], 0.5, side);
  // Canvas, very slightly turned to the window.
  const x0 = 191;
  const y0 = 84;
  const cw = 54;
  const ch = 69;
  const bend = (i) => Math.round(-1.6 * (i / cw));
  for (let i = -1; i <= cw; i++) for (let j = 0; j < ch; j++) {
    const edge = i < 0 || i >= cw;
    const stroke = hash(Math.floor((i + (j >> 1) * 3) / 5), j >> 1, 131);
    const done = i < 34 + 7 * noise(j / 6, 2, 132) || j > 30;
    let c = j < 54 ? (done ? C.ground[stroke < 0.3 ? 0 : stroke < 0.7 ? 1 : 2] : C.linen[stroke < 0.2 ? 2 : 3]) : C.table[stroke < 0.3 ? 2 : stroke < 0.8 ? 3 : 4];
    if (j === 54 && (i < 19 || i > 38)) c = C.blue[2];
    L.set(x0 + i, y0 + j + bend(i), edge ? C.linen[side > 0 ? 1 : 0] : j === 0 ? C.linen[3] : j === ch - 1 ? C.linen[0] : c);
  }
  const at = (i, j) => [x0 + i, y0 + j + bend(i)];
  for (const [i, j] of [[32, 17], [31, 24], [30, 31], [12, 30], [15, 33], [41, 28], [38, 33], [15, 43], [16, 47]]) stick(L, C.green, [[...at(i, j), 1], [...at(i - 1, j + 5), 1]], 0.55);
  // Vase, still flat color on its left half.
  for (let j = 46; j < 65; j++) {
    const half = line([[46, 7], [50, 9.5], [54, 9.5], [59, 7.5], [64, 5]])(j);
    for (let i = Math.round(28 - half); i <= 28 + half; i++) L.set(...at(i, j), j < 55 ? C.glaze[i > 32 ? 3 : 2] : j === 55 ? C.blue[1] : C.cream[i > 31 ? 4 : 3]);
  }
  for (const [i, j, r, state] of SMALL) {
    const [x, y] = at(i, j);
    if (state === 2) {
      // Blue drawing, not painted yet.
      for (let a = 0; a < 14; a++) if (a % 5 !== 2) L.set(Math.round(x + Math.cos((a / 14) * TAU) * r), Math.round(y + Math.sin((a / 14) * TAU) * r * 0.9), C.blue[2]);
      continue;
    }
    for (let a = 0; a < 13; a++) {
      const th = (a / 13) * TAU + r;
      const len = r + (state === 1 ? 2.4 : 0.8) * (0.6 + hash(a, i, 133) * 0.6);
      for (let s = r * 0.5; s <= len; s += 0.5) L.set(Math.round(x + Math.cos(th) * s), Math.round(y + Math.sin(th) * s), state === 1 ? C.petal[a % 3 ? 4 : 3] : C.pom[a % 2 ? 4 : 3]);
    }
    for (let v = -r; v <= r; v++) for (let u = -r; u <= r; u++) {
      const d = Math.hypot(u, v);
      const inner = state === 1 ? r * 0.55 : r * 0.95;
      if (d <= inner) L.set(x + u, y + v, d < 1.3 ? (state === 1 ? C.seed[1] : C.green[3]) : state === 1 ? C.disk[2] : C.pom[2 + Math.floor(hash(u, v, i) * 3)]);
    }
  }
  // Ledge with a brush left on it, and the clamp on top.
  stick(L, w, [[187, 155, 4], [217, 154, 4], [248, 153, 4]], 0.66);
  stick(L, w, [[190, 158, 1], [246, 156, 1]], 0.1);
  stamp(L, [".34444443.", "2333333332", "2222222221", ".11....11."], 213, 80, w);
  stick(L, C.straw, [[196, 152, 1], [209, 151, 1]], 0.7);
  L.set(210, 151, C.iron[3]);
  L.set(211, 151, C.blue[1]);
  L.set(212, 151, C.blue[2]);
  stamp(L, ["3.", "21", "1."], 220, 75, C.iron);
}

function paintStool(L, side) {
  const w = C.wood;
  stick(L, w, [[263, 208, 3], [260, 243, 3]], 0.34, side);
  stick(L, w, [[285, 208, 3], [289, 242, 3]], 0.34, side);
  stick(L, w, [[260, 212, 3], [255, 252, 3]], 0.56, side);
  stick(L, w, [[289, 212, 3], [294, 250, 3]], 0.56, side);
  stick(L, w, [[258, 234, 2], [292, 233, 2]], 0.5);
  fill(L, [[260, 201], [288, 200], [294, 209], [255, 210]], (x, y) => C.wood[y < 203 ? 4 : hash(x >> 3, y, 141) < 0.3 ? 3 : 4]);
  for (let x = 255; x <= 294; x++) for (let j = 0; j < 4; j++) L.set(x, 210 + j + Math.round(wob(x, 21, 0.6)), w[j === 0 ? 3 : j === 3 ? 0 : 2]);
  // Brushes fan out of a glazed jar.
  const brush = [[270, 190, 262, 171, "blue"], [271, 190, 267, 166, "red"], [273, 190, 272, 169, "petal"], [274, 190, 277, 164, "green"], [275, 190, 283, 172, "white"], [272, 190, 258, 178, "disk"]];
  for (const [ax, ay, bx, by, paint] of brush) {
    stick(L, C.straw, [[ax, ay, 1], [lerp(ax, bx, 0.72), lerp(ay, by, 0.72), 1]], 0.66);
    stick(L, C.iron, [[lerp(ax, bx, 0.76), lerp(ay, by, 0.76), 1], [lerp(ax, bx, 0.82), lerp(ay, by, 0.82), 1]], 0.9);
    stick(L, C[paint], [[lerp(ax, bx, 0.86), lerp(ay, by, 0.86), 2], [bx, by, 1]], 0.5);
  }
  stamp(L, [".233344.", "12233344", "11223344", "11122334", "11122334", "11122333", "01122333", "01112233", "01112233", "10111222", "00111122", "00011111", ".000011."], 268, 191,
    side > 0 ? C.teal.concat(C.frame[3], C.frame[4]) : [C.frame[4], C.frame[3], C.teal[2], C.teal[1], C.teal[0]]);
  // Tubes squeezed from the middle, never from the end.
  stamp(L, [".3333.", "332211b", ".2211."], 279, 203, { ...C.iron, 1: C.iron[2], 2: C.iron[3], 3: C.white[2], b: C.blue[1] });
  stamp(L, ["r.333.", "r13222", "..211."], 258, 205, { 1: C.iron[2], 2: C.iron[3], 3: C.white[2], r: C.red[2] });
}

function paintTable(L, side) {
  const back = (x) => 187 + wob(x, 31, 0.7);
  const front = (x) => 216 + wob(x, 32, 0.9);
  const w = C.table;
  stick(L, w, [[23, 214, 4], [24, 244, 3]], 0.16, side);
  stick(L, w, [[133, 214, 4], [131, 243, 3]], 0.16, side);
  for (let y = 185; y < 219; y++) for (let x = 0; x < 160; x++) {
    const t = (y - 187) / 29;
    if (y < back(x) || y >= front(x) || x < 15 - t * 11 + wob(y, 33, 0.6) || x > 143 + t * 11 + wob(y, 34, 0.6)) continue;
    // Long loaded strokes, as on the canvas.
    const s = noise(x / 17, y / 1.7, 35) * 0.62 + noise(x / 5, y / 1.3, 36) * 0.2;
    L.set(x, y, pick(w, clamp(0.26 + s - (y > front(x) - 2 ? -0.2 : 0), 0.18, 0.999)));
  }
  // The blue line. Broken, and never the same weight for long.
  for (let x = 15; x <= 143; x++) {
    const y = Math.floor(back(x));
    if (noise(x / 7, 4, 37) < 0.2) continue;
    L.set(x, y, C.blue[noise(x / 9, 5, 37) < 0.4 ? 2 : 1]);
    if (noise(x / 13, 6, 37) > 0.55) L.set(x, y + 1, C.blue[2]);
  }
  for (let x = 6; x <= 153; x++) for (let y = Math.ceil(front(x)); y < 226 + wob(x, 38, 0.8); y++) {
    const drawer = x > 58 && x < 101 && y > 217;
    let v = 0.36 + (hash(x >> 3, y >> 1, 39) - 0.5) * 0.16 + (y > 223 ? -0.18 : 0);
    if (drawer) v += 0.13;
    if ((x === 58 || x === 101) && y > 217) v = 0.05;
    L.set(x, y, pick(w, clamp(v, 0, 0.999)));
  }
  stamp(L, [".4.", "432", ".1."], 78, 220, C.brass);
  // Turned legs, each worn in its own place.
  stick(L, w, [[11, 225, 6], [11, 232, 7], [12, 240, 4], [11, 252, 5], [12, 266, 3], [11, 275, 4]], 0.46, side);
  stick(L, w, [[148, 225, 7], [148, 233, 6], [147, 241, 4], [148, 254, 5], [147, 268, 3], [148, 274, 4]], 0.46, side);
}

function paintThings(L, side) {
  // Three French novels, the top one left open on its face.
  stamp(L, [
    "....yYYYYYYYYYo...", "..yYYYYYYYYYYYYo..", ".ooooooooooooooooo", ".pPPPPPPPPPPPPPPq.", ".wwwwwwwwwwwwwwwq.", ".qpppppppppppppq..",
    "gGGGGGGGGGGGGGGGGt", "wwwwwwwwwwwwwwwwwt", "tggggggggggggggggt",
  ], 13, 194, {
    y: C.petal[4], Y: C.petal[5], o: C.petal[2], p: C.pink[0], P: C.pink[1], q: C.red[0], w: C.linen[3], g: C.teal[1], G: C.teal[2], t: C.teal[0],
  });
  // Petals that came down before today.
  stamp(L, ["45.", ".34"], 104, 210, C.petal);
  stamp(L, [".55", "44."], 47, 209, C.petal);
  stamp(L, ["34"], 121, 204, C.petal);
  // Oil lamp: brass foot, green glass font, burner. The chimney is drawn with the flame.
  stamp(L, [
    "...23333442....", "....1223331....", "..1122233344...", "..ggGGGGGHhg...", ".ggGGGGGHHHhg..", "ggGGGGGGHHHhgg.", "ggGGGGGGGHHhgg.", ".gggGGGGGGhgg..", "...ggggGggg....",
    ".....1233......", "......23.......", "......23.......", ".....1233......", "....112334.....", "..1122233344...", ".112222333444..", ".111111122222..",
  ], 131, 188, { ...C.brass, g: C.green[1], G: C.green[2], h: C.green[3], H: C.green[4] });
  // The boots, under the table where he kicks them off.
  stamp(L, [
    ".....................kkkk..", "....kkkk............kdeek..", "...kdeelk...........kdddlk.", "...kdkkek............kdeelk", "...kddeelk...........kddklk", "....kddkek...........kdeeek", "....kdeeek..........kddkelk",
    "...kddkeelk.......kkddeeek.", "..kkdddeelkkk..kkkkddeeeek.", ".kdddddeeeeelkkdddddeeeek..", ".kdddddddeeeekkdddddddeek..", ".kkkkkkkkkkkkkkkkkkkkkkkk..", "..kkk..kkkkkk.kkkkkk.kkkk..",
  ], 38, 251, { k: C.iron[0], d: C.wood[1], e: C.wood[2], l: C.wood[4] });
  // Half-glazed Provençal jug for the vase water.
  for (let j = 0; j < 31; j++) {
    const half = line([[0, 5], [3, 4.2], [7, 3.6], [10, 6], [16, 9.4], [21, 9.4], [27, 6.6], [31, 6]])(j);
    for (let i = Math.round(-half); i <= half; i++) {
      const u = i / half;
      const v = 0.6 + u * 0.3 * side - (Math.abs(u) > 0.82 ? 0.2 : 0) + (hash(i >> 1, j >> 1, 151) - 0.5) * 0.12;
      const drip = 17 + Math.round(5 * noise(i / 2.2, 1, 152));
      L.set(110 + i, 238 + j, pick(j < drip ? C.green : C.cream, clamp(j < 2 ? 0.86 : v, 0, 0.999)));
    }
  }
  stick(L, C.green, [[105, 241, 2], [99, 244, 2], [98, 251, 2], [102, 256, 2]], 0.6, side);
}

// The straw-seated chair, with his pipe and tobacco.
function paintChair(L, side) {
  const w = C.chair;
  const line2 = (a, b) => stick(L, C.teal, [[...a, 1], [...b, 1]], 0.4);
  stick(L, w, [[432, 238, 3], [431, 204, 3]], 0.34, side);
  stick(L, w, [[461, 236, 3], [462, 204, 3]], 0.34, side);
  stick(L, w, [[425, 225, 2], [432, 220, 2]], 0.4);
  stick(L, w, [[466, 224, 2], [461, 219, 2]], 0.4);
  stick(L, w, [[432, 226, 2], [461, 225, 2]], 0.4);
  // Back posts lean, slats bow.
  stick(L, w, [[429, 160, 3], [430, 182, 4], [432, 206, 4]], 0.62, side);
  stick(L, w, [[465, 158, 3], [463, 182, 4], [462, 206, 4]], 0.62, side);
  for (const [y, bow, h] of [[166, 2, 5], [178, 2, 4], [190, 1, 4]]) for (let x = 432; x <= 462; x++) {
    const dy = Math.round(Math.sin(((x - 432) / 30) * Math.PI) * bow - (x - 432) / 24);
    for (let j = 0; j < h; j++) L.set(x, y + dy + j, j === h - 1 ? w[1] : j === 0 ? w[5] : w[hash(x >> 2, y, 161) < 0.3 ? 3 : 4]);
    L.set(x, y + dy + h, C.teal[0]);
  }
  // Rush seat: four fields of straw that meet on the diagonals.
  fill(L, [[430, 203], [464, 202], [471, 216], [422, 218]], (x, y) => {
    const v = (y - 202.5) / 14;
    const u = (x - (430 - v * 8)) / (34 + v * 15);
    const field = Math.min(u, 1 - u, v * 0.8, (1 - v) * 0.8);
    const flat = field === v * 0.8 || field === (1 - v) * 0.8;
    const ring = Math.floor(field * 26);
    return C.straw[ring % 2 ? 2 : flat ? 4 : 3];
  });
  for (let x = 421; x <= 471; x++) {
    const y = Math.round(217 - (x - 421) / 28);
    for (let j = 0; j < 3; j++) L.set(x, y + j, w[j === 0 ? 4 : j === 1 ? 3 : 1]);
  }
  stick(L, w, [[424, 214, 4], [423, 238, 4], [422, 263, 3]], 0.62, side);
  stick(L, w, [[469, 212, 4], [470, 238, 4], [471, 260, 3]], 0.62, side);
  stick(L, w, [[424, 233, 2], [469, 231, 2]], 0.6);
  stick(L, w, [[424, 245, 3], [469, 243, 3]], 0.56);
  line2([426, 219], [425, 262]);
  line2([467, 218], [468, 259]);
  line2([426, 247], [467, 245]);
  // Tobacco in its paper, and the pipe, cold.
  stamp(L, ["...2211...", ".22w22221.", "2wbbbw2221", "1wwbbw2211", ".111111111"], 449, 205, { 1: C.white[0], 2: C.white[1], w: C.white[2], b: C.wood[1] });
  stamp(L, ["........kk", "......kww.", "kk..kkw...", "kdkkw.....", "kddk......", ".kk......."], 435, 206, { k: C.wood[0], d: C.wood[1], w: C.wood[2] });
}

// A pot of geranium at the sunny end of the sill.
function paintPot(L) {
  stamp(L, [
    "......qr..........", ".....qrRr....qr...", "..g...Rr....rrR...", ".gGG..gg.qr..Rg...", "gGHGg.g.rRrR.g.gg.", ".gGgkgGGgRr.gkgGHg", "..gkgGHHGggkgGgGg.", "...kgGHGgkgGHHGg..", "..gGgGggkkgGHGg...", ".gGHGgkgGgkgggk...", "..gGgkgGHGgkgk....",
    "...55555555554....", "...45555554443....", "....444444433.....", "....344444332.....", "....344444332.....", ".....3444332......", ".....3333322......", "......222222......",
  ], 455, 142, { 2: C.floor[0], 3: C.floor[1], 4: C.floor[2], 5: C.floor[4], k: C.green[0], g: C.green[1], G: C.green[3], H: C.green[4], q: C.pink[1], r: C.red[2], R: C.red[1] });
}

// ---------------------------------------------------------------- the bouquet

// Positions follow the canvas, measured by eye on its 1280-pixel reproduction.
const X = (v) => 21.2 + v * 0.084;
const Y = (v) => 75.5 + v * 0.084;

// The dark gap a head leaves on the one behind it.
function nest(L, cx, cy, rx, ry) {
  for (let v = -ry - 3; v <= ry + 3; v++) for (let u = -rx - 3; u <= rx + 3; u++) {
    const i = Math.round(cy + v) * W + Math.round(cx + u);
    if (L.m[i] && Math.hypot(u / (rx + 2.4), v / (ry + 2.4)) < 1) L.c[i] = C.pom.includes(L.c[i]) ? Math.max(C.pom[0], L.c[i] - 2) : C.pom[0];
  }
}
function pom(L, cx, cy, rx, ry, eye, seed, tone = 0.5) {
  // A full double head: rows of florets laid from the rim inward around an eye that looks away.
  const [ex, ey, er] = eye;
  const n = Math.round((rx + ry) * 1.55);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + (hash(i, 1, seed) - 0.5) * 0.12;
    const len = 2.6 + hash(i, 2, seed) * 2.4;
    const face = Math.cos(a) * 0.55 - Math.sin(a) * 0.6;
    petal(L, C.pom, cx + Math.cos(a) * (rx - 1.8), cy + Math.sin(a) * (ry - 1.8), a + (hash(i, 3, seed) - 0.5) * 0.5, len, 1.7, 0, clamp(tone + 0.12 + face * 0.3, 0.12, 0.99));
  }
  for (let v = -ry; v <= ry; v++) for (let u = -rx; u <= rx; u++) if ((u / rx) ** 2 + (v / ry) ** 2 < 0.92) L.set(Math.round(cx + u), Math.round(cy + v), C.pom[1]);
  for (let k = 1; k > er / rx; k -= 2.1 / rx) {
    const ox = lerp(ex, cx, k);
    const oy = lerp(ey, cy, k);
    const count = Math.max(6, Math.round(TAU * k * ((rx + ry) / 2) / 2.3));
    for (let i = 0; i < count; i++) {
      const a = ((i + (Math.round(k * 9) % 2) * 0.5) / count) * TAU + (hash(i, Math.round(k * 40), seed) - 0.5) * 0.2;
      const face = Math.cos(a) * 0.55 - Math.sin(a) * 0.6;
      const v = tone + face * 0.34 * k + (hash(i, Math.round(k * 50), seed + 1) - 0.5) * 0.42;
      for (let s = 0; s < 2.6; s += 0.5) {
        const q = k - (2.4 - s) / rx;
        L.set(Math.round(ox + Math.cos(a) * rx * q), Math.round(oy + Math.sin(a) * ry * q), pick(C.pom, clamp(v + (s > 1.6 ? 0.14 : s < 0.6 ? -0.2 : 0), 0, 0.999)));
      }
    }
  }
  const flat = eye[3] ?? 0.8;
  for (let v = -er; v <= er; v++) for (let u = -er * 1.1; u <= er * 1.1; u++) {
    const d = Math.hypot(u / 1.1, v / flat) / er;
    if (d <= 1) L.set(Math.round(ex + u), Math.round(ey + v), C.olive[d > 0.7 ? 1 : hash(Math.round(u), Math.round(v), seed) < 0.4 ? 3 : 2]);
  }
}
const spray = (L, r, cx, cy, list) => list.forEach(([deg, from, len, w = 3, bend = 0, tone = 0.7]) => {
  const a = (deg * Math.PI) / 180; // 0 is right, 90 is down
  petal(L, r, cx + Math.cos(a) * from, cy + Math.sin(a) * from, a, len, w, bend, tone);
});
function disk(L, cx, cy, rx, ry, r, core) {
  for (let v = -ry; v <= ry; v++) for (let u = -rx; u <= rx; u++) {
    const d = Math.hypot(u / rx, v / ry);
    if (d > 1.04) continue;
    const face = (u / rx) * 0.24 - (v / ry) * 0.24;
    L.set(Math.round(cx + u), Math.round(cy + v), core(d, u, v) ?? pick(r, clamp(0.56 + face - (d > 0.85 ? 0.16 : 0), 0, 0.999)));
  }
}
const stem = (L, knots, r = C.green, tone = 0.56) => stick(L, r, knots.map(([x, y, w = 2]) => [X(x), Y(y), w]), tone);

// Back to front: [draw, sway in pixels, phase, cycles, hangs from this y or stands in the vase].
const HEADS = [
  [(L) => {
    for (const s of [[[742, 330], [762, 440], [700, 640], [630, 1050]], [[448, 430], [585, 600], [592, 780], [625, 1050]], [[548, 580], [622, 640], [628, 800], [632, 1060]], [[940, 560], [880, 700], [700, 1040]], [[1040, 830], [860, 980], [690, 1070]]]) stem(L, s);
    stem(L, [[265, 535, 2], [330, 610, 3], [470, 740, 2], [600, 1040, 2]], C.green, 0.6);
    stem(L, [[1090, 575, 3], [970, 650, 3], [800, 860, 2], [660, 1070, 2]], C.teal, 0.6);
  }, 0.7, 0, 8],
  [(L) => { // seen from behind, its petals hang like a skirt
    const [x, y] = [X(925), Y(300)];
    spray(L, C.petal, x, y, [[25, 1, 13, 4, 0.9, 0.34], [40, 2, 22, 4, 0.5, 0.42], [58, 2, 25, 4, 0.3, 0.52], [74, 2, 27, 4, 0.15, 0.4], [150, 0, 9, 3, -0.9, 0.5], [165, 1, 11, 3, -0.7, 0.62]]);
    spray(L, C.pom, x + 6, y + 6, [[48, 0, 17, 5, 0.5, 0.62], [60, 2, 20, 4, 0.2, 0.5]]);
    spray(L, C.petal, x, y, [[80, 1, 28, 3.4, 0.1, 0.4], [104, 1, 17, 4, -0.1, 0.5], [122, 1, 13, 3, -0.4, 0.7], [62, 2, 27, 3.4, 0.36, 0.72], [92, 6, 21, 3, -0.05, 0.68], [50, 3, 22, 3, 0.55, 0.5]]);
    spray(L, C.green, x - 5, y + 8, [[60, 0, 9, 2.4, 0.5, 0.2], [100, 0, 9, 2.4, -0.5, 0.35], [25, 1, 8, 2.2, 0.6, 0.3], [80, 4, 11, 2.4, 0.2, 0.12], [140, 1, 6, 2, -0.5, 0.45]]);
  }, 0.9, 0.55, 8],
  [(L) => {
    spray(L, C.green, X(745), Y(170), [[188, 9, 5, 2, 0.4, 0.4], [204, 10, 5, 2, 0.4, 0.55], [172, 10, 4, 2, 0, 0.35], [222, 10, 5, 2, 0.4, 0.5], [252, 10, 4, 2, 0.3, 0.6]]);
    pom(L, X(745), Y(172), 11.6, 13, [X(796), Y(206), 3, 0.7], 201, 0.5);
  }, 1.3, 0.1, 7],
  [(L) => {
    spray(L, C.green, X(448), Y(290), [[278, 11, 5, 2, 0.3, 0.6], [296, 11, 6, 2, 0.3, 0.7], [318, 11, 5, 2, 0.2, 0.55], [262, 11, 5, 2, -0.2, 0.5]]);
    pom(L, X(446), Y(298), 12, 12.2, [X(438), Y(300), 3.1], 211, 0.46);
    nest(L, X(548), Y(462), 11, 11.2);
    pom(L, X(548), Y(462), 11, 11.2, [X(545), Y(460), 3.3], 221, 0.54);
  }, 1, 0.42, 7],
  [(L) => {
    spray(L, C.green, X(1140), Y(480), [[222, 7, 6, 2, 0.4, 0.6], [240, 7, 6, 2, 0.4, 0.45], [205, 8, 5, 2, 0.3, 0.35], [128, 6, 6, 2, -0.3, 0.5]]);
    pom(L, X(1160), Y(490), 9.2, 8.8, [X(1185), Y(522), 3.2, 0.5], 231, 0.6);
    spray(L, C.green, X(1175), Y(612), [[70, 0, 6, 3, 0.4, 0.74], [110, 1, 5, 2, -0.4, 0.6]]);
  }, 1.4, 0.7, 7],
  [(L) => { // the shaggy one on the left, with a dark face
    const [x, y] = [X(188), Y(472)];
    spray(L, C.green, x + 2, y, [[-62, 4, 11, 2.2, 0.5, 0.5], [-45, 5, 11, 2.4, 0.5, 0.36], [-28, 5, 10, 2.4, 0.5, 0.55], [-8, 6, 7, 2.2, 0.4, 0.4], [28, 5, 9, 2.2, 0.4, 0.55], [95, 5, 7, 2, 0, 0.6], [120, 5, 7, 2, -0.2, 0.5], [-118, 7, 9, 2, 0.6, 0.6], [-140, 9, 8, 2, 0.6, 0.6], [70, 5, 8, 2, 0.2, 0.66]]);
    spray(L, C.petal, x, y, [[-150, 4, 13, 5, 0.3, 0.7], [-172, 4, 12, 4.4, -0.3, 0.6], [160, 4, 11, 4, -0.5, 0.74], [128, 5, 10, 4, -0.2, 0.62], [104, 5, 9, 4, 0, 0.72], [78, 5, 9, 4, -0.1, 0.64], [22, 5, 12, 4, 0.2, 0.72], [-125, 5, 10, 4, 0.3, 0.64], [-88, 4, 12, 4, 0.1, 0.78], [-70, 5, 8, 3, 0.1, 0.58]]);
    disk(L, x, y, 6.4, 6.2, C.disk, (d, u, v) => (d < 0.58 ? C.seed[hash(u, v, 241) < 0.4 ? 2 : hash(u, v, 242) < 0.5 ? 0 : 1] : undefined));
    spray(L, C.petal, x - 1, y - 6, [[60, 0, 6, 3, 0.4, 0.82], [120, 1, 5, 3, -0.3, 0.72]]);
  }, 1.2, 0.3, 9],
  [(L) => { // two that lean on each other: a seeded profile and a bowed head
    const [x, y] = [X(500), Y(725)];
    spray(L, C.teal, x - 8, y - 8, [[-100, 1, 8, 2, 0.2, 0.7], [-80, 2, 7, 2, 0.2, 0.5], [-62, 2, 6, 2, 0.2, 0.7]]);
    spray(L, C.petal, x, y, [[-150, 4, 13, 4, -0.2, 0.6], [-128, 4, 13, 4, 0.2, 0.74], [-105, 4, 10, 4, 0.1, 0.64], [-75, 4, 9, 4, 0.2, 0.76], [-50, 4, 9, 3.6, 0.3, 0.62], [-20, 4, 6, 3, 0.3, 0.7], [20, 4, 5, 3, 0, 0.6]]);
    disk(L, x + 0.5, y + 1, 5, 5.8, C.pom, (d, u, v) => (d < 0.78 && (Math.round(u) + Math.round(v) * 2) % 3 !== 0 ? C.seed[hash(u, v, 251) < 0.5 ? 0 : 1] : undefined));
    const [a, b] = [X(338), Y(770)];
    spray(L, C.petal, a, b - 3, [[-168, 2, 16, 4, 0.5, 0.74], [178, 2, 13, 4, -0.6, 0.6], [-150, 1, 15, 4, 0.3, 0.8], [52, 4, 17, 4.4, 0.5, 0.62], [66, 4, 18, 4.4, 0.3, 0.78], [36, 4, 13, 4, 0.5, 0.7], [-30, 0, 12, 4, 0.4, 0.84], [80, 5, 14, 3.4, 0, 0.56]]);
    disk(L, a - 0.5, b + 1.5, 5.4, 5.4, C.pom, (d, u, v) => (v > 1.6 && d < 0.86 && Math.round(u) % 2 === 0 && Math.round(v) % 2 === 0 ? C.seed[0] : undefined));
    spray(L, C.petal, a, b - 4, [[-160, 0, 9, 4, 0.8, 0.84], [-20, 0, 11, 4, 0.8, 0.76], [20, 2, 8, 3, 0.7, 0.66]]);
    stick(L, C.green, [[X(415), Y(715), 2], [X(480), Y(735), 2], [X(512), Y(800), 2]], 0.7);
  }, 0.8, 0.62, 9],
  [(L) => { // the open one in the middle, orange disk with a ringed eye
    const [x, y] = [X(738), Y(576)];
    spray(L, C.green, x, y + 1, [[12, 5, 11, 3, 0.4, 0.3], [30, 5, 11, 3, 0.3, 0.55], [52, 5, 10, 3, 0.2, 0.4], [75, 5, 10, 3, 0, 0.6], [98, 5, 9, 3, 0, 0.36], [118, 5, 10, 3, 0, 0.55], [140, 5, 10, 3, -0.2, 0.35], [-8, 6, 12, 3, 0.2, 0.18], [-28, 7, 11, 3, 0.2, 0.26]]);
    spray(L, C.petal, x, y, [[-172, 4, 12, 4, 0.4, 0.62], [-150, 4, 11, 4, 0.2, 0.76], [-128, 4, 12, 4, 0.1, 0.66], [-108, 4, 15, 4.6, 0.1, 0.8], [-86, 4, 13, 4.4, 0, 0.66], [-64, 4, 15, 4.4, 0, 0.8], [-44, 4, 12, 4, 0.1, 0.68], [-20, 5, 11, 4, 0.3, 0.8], [2, 5, 13, 4, 0.2, 0.7], [168, 5, 9, 3.6, -0.2, 0.7]]);
    disk(L, x, y, 6.6, 6.6, C.disk, (d) => (d < 0.2 ? C.disk[3] : d < 0.44 ? C.seed[1] : d < 0.56 ? C.pom[4] : undefined));
  }, 0.8, 0.2, 8],
  [(L) => { // bright, loose petals around a small black eye
    const [x, y] = [X(1030), Y(765)];
    spray(L, C.green, x, y, [[-160, 8, 6, 2, 0.4, 0.6], [150, 8, 6, 2, 0, 0.7], [112, 9, 7, 2, 0, 0.6]]);
    spray(L, C.petal, x, y, Array.from({ length: 17 }, (_, i) => [i * 21.2 + hash(i, 1, 261) * 9, 2.6, 7.6 + hash(i, 2, 261) * 4.2, 3.6, (hash(i, 3, 261) - 0.4) * 0.8, [0.72, 0.86, 0.62][i % 3]]));
    spray(L, C.petal, x - 2, y, Array.from({ length: 9 }, (_, i) => [i * 40 + 12, 1.6, 5 + hash(i, 4, 261) * 2, 3, 0.3, i % 2 ? 0.92 : 0.76]));
    disk(L, x + 1, y, 2.6, 3.8, C.linen, (d, u) => (d < 0.62 ? (u > 0.6 ? C.blue[0] : C.seed[0]) : undefined));
  }, 1.2, 0.8, 9],
  [(L) => {
    pom(L, X(806), Y(862), 12, 12.4, [X(806), Y(868), 3.3], 271, 0.48);
    nest(L, X(632), Y(932), 12.6, 12);
  }, 0, 0, 1],
  [paintVase, 0, 0, 1],
  [(L) => { // one leaf over the left shoulder of the vase
    petal(L, C.green, X(480), Y(1045), 2.2, 11, 6, -0.25, 0.62);
    stick(L, C.green, [[X(465), Y(1060), 1], [X(420), Y(1120), 1]], 0.3);
    spray(L, C.petal, X(440), Y(1010), [[200, 0, 5, 3, 0.4, 0.7], [20, 0, 4, 3, 0, 0.6]]);
  }, 0, 0, 1],
  [(L) => {
    // Petals show under the lowest head, over the vase.
    spray(L, C.petal, X(605), Y(1075), [[152, 8, 6, 4, -0.3, 0.72], [130, 7, 6, 4, -0.2, 0.84], [109, 6, 6, 4, 0, 0.7], [88, 6, 7, 4, 0, 0.82], [66, 6, 6, 4, 0.1, 0.68], [46, 7, 7, 4, 0.2, 0.8], [28, 8, 7, 4, 0.3, 0.7]]);
    pom(L, X(605), Y(1072), 11.6, 9.6, [X(618), Y(1108), 3.4, 0.5], 281, 0.46);
    nest(L, X(632), Y(932), 12.6, 11.4);
    pom(L, X(632), Y(926), 12.6, 11.6, [X(630), Y(944), 4.4, 0.78], 291, 0.52);
  }, 0, 0, 1],
  [(L) => { // green seed head on a swan neck, with its one big leaf
    stem(L, [[352, 975, 2], [330, 1030, 2], [336, 1090, 2], [318, 1140, 2], [282, 1158, 2]], C.green, 0.7);
    petal(L, C.green, X(408), Y(985), 3.5, 9, 7, 0.1, 0.72);
    petal(L, C.green, X(330), Y(950), 3.4, 4, 2, 0.3, 0.6);
    const [x, y] = [X(258), Y(1168)];
    spray(L, C.green, x, y, [[-130, 2, 9, 2.2, 0.3, 0.8], [-110, 2, 9, 2.2, 0.2, 0.55], [-88, 2, 9, 2.2, 0.1, 0.8], [-64, 2, 8, 2.2, 0.2, 0.62], [-40, 2, 7, 2, 0.4, 0.82], [150, 2, 6, 2.2, -0.4, 0.5], [128, 2, 8, 2.4, -0.2, 0.76]]);
    spray(L, C.pom, x - 1, y, [[120, 0, 6, 3, 0, 0.5], [160, 1, 5, 2, 0, 0.6]]);
    spray(L, C.green, x + 3, y + 3, [[95, 0, 9, 3, 0, 0.62], [70, 0, 10, 3, 0, 0.86], [48, 0, 10, 2.6, 0.3, 0.6], [28, 0, 8, 2.4, 0.6, 0.84], [5, 0, 6, 2.2, 0.6, 0.62]]);
  }, 1, 0.5, 10, Y(980)],
  [(L) => { // the one that nods over the right shoulder
    stem(L, [[745, 1020, 2], [820, 1024, 2], [880, 1040, 2], [925, 1105, 3]], C.green, 0.7);
    const [x, y] = [X(950), Y(1150)];
    spray(L, C.petal, x + 2, y, [[-70, 3, 12, 2.6, 0.4, 0.7], [-52, 3, 13, 2.6, 0.4, 0.84], [-34, 3, 13, 2.6, 0.4, 0.62], [-14, 4, 12, 3, 0.3, 0.76], [6, 4, 11, 3, 0.3, 0.6], [28, 4, 9, 3, 0.2, 0.74]]);
    spray(L, C.pom, x - 2, y + 2, [[165, 6, 13, 3.4, -0.3, 0.6], [150, 5, 14, 3.4, -0.2, 0.76], [134, 4, 12, 3.4, -0.1, 0.56], [110, 3, 9, 3.4, 0, 0.7], [85, 3, 8, 3.4, 0, 0.58], [58, 3, 9, 3.4, 0.1, 0.72], [36, 4, 9, 3.4, 0.1, 0.6]]);
    spray(L, C.green, x - 2, y - 2, [[-150, 1, 11, 2.6, -0.5, 0.3], [-168, 1, 13, 2.6, -0.6, 0.14], [175, 1, 13, 2.6, -0.5, 0.42], [-125, 1, 8, 2.6, -0.3, 0.56], [-95, 1, 6, 2.6, 0, 0.7], [160, 0, 9, 2.6, 0, 0.6], [-60, 1, 6, 2.6, 0.4, 0.5]]);
  }, 1.1, 0.15, 8, Y(1030)],
];

function paintVase(L) {
  const half = line([[1090, 170], [1130, 195], [1190, 216], [1250, 222], [1310, 217], [1380, 194], [1460, 156], [1530, 120], [1562, 108]]);
  const cx = X(660);
  const seam = (u) => Y(1300 + 66 * Math.sqrt(1 - Math.min(1, u * u)));
  for (let y = Math.round(Y(1090)); y <= Y(1563); y++) {
    const h = half((y - 75.5) / 0.084) * 0.084;
    for (let x = Math.round(cx - h); x <= cx + h; x++) {
      const u = (x - cx) / h;
      const top = y < seam(u);
      let v = 0.56 + u * 0.24 - (u < -0.78 ? 0.16 : 0) - (u > 0.9 ? 0.1 : 0) + (noise(x / 2.5, y / 5, 301) - 0.5) * 0.22;
      if (y > Y(1535)) v -= 0.14;
      L.set(x, y, pick(top ? C.glaze : C.cream, clamp(v, 0, 0.999)));
    }
    L.set(Math.round(cx - h), y, y > Y(1390) && y < Y(1500) ? C.blue[1] : C.glaze[0]);
  }
  for (let u = -0.96; u < 0.98; u += 0.02) if (noise(u * 7, 3, 302) > 0.24) L.set(Math.round(cx + u * 222 * 0.084 * 0.98), Math.round(seam(u)), C.blue[1]);
  for (let x = Math.round(X(560)); x < X(735); x++) L.set(x, Math.round(Y(1564)), C.blue[0]);
  // "Vincent", as far as twelve pixels can spell it.
  stamp(L, ["1.1.........", "1.1.1.......", ".1..1111..1.", "......1.1111", ".........1.1"], Math.round(X(456)), Math.round(Y(1258)), { 1: C.blue[0] });
  // Window light on the glaze.
  stamp(L, [".44", "444", "44.", "...", "44."], Math.round(X(672)), Math.round(Y(1262)), { 4: C.cream[4] });
}

// A layer with the span of each of its rows, so it can lean row by row.
function cutout(draw) {
  const L = new Layer();
  draw(L);
  const rows = [];
  for (let y = 0; y < H; y++) {
    const x = L.m.subarray(y * W, y * W + W);
    if (x.includes(1)) rows.push([y, x.indexOf(1), x.lastIndexOf(1)]);
  }
  return { L, rows };
}
function lean(f, { L, rows }, shift) {
  for (const [y, a, b] of rows) {
    const dx = Math.round(shift(y));
    for (let x = a; x <= b; x++) if (L.m[y * W + x]) put(f, x - dx, y, L.c[y * W + x]);
  }
}
function drawBouquet(f, heads, p) {
  for (const h of heads) {
    const s = 1.35 * h.amp * (0.62 * wave(p, h.cycles, h.phase) + 0.38 * wave(p, 3, h.phase * 0.6 + 0.2)) + 0.3 * h.amp * gust(p);
    lean(f, h, (y) => s * (h.hang ? clamp((y - h.hang) / 18) : clamp((168 - y) / 74)));
  }
}
// Air from the open window. Everything that hangs loose listens to it.
const gust = (p) => 0.5 + 0.3 * wave(p, 3, 0.1) + 0.2 * wave(p, 7, 0.4);

// ---------------------------------------------------------------- outside

// No two heads in the field are copies: each has its own petals, tilt and age.
function fieldHead(seed, r) {
  const dots = new Map();
  const at = (u, v, c) => dots.set(Math.round(u) + "," + Math.round(v), [Math.round(u), Math.round(v), c]);
  const back = hash(seed, 1, 401) < 0.16;
  const tx = (hash(seed, 2, 401) - 0.5) * 0.9;
  const ty = (hash(seed, 3, 401) - 0.35) * 0.6;
  const n = 11 + Math.floor(hash(seed, 4, 401) * 5);
  for (let a = 0; a < TAU; a += 0.3) at(Math.cos(a) * r - 0.6, Math.sin(a) * r + 1, C.field[0]);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + hash(seed, i, 402);
    const len = r * (0.8 + 0.42 * hash(seed, i, 403));
    const tone = Math.cos(a) - Math.sin(a) + hash(seed, i, 404) * 1.4 > 0.4 ? 3 : 2;
    for (let s = r * 0.2; s <= len; s += 0.5) {
      const x = Math.cos(a) * s * (1 - Math.abs(tx) * 0.35);
      const y = Math.sin(a) * s * (1 - Math.abs(ty) * 0.4);
      at(x, y, C.bloom[s > len - 1 ? tone - 1 : tone]);
      if (r > 3 && s < len - 1.2) at(x + 1, y, C.bloom[tone]);
    }
  }
  const core = r * 0.44;
  for (let v = -core; v <= core; v += 0.5) for (let u = -core; u <= core; u += 0.5) {
    if (Math.hypot(u, v) > core) continue;
    at(u + tx * r * 0.4, v + ty * r * 0.4, back ? C.field[u > 0 ? 2 : 1] : C.heart[u - v > core * 0.7 ? 2 : u - v > -core * 0.3 ? 1 : 0]);
  }
  return [...dots.values()];
}

function paintOutside(dark) {
  const sky = new Layer();
  const land = new Layer();
  const n = C.sky.length;
  for (let y = PANE.y0; y < 106; y++) for (let x = PANE.x0; x <= PANE.x1; x++) {
    const t = (y - PANE.y0) / 64;
    // Strokes roll in long waves, as in his skies.
    const roll = y + 4 * Math.sin(x / 12 + y / 26) + (dark ? 3 * Math.sin(x / 6 - y / 11) : 0);
    let v = (dark ? t ** 1.2 * 0.86 : t ** 0.9) * (n - 1) + (noise(x / 9 + 40, roll / 1.8, 311) - 0.5) * 1.9;
    if (dark) v += 2.6 * Math.exp(-Math.hypot(x - MOON.x, y - MOON.y) / 13);
    sky.set(x, y, C.sky[clamp(Math.round(v), 0, n - 1)]);
  }
  const ridge = line([[402, 99], [409, 97], [416, 98], [425, 95], [433, 97], [441, 94], [450, 92], [457, 95], [466, 93], [474, 96], [480, 95]]);
  for (let x = PANE.x0; x <= PANE.x1; x++) for (let y = Math.round(ridge(x)); y < 106; y++) land.set(x, y, C.hill[y - ridge(x) < 2 ? 2 : (x + y * 2) % 9 < 4 ? 1 : 0]);
  // Fields run to one point on the horizon.
  for (let y = EYE; y < PANE.y1; y++) for (let x = PANE.x0; x <= PANE.x1; x++) {
    const d = y - EYE + 1;
    const row = ((x - 432) / d) * 2.1;
    const v = 0.5 + 0.34 * Math.sin(row * TAU) + (noise(x / 4, y / 1.6, 312) - 0.5) * 0.5 - (d > 20 ? 0.2 : 0) + (d < 8 ? 0.18 : 0);
    land.set(x, y, pick(C.field, clamp(v, 0, 0.999)));
  }
  // Arles: every house has its own width, height and roof.
  const houses = [
    [404, 98, 6, 6, 0], [409, 96, 5, 8, 1], [413, 99, 7, 5, 0], [424, 97, 6, 7, 1], [429, 99, 5, 5, 0], [433, 96, 6, 8, 0], [438, 100, 6, 4, 1], [443, 99, 4, 5, 0], [419, 99, 5, 5, 1],
  ];
  for (const [x, y, w, h, kind] of houses) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) land.set(x + i, y + j, C.town[i > w * 0.6 ? 2 : i ? 1 : 0]);
    for (let i = -1; i <= w; i++) {
      land.set(x + i, y, C.roof[i > w * 0.5 ? 1 : 0]);
      if (i > -1 + kind && i < w - kind) land.set(x + i, y - 1, C.roof[i > w * 0.4 ? 2 : 1]);
      if (kind && i > 1 && i < w - 1) land.set(x + i, y - 2, C.roof[2]);
    }
    land.set(x + 1 + (w > 5 ? 1 : 0), y + 2, C.window[kind]);
    if (w > 5) land.set(x + w - 2, y + 3, C.window[1 - kind]);
  }
  for (let y = 84; y < 100; y++) for (let x = 415; x < 420; x++) land.set(x, y, C.town[x > 417 ? 2 : x === 415 ? 0 : 1]);
  stamp(land, ["...1...", "..121..", ".11122.", "0011122"], 414, 81, C.roof);
  stamp(land, ["0", "0"], 417, 87, C.window);
  for (let i = 0; i < 9; i++) land.set(446 + i, 101 - (i > 1 && i < 7 ? 1 : 0), C.field[1]);
  // The road he walks to work.
  for (let x = PANE.x0; x <= PANE.x1; x++) {
    const y = road(x);
    for (let j = 0; j < 4; j++) land.set(x, y + j, C.road[j === 3 ? 0 : hash(x >> 2, j, 313) < 0.4 ? 1 : 2]);
  }
  // Cypress: one flame, built from rising strokes.
  const tree = cutout((L) => {
  for (let y = 68; y < 116; y++) {
    const half = line([[68, 0], [76, 1.6], [88, 3.4], [102, 4.4], [111, 3.6], [116, 1.5]])(y) + (hash(y >> 1, 3, 314) - 0.5) * 1.4;
    for (let x = Math.round(471 - half + Math.sin(y / 7)); x <= 471 + half + Math.sin(y / 7); x++) L.set(x, y, pick(C.cypress, clamp(0.4 + (x - 471) * 0.09 + (noise(x / 1.4, (y + x * 1.5) / 4, 315) - 0.5) * 0.8, 0, 0.999)));
  }
  });
  // Heads far away are one dab, near ones have a face.
  const near = [];
  for (let k = 0; k < 11; k++) {
    const y = 107 + k * 1.2 + (k * k) * 0.44;
    const size = (y - EYE) * 0.19;
    for (let i = -1; i < 40; i++) {
      const gap = Math.max(2.4, size * 1.4);
      const x = PANE.x0 - 3 + i * gap + (hash(i, k, 316) - 0.5) * gap * 0.7;
      if (x > PANE.x1 + 5) break;
      const yy = y + (hash(i, k, 317) - 0.5) * size * 0.8;
      if (Math.abs(yy - road(x) - 1) < 2.4 && size < 3.4) continue;
      if (size < 2.4) {
        land.set(x, yy, C.bloom[hash(i, k, 318) < 0.5 ? 2 : 3]);
        if (size > 1) land.set(x + 1, yy, C.bloom[1]);
      } else if (size < 4) {
        stamp(land, hash(i, k, 319) < 0.5 ? [".3.", "302", ".2."] : ["33.", "302", ".21"], Math.round(x) - 1, Math.round(yy) - 1, { ...C.bloom, 0: C.heart[1] });
      } else if (x > 429 || x < 402 || y < 138) near.push({ x: Math.round(x), y: Math.round(yy), r: size * 0.52, dots: fieldHead(i * 31 + k, size * 0.6), ph: hash(i, k, 321), flip: hash(i, k, 322) < 0.5 });
    }
  }
  const ripple = Float32Array.from({ length: N }, (_, i) => (i % W) / 74 + noise((i % W) / 9, ((i / W) | 0) / 3, 323) * 0.22 + i / W / 130);
  return { sky, land, tree, near, ripple };
}
const road = (x) => Math.round(117 + 1.6 * Math.sin((x - 402) / 19));
const MOON = { x: 455, y: 71 };

const inView = (x, y) => x >= PANE.x0 && x <= PANE.x1 && y >= PANE.y0 && y < PANE.y1;
const see = (f, x, y, c) => inView(Math.floor(x), Math.floor(y)) && put(f, x, y, c);

// Each cloud drifts exactly one place along per loop and turns into the next one on the way.
const CLOUDS = [
  [548, 74, [[-15, 2, 6], [-6, -2, 8], [5, -4, 9], [15, 1, 6], [24, 3, 4], [-23, 4, 3]]],
  [500, 76, [[-14, 2, 5], [-4, -3, 9], [6, 0, 7], [14, 3, 5], [21, 4, 3], [-21, 4, 4]]],
  [452, 80, [[-16, 3, 4], [-8, 0, 6], [1, -1, 7], [11, 2, 5], [19, 4, 3], [-22, 5, 2]]],
  [404, 74, [[-12, 1, 6], [-3, -3, 8], [7, -2, 8], [15, 2, 5], [23, 4, 3], [-20, 4, 3]]],
  [356, 78, [[-14, 2, 5], [-5, -2, 7], [4, -3, 8], [13, 1, 5], [20, 4, 4], [-22, 4, 3]]],
];
function drawClouds(f, p, dark) {
  for (let k = 0; k + 1 < CLOUDS.length; k++) {
    const [a, b] = [CLOUDS[k], CLOUDS[k + 1]];
    const cx = Math.round(lerp(a[0], b[0], p));
    const cy = Math.round(lerp(a[1], b[1], p)) + (dark ? 13 : 0);
    const puffs = a[2].map((q, i) => q.map((v, j) => lerp(v, b[2][i][j], p)));
    for (let y = -13; y < 9; y++) for (let x = -28; x < 30; x++) {
      if (!inView(cx + x, cy + y) || y > 5 + Math.sin(x / 4)) continue;
      let best = 0;
      let tone = 0;
      for (const [u, v, r] of puffs) {
        const yy = dark ? v * 0.45 : v;
        const rr = dark ? r * 0.6 : r;
        const d = Math.hypot(x - u, y - yy) / rr;
        if (d < 1 && 1 - d > best) {
          best = 1 - d;
          tone = 0.56 + ((x - u) * 0.26 - (y - yy) * 0.5) / rr;
        }
      }
      if (best > 0) see(f, cx + x, cy + y, pick(C.cloud, clamp(tone + (((x + y * 2 + 60) % 7) < 2 ? 0.08 : 0), 0, 0.999)));
    }
  }
}

const STARS = [[411, 66, 3, 0.1], [424, 78, 2, 0.6], [437, 64, 2, 0.3], [472, 88, 2, 0.8], [417, 88, 1, 0.5], [446, 86, 1, 0.2], [466, 62, 1, 0.7], [430, 70, 1, 0.9], [409, 49, 2, 0.4], [437, 47, 3, 0.75], [463, 50, 2, 0.05], [420, 46, 1, 0.3], [449, 52, 1, 0.65], [474, 45, 1, 0.55]];
function drawNight(f, p) {
  for (const [x, y, size, ph] of STARS) {
    const beat = Math.round(1.4 * wave(p, 5 + Math.round(ph * 6), ph));
    const r = size + 1.6 + (size > 1 ? beat * 0.5 : 0);
    for (let v = -5; v <= 5; v++) for (let u = -5; u <= 5; u++) {
      const d = Math.hypot(u, v);
      // Halos are rings of separate dabs that wheel round the star once in a while.
      const dab = frac((Math.atan2(v, u) / TAU) * 5 + p * 2 + ph) < 0.62;
      if (d < size * 0.55 + 0.2) see(f, x + u, y + v, C.star[beat < 0 && size < 2 ? 1 : 0]);
      else if (size > 1 && d < size * 0.55 + 1.1) see(f, x + u, y + v, C.star[2]);
      else if (size > 1 && d > r - 0.2 && d < r + 0.9 && dab) see(f, x + u, y + v, C.star[3]);
    }
  }
  for (let v = -13; v <= 13; v++) for (let u = -13; u <= 13; u++) {
    const d = Math.hypot(u, v);
    const cut = Math.hypot(u + 2.6, v - 1.2);
    const ring = Math.floor((d - 6) / 2.4);
    if (d < 5.6 && cut > 4.6) see(f, MOON.x + u, MOON.y + v, C.star[cut > 6 ? 0 : 1]);
    else if (d < 6) see(f, MOON.x + u, MOON.y + v, C.sky[6]);
    else if (ring < 3 && frac((Math.atan2(v, u) / TAU) * (6 + ring * 2) + p * (ring % 2 ? 1 : -1) + ring * 0.37) < 0.58) see(f, MOON.x + u, MOON.y + v, ring ? C.sky[ring === 1 ? 5 : 4] : C.star[3]);
  }
}

// He walks to the motif with box, canvas and stick. At night he comes home by lantern.
const PAINTER = [
  ["...3333...", "..333333..", "...44.....", "..1112655.", "..1122655.", ".41122655.", "0.1122655.", "0..111....", "0..0.0....", "0.00.0....", "0.0..00..."],
  ["...3333...", "..333333..", "...44.....", "..1112655.", "..1122655.", ".41122655.", "0.1122655.", "0..111....", "0..00.....", "0..00.....", "0..000...."],
];
function drawWalker(f, p, dark) {
  const t = (SEC(p) - 4) / 27;
  if (t < 0 || t > 1) return;
  const x = Math.round(dark ? lerp(PANE.x0 - 14, PANE.x1 + 6, t) : lerp(PANE.x1 + 4, PANE.x0 - 14, t));
  const y = road(clamp(x + 4, PANE.x0, PANE.x1)) - 9;
  const step = PAINTER[Math.floor(t * 40) % 2];
  step.forEach((row, j) => [...row].forEach((ch, i) => ch !== "." && see(f, dark ? x + 9 - i : x + i, y + j, C.walker[ch])));
  if (dark) {
    const lx = x + 11;
    for (let v = -3; v <= 3; v++) for (let u = -3; u <= 3; u++) if (Math.abs(u) + Math.abs(v) < 4 && frac((u * 3 + v * 5) / 7) < 0.7) see(f, lx + u, y + 7 + v, C.window[Math.abs(u) + Math.abs(v) < 2 ? 0 : 1]);
  }
}

function drawOutside(f, S, p) {
  const { sky, land, tree, near, ripple } = S.out;
  sky.over(f);
  if (S.dark) drawNight(f, p);
  drawClouds(f, p, S.dark);
  if (!S.dark) drawCrows(f, p);
  drawChimney(f, p);
  land.over(f);
  // Late in the evening one window goes dark and another lights up.
  if (S.dark && SEC(p) > 13 && SEC(p) < 28) put(f, 435, 98, C.town[1]);
  else if (S.dark) put(f, 416, 101, C.town[1]);
  // Wind crosses the field as a bright wave.
  for (let y = EYE + 3; y < PANE.y1; y++) for (let x = PANE.x0; x <= PANE.x1; x++) {
    if (wave(p, 5, ripple[y * W + x]) < 0.74) continue;
    const c = f[y * W + x];
    for (const r of [C.field, C.bloom]) if (c >= r[1] && c < r.at(-1)) f[y * W + x] = c + 1;
  }
  lean(f, tree, (y) => clamp((106 - y) / 36) * (0.9 * wave(p, 8, 0.15 - y / 300) + 0.8 * gust(p)));
  drawWalker(f, p, S.dark);
  for (const h of near) {
    const nod = Math.round(1.1 * wave(p, 8, h.ph * 0.3 + h.x / 160) + 0.7 * (gust(p) - 0.5));
    const tall = h.r * 3.2;
    for (let j = 0; j < tall; j++) {
      see(f, h.x - Math.round(nod * (1 - j / tall)), h.y + j, C.field[1]);
      if (h.r > 2.4 && Math.abs(j - h.r * 2) < 1) for (let i = 1; i < h.r * 1.2; i++) see(f, h.x + (h.flip ? i : -i), h.y + j - (i > 2 ? 1 : 0), C.field[j > h.r * 2 ? 2 : 3]);
    }
    for (const [u, v, c] of h.dots) see(f, h.x + u - nod, h.y + v, c);
  }
  drawMeadowLife(f, p, S.dark);
}

// Supper smoke over the roofs. It drifts the same way as the clouds.
function drawChimney(f, p) {
  for (let j = 0; j < 7; j++) {
    const u = frac(p * 3 + j / 7);
    const x = 437 - 19 * u ** 1.2 + wave(p, 4, u);
    const y = 95 - 15 * u ** 0.8;
    const r = 0.7 + 1.3 * Math.sin(Math.PI * u ** 0.7);
    for (let v = -3; v <= 3; v++) for (let w = -3; w <= 3; w++)
      if (Math.hypot(w, v * 1.2) <= r && hash(w, v, j) > u * 1.2 - 0.2) see(f, x + w, y + v, C.cloud[v < 0 ? 2 : 1]);
  }
}
function drawMeadowLife(f, p, dark) {
  if (!dark) {
    const x = Math.round(438 + 25 * wave(p, 1, 0.3) + 4 * wave(p, 5));
    const y = Math.round(128 + 8 * wave(p, 2, 0.1) + 2.5 * wave(p, 13));
    const open = Math.floor(SEC(p) * 6) % 2;
    for (const [u, v] of open ? [[-1, 0], [1, 0], [-1, -1], [1, -1]] : [[0, 0], [0, -1]]) see(f, x + u, y + v, C.white[2]);
    return;
  }
  // Fireflies: each glows for a moment, then moves on in the dark.
  for (let i = 0; i < 13; i++) {
    const blink = wave(p, 6 + (i % 5), hash(i, 1, 324));
    if (blink < 0.35) continue;
    const x = Math.round(PANE.x0 + 4 + hash(i, 2, 324) * 72 + 5 * wave(p, 1 + (i % 2), hash(i, 3, 324)));
    const y = Math.round(112 + hash(i, 4, 324) * 42 + 4 * wave(p, 2, hash(i, 5, 324)));
    see(f, x, y, C.star[blink > 0.8 ? 0 : 1]);
    if (blink > 0.8) for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) see(f, x + u, y + v, C.star[3]);
  }
}

const CROW = [["k...k", ".kkk."], [".....", "kkkkk"], [".k.k.", "k.k.k"]];
function drawCrows(f, p) {
  for (const [start, len, y0, dy] of [[2, 25, 72, -9], [4.2, 25, 79, -12], [21, 14, 88, -5]]) {
    const t = (SEC(p) - start) / len;
    if (t < 0 || t > 1) continue;
    const beat = frac(SEC(p) * 1.5 + start);
    const wing = frac(t * 5 + start) < 0.34 ? (beat < 0.5 ? 0 : 2) : 1; // a few beats, then a glide
    sprite0(f, CROW[wing], Math.round(lerp(PANE.x0 - 6, PANE.x1 + 2, t)), Math.round(y0 + dy * t + 1.5 * Math.sin(t * 9)), { k: C.walker[0] });
  }
}
const sprite0 = (f, rows, x, y, map) => rows.forEach((row, j) => [...row].forEach((ch, i) => map[ch] !== undefined && see(f, x + i, y + j, map[ch])));

// ---------------------------------------------------------------- life in the room

function drawCurtain(f, p, x0, x1, dir, ph) {
  for (let y = 31; y < 176; y++) {
    const t = (y - 31) / 145;
    const blow = (gust(p) * 6 + 1.6 * wave(p, 8, ph - t * 0.45)) * t ** 1.5;
    const a = x0 - (dir < 0 ? blow : blow * 0.35) + 1.6 * Math.sin(t * 5 + ph * 9);
    const b = x1 - (dir < 0 ? blow * 0.45 : blow) + 1.2 * Math.sin(t * 4 + 1 + ph * 9);
    for (let x = Math.round(a); x <= b; x++) {
      const u = (x - a) / (b - a);
      if (t > 0.975 && noise(u * 5, ph * 10, 331) < 0.45) continue;
      const fold = Math.sin(u * TAU * 2.4 + ph * 7 + t * 1.3 + 0.5 * wave(p, 8, ph - t * 0.45));
      const v = 0.56 + 0.34 * fold + (dir < 0 ? u : 1 - u) * 0.14 - (t < 0.03 ? 0.3 : 0);
      put(f, x, y, pick(C.muslin, clamp(v, 0, 0.999)));
    }
  }
}

const CAT = { k: C.cat[0], d: C.cat[1], m: C.cat[2], l: C.cat[3], w: C.white[2], v: C.white[1], n: C.pink[1], e: C.brass[4] };
const SLEEP = [
  ".......mmmmm..........", "....mmddddddmmm.......", "..mdddddddddddddm.....", ".mddkddddddddddddmk..k", ".ddkdddddddddddddddkkd", "mddkdddddddddkddddddkd", "dddkkdddddddkkdkdddddw", "ddddkkkkkkkkkddwkkkdnw", ".dkddddddddddddwwwwww.", "..kkkkkkkkkkkkkkwww...",
];
const AWAKE = [
  ".................k..k.", ".................kdkkd", ".......mmmmm.....ddddd", "....mmddddddmmm..dekde", "..mdddddddddddddmddddw", ".mddkddddddddddddddwnw", ".ddkdddddddddddddddwww", "mddkdddddddddkdddddww.", "dddkkdddddddkkddddwww.", "ddddkkkkkkkkkdddddww..", ".dkdddddddddddwwkwww..", "..kkkkkkkkkkkkkwwwww..",
];
const STRETCH = [
  "k.........................", "dk........................", ".dk.mmmm..................", ".kdmddddmm................", "..dddddddddm........k..k..", "..ddddddddddmmm.....kdkkd.", "..dddkdddddddddmmm..ddddd.", "..dddkkddddddddddddmdkddkd", "..dddk.kkdddddddddddddddnw", "...ddk....kkdddddddddddww.", "...ddk.......kkddddddww...", "...dwk.........kkddddddddw", "..wwk.............kkkkwwww",
];
const SIT = [
  "..l...l....", "..dk..dl...", "..ddddddl..", ".dddddddl..", ".dddddddl..", ".kddddddl..", "..kddddl...", "..dddddl...", ".ddddddddl.", "dddddddddl.", "ddddddddddl", "dddddkddddl", "dddddkddddl", "dddddkdddl.", "ddddddkddl.", ".dddddkddl.", ".ddddkkdl..",
];
const LOOK = ["..l...l....", "..dk..dl...", "..ddddddl..", ".deddddel..", ".dddnnddl..", ".kdwwwwdl..", "..kdwwdl..."];
function drawCat(f, p, dark) {
  const s = SEC(p);
  if (dark) {
    // Awake on the sill, she watches the stars. Twice she checks on the moth.
    const looks = (s > 9 && s < 12.4) || (s > 25 && s < 27.6);
    sprite(f, SIT, 411, 142, CAT);
    if (looks) sprite(f, LOOK, 411, 142, { ...CAT, e: FIRE[1], w: CAT.l, n: CAT.k });
    for (let i = 0; i < 15; i++) {
      const u = i / 15;
      const x = 412 - 2.4 * Math.sin(u * 3) + 3.4 * u ** 2 * wave(p, 9, -u * 0.16);
      put(f, x, 157 + i, CAT.d);
      put(f, x + 1, 157 + i, CAT.k);
    }
    return;
  }
  const t = s - 19;
  if (t < 0 || t > 7.4) {
    // Asleep: the flank lifts one row with each breath, an ear turns now and then.
    const breath = wave(p, 10) > 0.1;
    SLEEP.forEach((row, j) => sprite(f, [row], 407, 148 + j - (j < 4 && breath ? 1 : 0), CAT));
    if (breath) sprite(f, [SLEEP[3]], 407, 151, CAT);
    if (frac(p * 4 + 0.3) < 0.02) put(f, 428, 150, C.cat[2]);
  } else if (t < 1.4 || t > 5.8) sprite(f, AWAKE, 407, 146, CAT);
  else sprite(f, t < 1.9 || t > 5.3 ? STRETCH.slice(2) : STRETCH, 405, t < 1.9 || t > 5.3 ? 147 : 145, CAT);
}

// The bee: in through the window, two heads, out again.
const BEE = line([[1, 0], [13, 1], [16.5, 1], [18.6, 2], [22, 2], [35, 3]]);
const TRIP = [[488, 92], [109, 134], [85, 119], [488, 84]];
function drawBee(f, p) {
  const s = SEC(p);
  if (s < 1 || s > 35) return;
  const v = BEE(s);
  const leg = Math.min(2, Math.floor(v));
  const t = v - leg;
  const e = smooth(0, 1, t) * 0.5 + t * 0.5;
  const [a, b] = [TRIP[leg], TRIP[leg + 1]];
  const air = Math.sin(Math.PI * clamp(t));
  const long = leg === 1 ? 5 : 26;
  const x = lerp(a[0], b[0], e) + air * 3 * wave(p, 19) * (leg === 1 ? 0.3 : 1);
  const y = lerp(a[1], b[1], e) - air * long + air * 3 * wave(p, 27, 0.2) * (leg === 1 ? 0.3 : 1);
  const left = b[0] < a[0];
  const at = (i, j, c) => {
    const px = Math.round(x) + (left ? i : -i);
    const py = Math.round(y) + j;
    if (px > 396 && !inView(px, py)) return; // behind the frame until it is inside
    put(f, px, py, c);
  };
  const flying = air > 0.02;
  at(-1, 0, C.seed[0]);
  at(0, 0, C.petal[4]);
  at(1, 0, C.seed[0]);
  at(2, 0, C.petal[3]);
  at(0, 1, C.seed[1]);
  at(1, 1, C.petal[2]);
  if (!flying || Math.floor(s * 15) % 2) {
    at(0, -1, C.white[2]);
    at(1, -1, C.white[2]);
    if (flying) at(1, -2, C.white[1]);
  } else at(1, -1, C.white[1]);
}

// A petal lets go, lands and lies there until the next loop, when the draught takes it off the table.
const REST = [118, 209];
function drawPetal(f, p) {
  const s = SEC(p);
  const [big, flat, edge] = [[".55", "554", "541", "11."], [".555.", "55542", ".211."], ["..5", ".54", "541", "41."]];
  const show = (rows, x, y) => sprite(f, rows, Math.round(x), Math.round(y), C.petal);
  if (s < 7) return show(flat, ...REST);
  if (s < 9.6) {
    const t = (s - 7) / 2.6;
    return show(flat, REST[0] - 14 * t ** 1.6, REST[1] + 7 * t);
  }
  if (s < 13.4) {
    const t = (s - 9.6) / 3.8;
    return show([flat, big, edge, big][Math.floor(t * 9) % 4], 104 - 16 * t + 5 * Math.sin(t * 11) * t, 216 + 74 * t ** 1.15);
  }
  if (s < 18) return undefined;
  const t = Math.min(1, (s - 18) / 3.4);
  return show(t === 1 ? flat : [big, edge, big, flat][Math.floor(t * 8) % 4], lerp(108, REST[0], t) + 5 * Math.sin(t * Math.PI * 3) * (1 - t * 0.6), lerp(150, REST[1], t ** 1.1));
}

const GLASS = line([[158, 3.4], [162, 2.8], [167, 2.7], [172, 3.6], [178, 5.4], [183, 5.2], [187, 3.8]]);
function drawLamp(f, p, dark) {
  for (let y = 158; y < 188; y++) {
    const w = GLASS(y);
    const l = Math.round(138 - w);
    const r = Math.round(138 + w);
    if (dark) for (let x = l + 1; x < r; x++) if (y > 168) put(f, x, y, C.brass[y > 174 ? 4 : 3]);
    put(f, l, y, dark ? C.brass[1] : C.teal[y > 170 ? 1 : 2]);
    put(f, r, y, dark ? C.brass[2] : C.teal[1]);
    if (dark) continue;
    if (y < 187) put(f, l + 1, y, C.glass[1]);
    if (y > 160 && y < 185) put(f, r - 1, y, C.glass[2]);
    if (y > 173 && y < 182) put(f, r - 2, y, C.glass[2]);
  }
  for (let x = 135; x <= 141; x++) put(f, x, 158, dark ? C.brass[2] : C.teal[2]);
  if (!dark) {
    put(f, 138, 186, C.iron[0]);
    return put(f, 138, 187, C.iron[1]);
  }
  const tall = 9 + flicker(p) * 1.6;
  const lean = 0.8 * wave(p, 11, 0.3) + 0.5 * wave(p, 5);
  for (let j = 0; j < tall; j++) {
    const t = j / tall;
    const w = 2.2 * Math.sin(Math.PI * Math.min(1, 0.25 + 0.75 * t)) + 0.4;
    for (let i = -2; i <= 2; i++) if (Math.abs(i) <= w) put(f, 138 + i + Math.round(lean * t * t), 187 - j, j < 1 ? C.blue[2] : FIRE[t > 0.76 || Math.abs(i) > 1 ? 1 : 0]);
  }
  return undefined;
}
const FIRE = C.star;
const SHADES = 5; // flame positions that move the shadow of the bouquet
const flicker = (p) => 0.42 * wave(p, 13, 0.1) + 0.33 * wave(p, 23, 0.6) + 0.25 * wave(p, 5, 0.3);

function drawMoth(f, p) {
  const r = 13 + 5 * wave(p, 3) + 3 * wave(p, 7, 0.2);
  const a = TAU * (8 * p) + 0.7 * wave(p, 5, 0.4);
  const x = Math.round(FLAME.x + 2 + r * Math.cos(a));
  const y = Math.round(FLAME.y - 9 + r * 0.66 * Math.sin(a) + 2 * wave(p, 17));
  const open = Math.floor(SEC(p) * 10) % 2;
  sprite(f, open ? ["w...w", "vwdwv", ".vdv."] : [".w.w.", ".vdv.", "..d.."], x - 2, y - 1, { w: C.wood[1], v: C.wood[2], d: C.wood[0] });
}

// ---------------------------------------------------------------- light

// The sun stands above the window, out of sight. One point on its rays reaches the floor here.
const SUN = { x: 536, y: -300 };
const onFloor = (x, y) => {
  const t = (EYE - SUN.y) / (y - SUN.y - (FOOT - EYE));
  return [SUN.x + (x - SUN.x) * t, SUN.y + (y - SUN.y) * t];
};
// Which point of the window plane lights this floor pixel.
const throughWindow = (x, y) => {
  // y = SUN.y + h * t and t = k / (h - d) with h the drop from the sun, d the wall below the eye.
  const k = EYE - SUN.y;
  const d = FOOT - EYE;
  const s = y - SUN.y;
  const h = (s * d) / (s - k);
  return [SUN.x + ((x - SUN.x) * (h - d)) / k, SUN.y + h];
};

function lights(S) {
  const { dark, heads } = S;
  const level = [0, 1, 2, 3, 4].map(() => new Float32Array(N).fill(DAY + 0.5));
  const mask = new Uint8Array(N);
  const cast = new Uint8Array(N);
  for (const h of heads) for (let i = 0; i < N; i++) mask[i] |= h.L.m[i];
  const near = (x, y, cx, cy, rx, ry) => Math.hypot((x - cx) / rx, (y - cy) / ry);
  const seat = [[430, 211], [464, 210], [471, 224], [422, 226]];
  const vaseShade = [[70, 201], [40, 198], [8, 196], [4, 214], [40, 212], [70, 208]];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const grain = noise(x / 6, y / 2, 341) - 0.5;
    if (!dark) {
      level[CLOTH][i] = 2.5;
      // Soft pools under everything that stands on the floor, drawn away from the window.
      const pools = [[76, 250, 82, 25], [207, 251, 34, 6], [266, 251, 30, 6], [322, 222, 42, 5], [440, 264, 36, 9]];
      if (y > FOOT && pools.some(([cx, cy, rx, ry]) => near(x, y, cx, cy, rx, ry) < 1 + grain * 0.4)) level[FLOOR][i] = 1.5;
      if (y > FOOT && near(x, y, 78, 236, 58, 11) < 1 + grain * 0.6) level[FLOOR][i] = 0.5;
      if ([[59, 208, 26, 4.4], [129, 206, 11, 2.4], [18, 203, 14, 2.6]].some(([cx, cy, rx, ry]) => near(x, y, cx, cy, rx, ry) < 1 + grain * 0.4)) level[TABLE][i] = 1.5;
      if (inside(seat, x + 0.5, y + 0.5) || (y > 157 && y < 162 && x > 396 && x < 487)) level[0][i] = 3.5;
      continue;
    }
    // Lamp light falls off in rings of separate strokes, like his lamps in the Night Café.
    const dx = x - FLAME.x;
    const dy = (y - FLAME.y) * 1.06;
    const d = Math.hypot(dx, dy);
    const ring = noise((Math.atan2(dy, dx) * Math.max(d, 8)) / 8, d / 2.7, 342) - 0.5;
    const fall = (reach) => 7.9 / (1 + (d / reach) ** 1.9);
    level[WALL][i] = fall(72) + 0.3 + ring * 1.15;
    level[0][i] = fall(112) + 0.7 + grain * 0.4;
    level[TABLE][i] = fall(96) + 0.9 + grain * 0.8;
    level[FLOOR][i] = fall(78) + 0.45 + (y > FOOT ? (hash(tileAt(x, y), 5, 95) - 0.5) * 0.7 : 0) + grain * 0.2;
    // The bouquet throws its own shape on the wall, larger and to the left. Bit n is flame position n.
    if (y < 187 && x < 170) for (let n = 0; n < SHADES; n++) {
      const [lx, ly] = [FLAME.x + (n - 2) * 0.5, FLAME.y - 2 + Math.abs(n - 2) * 0.6];
      if (mask[Math.round(ly + (y - ly) * 0.74) * W + Math.round(lx + (x - lx) * 0.74)]) cast[i] |= 1 << n;
    }
    // The table top keeps the light off everything below it.
    const spill = 160 + (y - 216) * 0.9;
    if (y > 187 && x < spill) level[WALL][i] = Math.min(level[WALL][i], 0.7 + 2.2 * smooth(spill - 26, spill, x + grain * 12));
    if (y > FOOT && x < spill + 8) level[FLOOR][i] = Math.min(level[FLOOR][i], 0.5 + 2 * smooth(spill - 22, spill + 8, x + grain * 14));
    if (y > 227 && x < 160) level[0][i] = 1.6 + grain;
    if (y > 226) level[TABLE][i] = Math.max(0.6, level[TABLE][i] - (y - 226) * 0.07 - 0.6);
    if (inside(vaseShade, x + 0.5 + grain * 5, y + 0.5 + grain * 3)) level[TABLE][i] -= 1.7;
    // Easel, stool, canvases and chair shade the floor behind them, away from the lamp.
    for (const [fx, fy, len] of [[250, 249, 46], [297, 249, 40], [360, 222, 40], [474, 258, 40]]) if (x > fx - 40 && x < fx + len && Math.abs(y - fy) < 3 + grain * 4) level[FLOOR][i] -= 0.8;
    // Moonlight on what hangs by the window.
    level[CLOTH][i] = COLD;
    if (x > 385 && x < 499 && y > 156 && y < 163) level[0][i] = COLD;
  }
  const shadow = new Uint8Array(N); // the chair, laid on the floor by the sun
  if (!dark) for (let y = FOOT; y < H; y++) for (let x = 300; x < W; x++) {
    // A floor point is shaded when its ray to the sun meets the chair. The chair stands in one plane near y = 250.
    const base = 260;
    const h = ((y - SUN.y) * (base - EYE)) / (y - EYE);
    const cy = SUN.y + h;
    const cx = SUN.x + ((x - SUN.x) * h) / (y - SUN.y);
    if (cy > 160 && cy < base && y > 252 && S.chair.m[Math.round(cy) * W + Math.round(cx)]) shadow[y * W + x] = 1;
  }
  // Where the sunbeam lands, stored as window coordinates.
  const beam = new Float32Array(N * 2);
  for (let y = FOOT + 8; y < H; y++) for (let x = 0; x < W; x++) [beam[(y * W + x) * 2], beam[(y * W + x) * 2 + 1]] = throughWindow(x, y);
  return { level, shadow, beam, cast };
}

// A cloud passes once in each loop. It hides the few pixels by which the sun has to go back.
const sunshine = (p) => 1 - smooth(27, 30.5, SEC(p)) * (1 - smooth(32.5, 35.6, SEC(p)));

function expose(f, S, p) {
  const { dark, lit: { level, shadow, beam, cast } } = S;
  const lut = luts[S.dark ? "dark" : "light"];
  const out = new Uint32Array(N);
  if (dark) {
    const lamp = 1 + (0.045 * Math.round(flicker(p) * 12)) / 12;
    const bit = 1 << clamp(Math.round(2 + 2.2 * (0.6 * wave(p, 11, 0.3) + 0.4 * wave(p, 5))), 0, SHADES - 1);
    for (let i = 0; i < N; i++) {
      const k = KIND[f[i]];
      const l = level[k][i] - (k === WALL && cast[i] & bit ? 1.5 : 0);
      out[i] = lut[l === COLD ? MOONLIT : clamp(Math.floor(l * lamp), 0, LEVELS - 1)][f[i]];
    }
    return out;
  }
  const sun = sunshine(p);
  const creep = SEC(p) < 31.5 ? SEC(p) * 0.22 : 0;
  const edge = gust(p) * 4 + 1.2 * wave(p, 8, 0.2);
  for (let i = 0; i < N; i++) {
    const k = KIND[f[i]];
    let l = level[k][i];
    if (l > 3 && sun < 0.2 + S.rag[i] * 0.6) l = Math.min(l, 3.5) - 0.6;
    if (k === FLOOR && i >= (FOOT + 8) * W) {
      const wx = beam[i * 2] + creep;
      const wy = beam[i * 2 + 1];
      const x = i % W;
      const y = (i / W) | 0;
      const inside = wy < PANE.y1 && wy > PANE.y0 && !(wy > 55.5 && wy < 59.5) && wx > PANE.x0 + 1 - edge * smooth(60, 158, wy) * 0.4 && wx < PANE.x1 && !(wy < 56 && (Math.abs(wx - 428) < 1 || Math.abs(wx - 454) < 1));
      if (inside && !shadow[i]) {
        const rag = (S.rag[i] - 0.5) * 0.5;
        l = sun + rag > 0.75 ? 5 : sun + rag > 0.45 ? 4 : sun + rag > 0.2 ? 3 : l;
      }
    }
    out[i] = lut[Math.floor(l)][f[i]];
  }
  return out;
}

const HALO = Float32Array.from({ length: 53 * 53 }, (_, i) => {
  const [u, v] = [(i % 53) - 26, ((i / 53) | 0) - 26];
  return Math.hypot(u, v * 0.92) + (noise((u + 40) / 3, (v + 40) / 3, 351) - 0.5) * 3;
});
// What floats in the air is added after the light: the shaft and its dust, or the halo of the flame.
function air(out, S, p) {
  if (S.dark) {
    const beat = Math.round(flicker(p) * 3) / 3;
    for (let v = -26; v <= 26; v++) for (let u = -26; u <= 26; u++) {
      const d = HALO[(v + 26) * 53 + u + 26] - beat;
      if (d < 24) glow(out, FLAME.x + u, FLAME.y + v, 0xffc860, d < 6 ? 0.34 : d < 11 ? 0.22 : d < 17 ? 0.13 : 0.06);
    }
    return;
  }
  const sun = sunshine(p);
  if (!sun) return;
  for (const i of S.shaft) if (sun > S.rag[i]) out[i] = mix(out[i], 0xfffbe0, 0.13);
  for (const m of S.motes) {
    const x = m.x + 9 * wave(p, 1, m.ph) + 2.4 * wave(p, m.c, m.ph * 3);
    const y = m.y + 7 * wave(p, 1, m.ph + 0.3) + 1.5 * wave(p, m.c + 1, m.ph * 5);
    const i = Math.round(y) * W + Math.round(x);
    if (!S.inShaft[i]) continue;
    const a = Math.round((0.55 + 0.45 * wave(p, m.c + 2, m.ph * 7)) * 3) / 3;
    blend(out, Math.round(x), Math.round(y), 0xffffff, (a * Math.round(sun * 5) * 0.85) / 5);
  }
}

function makeShaft(S) {
  const quad = [[PANE.x0, 60], [PANE.x1, 60], [PANE.x1, PANE.y1], onFloor(PANE.x1, PANE.y1), onFloor(PANE.x1, 60), onFloor(PANE.x0, 60), onFloor(PANE.x0, PANE.y1 - 60), [PANE.x0, 60]];
  S.shaft = [];
  S.inShaft = new Uint8Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inside(quad, x + 0.5, y + 0.5) && !(inView(x, y))) {
    S.inShaft[y * W + x] = 1;
    // Three slats of light, not one flat veil.
    const u = x + (y - 160) * 0.62;
    if (frac(u / 41) < 0.62) S.shaft.push(y * W + x);
  }
  S.motes = Array.from({ length: 46 }, (_, i) => ({ x: 300 + hash(i, 1, 361) * 190, y: 150 + hash(i, 2, 361) * 130, ph: hash(i, 3, 361), c: 2 + Math.floor(hash(i, 4, 361) * 4) }));
}

// ---------------------------------------------------------------- scene

function build(mode) {
  const dark = mode === "dark";
  const side = dark ? -1 : 1; // day comes from the window on the right, evening from the lamp on the left
  const room = new Layer();
  paintWall(room);
  paintFloor(room);
  paintCeiling(room, side);
  room.clean();
  paintPictures(room, side);
  paintSketch(room, side);
  paintWindow(room, side);
  paintLeaning(room);
  paintEasel(room, side);
  paintStool(room, side);
  const chair = new Layer();
  paintChair(chair, side);
  chair.c.copyWithin(8 * W, 0); // drawn at the wall, then pulled into the room
  chair.m.copyWithin(8 * W, 0);
  chair.over(room.c);
  paintTable(room, side);
  paintThings(room, side);
  const sill = new Layer();
  paintPot(sill);
  const S = { dark, room, chair, sill, smock: cutout((L) => paintSmock(L, side)), out: paintOutside(dark) };
  S.heads = HEADS.map(([draw, amp, phase, cycles, hang]) => ({ ...cutout(draw), amp, phase, cycles, hang }));
  S.rag = Float32Array.from({ length: N }, (_, i) => noise((i % W) / 7, ((i / W) | 0) / 2, 371));
  S.lit = lights(S);
  if (!dark) makeShaft(S);
  return S;
}
const scenes = {};

export default function sunflowers() {
  return {
    width: W,
    height: H,
    fps: 30,
    seconds: SECONDS,
    render(mode, phase) {
      const p = frac(phase);
      const S = (scenes[mode] ??= build(mode));
      const f = new Uint32Array(N);
      drawOutside(f, S, p);
      S.room.over(f);
      S.sill.over(f);
      drawSketch(f, p);
      lean(f, S.smock, (y) => clamp((y - 112) / 38) * (1.5 * gust(p) + 0.9 * wave(p, 9, 0.2 - y / 260)));
      drawCat(f, p, S.dark);
      drawCurtain(f, p, 374, 393, -1, 0.1);
      drawCurtain(f, p, 492, 511, 1, 0.62);
      drawLamp(f, p, S.dark);
      drawBouquet(f, S.heads, p);
      drawPetal(f, p);
      if (S.dark) drawMoth(f, p);
      else drawBee(f, p);
      const out = expose(f, S, p);
      air(out, S, p);
      return rgb24(out);
    },
  };
}
