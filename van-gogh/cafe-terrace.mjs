// Café Terrace at Night, seen from across the Place du Forum in Arles.
//
// One pinhole camera is shared by the walls, the awning, the furniture and everyone who walks, so
// they agree in perspective. A depth is given by its scale s (pixels per meter): a point X meters
// right of the lane axis and Y meters above the ground lands at
//   x = CX + s * X,  y = HZ - s * (Y - EYE),  and its distance is FOCAL / s
//
// Dark is a gaslit night with Vincent's flower stars. Light is the same square on a sunny morning.

import {
  W, H, N, SECONDS, TAU, clamp, lerp, frac, smooth, wave, hash, noise, line, ramp, pick, mix, put, blend, Layer, rgb24,
} from "./pixel.mjs";

const CX = 172;
const HZ = 186;
const EYE = 2.7;
const FOCAL = 250;
const WALL = -6.2; // the café wall runs away from us on this line
const LIP = -0.8; // outer edge of the awning
const px = (X, s) => CX + s * X;
const py = (Y, s) => HZ - s * (Y - EYE);
const depth = (y) => (y - HZ) / EYE; // scale of the ground under row y

const NEAR = 22; // the café corner
const BACK = 9; // the wall that closes the terrace
const ROW = 12; // the houses across the square
const LAMP = { x: 104, y: 153, s: 16 };

const PAL = {
  dark: {
    sky: ramp("0c144e 0e1d60 122974 173688 1d459c 2557b0 3169c0 447ecc"),
    hatch: ramp("2855ab 376abb 5587c9"),
    core: ramp("f6b04a ffdf6e fff9d0"),
    petal: ramp("6f9ad4 b3cde6 eef3ec"),
    rose: ramp("8d8fc8 e0a9a8 f8d6bc"),
    lit: ramp("33341f 565022 7e6e22 a88f27 d0b431 eed348 ffec80"),
    blue: ramp("0f1746 18245c 243575 354c90 4e6bab 7592c2"),
    house: ramp("060926 0a1035 0f1947 15245c 1e3371 2c478a"),
    house2: ramp("0a0a2a 11123c 1a1d4f 262c64 363f7c 4c5895"),
    stone: ramp("131a48 1f2b62 32447f 4d649c 7389b4"),
    roof: ramp("0f0c30 1d1540 30214f 4a3159 6b4a62"),
    awn: ramp("7a3f14 a96216 d08a1a ecac22 fbc534 ffd955 ffee90"),
    rim: ramp("47203a 94461e d87a26 f6ae42"),
    deck: ramp("3a1826 5e2522 8b3c20 b55a23 d97e2d f3aa46"),
    cool: ramp("0a0f35 131947 20285d 323a78 4a5294 6c70ae"),
    warm: ramp("33203e 5a3238 8a5131 ba7a2f e1a83c fdd35e"),
    door: ramp("080c32 0e1a50 172e74 244797 3967b4 6592cd"),
    red: ramp("4a1630 86262f be4230 e8713a"),
    shutter: ramp("081c2e 0c3238 134c43 236c50 438e5f"),
    slate: ramp("0a103a 14205a 22397c 3a5a9c 5a7cba"),
    wine: ramp("140a2c 2a1438 462242 663850 875660"),
    marble: ramp("3c6a72 74a394 b2d2ae e4f0ca"),
    chair: ramp("30172a 622d22 9c5422 cf842c f0b348"),
    glass: ramp("a84a22 e0802a ffb745 ffe184 fff6c4"),
    pane: ramp("0a1238 14245a 26427f"),
    tree: ramp("05152c 092833 0f3f39 195a41 2d7949 579d54 98c462"),
    bark: ramp("0b0c2b 19183c 30284d 51425c 7f6c60"),
    iron: ramp("06071f 11143a 272c58 474f7e"),
    smoke: ramp("1e3f8e 2e56a2 4a74b6"),
    flower: ramp("5a2a58 9c4668 c9a05a"),
    tower: ramp("0a0e38 111a4e 1a2a66"),
    ink: 0x070820,
  },
  light: {
    sky: ramp("86bde2 95c7e7 a7d3ec bbdff0 cee9f2 e0f1ef eff6e8"),
    hatch: ramp("a7d3ec bbdff0 cee9f2"),
    core: ramp("f6b04a ffdf6e fff9d0"),
    petal: ramp("b4c0da d6dce9 f0ece8 fffcf4"),
    rose: ramp("b4c0da d6dce9 f0ece8"),
    lit: ramp("a08048 bb9a52 d2b45e e4cb72 f1df90 f9edb0 fff8d2"),
    blue: ramp("8e86b2 ada3c4 cdbecb e8d7cb f7e9d0 fffaea"),
    house: ramp("747eac 8e97bf aab0cd c6c8d8 dedbde f2eae0"),
    house2: ramp("a07c94 bd97a0 d8b4aa ecd0b8 f8e4ca fff5e2"),
    stone: ramp("8d88ae aea8c2 cdc5ce e6ded6 f8f2e2"),
    roof: ramp("7e4452 a65b52 c97c5c e4a074 f6c698"),
    awn: ramp("b5651c d68620 eea82c fac542 ffda62 ffea90 fff8c8"),
    rim: ramp("8c4230 c4622a ea8c34 fbb856"),
    deck: ramp("7f4644 a4624a c5845a dda574 efc592 fbe0b4"),
    cool: ramp("8683ae a19ec0 bcb7cd d3cdd5 e6e0db f5f0e4"),
    warm: ramp("ab95a0 c6afa6 dcc7b2 ecdabf f7ead1 fff9e8"),
    door: ramp("20397a 2e5899 447ab6 6c9fce 9fc6e2 d2e6f0"),
    red: ramp("7c2c40 b04040 da6448 f49468"),
    shutter: ramp("1d5552 2c7664 48987a 7abb92 b4dab0"),
    slate: ramp("35528a 4c71a8 7098c4 9fc0dc cbe0ec"),
    wine: ramp("6a3448 8e4e58 b4746c d49e8a ecc8b0"),
    marble: ramp("8aa4b2 b4ccca daeadc fbfff4"),
    chair: ramp("74423a a2603e ca8748 e9b064 fad792"),
    glass: ramp("5a7ea2 80a7c0 aecfd8 dcecea f8fcf4"),
    pane: ramp("4f7098 7198b6 a6c8d4"),
    tree: ramp("28564c 38734c 53934c 79b250 a7cb5e d0e07e ecf0a8"),
    bark: ramp("56425e 785c6e 9c807e c2a690 e4ccac"),
    iron: ramp("2b2a4c 48486c 74748e a8a6b0"),
    smoke: ramp("c4cfdf d8dfe6 ecefec"),
    flower: ramp("c84a6e f08a8c ffd05a"),
    tower: ramp("9aa6c8 b4bdd4 cfd4de"),
    ink: 0x2c2846,
  },
};

// ---------------------------------------------------------------- brushwork

// One of three neighbouring tones per dash: most stay plain, so strokes read as strokes.
const dash = (across, along, len, seed, rate = 0.2) => {
  const col = Math.floor(across);
  const v = hash(col, Math.floor((along + hash(col, 3, seed) * len * 4) / (len * (0.7 + 0.6 * hash(col, 4, seed)))), seed + 1);
  return v < rate ? -1 : v > 1 - rate ? 1 : 0;
};
const tone = (r, i) => r[clamp(Math.round(i), 0, r.length - 1)];
const sway = (v, s, seed) => (noise(v / s, seed, 71) - 0.5) * 2;

// Fills the area between two row functions, column by column.
function fill(L, x0, x1, top, foot, color) {
  for (let x = Math.ceil(x0); x <= x1; x++)
    for (let y = Math.round(top(x)); y <= Math.round(foot(x)); y++) {
      const c = color(x, y);
      if (c !== undefined) L.set(x, y, c);
    }
}

// Rows of characters, one ink per character.
function stamp(L, rows, x, y, ink) {
  rows.forEach((row, j) => [...row].forEach((ch, i) => ink[ch] !== undefined && L.set(x + i, y + j, ink[ch])));
}

const seg = (x0, y0, x1, y1, dot) => {
  const n = Math.max(1, Math.round(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  for (let k = 0; k <= n; k++) dot(Math.round(lerp(x0, x1, k / n)), Math.round(lerp(y0, y1, k / n)));
};

// ---------------------------------------------------------------- sky

// [x, y, size, cycles, phase, warm core]. The upper left group follows the painting.
const STARS = [
  [131, 14, 3, 3, 0.1], [176, 33, 2, 4, 0.55, 1], [241, 15, 3, 3, 0.7], [214, 62, 3, 2, 0.3], [231, 42, 2, 4, 0.05],
  [186, 88, 2, 3, 0.8, 1], [203, 101, 1, 5, 0.4, 1], [231, 88, 1, 4, 0.9], [146, 48, 1, 5, 0.2], [160, 72, 2, 3, 0.45],
  [88, 21, 2, 3, 0.62, 1], [109, 52, 1, 4, 0.15], [66, 9, 1, 5, 0.33], [283, 29, 2, 4, 0.22, 1], [262, 45, 1, 5, 0.66],
  [318, 13, 2, 3, 0.36], [339, 52, 3, 2, 0.85], [372, 24, 1, 4, 0.5], [398, 56, 2, 3, 0.12, 1], [421, 22, 3, 2, 0.58],
  [455, 40, 1, 5, 0.75], [478, 14, 2, 4, 0.28, 1], [303, 47, 1, 4, 0.95], [205, 9, 1, 5, 0.81], [499, 33, 1, 4, 0.42],
];

function paintSky(P, night) {
  const f = new Uint32Array(N);
  const n = P.sky.length;
  const level = (x, y) => (y / 172) * (n - 0.5) + (noise(x / 52, y / 13, 11) - 0.5) * 1.5;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) f[y * W + x] = tone(P.sky, Math.floor(level(x, y)));
  // Short thick strokes that change direction from patch to patch and bend round each star.
  for (let gy = 0; gy < 40; gy++)
    for (let gx = 0; gx < 66; gx++) {
      const x = gx * 8 + hash(gx, gy, 21) * 8 - 4;
      const y = gy * 5 + hash(gx, gy, 22) * 5;
      const h = hash(gx, gy, 23);
      const shift = h < 0.36 ? -1 : h > 0.64 ? 1 : 0;
      if (!shift) continue;
      let a = night
        ? noise(x / 30, y / 24, 24) < 0.5 ? 1.25 + noise(x / 20, y / 20, 25) * 0.7 : -0.3 + noise(x / 20, y / 20, 26) * 0.6
        : (noise(x / 60, y / 34, 24) - 0.5) * 1.5;
      if (night)
        for (const [sx, sy, size] of STARS) if (Math.hypot(x - sx, y - sy) < 8 + size * 6) a = Math.atan2(y - sy, x - sx) + Math.PI / 2;
      const c = tone(P.sky, Math.floor(level(x, y)) + shift);
      const len = (night ? 4 : 7) + Math.floor(hash(gx, gy, 27) * (night ? 5 : 9));
      const steep = Math.abs(Math.sin(a)) > 0.7;
      for (let k = 0; k < len; k++) {
        const qx = Math.round(x + Math.cos(a) * k);
        const qy = Math.round(y + Math.sin(a) * k);
        put(f, qx, qy, c);
        if (k > 0 && k < len - 1) put(f, qx + (steep ? 1 : 0), qy + (steep ? 0 : 1), c);
      }
    }
  return f;
}

// ---------------------------------------------------------------- the lane

function paintLane(L, P, night) {
  // Church tower of the lane: belfry, balustrade and a small dome, as in the painting.
  const t = P.tower;
  stamp(L, [
    "......1......", "......1......", ".....111.....", "......1......", ".....122.....", "....11223....", "...1112233...", "...1112233...",
    "..111122333..", "..011112223..", "...1.12.23...", "...1.12.23...", "...1.12.23...", "...1112223...", "..011112233..", ".00111122233.", "..011112223..",
    "..0111.2223..", "..0111.2223..", "..011..2223..", "..0111.2223..", "..011112223..", "..011112223..", "..011122223..", ".00111222233.", "..011112223..",
    "..011112223..", "..01111.223..", "..01111.223..", "..011112223..", "..011112223..", "..011112223..", "..011112223..", "..011112223..", "..011112223..",
    "..011112223..", "..011112223..", "..011112223..", "..011112223..", "..011112223..", "..011112223..", "..011112223..", "..011112223..",
    ...Array(8).fill("..011112223.."),
  ], 178, 119, { 0: t[0], 1: t[0], 2: t[1], 3: t[2] });
  // Houses that close the lane, stepped and leaning on each other.
  const h = P.house;
  const far = line([[158, 163], [165, 164], [166, 158], [172, 157], [173, 162], [180, 161], [181, 166], [188, 165], [189, 159], [208, 160]]);
  fill(L, 156, 206, far, () => 197, (x, y) => tone(h, (night ? 1 : 2) + (y - far(x) < 1.5 ? 1 : 0) + dash(x / 2, y, 5, 101)));
  for (const [x, y, w, ht, on] of [[168, 166, 2, 3, 1], [176, 170, 2, 4, 0], [169, 178, 2, 4, 1], [177, 181, 3, 5, 1], [184, 172, 2, 3, 0], [185, 183, 2, 4, 1]])
    L.rect(x, y, w, ht, night ? (on ? P.glass[1] : P.pane[0]) : P.pane[0]);
}

// Right side of the lane. Every column has its own depth, so the roofs climb toward us.
const LANE_X = 6;
const LANE_HOUSES = [
  // from scale, to scale, height in meters, tone
  // The first one stands back from the far row, which leaves room for a cross street.
  [4.9, 6.9, 12.2, 0.8], [6.9, 9.3, 11.2, 1.3], [9.3, 12.1, 13.1, 0.7],
];
function paintLaneSide(L, P, night) {
  for (const [s0, s1, height, base] of LANE_HOUSES) {
    const top = (x) => py(height, (x - CX) / LANE_X) + sway(x, 5, s0 * 10) * 1.2;
    fill(L, px(LANE_X, s0), px(LANE_X, s1) + (s1 > 12 ? 5 : 0), top, (x) => py(0, (x - CX) / LANE_X), (x, y) => {
      const u = y - top(x);
      if (u < 1.2) return P.roof[3];
      if (u < 2.6) return P.roof[night ? 0 : 1];
      const lamp = night ? clamp((y - 150) / 60) * 1.4 : clamp((150 - y) / 60) * 0.8;
      return tone(P.house, base + (night ? 0 : 0.6) + lamp + dash(x / 2, y, 6, 111 + s0));
    });
  }
  // Chimneys stand on the roofs.
  for (const [x, w, ht, i] of [[209, 4, 9, 0], [222, 5, 11, 1], [236, 5, 11, 2]]) {
    const y = Math.round(py(LANE_HOUSES[i][2], (x + w / 2 - CX) / LANE_X)) - ht + 3;
    for (let j = 0; j < ht; j++) for (let k = 0; k < w; k++) L.set(x + k, y + j, tone(P.house2, (j < 2 ? 3 : 1.4) + (k > w - 2 ? 1 : 0) - (j === 2 ? 1 : 0)));
  }
  // Tall narrow windows, foreshortened to slits.
  for (const [x, y, w, ht, on] of [
    [204, 163, 1, 7, 1], [208, 141, 2, 8, 1], [210, 161, 2, 9, 0], [217, 134, 2, 10, 0], [222, 131, 2, 11, 1],
    [218, 158, 2, 10, 1], [224, 157, 2, 11, 0], [230, 105, 3, 15, 0], [238, 98, 3, 17, 1], [231, 136, 3, 14, 1], [239, 131, 3, 16, 0], [232, 165, 3, 14, 0], [239, 164, 3, 15, 1],
  ]) {
    for (let j = -1; j <= ht; j++) for (let i = -1; i <= w; i++) {
      const edge = i < 0 || i === w || j < 0 || j === ht;
      const skew = Math.round(-i * 0.5);
      L.set(x + i, y + j + skew, edge ? tone(P.house, night ? 0 : 1) : on && night ? P.glass[j < ht * 0.3 ? 3 : j > ht * 0.75 ? 1 : 2] : P.pane[i ? 1 : 0]);
    }
  }
}

// ---------------------------------------------------------------- windows and eaves

// Shutter leaf with slats; every leaf hangs a little differently.
function leaf(L, s, x, y, w, h, seed) {
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const frame = i === 0 || i === w - 1 || j === 0 || j === h - 1 || j === Math.round(h * 0.52);
      L.set(x + i, y + j, frame ? s[i === 0 ? 1 : 2] : s[(j + (seed & 1)) % 2 ? 3 : 1]);
    }
}

// A front-facing window. o: lit 0..3, l/r shutter offsets (undefined: none), shut, box, arch.
function pane(M, P, night, x, y, w, h, o = {}) {
  // Nothing on these walls was ever plumb: each window leans and tips by up to a pixel or two.
  const tip = (hash(x, y, 141) - 0.5) * 0.13;
  const lean = (hash(x, y, 142) - 0.5) * 0.06;
  const L = { set: (X, Y, c) => M.set(X + Math.round((Y - y) * lean), Y + Math.round((X - x) * tip), c) };
  const st = P.stone;
  const paint = o.paint ?? P.shutter;
  for (let i = -1; i <= w; i++) L.set(x + i, y - 2 + (o.arch && (i < 1 || i > w - 2) ? 1 : 0), st[i % 3 ? 3 : 2]);
  for (let j = -1; j < h; j++) { L.set(x - 1, y + j, st[j % 4 ? 2 : 3]); L.set(x + w, y + j, st[j % 5 ? 2 : 1]); }
  if (o.shut) {
    const half = Math.ceil(w / 2);
    leaf(L, paint, x, y - 1, half, h + 1, o.shut);
    leaf(L, paint, x + half, y - 1, w - half, h + 1, o.shut + 1);
  } else {
    const mid = x + Math.floor(w / 2) + (o.off ?? 0);
    for (let j = -1; j < h; j++)
      for (let i = 0; i < w; i++) {
        const bar = x + i === mid || j === -1 || (j > 0 && j % Math.max(4, Math.round(h / 3)) === 0);
        let c;
        if (night && o.lit) c = bar ? P.rim[1] : tone(P.glass, o.lit + (j < h * 0.35 ? 1 : 0) - (j > h * 0.8 ? 1 : 0) + (o.curtain && (i < 2 || i > w - 3) ? -1 : 0));
        else c = bar ? (night ? P.stone[1] : P.stone[4]) : tone(P.pane, 1 + ((i - j + 40) % 9 < 3 ? 1 : 0) - (j < 2 ? 1 : 0));
        L.set(x + i, y + j, c);
      }
  }
  const lw = Math.round(w * 0.55);
  if (o.l !== undefined) leaf(L, paint, x - lw - 1, y - 1 + o.l, lw, h + 1, 3 + o.l);
  if (o.r !== undefined) leaf(L, paint, x + w + 1, y - 1 + o.r, lw, h + 1, 4 + o.r);
  // Rain has streaked the plaster under the sill.
  for (let k = 0; k < 7; k++) for (const i of [0, w - 2]) if (hash(x + i, 1, 143) < 0.6) M.tint(x + i, y + h + 2 + k, st[0], 0.3 - k * 0.035);
  for (let i = -2; i <= w + 1; i++) { L.set(x + i, y + h, st[4]); L.set(x + i + (i > w - 1 ? -1 : 0), y + h + 1, st[1]); }
  if (o.box) {
    for (let i = -1; i <= w; i++) {
      L.set(x + i, y + h - 1, P.tree[2 + (i & 1)]);
      L.set(x + i, y + h - 2 - (hash(i, x, 5) < 0.4 ? 1 : 0), hash(i, x, 6) < 0.5 ? P.flower[1] : P.tree[4]);
      L.set(x + i, y + h, P.rim[1]);
      L.set(x + i, y + h + 1, P.rim[0]);
    }
  }
}

// Clay tiles on an eave: half-round ends, each bedded a little high or low.
function eave(L, P, x0, x1, y, thick, night) {
  for (let x = Math.ceil(x0), k = 0; x <= x1; k++) {
    const w = 3 + Math.floor(hash(k, x0, 121) * 2);
    const bump = hash(k, x0, 122) < 0.3 ? 1 : 0;
    for (let i = 0; i < w && x <= x1; i++, x++) {
      const top = Math.round(y(x)) - bump;
      const t = Math.max(3, Math.round(thick(x)));
      for (let j = 0; j < t + bump; j++) {
        const edge = i === w - 1;
        if (j === t + bump - 1) { L.set(x, top + j, P.roof[0]); continue; }
        L.set(x, top + j, tone(P.roof, (j === 0 ? 4 : j < t * 0.5 ? 3 : 2) - (edge ? 2 : i === 0 ? 0.6 : 0) - (night ? 0.4 : 0) + (hash(k, 5, x0) < 0.2 ? -1 : 0)));
      }
    }
  }
}

function chimney(L, P, x, y, w, h, lean = 0) {
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const cap = j < 2;
      if (cap && j === 0 && (i === 0 || i === w - 1)) continue;
      const course = (j % 3 === 2 && (i + (j >> 1)) % 3 > 0) ? -1 : 0;
      L.set(x + i + Math.round((lean * (h - j)) / h), y + j, tone(P.house2, cap ? 4 : 2.4 + (i > w * 0.6 ? 1 : i === 0 ? -1 : 0) + course));
    }
  for (const i of w > 6 ? [1, w - 3] : [Math.floor(w / 2) - 1]) { L.rect(x + i + lean, y - 3, 2, 3, P.roof[3]); L.set(x + i + lean, y - 3, P.roof[1]); }
}

// ---------------------------------------------------------------- houses across the square

const ROW_FOOT = line([[244, 218], [290, 219], [330, 218], [388, 219], [440, 218], [512, 219]]);

function wallFront(L, x0, x1, top, r, base, seed, light) {
  const left = (y) => x0 + sway(y, 26, seed) * 2.2;
  const right = (y) => x1 + sway(y, 31, seed + 1) * 2.2;
  for (let y = 40; y < 222; y++)
    for (let x = Math.ceil(left(y)); x <= right(y); x++) {
      if (y < top(x) || y > ROW_FOOT(x)) continue;
      let v = base + light(x, y) + dash((x + sway(y, 9, seed + 2)) / 2, y, 7, seed + 3, 0.15) + (noise(x / 13, y / 17, seed + 4) - 0.5) * 1.6;
      if (x - left(y) < 1.6) v -= 1;
      if (y - top(x) < 8) v -= 1; // shade under the eave
      if (ROW_FOOT(x) - y < 4) v -= 1; // damp footing
      L.set(x, y, tone(r, v));
    }
}

function paintRow(L, P, night) {
  // The café throws warm light on the near corner; the shop lights its own pavement.
  const cool = (x, y) => (night ? clamp((y - 130) / 80) * (x < 330 ? 1.6 : 0.8) : 0.4 + 0.9 * noise(x / 26, y / 30, 131));
  const T1 = line([[242, 62], [254, 59], [268, 61], [284, 65], [298, 64], [317, 59]]);
  const T2 = line([[314, 101], [325, 98], [337, 92], [349, 87], [356, 87], [368, 93], [379, 95], [390, 100]]);
  const T3 = line([[386, 104], [400, 105], [418, 109], [436, 111], [452, 109], [468, 105]]);
  const T4 = line([[464, 79], [478, 75], [492, 76], [512, 71]]);
  wallFront(L, 460, 516, T4, P.house2, night ? 1.4 : 2.6, 201, cool);
  wallFront(L, 311, 394, T2, P.blue, night ? 0.8 : 2.4, 211, cool);
  wallFront(L, 388, 467, T3, P.house2, night ? 1.8 : 3.4, 221, cool);
  wallFront(L, 244, 317, T1, P.house, night ? 1.2 : 3, 231, cool);

  chimney(L, P, 252, 42, 8, 18, 1);
  chimney(L, P, 298, 48, 6, 15);
  chimney(L, P, 334, 79, 6, 14);
  chimney(L, P, 423, 90, 9, 18, -1);
  chimney(L, P, 474, 60, 6, 15);
  eave(L, P, 463, 512, (x) => T4(x) - 2, () => 5, night);
  eave(L, P, 313, 392, (x) => T2(x) - 2, () => 5, night);
  eave(L, P, 384, 470, (x) => T3(x) - 3, () => 6, night);
  eave(L, P, 240, 320, (x) => T1(x) - 2, () => 5, night);

  // Corner house. No two windows share size, shutters or state.
  const w = (...a) => pane(L, P, night, ...a);
  w(253, 78, 7, 13, { lit: 0, l: 0, r: 1, paint: P.slate });
  w(277, 81, 9, 16, { shut: 1, paint: P.slate });
  w(301, 79, 7, 12, { lit: 2, l: 1, curtain: 1, paint: P.slate });
  w(256, 112, 9, 19, { lit: 2, l: 0, r: 0, curtain: 1, paint: P.slate });
  w(279, 116, 7, 17, { lit: 0, r: 1, box: 1, paint: P.slate });
  w(301, 113, 8, 19, { shut: 2, paint: P.slate });
  w(254, 153, 7, 15, { shut: 3, paint: P.slate });
  w(278, 151, 9, 18, { lit: 1, l: 1, r: 0, paint: P.slate });
  w(302, 154, 7, 14, { lit: 0 });
  // Its door, a shuttered shop and a low window.
  door(L, P, night, 252, 191, 11, P.door, 0);
  w(273, 187, 19, 20, { shut: 4, paint: P.slate });
  w(303, 192, 8, 12, { lit: 0 });

  // Blue gabled house.
  w(349, 101, 7, 9, { lit: 1, arch: 1 });
  w(327, 122, 9, 18, { lit: 0, l: 0, r: 0, paint: P.wine });
  w(365, 126, 8, 15, { lit: 3, l: 1, r: 0, box: 1, curtain: 1, paint: P.wine });
  w(329, 161, 7, 14, { shut: 5, paint: P.wine });
  w(365, 158, 10, 18, { lit: 0, r: 0, paint: P.wine });
  door(L, P, night, 345, 189, 13, P.wine, 1);
  w(325, 193, 10, 12, { lit: 2 });
  w(371, 192, 8, 13, { lit: 0, l: 0, paint: P.wine });
  vine(L, P);

  // Rooms over the shop.
  w(397, 123, 10, 18, { lit: 3, l: 0, r: 1, box: 1 });
  w(426, 127, 7, 15, { lit: 0, l: 1, r: 0 });
  w(449, 124, 9, 17, { shut: 6 });
  shop(L, P, night);

  w(476, 95, 9, 16, { lit: 0, l: 0, r: 0, paint: P.slate });
  w(500, 91, 8, 15, { shut: 7, paint: P.slate });
  w(475, 131, 8, 16, { lit: 1, r: 0, paint: P.slate });
  w(499, 129, 9, 17, { lit: 2, l: 0, paint: P.slate });
  w(473, 170, 9, 18, { lit: 0, l: 0, paint: P.slate });
  door(L, P, night, 494, 187, 13, P.red, 1);
}

// An old vine that has climbed from the pavement to the gable window.
function vine(L, P) {
  const stem = line([[96, 347], [112, 345], [130, 341], [150, 343], [170, 339], [190, 340], [218, 338]]);
  for (let y = 108; y < 219; y++) { L.set(stem(y), y, P.bark[1]); if (y > 170) L.set(stem(y) + 1, y, P.bark[2]); }
  for (let k = 0; k < 330; k++) {
    const y = 96 + Math.pow(hash(k, 1, 151), 0.85) * 112;
    const wide = 2 + 9 * noise(y / 13, 1, 152);
    const x = stem(y) + (hash(k, 2, 151) - 0.45) * 2 * wide;
    const c = tone(P.tree, 1.4 + hash(k, 3, 151) * 3);
    L.set(x, y, c);
    L.set(x + 1, y, c);
    if (hash(k, 4, 151) < 0.6) L.set(x + (k & 1), y + 1, tone(P.tree, 1 + hash(k, 3, 151) * 2));
  }
}

function door(L, P, night, x, y, w, r, arch) {
  const foot = Math.round(ROW_FOOT(x));
  for (let i = -2; i <= w + 1; i++) for (let j = y - 3 + (arch ? Math.round(Math.abs(i - w / 2 + 0.5) * 0.35) : 0); j < foot; j++) L.set(x + i, j, tone(P.stone, 2 + (hash(i < w / 2 ? 0 : 1, j >> 2, x) < 0.5 ? 1 : 0)));
  for (let i = 0; i < w; i++) for (let j = y; j < foot; j++) {
    const u = j - y;
    const rail = u === 6 || u === Math.round((foot - y) * 0.62) || i === Math.floor(w / 2);
    if (u < 5) L.set(x + i, j, night ? P.glass[i === Math.floor(w / 2) ? 0 : 1] : P.pane[i === Math.floor(w / 2) ? 0 : 2]);
    else L.set(x + i, j, tone(r, i === 0 || u === 5 ? 0 : rail ? 1 : 2));
  }
  L.set(x + Math.floor(w / 2) + 2, y + 15, P.core[1]);
  for (let i = -3; i <= w + 2; i++) { L.set(x + i, foot, P.stone[4]); L.set(x + i, foot + 1, P.stone[2]); }
}

// The shop at the corner of the square, still open at night.
function shop(L, P, night) {
  const g = P.glass;
  for (let x = 392; x <= 464; x++) {
    const lift = Math.round(sway(x, 14, 301) * 0.8);
    for (let y = 163; y < 218; y++) L.set(x, y + (y < 175 ? lift : 0), tone(P.door, y < 164 ? 5 : y < 166 ? 3 : y < 171 ? 2 : y < 172 ? 0 : 1));
    // Striped cloth under the fascia.
    for (let y = 172; y < 176; y++) if (y < 175 || x % 4 < 2) L.set(x, y + lift, [P.red[2], P.core[1], P.red[1], P.rim[2]][(x >> 2) % 4]);
  }
  // [x, y, w, h, paint]: door leaf, then five unequal panes as in the painting.
  for (const [x, y, w, h, kind] of [[410, 178, 11, 27, 0], [423, 178, 7, 27, 1], [432, 178, 13, 27, 2], [447, 178, 5, 27, 1], [454, 178, 8, 27, 0]]) {
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const bar = (kind !== 1 && i === Math.floor(w / 2)) || j === 9 || (j === 18 && kind === 0);
        let c;
        if (night) c = bar ? P.door[0] : kind === 1 ? tone(P.shutter, 2 + (j < 10 ? 1 : 0)) : tone(g, (kind === 2 ? 2.4 : 1.8) + (j < 9 ? 1 : 0) - (j > 21 ? 1 : 0));
        else c = bar ? P.door[4] : tone(P.pane, 1 + ((i - j + 60) % 11 < 4 ? 1 : 0) - (j < 3 ? 1 : 0));
        L.set(x + i, y + j, c);
      }
  }
  // Goods in the window: loaves, bottles, a hanging ham.
  const dark = night ? P.rim[0] : P.door[0];
  const warm = night ? P.rim[1] : P.rim[2];
  stamp(L, [".ww..www.", "wwwwwwwww"], 433, 203, { w: warm });
  stamp(L, [".d..d.", ".d..d.", "dd.ddd", "dd.ddd", "dd.ddd"], 411, 200, { d: dark });
  stamp(L, ["d", "d", "w", "w"], 437, 178, { d: dark, w: warm });
  stamp(L, ["d", "w", "w", "w"], 441, 178, { d: dark, w: warm });
  stamp(L, [".d.d.", "wd.dw", "wwdww"], 455, 202, { d: dark, w: warm });
  // Stall riser and the shop door, standing open.
  for (let x = 409; x <= 463; x++) for (let y = 206; y < 218; y++) L.set(x, y, tone(P.door, y === 206 ? 4 : (x - 409) % 13 === 0 || y === 216 ? 0 : 1));
  for (let y = 177; y < 219; y++) for (let x = 396; x < 408; x++) {
    const inside = x > 398;
    L.set(x, y, inside ? (night ? tone(g, 3 - (y > 196 ? 1 : 0) - (y > 209 ? 1 : 0) - (x > 405 ? 1 : 0)) : tone(P.door, 0 + (y > 208 ? 1 : 0))) : P.red[y % 9 === 0 ? 1 : 2]);
  }
  for (let x = 393; x <= 409; x++) { L.set(x, 218, P.stone[4]); L.set(x, 219, P.stone[2]); }
}

// ---------------------------------------------------------------- ground

const STONES = []; // big cobbles near the lamp, kept so their crowns can shimmer

// How much gaslight reaches a point of the ground, 0..1.
function lampLight(x, y) {
  const s = depth(y);
  if (s <= 0.5) return 0;
  const X = (x - CX) / s;
  const Z = FOCAL / s;
  const cafe = 1 / (1 + (Math.hypot(X + 2.6, (Z - 14.5) * 0.8) / 4.6) ** 2.6);
  const store = 0.75 / (1 + (Math.hypot((X - 21.6) * 0.75, (Z - 19.6) * 1.1) / 2.5) ** 2.6);
  return clamp(cafe * 1.05 + store);
}

function paintGround(L, P, night) {
  for (let y = 194; y < H; y++) for (let x = 0; x < W; x++) {
    // Even the joints warm up near the lamp.
    const light = night ? lampLight(x, y) + (noise(x / 11, y / 5, 431) - 0.5) * 0.16 : 0;
    L.set(x, y, night ? (light > 0.62 ? P.warm[2] : light > 0.4 ? P.warm[1] : light > 0.25 ? P.warm[0] : P.cool[0]) : P.cool[y > 236 ? 1 : 2]);
  }
  let y = 195;
  for (let row = 0; y < H + 8; row++) {
    const s = depth(y);
    const h = Math.max(1, Math.round(s / 7.2 + 0.3 * hash(row, 1, 401)));
    for (let x = -Math.floor(hash(row, 2, 401) * 9), k = 0; x < W; k++) {
      const w = Math.max(3, Math.round(h * (1.3 + 1.5 * hash(k, row, 402)) + 2));
      // Rows sag and rise with the worn square, and no stone is bedded level with the next.
      const yy = y + Math.round(sway(x, 47, 403 + (row >> 2)) * h * 0.8 + Math.sin(x / 70 + 1) * s * 0.07 + (h > 2 ? hash(k, row, 407) * 1.5 - 0.7 : 0));
      const mx = x + w / 2;
      const light = night ? lampLight(mx, yy) : 0;
      const hot = hash(k, row, 404) < (night ? light * 1.3 : 0.55);
      const r = hot ? P.warm : P.cool;
      const h2 = hash(k, row, 406);
      const v = (night ? (hot ? 0.9 + light * 3 : 1.2 + light * 1.5 + noise(mx / 40, yy / 14, 405)) : 2.5 + noise(mx / 36, yy / 12, 405) * 1.8) + (h2 < 0.22 ? -1 : h2 > 0.82 ? 0.8 : 0);
      const gleam = 1 + Math.floor(hash(k, row, 408) * 2);
      if (night && hot && light > 0.3 && w > 6 && hash(k, row, 409) < 0.5) STONES.push([x + gleam + 1, yy, w - 3 - 2 * gleam, tone(r, v + 1), tone(r, v + 2), hash(k, row, 410)]);
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w - 1; i++) {
          const rim = i === 0 || i === w - 2;
          if (h > 2 && rim && (j === 0 || (j === h - 1 && h > 3))) continue;
          let q = v;
          if (h > 2) {
            if (j === h - 1) q -= 1.2;
            else if (j < Math.max(1, h * 0.4) && i >= gleam && i < w - 1 - gleam) q += 1;
            if (i === w - 2) q -= 0.6;
          }
          L.set(x + i, yy + j, tone(r, q));
        }
      x += w;
    }
    y += h + (h > 1 ? 1 : hash(row, 5, 401) < 0.35 ? 1 : 0);
  }
  // The gutter: long pale slabs laid from the lane to where we stand.
  for (const [X, w] of [[1.5, 0.42]]) {
    let yy = 199;
    for (let k = 0; yy < H; k++) {
      const len = Math.max(3, Math.round(depth(yy) * (0.25 + 0.2 * hash(k, 8, 413))));
      for (let j = 0; j < len - 1; j++) {
        const s = depth(yy + j);
        const x0 = px(X, s) + sway(yy + j, 13, 411) * 1.3;
        const x1 = px(X + w, s) + sway(yy + j, 11, 412) * 1.3;
        for (let x = Math.round(x0); x <= x1; x++) {
          const light = night ? lampLight(x, yy + j) : 0;
          const r = light > 0.02 + 0.4 * hash(k, 9, 413) ? P.warm : P.cool;
          L.set(x, yy + j, tone(r, (night ? 1.7 + light * 2.4 : 4) + (hash(k, 7, 413) < 0.4 ? -1 : 0) + (x - x0 < 1 ? 1 : 0) + (x > x1 - 1 ? -1 : 0)));
        }
      }
      yy += len;
    }
  }
  // Raised pavement in front of the houses.
  for (let x = 246; x < W; x++) {
    const y0 = Math.round(ROW_FOOT(x));
    const light = night ? lampLight(x, y0 + 3) : 0;
    for (let j = 0; j < 6; j++) {
      const joint = (x + Math.floor(hash(Math.floor(x / 13), 3, 421) * 5)) % 13 === 0;
      const r = light > 0.34 ? P.warm : P.cool;
      L.set(x, y0 + j, tone(r, (night ? 2 + light * 2.6 : 4) + (j === 4 ? 1 : 0) + (j === 5 ? -2 : 0) - (joint && j < 5 ? 1 : 0) - (j === 0 ? 1 : 0) + (hash(Math.floor(x / 13), 4, 421) < 0.3 ? -1 : 0)));
    }
  }
}

// ---------------------------------------------------------------- café

const wallS = (x) => (CX - x) / -WALL;
const EAVES = (x) => py(10.7, wallS(x)) + sway(x, 13, 501) * 1.6 + Math.sin(((x - 36) / 80) * Math.PI) * 3;
const HANG = 8; // the awning meets the wall at this height
const DROP = 2.25;
const slope = DROP / (LIP - WALL);
const awnC = HANG - EYE + slope * WALL;
const awnS = (x, y) => (HZ - y + slope * (x - CX)) / awnC;
const rimY = (x) => py(HANG - slope * ((x - CX) / NEAR - WALL), NEAR) + sway(x, 22, 503) * 1.2 + Math.sin(((x - 36) / 118) * Math.PI) * 3;

function paintCafe(L, P, night) {
  const x0 = px(WALL, NEAR);
  const xb = px(WALL, BACK);
  const xc = px(-1.4, BACK);

  // Side of the back house along the lane, a sliver.
  fill(L, xc, px(-1.4, 3.4), (x) => py(13.4, Math.max(3.4, (CX - x) / 1.4)), (x) => py(0, Math.max(3.4, (CX - x) / 1.4)), (x, y) => tone(P.house, (night ? 0.4 : 0.8) + dash(x, y, 6, 511) * 0.6));

  // Back house above the awning.
  const topC = line([[92, 88], [106, 86], [122, 88], [138, 91], [xc + 1, 88]]);
  fill(L, 92, xc, topC, () => 211, (x, y) => tone(P.blue, (night ? 1.7 : 2.6) + clamp((y - 112) / 20) * 0.9 - (y - topC(x) < 7 ? 1 : 0) + dash((x + sway(y, 9, 512)) / 2, y, 6, 513)));
  chimney(L, P, 144, 72, 7, 18, 1);
  chimney(L, P, 110, 73, 6, 14);
  eave(L, P, 90, xc + 2, (x) => topC(x) - 3, () => 5, night);
  pane(L, P, night, 122, 97, 7, 13, { lit: 0, l: 0, r: 1, paint: P.slate });
  pane(L, P, night, 143, 99, 7, 15, { lit: 1, l: 1, r: 0, curtain: 1, paint: P.slate });

  // The long wall: every pixel knows its depth and height, so all openings recede correctly.
  for (let x = Math.ceil(x0); x <= xb; x++) {
    const s = wallS(x);
    const z = FOCAL / s;
    const top = EAVES(x);
    const foot = py(0, s) + sway(x, 11, 521) * 0.8;
    for (let y = Math.round(top); y <= foot; y++) {
      const Y = (HZ - y) / s + EYE;
      const under = Y < HANG;
      let c;
      if (under) {
        const d = Math.hypot((z - FOCAL / LAMP.s) * 0.62, Y - 4.4);
        const v = (night ? 6.3 - d * 0.62 : 5.2 - d * 0.34) + dash((x + sway(y, 7, 522)) / 2, y, 8, 523) * 0.8 - clamp((Y - HANG + 1.1) / 1.1) * 2.4 - (Y < 0.5 ? 1.4 : 0);
        c = tone(P.lit, v);
      } else {
        const bounce = night ? clamp(1 - (Y - HANG) / 1.6) * 1.4 : 0;
        const v = (night ? 2.3 : 3.8) + bounce - ((top + s * 0.32 > y) ? 1.4 : 0) + dash((x + sway(y, 7, 524)) / 2, y, 8, 525);
        c = tone(P.blue, v);
      }
      L.set(x, y, c);
    }
  }
  chimney(L, P, 60, 28, 7, 24, 1);
  eave(L, P, x0 - 3, xb + 1, (x) => EAVES(x) - 3, (x) => wallS(x) * 0.3, night);
  sideWindow(L, P, night, 12.05, 13.0, 8.5, 10.0, { l: 0.52, r: 0.5 });
  sideWindow(L, P, night, 15.0, 16.1, 8.45, 9.95, { lit: 2, l: 0.62, r: 0.6 });
  sideWindow(L, P, night, 19.4, 20.8, 8.5, 9.9, { l: 0.85, r: 0.85 });

  // Under the awning: the way in, the big café window, a second door and a small window.
  sideWindow(L, P, night, 13.2, 14.5, 0.02, 2.75, { door: 1, lit: 3 });
  sideWindow(L, P, night, 16.3, 18.6, 0.95, 2.95, { lit: 3, bars: 3, red: 1 });
  sideWindow(L, P, night, 20.0, 21.4, 0.02, 2.7, { door: 1, lit: 2, shutDoor: 1 });
  sideWindow(L, P, night, 23.0, 25.4, 1.0, 2.7, { lit: 2, bars: 2, red: 1 });

  // A slate by the corner with the evening's dishes.
  for (let x = 40; x <= 49; x++) for (let y = 186; y <= 206; y++) {
    const u = y - 186 + Math.round((x - 40) * 0.05);
    const frame = x < 41 || x > 48 || u < 1 || u > 19;
    const chalk = !frame && u > 2 && u % 3 === 1 && x < 47 - (hash(u, 3, 526) * 4) && x > 41;
    L.set(x, y, frame ? P.rim[1] : chalk ? P.stone[4] : P.pane[0]);
  }

  // The wall that closes the terrace, with its orange lit window.
  fill(L, xb - 1, xc, () => 132, () => 210, (x, y) => tone(P.lit, (night ? 4.6 : 4) - Math.hypot(x - 116, (y - 172) * 0.7) / 26 + dash((x + sway(y, 7, 531)) / 2, y, 6, 532) * 0.8 - (y > 206 ? 1.2 : 0) - (x - xb < 2 ? 1 : 0)));
  for (let j = 0; j < 24; j++) for (let i = 0; i < 20; i++) {
    const frame = i === 0 || i === 19 || j === 0 || j === 23;
    const bar = i === 6 || i === 13 || j === 8 || j === 16;
    L.set(127 + i, 178 + j - (i > 9 ? 1 : 0), frame ? P.red[1] : bar ? P.rim[1] : night ? tone(P.glass, 2.4 - (j > 15 ? 1 : 0) + (j < 8 ? 0.8 : 0)) : tone(P.pane, 1 + ((i - j + 40) % 8 < 3 ? 1 : 0)));
  }

  paintEnd(L, P, night, x0);
  paintDeck(L, P, night);
}

// Openings on the long wall. Shutters fold back flat against it.
function sideWindow(L, P, night, z0, z1, y0, y1, o) {
  const at = (z) => FOCAL / z;
  const xl = px(WALL, at(z0 - (o.l ?? 0) - 0.1));
  const xr = px(WALL, at(z1 + (o.r ?? 0) + 0.1));
  const pitch = 3 / at((z0 + z1) / 2);
  for (let x = Math.ceil(xl); x <= xr; x++) {
    const s = wallS(x);
    const z = FOCAL / s;
    const yt = Math.round(py(y1, s) + sway(x, 6, z0 * 9) * 0.5);
    const yb = Math.round(py(y0, s));
    const inside = z >= z0 && z <= z1;
    for (let y = yt - 1; y <= yb; y++) {
      const Y = (HZ - y) / s + EYE;
      const u = (z - z0) / (z1 - z0);
      if (!inside) {
        const slat = frac((Y - y0) / pitch) < 0.42;
        const edge = y < yt + 1 || y > yb - 2;
        if (o.l !== undefined && z < z0 && z > z0 - o.l) L.set(x, y + 1, P.shutter[edge ? 2 : slat ? 1 : 3]);
        else if (o.r !== undefined && z > z1 && z < z1 + o.r) L.set(x, y - 1, P.shutter[edge ? 1 : slat ? 0 : 2]);
        else if (o.door || o.red) L.set(x, y, o.red ? P.red[1] : P.rim[1]);
        continue;
      }
      const t = (y - yt) / (yb - yt);
      if (y <= yt) L.set(x, y, o.door || o.red ? P.rim[1] : P.stone[1]);
      else if (o.door) {
        if (o.shutDoor) L.set(x, y, tone(P.rim, (t < 0.2 ? 3 : 2) - (u > 0.42 && u < 0.6 ? 1 : 0) - (Math.abs(t - 0.62) < 0.02 ? 1 : 0)));
        else L.set(x, y, t < 0.17 ? tone(P.glass, night ? 3 : 2) : night ? tone(P.glass, 3.3 - t * 1.6 - (u < 0.25 ? 1 : 0)) : tone(P.lit, 1.6 + t - (u < 0.3 ? 1 : 0)));
      } else {
        const bars = o.bars ?? 2;
        const bar = frac(u * bars) < 0.16 && u > 0.1;
        const cross = Math.abs(t - 0.36) < 0.025 || Math.abs(t - 0.7) < 0.02;
        if (night && o.lit) L.set(x, y, bar || cross ? P.rim[1] : tone(P.glass, o.lit + (t < 0.36 ? 1 : 0) - (t > 0.8 ? 1 : 0)));
        else L.set(x, y, bar || cross ? P.stone[night ? 2 : 4] : tone(P.pane, (night ? 0.6 : 0.8) + (frac(u * 2 - t * 2) < 0.4 ? 1 : 0)));
      }
    }
    if (!o.door && inside) { L.set(x, yb + 1, o.red ? P.rim[2] : P.stone[4]); L.set(x, yb + 2, o.red ? P.rim[0] : P.stone[1]); }
  }
}

// The end of the café house that faces us, with the blue shop doorway from the painting's edge.
function paintEnd(L, P, night, x0) {
  const top = line([[-2, -1], [10, 4], [22, 7], [38, 12]]);
  const edge = (y) => x0 + sway(y, 25, 541) * 0.8;
  const foot = line([[0, 246], [18, 245], [40, 245]]);
  for (let y = 0; y < 248; y++)
    for (let x = 0; x <= edge(y); x++) {
      if (y < top(x) || y > foot(x)) continue;
      const v = (night ? 1.3 : 2.4) + noise(x / 14, y / 22, 542) * 0.8 - (y - top(x) < 9 ? 1 : 0) + (edge(y) - x < 2 ? 1 : 0) + dash((x + sway(y, 8, 543)) / 2, y, 8, 544);
      L.set(x, y, tone(P.blue, v));
    }
  eave(L, P, 0, x0 + 3, (x) => top(x) - 4, () => 6, night);
  pane(L, P, night, 9, 34, 11, 25, { lit: 0, l: 0, r: 1 });
  pane(L, P, night, 10, 89, 10, 24, { lit: 2, l: 1, r: 0, box: 1, curtain: 1 });
  // Doorway: cornice, pilaster with a sunk panel, tall glazed door with a red edge.
  const d = P.door;
  for (let y = 144; y < 247; y++)
    for (let x = 0; x <= 34; x++) {
      const u = y - 144 + Math.round(x * 0.06);
      const reach = u < 3 ? 34 : u < 7 ? 32 : u < 10 ? 33 : u < 13 ? 30 : 28;
      if (x > reach || y > foot(x)) continue;
      let v;
      if (u < 13) v = [5, 4, 3, 2, 2, 3, 1, 4, 3, 2, 1, 1, 0][u] - (x > reach - 2 ? 1 : 0);
      else if (x >= 18) v = 2.4 + (x === 18 ? 1.6 : x > 26 ? -1.4 : 0) + (x > 20 && x < 25 && u > 20 && u < 82 ? (x === 21 ? -1.6 : x === 24 ? 1 : -0.4) : 0) + (u > 86 ? -0.8 : 0) + dash(x / 2, y, 11, 545) * 0.7;
      else v = 1;
      L.set(x, y, tone(d, v));
    }
  for (let y = 164; y < 240; y++)
    for (let x = 0; x < 17; x++) {
      const arch = 164 + Math.round(((x - 3) / 14) ** 2 * 7);
      if (y < arch) continue;
      const frame = y < arch + 2 || x > 14;
      const bar = y === 186 || y === 211;
      if (frame || bar) L.set(x, y, P.red[frame && x > 15 ? 1 : 2]);
      else if (y > 228) L.set(x, y, tone(d, 1 + (y === 229 ? 2 : 0)));
      else L.set(x, y, night ? tone(P.lit, 4.6 + (y > 211 ? 1.4 : y > 186 ? 0.6 : -0.6) + dash(x / 2, y, 9, 546)) : tone(P.pane, 1 + ((x - y + 300) % 17 < 6 ? 1 : 0)));
    }
}

function paintDeck(L, P, night) {
  const d = P.deck;
  const yn = py(0, 21);
  for (let y = 210; y <= yn + 4; y++) {
    const s = depth(Math.min(y, yn));
    const xl = px(WALL, s) - 1;
    const xr = px(-0.6, s) + sway(y, 6, 551);
    for (let x = Math.round(xl); x <= xr; x++) {
      if (y > yn) {
        // The front board, hatched as in the painting.
        L.set(x, y, y > yn + 3 ? P.ink : tone(d, (x + y) % 3 ? 1.4 : 2.6));
        continue;
      }
      const X = (x - CX) / s;
      const light = night ? lampLight(x, y) : 0.55;
      const board = Math.floor((X + 7) * 2.3);
      const gap = frac((X + 7) * 2.3) < 1.1 / (s / 2.3);
      let v = 1.6 + light * 2.8 + (hash(board, 3, 552) < 0.35 ? -0.8 : hash(board, 3, 552) > 0.75 ? 0.7 : 0) + dash(board, y, 5, 553) * 0.6;
      if (gap) v -= 1.2;
      if (X < WALL + 0.5) v -= 0.8;
      if (y > yn - 1) v += 1;
      L.set(x, y, tone(d, v));
    }
  }
}

function paintAwning(L, P, night) {
  const a = P.awn;
  for (let x = 34; x <= 168; x++)
    for (let y = 55; y <= 170; y++) {
      const s = awnS(x, y);
      const X = (x - CX) / s;
      const t = (X - WALL) / (LIP - WALL);
      if (s < BACK || t < 0 || t > 1.005) continue;
      if (x <= 154 && y < rimY(x)) continue;
      if (x > 154 && s > NEAR) continue;
      // Light pools round the lamp in stepped rings; strokes run down the slope of the cloth.
      const Z = FOCAL / s;
      const d = Math.hypot((Z - FOCAL / LAMP.s) * 0.5, (X + 3.9) * 0.9);
      const seam = Math.abs(frac(Z / 3.1) - 0.5) < 0.035 * (s / 12);
      const along = x * 0.9 + y * 0.42;
      const across = y - x * 0.42;
      let v = (night ? 6.3 - d * 0.78 : 5.2 - d * 0.35) + dash((across + sway(along, 16, 561) * 1.5) / 1.5, along, 9, 562) * 0.85;
      if (seam) v -= 1;
      if (t < 0.06) v -= 1.4;
      L.set(x, y, tone(a, v));
    }
  // Rolled near edge: orange cloth over an iron rail.
  for (let x = 35; x <= 154; x++) {
    const y = Math.round(rimY(x));
    const k = x < 60 ? 5 : x < 110 ? 4 : 3;
    for (let j = 0; j < k; j++) L.set(x, y - k + j, tone(P.rim, j === 0 ? 3 : j === k - 1 ? 1 : 2 + (dash(x / 4, 0, 1, 571) > 0 ? 1 : 0)));
    L.set(x, y, P.rim[0]);
  }
  // Iron stays from the wall to the edge, which hold the cloth up.
  const stay = (x, y) => L.set(x, y, P.iron[night ? 0 : 1]);
  seg(56, 58, 98, 90, stay);
  seg(103, 86, 143, 113, stay);
}

// ---------------------------------------------------------------- drawing over a frame

let clip = null; // when set, only pixels it accepts are drawn
const dot = (f, x, y, c) => {
  x = Math.floor(x);
  y = Math.floor(y);
  if (x >= 0 && y >= 0 && x < W && y < H && (!clip || clip(x, y))) f[y * W + x] = c;
};
const bar = (f, x, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) dot(f, x + i, y + j, c); };
const rule = (f, x0, y0, x1, y1, c) => seg(x0, y0, x1, y1, (x, y) => dot(f, x, y, c));

// Draws rows from their foot: (x, y) is the middle of the bottom row. Scale drops rows evenly.
function cut(f, rows, x, y, ink, flip = false, scale = 1) {
  const w = rows[0].length;
  const hh = Math.round(rows.length * scale);
  const ww = Math.round(w * scale);
  const x0 = Math.round(x) - (ww >> 1);
  for (let j = 0; j < hh; j++)
    for (let i = 0; i < ww; i++) {
      const row = rows[Math.floor((j + 0.5) / scale)];
      const at = Math.floor((i + 0.5) / scale);
      const c = ink[row?.[flip ? w - 1 - at : at]];
      if (c !== undefined) dot(f, x0 + i, y - hh + 1 + j, c);
    }
}

// Clothes are chosen in daylight colors. At night the gaslight decides how much of them is left.
const cloth = (night, c, light) => {
  if (!night) return c;
  const l = Math.round(clamp(light) * 4) / 4;
  const k = [lerp(0.4, 1.02, l), lerp(0.46, 0.88, l), lerp(0.82, 0.64, l)];
  const ch = (n, m, lift) => Math.min(255, Math.round(((c >> n) & 255) * m + lift * (1 - l))) << n;
  return ch(16, k[0], 6) | ch(8, k[1], 9) | ch(0, k[2], 26);
};
const dress = (night, look, light) => Object.fromEntries(Object.entries(look).map(([k, c]) => [k, cloth(night, c, light)]));

const SKIN = { s: 0xf0c49c, S: 0xd09a78 };
const LOOKS = {
  // k eye, h hat, j hair, c coat, C its shade, w shirt, t trousers, T their shade, b boots, a shawl, A its shade, B skirt shade
  waiter: { ...SKIN, j: 0x2c2230, k: 0x2c2230, K: 0x3a2630, w: 0xfbfbee, W: 0xb9c6cc, b: 0x2a2438, a: 0xf4f6e8, A: 0xb4c4c8, t: 0x39344f, T: 0x2a263c },
  gent: { ...SKIN, k: 0x3a2630, h: 0xe9c66a, H: 0x7c3b34, j: 0x4a3230, c: 0x3f5f9a, C: 0x2d4272, w: 0xf4ecd8, t: 0x5c6c9c, T: 0x424e78, b: 0x33283a },
  lady: { ...SKIN, k: 0x3a2630, h: 0xfaf0c4, H: 0xd98a4a, j: 0x7a4630, a: 0xe8b84a, A: 0xb8823a, b: 0xf0dc9a, B: 0xc4a468, q: 0x40304a },
  worker: { ...SKIN, k: 0x3a2630, h: 0x3d3a5c, H: 0x2c2846, j: 0x3a2a30, c: 0x8a5a3c, C: 0x64402f, w: 0xc4583c, t: 0x46567e, T: 0x343f60, b: 0x33283a },
  redwoman: { ...SKIN, k: 0x3a2630, h: 0xf6f0de, H: 0xd6cabc, j: 0x4a3230, a: 0xc8483c, A: 0x92303a, b: 0x5a4f86, B: 0x423a66, q: 0x30283e },
  bluewoman: { ...SKIN, k: 0x3a2630, h: 0x4a6aa8, H: 0x344c80, j: 0xa86a3a, a: 0x4f8f86, A: 0x376a66, b: 0x8a5478, B: 0x683e5e, q: 0x30283e },
  oldman: { ...SKIN, k: 0x3a2630, h: 0x5a4a3c, H: 0x3e322c, j: 0xe4e0d4, c: 0x54688c, C: 0x3c4a68, w: 0xe4e0d4, t: 0x7a6450, T: 0x5a4a40, b: 0x33283a, m: 0x8a4a2c },
  dark: { ...SKIN, k: 0x3a2630, h: 0x2c2846, H: 0x211d36, j: 0x2a2030, c: 0x3a3658, C: 0x2a2744, w: 0xd8d0c0, t: 0x4a4258, T: 0x352f46, b: 0x241f30 },
  green: { ...SKIN, k: 0x3a2630, h: 0x4a5c3c, H: 0x35442e, j: 0x5a3a2c, c: 0x5a7a4c, C: 0x40593a, w: 0xf0e4c8, t: 0x6a5648, T: 0x4c3e38, b: 0x33283a },
  seller: { ...SKIN, k: 0x3a2630, h: 0xfdf8ea, H: 0xd4cede, j: 0x8a5a34, a: 0x5478b4, A: 0x3c5688, b: 0xf4ecdc, B: 0xc8bccc, q: 0x40304a },
};

// Side views, walking right. The legs and skirts below them are drawn by the gait.
const MAN = [
  "...hhhh...", "...hhhh...", "...HHHH...", ".hhhhhhhh.", "...jsks...", "...jsssS..", "...jsss...", "....ss....",
  "..cccww...", ".cccccwc..", ".ccccccc..", ".ccccccc..", ".Cccccc...", ".Cccccc...", ".Ccccccc..", ".CCcccCc..", ".CCccCcc..",
];
const WOMAN = [
  "...hhhh...", "..hhhhhh..", "..HHHhhhh.", "..jjsks...", "..jjsssS..", "..jjsss...", "...jss....", "..aaaaa...",
  ".aaaaaaa..", ".Aaaaaaa..", ".AAaaaaa..", ".AAAaaA...", "..Bbbbb...",
];
const WAITER = [
  "...jjjj...", "..jjjjjj..", "..jjsssj..", "..jssKss..", "..jssssS..", "...sskk...", "...ssss...", "...wwkw...",
  "..wwwwwww.", ".Wwwwwwww.", ".WWwwwwww.", ".WWwwwwww.", ".WWwwwwww.", "..Wwwwwww.", "..Wwwwwww.", "..kkkkkkk.", "..Aaaaaaa.",
];

// Walks a person along a world path. A planted foot keeps its place in the world until it lifts,
// so nothing slides. o.d is the distance walked in meters.
const STRIDE = 1.2;
const PLANT = 0.58;
function track(points) {
  const legs = points.slice(1).map(([X, Z], i) => ({ a: points[i], b: [X, Z], len: Math.hypot(X - points[i][0], Z - points[i][1]) }));
  const total = legs.reduce((n, l) => n + l.len, 0);
  const at = (d) => {
    let l = legs[0];
    for (const next of legs) { l = next; if (d <= next.len || next === legs.at(-1)) break; d -= next.len; }
    const u = d / l.len;
    const s = FOCAL / lerp(l.a[1], l.b[1], u);
    return { x: px(lerp(l.a[0], l.b[0], u), s), y: py(0, s), s };
  };
  return { total, at };
}

function shadow(f, S, x, y, w) {
  // By day the sun stands behind our right shoulder; at night the lamp pushes shadows away from it.
  const push = S.night ? clamp((x - LAMP.x) / 60, -1, 1) * w * 0.5 : -w * 0.5;
  for (let j = -1; j <= 1; j++) for (let i = -w; i <= w; i++) {
    const X = Math.round(x + push + i);
    if (Math.abs(i) / w + Math.abs(j) * 0.35 > 1 || (clip && !clip(X, Math.round(y) + j))) continue;
    blend(f, X, Math.round(y) + j, S.P.cool[0], S.night ? 0.5 : 0.42);
  }
}

function walk(f, S, look, rows, path, d, o = {}) {
  const { night } = S;
  const c = path.at(d);
  const ahead = path.at(d + 0.2);
  const dir = o.dir ?? (ahead.x >= c.x ? 1 : -1);
  const size = (o.size ?? 1.72) * c.s;
  const scale = size / 25;
  const light = o.light ?? (night ? lampLight(c.x, c.y) * 1.1 + 0.22 : 1);
  const ink = dress(night, LOOKS[look], light);
  const still = o.still;
  const y = Math.round(c.y);
  const x = Math.round(c.x);
  const feet = [0.5, 0].map((half) => {
    const g = frac(d / STRIDE + half);
    if (still) return { x: x + (half ? -1 : 1), y, lift: 0 };
    const planted = g < PLANT;
    const u = (g - PLANT) / (1 - PLANT);
    const rel = STRIDE * (planted ? PLANT / 2 - g : lerp(-PLANT / 2, PLANT / 2, smooth(0, 1, u)));
    const at = path.at(d + rel);
    return { x: Math.round(at.x), y: Math.round(at.y) - (planted ? 0 : Math.round(Math.sin(Math.PI * u) * size * 0.075)), lift: planted ? 0 : Math.sin(Math.PI * u) };
  });
  shadow(f, S, c.x, y, Math.max(3, Math.round(size * 0.26)));
  const bob = still ? 0 : Math.round(0.5 - 0.5 * Math.cos(TAU * 2 * (d / STRIDE - PLANT / 2 + 0.25)));
  const hipY = y - Math.round(size * 0.4) - bob + 1;
  const long = rows === WOMAN;
  const thick = size > 17 ? 2 : 1;
  feet.forEach((foot, k) => {
    const shoe = long ? ink.q : ink.b;
    if (!long) {
      const kx = (x + foot.x) / 2 + dir * (0.4 + 1.6 * foot.lift) * scale;
      const ky = (hipY + foot.y) / 2;
      const c2 = k ? ink.t : ink.T;
      const put2 = (a, b) => { for (let i = 0; i < thick; i++) dot(f, a - (dir > 0 ? thick - 1 : 0) + i, b, c2); };
      seg(x, hipY - 1, kx, ky, put2);
      seg(kx, ky, foot.x, foot.y - 1, put2);
    }
    for (let i = size > 17 ? -1 : 0; i <= (size > 12 ? 1 : 0); i++) dot(f, foot.x + dir * i, foot.y, shoe);
  });
  const top = hipY - 1;
  if (long || rows === WAITER) {
    // Cloth hangs from the hips and is pushed forward by the leading knee.
    const n = Math.round(size * (long ? 0.46 : 0.27));
    const y0 = y - Math.round(size * 0.48) - bob + 1;
    const lead = Math.max(...feet.map((q) => (q.x - x) * dir));
    const lag = Math.min(...feet.map((q) => (q.x - x) * dir));
    for (let j = 0; j < n; j++) {
      const u = j / (n - 1);
      const back = Math.round(lerp(-2.6 * scale, long ? Math.min(-4 * scale, lag * 0.8 - 1) : -2 * scale, u));
      const front = Math.round(lerp(2.6 * scale, Math.max(3.4 * scale, lead * (long ? 0.85 : 0.75) + 1), u));
      for (let i = back; i <= front; i++) {
        const fold = i === back || (u > 0.25 && i === Math.round(lerp(0, lag * 0.5, u))) || (i === front - 1 && u > 0.5 && long);
        dot(f, x + dir * i, y0 + j, rows === WAITER ? (fold ? ink.A : ink.a) : fold ? ink.B : ink.b);
      }
    }
    cut(f, rows, x, y0 - 1 + (rows === WAITER ? 0 : 1), ink, dir < 0, rows === WAITER ? 1 : scale);
  } else cut(f, rows, x, top + Math.round(scale), ink, dir < 0, scale);
  const shoulder = y - Math.round(size * 0.71) - bob + (rows === WAITER ? 1 : 0);
  if (!o.arms) {
    // The near arm swings against the near leg.
    const swing = still ? 0 : clamp(((feet[0].x - x) * dir) / (5 * scale), -1, 1) * 2.6 * scale;
    const hx = Math.round(x + dir * swing);
    const hy = shoulder + Math.round(size * 0.25);
    const sleeve = long ? ink.A : ink.C;
    seg(x - dir, shoulder, hx, hy - 1, (a, b) => { dot(f, a, b, sleeve); if (thick > 1) dot(f, a - dir, b, sleeve); });
    dot(f, hx, hy, ink.s);
    if (thick > 1) dot(f, hx - dir, hy, ink.S);
  }
  return { x, y, dir, scale, shoulder, ink, light };
}

// ---------------------------------------------------------------- furniture

const CHAIR_BIG = [
  ".ooo..........", "oo.oo.........", "o...o.........", "o.d.o.........", "o.d.o.........", "o.d.oo........", "oo.d.o........", ".o.d.o........",
  ".oo..o........", "..oooo........", "..o..osssss...", "..oosssssssss.", "...OOOOOOOOOOO", "...o.d...d..o.", "...o.d...d..o.", "..oo.d...d..o.",
  "..o..ddddd..o.", "..o..d...d..o.", "..o..d...d..oo", ".oo..d...d...o", ".o...........o", ".o...........o",
];
const CHAIR = [
  ".oo.......", "o..o......", "o.do......", "o.do......", "o..oo.....", "oo..o.....", ".oooo.....", ".o..osss..", ".oosssssss",
  "..OOOOOOOO", "..o.d..d.o", "..o.d..d.o", ".oo.dddd.o", ".o..d..d.o", ".o.......o", ".o.......o",
];
// Seen from behind: the bent back, the seat edge and four splayed legs.
const CHAIR_BACK = [
  "..oooooo..", ".oo....oo.", ".o.dddd.o.", ".o.d..d.o.", ".o.d..d.o.", ".oo.dd.oo.", "..o....o..", "..oooooo..", "..ssssss..", ".OOOOOOOO.",
  ".o.d..d.o.", ".o.d..d.o.", ".o.dddd.o.", "oo......oo", "o........o", "o........o",
];

const chairInk = (S, light) => {
  const c = S.P.chair;
  const k = S.night ? Math.round(light * 1.6) : 1;
  return { o: tone(c, 1.6 + k), d: tone(c, 0.4 + k), s: tone(c, 2.6 + k), O: tone(c, 0.8 + k) };
};
const tableTop = (s, y) => y - Math.round(0.74 * s);

function table(f, S, x, y, s) {
  const { P, night } = S;
  const r = Math.round(0.46 * s);
  const top = tableTop(s, y);
  const iron = P.iron[night ? 0 : 1];
  const lit = night ? clamp(lampLight(x, y) * 1.3) : 1;
  // Cast iron stem and three bowed feet.
  bar(f, x, top + 1, s > 21 ? 2 : 1, y - top - 1, iron);
  for (const k of [-1, 1]) { rule(f, x + (k > 0 ? 1 : 0), y - Math.round(s * 0.24), x + k * Math.round(s * 0.24), y - 1, iron); dot(f, x + k * Math.round(s * 0.28), y, iron); }
  if (s > 21) for (const k of [-1, 1]) rule(f, x, y - Math.round(s * 0.42), x + k * Math.round(r * 0.75), top + 2, iron);
  dot(f, x, y, iron);
  const rows = s > 21 ? [0.62, 0.94, 1, 0.8] : s > 13.5 ? [0.72, 1, 0.8] : [0.9, 0.9];
  rows.forEach((u, j) => {
    const w = Math.round(r * u);
    for (let i = -w; i <= w; i++) {
      const last = j === rows.length - 1;
      dot(f, x + i, top - rows.length + 2 + j, last ? P.marble[0] : tone(P.marble, 1 + lit * 1.7 + (j === 0 ? -0.4 : 0) + (i > w * 0.1 && i < w * 0.7 ? 0.6 : 0)));
    }
  });
}

// [x, y, scale]. Every actor and chair around a table hangs off these.
const TABLES = {
  near1: [44, 255, 25.5], near2: [110, 258, 26.6], red: [75, 240, 20], serve: [126, 232, 17], pair: [100, 225, 14.5],
  back1: [145, 220, 12.6], back2: [118, 216, 11.2], out1: [181, 226, 14.8], out2: [199, 237, 19], out3: [227, 247, 22.6],
};

function drink(f, x, y, color, level, ink) {
  dot(f, x, y - 2, level > 0.6 ? color : ink.gl);
  dot(f, x + 1, y - 2, level > 0.6 ? color : ink.gl);
  dot(f, x, y - 1, level > 0.2 ? color : ink.gl);
  dot(f, x + 1, y - 1, level > 0.2 ? color : ink.gl);
  dot(f, x, y, ink.gl);
}

const SIT_MAN = [
  "...hhhh.....", "...hhhh.....", ".hHHHHHHh...", "...jsks.....", "...jsssS....", "...jsss.....", "....ss......", "..cccww.....", ".cccccw.....", ".Cccccc.....", ".Cccccc.....",
  ".Cccccc.....", ".CCcccc.....", ".CCcccc.....", ".CCctttttt..", ".CCttttttTt.", "ooTTTTTTTTt.", "o.oooooo.Tt.", "o.d..d...Tt.", "o.d..d...Tt.", "o.......TTt.", "o.......bbbb",
];
const SIT_BARE = ["............", "...jjjj.....", "..jjjjjj....", "..jjsks.....", ...SIT_MAN.slice(4)];
const SIT_WOMAN = [
  "...hhhh.....", "..hhhhhh....", "..hHHsks....", "..jjsssS....", "..jjsss.....", "...jss......", "....ss......", "..aaaaa.....", ".aaaaaaa....", ".Aaaaaaa....", ".AAaaaaa....",
  ".AAaaaA.....", ".AAAaA......", "..Bbbbb.....", ".Bbbbbbbbb..", ".BBbbbbbbbb.", "o.BBbbbbbBb.", "o.oBBbbbbBbb", "o.d.BbBbbBbb", "o.d.BbBbbbBb", "o...BbBbbbBb", "o..BBbBbbbBb",
];

// A seated guest. lift 0..1 carries the glass from the table to the lips; nod leans the head.
function sit(f, S, look, rows, x, y, dir, scale, o = {}) {
  const light = S.night ? clamp(lampLight(x, y) * 1.15 + 0.15) : 1;
  const ink = { ...dress(S.night, LOOKS[look], light), ...chairInk(S, light), gl: S.night ? 0xe8e2b0 : 0xf4fbff };
  shadow(f, S, x, y, Math.round(8 * scale));
  cut(f, rows.slice(7), x, y, ink, dir < 0, scale);
  const y0 = y - Math.round(22 * scale) + 1;
  cut(f, rows.slice(0, 7), x + (o.nod ? dir : 0), y0 + Math.round(7 * scale) - 1 + (o.nod ? 1 : 0), ink, dir < 0, scale);
  const at = (cx, cy) => [Math.round(x + dir * (cx - 5.5) * scale), Math.round(y0 + cy * scale)];
  const lift = o.lift ?? 0;
  const [sx, sy] = at(3.5, 9);
  const [ex, ey] = at(5.5 - lift, 12.2 - lift * 1.4);
  const [hx, hy] = at(lerp(9.6, 7.8, lift), lerp(10.4, 5.4, lift) - (o.wave ?? 0) * 2);
  const sleeve = LOOKS[look].a ? ink.A : ink.C;
  seg(sx, sy, ex, ey, (a, b) => { dot(f, a, b, sleeve); if (scale > 0.8) dot(f, a, b + 1, sleeve); });
  seg(ex, ey, hx - dir, hy, (a, b) => dot(f, a, b, sleeve));
  dot(f, hx, hy, ink.s);
  if (o.glass !== undefined && lift > 0) drink(f, hx + (dir > 0 ? 0 : -1), hy - 1, o.glass, o.level ?? 1, ink);
  return ink;
}

// 0..1..0 over one unhurried sip that starts at second a.
const sip = (sec, a) => smooth(a, a + 1.1, sec) - smooth(a + 2, a + 3.2, sec);
const sips = (sec, ...starts) => starts.reduce((m, a) => Math.max(m, sip(sec, a)), 0);

// ---------------------------------------------------------------- lamp and moths

const LANTERN = [
  "......i......", ".....iii.....", "....iiiii....", "...iiiiiii...", "..iioooooii..", ".iiiiiiiiiii.", "..iyyyiyyyi..", "..iyyyiyyyi..", "..iyywwwyyi..",
  "..iywwwwwyi..", "..iywwwwwyi..", "..iyywwwyyi..", "...iyyiyyi...", "...iyyiyyi...", "...iiiiiii...", "....ooooo....", ".....iii.....", "......i......",
];
function lantern(f, S, p) {
  const { P, night } = S;
  const iron = P.rim[0];
  // A scrolled bracket on the wall carries it.
  const wx = 63;
  const arc = (k) => [wx + 1 + 27 * k, 164 - 18 * Math.sin((k * Math.PI) / 2)];
  for (let k = 0; k < 9; k++) rule(f, ...arc(k / 9), ...arc((k + 1) / 9), iron);
  for (const [i, j] of [[0, -3], [1, -3], [2, -2], [3, -1], [3, 0], [2, 1], [1, 2], [0, 2], [-1, 1], [-1, 0], [0, -1]]) dot(f, 70 + i, 150 + j, iron);
  rule(f, wx, 145, LAMP.x, 141, iron);
  rule(f, wx, 146, LAMP.x, 142, P.rim[1]);
  bar(f, wx, 142, 1, 26, iron);
  bar(f, LAMP.x, 142, 1, 3, iron);
  const q = night ? Math.round(wave(p, 13, 0.2) * 0.7 + wave(p, 21, 0.6) * 0.6) : -1;
  if (night)
    // The plaster round the flame is a tone or two brighter.
    for (let j = -22; j <= 22; j++) for (let i = -22; i <= 22; i++) {
      const d = Math.hypot(i, j) + (hash((LAMP.x + i) >> 1, j >> 2, 602) - 0.5) * 5;
      const at = (LAMP.y + j) * W + LAMP.x + i;
      const k = P.lit.indexOf(f[at]);
      if (k >= 0 && d < 19 + q) f[at] = tone(P.lit, k + (d < 12 ? 2 : 1));
    }
  const g = P.glass;
  const ink = night ? { i: P.rim[1], o: P.rim[3], y: q > 0 ? g[4] : g[3], w: 0xfffdf0 } : { i: P.rim[1], o: P.rim[3], y: P.pane[2], w: P.glass[3] };
  LANTERN.forEach((row, j) => [...row].forEach((ch, i) => ink[ch] !== undefined && dot(f, LAMP.x - 6 + i, 144 + j, ink[ch])));
}

function moths(f, S, p) {
  for (const [n, m, rx, ry, a, b] of [[7, 5, 13, 9, 0, 0.2], [6, 8, 18, 12, 0.4, 0.7], [5, 7, 10, 14, 0.75, 0.1], [8, 6, 21, 8, 0.2, 0.5]]) {
    const x = Math.round(LAMP.x + rx * wave(p, n, a) + 3 * wave(p, m + 11, b));
    const y = Math.round(LAMP.y + ry * wave(p, m, b) + 2 * wave(p, n + 13, a));
    const open = frac(p * 216 + a) < 0.5;
    dot(f, x, y, S.P.rim[0]);
    dot(f, x - 1, y - (open ? 1 : 0), S.P.awn[6]);
    dot(f, x + 1, y - (open ? 1 : 0), S.P.awn[6]);
  }
}

// ---------------------------------------------------------------- stars

const BLOOM = {
  3: ["....pp.....", "..q.ppp.pp.", ".ppp.w.ppp.", "..ppwwwpp..", ".p.wyyyw.q.", "ppwwyoywwpp", ".pwwyyyw.pp", "...pwwwpp..", ".ppp.w.ppp.", ".pp.ppp.q..", "....pp....."],
  2: ["..pp...", ".q.w.pp", "ppwyw.p", ".wyoyw.", "p.wywpp", "pp.w.q.", "...pp.."],
  1: [".p.", "pyp", ".p."],
};
function stars(f, S, p) {
  const { P, open } = S;
  clip = (x, y) => open[y * W + x];
  for (const [x, y, size, cyc, ph, warm] of STARS) {
    const q = Math.round(wave(p, cyc, ph));
    const r = warm ? P.rose : P.petal;
    const ink = { p: r[clamp(1 + q, 1, 2)], q: q < 0 ? undefined : r[1], w: r[2], y: P.core[q > 0 ? 2 : 1], o: warm ? P.core[1] : P.core[0] };
    if (size > 1) {
      // A ring of blue strokes breathes around it.
      const n = size * 4 + 1;
      for (let k = 0; k < n; k++) {
        const loose = hash(k, x, 611);
        if (loose < 0.12) continue;
        const a = ((k + loose * 0.7) / n + (x % 2 ? p : -p)) * TAU;
        const R = size * 2.3 + 3 + hash(k, y, 612) * 3.4;
        const c = P.hatch[clamp(1 + Math.round(wave(p, cyc, ph + k * 0.13) * 0.9), 0, 2)];
        const reach = 1 + hash(k, y, 613) * 1.6;
        for (let m = -reach; m <= reach; m++) {
          const X = Math.round(x + Math.cos(a) * R - Math.sin(a) * m);
          const Y = Math.round(y + Math.sin(a) * R + Math.cos(a) * m);
          dot(f, X, Y, c);
          if (loose > 0.4 && Math.abs(m) < reach - 0.8) dot(f, X + (Math.abs(Math.cos(a)) > 0.7 ? 1 : 0), Y + (Math.abs(Math.cos(a)) > 0.7 ? 0 : 1), c);
        }
      }
    }
    const rows = BLOOM[size];
    const h = rows.length >> 1;
    rows.forEach((row, j) => [...row].forEach((ch, i) => ink[ch] !== undefined && dot(f, x - h + i, y - h + j, ink[ch])));
  }
  clip = null;
}

// ---------------------------------------------------------------- daytime sky

// Over one loop every cloud drifts one slot to the left and grows into the next slot's shape.
const SLOTS = [[566, 50, 0.7], [520, 30, 0.35], [474, 26, 1], [430, 44, 0.45], [386, 22, 0.25], [338, 34, 1], [292, 40, 0.5], [250, 20, 0.2], [206, 46, 0.75], [164, 30, 0.95], [122, 24, 0.4], [80, 40, 0.3], [36, 24, 0.7], [-8, 34, 0.5], [-60, 30, 0.6]]
  .map(([x, y, size], i) => ({ x, y, puffs: Array.from({ length: 11 }, (_, j) => {
    const u = (j + 0.5) / 11 * 2 - 1 + (hash(j, i, 621) - 0.5) * 0.25;
    const r = size * (2.4 + 6 * (1 - u * u) * (0.45 + 0.55 * hash(j, i, 622)));
    return [u * 27 * size, -r * 0.5 - hash(j, i, 623) * 3 * size * (1 - u * u), r];
  }) }));
function clouds(f, S, p) {
  const { P, open } = S;
  for (let i = 0; i < SLOTS.length - 1; i++) {
    const a = SLOTS[i];
    const b = SLOTS[i + 1];
    const cx = Math.round(lerp(a.x, b.x, p));
    const cy = Math.round(lerp(a.y, b.y, p));
    const puffs = a.puffs.map((q, j) => q.map((v, k) => Math.round(lerp(v, b.puffs[j][k], p) * 4) / 4)).filter((q) => q[2] > 1.4);
    if (!puffs.length) continue;
    const reach = Math.ceil(Math.max(...puffs.map((q) => Math.abs(q[0]) + q[2])));
    const crown = Math.floor(Math.min(...puffs.map((q) => q[1] - q[2])));
    for (let x = -reach; x <= reach; x++) for (let y = crown, under = 1.4 + (noise((x + 90) / 7, i, 624) - 0.5) * 3; y <= under; y++) {
      const X = cx + x;
      const Y = cy + y;
      if (X < 0 || X >= W || Y < 0 || !open[Y * W + X]) continue;
      let v = -1;
      for (let k = 0; k < puffs.length; k++) {
        const q = puffs[k];
        const dx = (x - q[0]) / q[2];
        const dy = (y - q[1]) / q[2];
        if (dx * dx + dy * dy <= 1) v = Math.max(v, 0.5 + dx * 0.24 - dy * 0.42);
      }
      if (v < 0) continue;
      // Curled strokes inside the cloud.
      const curl = Math.sin((x * 0.5 + y * 1.6 + Math.sin(x / 6) * 2) * 0.9) > 0.72 ? -0.18 : 0;
      f[Y * W + X] = pick(P.petal, clamp(v + curl + (y > under - 1.6 ? -0.25 : 0), 0, 0.999));
    }
  }
}

function swallows(f, S, p) {
  const ink = { k: S.P.iron[0], d: S.P.iron[1] };
  for (const [n, ax, ay, rx, ry, ph] of [[1, 170, 62, 92, 22, 0], [1, 330, 46, 104, 24, 0.37], [2, 120, 44, 58, 20, 0.7], [1, 420, 34, 70, 16, 0.55]]) {
    const at = (q) => [ax + rx * wave(q, n, ph) + 7 * wave(q, 4, ph), ay + ry * wave(q, n + 1, ph * 2)];
    const [x, y] = at(p);
    const right = at(p + 0.001)[0] > x;
    // Mostly gliding, with a short burst of wingbeats now and then.
    const flap = frac(p * 9 + ph) < 0.16 ? Math.floor(frac(p * 216) * 3) : 0;
    const rows = [["k.....k", ".kk.kk.", "..ddk.."], [".......", "kkkdkkk", "..ddk.."], [".......", "..ddkk.", "kkk.kk."]][flap];
    clip = (a, b) => S.open[b * W + a];
    rows.forEach((row, j) => [...row].forEach((_, i) => { const c = ink[row[right ? i : 6 - i]]; if (c !== undefined) dot(f, Math.round(x) - 3 + i, Math.round(y) - 1 + j, c); }));
    clip = null;
  }
}

// Kitchen smoke. The wind is light and always blows to the left.
function smoke(f, S, p, x0, y0, cycles, count, seed) {
  const r = S.P.smoke;
  for (let k = count - 1; k >= 0; k--) {
    const a = frac(p * cycles + k / count);
    const x = Math.round(x0 - 40 * Math.pow(a, 1.8) + 3 * a * Math.sin(a * 11));
    const y = Math.round(y0 - 46 * Math.pow(a, 0.85));
    const R = 1.2 + 5.6 * Math.pow(a, 0.8) * (0.75 + 0.5 * hash(k, seed, 1));
    for (let j = -Math.ceil(R); j <= R; j++) for (let i = -Math.ceil(R * 1.4); i <= R * 1.4; i++) {
      const d = Math.hypot(i / 1.35, j) / R;
      // Thins into strokes as it cools.
      if (d > 1 || noise((i + 40) / 3.2, (j + 40) / 1.5, seed + k) < Math.pow(a, 1.2) * 0.92) continue;
      const X = x + i;
      const Y = y + j;
      if (X < 0 || Y < 0 || X >= W || !S.open[Y * W + X]) continue;
      f[Y * W + X] = r[clamp((i - j > R * 0.3 ? 2 : i - j < -R * 0.6 ? 0 : 1) - (a > 0.65 ? 1 : 0), 0, 2)];
    }
  }
}

// ---------------------------------------------------------------- the plane tree

const TRUNK = line([[116, 481], [140, 484], [170, 483], [200, 486], [226, 487], [239, 487]]);
const LIMBS = [[484, 146, 455, 116, 4], [483, 134, 507, 100, 4], [482, 124, 486, 78, 4], [466, 128, 444, 122, 2], [470, 122, 466, 92, 2], [497, 114, 498, 84, 2]];
// Leaf masses from back to front: x, y, half width, half height.
const MASSES = [[486, 92, 25, 32], [487, 62, 22, 14], [508, 80, 17, 18], [464, 76, 19, 13], [484, 90, 24, 16], [506, 112, 17, 17], [449, 100, 18, 12], [470, 114, 22, 13], [491, 131, 20, 11], [442, 119, 12, 8], [462, 134, 13, 7]];

function growTree(P, night) {
  const wood = new Layer();
  for (let y = 116; y <= 239; y++) {
    const half = 3.1 + 1.5 * clamp((y - 150) / 80) + 3.5 * Math.pow(clamp((y - 224) / 15), 2) + sway(y, 9, 631) * 0.8;
    const x0 = TRUNK(y);
    for (let x = Math.round(x0 - half); x <= x0 + half; x++) {
      const u = (x - x0) / half;
      // Lit by the café from the left at night and by the sun from the right by day.
      const v = 1.7 + (night ? -u : u) * 1.3 + dash((x + sway(y, 6, 632) * 2) / 2, y, 6, 633);
      wood.set(x, y, tone(P.bark, v));
    }
  }
  // Pale patches where the bark has come away.
  for (const [x, y, w, h] of [[485, 160, 3, 5], [482, 178, 2, 6], [487, 196, 3, 4], [484, 210, 2, 5], [483, 148, 2, 3]]) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if ((i || j) && (i < w - 1 || j < h - 1)) wood.set(x + i, y + j, P.bark[3]);
  for (const [x0, y0, x1, y1, w] of LIMBS) seg(x0, y0, x1, y1, (x, y) => { for (let i = 0; i < w; i++) wood.set(x + i, y, P.bark[i === (night ? 0 : w - 1) ? 2 : i === (night ? w - 1 : 0) ? 0 : 1]); });

  const leaves = [];
  MASSES.forEach(([cx, cy, rx, ry], m) => {
    const n = Math.round(rx * ry * 1.05);
    const own = [];
    for (let k = 0; k < n; k++) {
      const a = hash(k, m, 641) * TAU;
      const d = Math.sqrt(hash(k, m, 642));
      const ux = Math.cos(a) * d;
      const uy = Math.sin(a) * d;
      const x = cx + ux * rx;
      const y = cy + uy * ry;
      const lamp = night ? -ux * 0.55 + uy * 0.35 : ux * 0.45 - uy * 0.75;
      const v = (night ? 2.3 : 2.5) + lamp * 1.9 + (m / MASSES.length) * 0.7 + (noise(x / 5, y / 4, 643) - 0.5) * 3 + (hash(k, m, 643) - 0.5) * 0.9 - (d > 0.92 ? 0.5 : 0);
      // Bristling strokes run out along the branch and droop at the tip.
      const out = Math.atan2(cy + uy * ry * 1.6 - 128, cx + ux * rx * 1.6 - 486);
      const dir = out + (hash(k, m, 644) - 0.5) * 1.5 + Math.cos(out) * 0.35;
      const len = 3 + Math.floor(hash(k, m, 645) * 3);
      own.push({ x, y, dx: Math.cos(dir), dy: Math.sin(dir), len, c: tone(P.tree, v), v, amp: 0.7 + 1.1 * clamp((484 - x) / 50 + 0.3) + (d > 0.6 ? 0.3 : 0), ph: x / 150 + m * 0.07, jit: hash(k, m, 646) - 0.5 });
    }
    for (let y = Math.ceil(cy - ry); y <= cy + ry; y++) for (let x = Math.ceil(cx - rx); x <= cx + rx; x++) {
      const d = Math.hypot((x - cx) / rx, (y - cy) / ry) + (noise(x / 4, y / 3, 647) - 0.5) * 0.55;
      if (d < 1) wood.set(x, y, P.tree[noise(x / 6, y / 4, 649) > 0.55 ? 2 : 1]);
    }
    own.sort((q, w) => q.v - w.v);
    leaves.push(...own);
  });
  return { wood, leaves };
}

function tree(f, S, p) {
  S.tree.wood.over(f);
  for (const l of S.tree.leaves) {
    const ox = Math.round(l.amp * (wave(p, 7, l.ph) * 0.8 + wave(p, 11, l.ph * 2.3) * 0.45) + l.jit);
    const oy = Math.round(0.7 * wave(p, 9, l.ph + 0.3) + l.jit * 0.9);
    for (let k = 0; k < l.len; k++) put(f, l.x + ox + l.dx * k, l.y + oy + l.dy * k, l.c);
  }
}

// ---------------------------------------------------------------- animals

const CAT_SIT = [".....R.R.", ".....RRRR", ".....kkyk", "....RkkkK", "...Rkkkk.", "..Rkkkkk.", ".Rkkkkkk.", ".Rkkkkkk.", ".kkkkKkk.", ".kkkkKkkk"];
const CAT_INK = (S) => ({ k: S.night ? 0x05040f : 0x2a2440, K: S.night ? 0x3a3060 : 0x5a5078, R: S.night ? 0xc98a4a : 0x6a5e8a, y: 0xf4ec5a });

// Paws follow the same rule as shoes: a planted paw does not move.
function catWalk(f, S, x, y, dir, d) {
  const ink = CAT_INK(S);
  shadow(f, S, x, y, 6);
  const X = Math.round(x);
  const at = (i, j, c) => dot(f, X + dir * i, y + j, c);
  for (const [root, half] of [[-3, 0.25], [-4, 0.75], [4, 0], [3, 0.5]]) {
    const g = frac(d / 9 + half);
    const planted = g < 0.62;
    const u = (g - 0.62) / 0.38;
    const rel = planted ? 2.8 - g * 9 : lerp(-2.8, 2.8, smooth(0, 1, u));
    const paw = Math.round(x + dir * (root + rel));
    seg(X + dir * root, y - 4, paw, y - (planted ? 0 : 1), (a, b) => dot(f, a, b, half === 0.75 || half === 0.5 ? ink.K : ink.k));
  }
  for (let i = -5; i <= 5; i++) for (let j = -7; j <= -4; j++) if (!(j === -7 && (i < -3 || i > 4)) && !(j === -4 && Math.abs(i) < 2)) at(i, j, j === -7 ? ink.R : ink.k);
  for (const [i, j] of [[5, -8], [6, -8], [7, -8], [8, -8], [5, -9], [6, -9], [7, -9], [8, -9], [5, -10], [7, -10], [6, -7], [7, -7]]) at(i, j, ink.k);
  for (const i of [5, 7]) at(i, -10, ink.R);
  at(7, -9, ink.y);
  const curl = Math.round(wave(d / 30, 1));
  for (const [i, j] of [[-6, -7], [-7, -8], [-8, -9], [-8, -10], [-8 + curl, -11], [-7 + curl, -12]]) at(i, j, j < -8 ? ink.R : ink.k);
}

function catSit(f, S, x, y, p, flip, look) {
  const ink = CAT_INK(S);
  shadow(f, S, x, y, 5);
  cut(f, CAT_SIT, x, y, { ...ink, y: frac(p * 11) < 0.05 ? ink.k : ink.y }, flip !== look);
  const dir = flip ? 1 : -1;
  const lift = Math.round(1.5 + 1.5 * wave(p, 12));
  for (const [i, j] of [[4, 0], [5, 0], [6, 0], [7, -Math.min(1, lift)], [8, -Math.min(2, lift)], [8, -lift]]) dot(f, x + dir * i, y + j, ink.k);
  dot(f, x + dir * 8, y - lift - 1, ink.R);
}

const PIGEON = {
  up: ["......cc.", "......cce", "..gggnn..", ".gggggn..", "tggGGgg..", "tt.ggg...", "....p.p.."],
  down: [".........", ".........", "..gggg...", ".gggggn..", "tggGGgnn.", "tt.gggcce", "....p.p.."],
  fly1: ["...gg....", "....gg...", "....ggncc", "ttgggggce", "..ggg....", ".........", "........."],
  fly2: [".........", ".........", "......ncc", "ttgggggce", "...ggg...", "..gGG....", "..GG....."],
};
function shade(f, S, p) {
  // Sun spots between the leaves slide a pixel or two, row by row, as the crown sways.
  for (const [x, y, c] of S.shade) if (S.spot[((y - 220) * 160) + x - 364 + Math.round(1.7 * wave(p, 7, y / 60))]) f[y * W + x] = c;
}

function pigeons(f, S, p) {
  const ink = { g: 0x9aa4c4, G: 0x5c668e, c: 0x64709c, n: 0x5aa08c, e: 0xe08a4a, t: 0x4a5078, p: 0xd8604c };
  const sec = p * SECONDS;
  const slot = Math.floor(p * 24);
  // A small flock works over the crumbs by the terrace.
  for (const [k, x, y, flip] of [[0, 58, 268, 0], [1, 74, 275, 1], [2, 92, 270, 0], [3, 30, 272, 0], [4, 420, 262, 1], [5, 436, 268, 0], [6, 458, 258, 1]]) {
    const u = frac(p * 24);
    const act = hash(slot, k, 661);
    const peck = act < 0.55 && frac(u * 2 + hash(k, 1, 662) * 0.4) < 0.45;
    const step = 3.5 * wave(p, 2, hash(k, 2, 662));
    const face = flip ? wave(p, 2, hash(k, 2, 662) + 0.25) < 0.5 : wave(p, 2, hash(k, 2, 662) + 0.25) < -0.5;
    shadow(f, S, x + step, y, 4);
    cut(f, peck ? PIGEON.down : PIGEON.up, x + step, y, ink, face);
  }
  // One more sits on the café roof, glides down to join them for a while, and flies home again.
  const down = smooth(5, 12.5, sec) - smooth(23.5, 31.5, sec);
  const x = lerp(131, 106, down) + 26 * Math.sin(Math.PI * down);
  const y = Math.round(lerp(86, 266, down));
  const beat = frac(sec * 4) < 0.5 ? PIGEON.fly1 : PIGEON.fly2;
  const air = down > 0 && down < 1;
  if (down === 1) shadow(f, S, x, y, 4);
  const rows = air ? (sec < 13 && down < 0.88 ? PIGEON.fly1 : beat) : hash(slot, 9, 661) < 0.5 && frac(p * 48) < 0.45 ? PIGEON.down : PIGEON.up;
  cut(f, rows, x, y, ink, sec < 13 ? down > 0.5 : down > 0 && down < 0.5, lerp(0.6, 1, down));
}

// A carter and his horse cross the far end of the lane.
const CART = [
  "...................k.", "..................kkk", "..oo.............kkkk", "..cc............kkk.k", ".cccc...........kkk..", "uuuuuuuu..kkkkkkkkk..", "uUUUUUUuuukkkkkkkkk..", ".UwwwU...kkkkkkkkk...",
  "..w.w....kk.....kk...", ".w.w.w...............", "..w.w................", "..www................",
];
function cart(f, S, p) {
  const u = frac(p - 0.375) * SECONDS;
  const x = Math.round(142 + u * 4.8);
  if (x > 214) return;
  const { P, night, lane } = S;
  const y = 199;
  clip = (a, b) => lane[b * W + a];
  const dim = (c) => cloth(night, c, 0.25);
  const ink = { k: night ? 0x3a3052 : 0x5c4652, u: dim(0xc87a44), U: dim(0x8c5038), w: P.iron[night ? 2 : 0], o: dim(0xe9c66a), c: dim(0x3f5f9a) };
  for (let i = 1; i < 20; i++) if (i !== 8) blendClip(f, x + i, y, P.cool[0], 0.4);
  CART.forEach((row, j) => [...row].forEach((ch, i) => ink[ch] !== undefined && dot(f, x + i, y - 11 + j, ink[ch])));
  // Four legs in a slow walk.
  for (const [i, ph] of [[9, 0], [11, 0.5], [15, 0.25], [17, 0.75]]) {
    const s = Math.sin(TAU * (u * 0.9 + ph));
    seg(x + i, y - 3, x + i + Math.round(s * 1.3), y - (s > 0.8 ? 1 : 0), (a, b) => dot(f, a, b, ink.k));
  }
  if (night) { bar(f, x + 7, y - 8, 1, 2, P.glass[3]); dot(f, x + 7, y - 6, P.glass[1]); }
  clip = null;
}
const blendClip = (f, x, y, c, a) => { if (!clip || clip(x, y)) blend(f, x, y, c, a); };

// ---------------------------------------------------------------- people and their stories

const STROLL_IN = track([[28.6, 19.2], [5, 19.2], [-2.6, 27.6]]);
const STROLL_OUT = track([[-2.6, 27.6], [4.5, 17.4], [24.6, 16.6]]);
const SERVE = track([[-7.3, 13.85], [-5.6, 13.9], [-3.75, 15.2]]);
const DOOR = [55, 64];
const VISITS = [[2.5, "full"], [22.5, "empty"]];
const WALK = 0.9; // meters per second

// The waiter comes out with a glass, sets it down, and later collects it.
function waiterState(sec) {
  const time = SERVE.total / WALK;
  for (const [start, load] of VISITS) {
    const u = sec - start;
    if (u < 0 || u > 2 * time + 3) continue;
    if (u < time) return { d: u * WALK, dir: 1, tray: load === "full" ? 1 : 0 };
    if (u < time + 3) {
      const reach = smooth(0.3, 1.2, u - time) - smooth(1.8, 2.7, u - time);
      return { d: SERVE.total, dir: 1, still: 1, reach, tray: (load === "full") === (u - time < 1.5) ? 1 : 0, holds: (load === "full") === (u - time < 1.5) && reach > 0 };
    }
    return { d: SERVE.total - (u - time - 3) * WALK, dir: -1, back: 1, tray: load === "full" ? 0 : 1 };
  }
  return null;
}
const SET_DOWN = VISITS[0][0] + SERVE.total / WALK + 1.5;
const TAKEN = VISITS[1][0] + SERVE.total / WALK + 1.5;

function waiter(f, S, sec) {
  const w = waiterState(sec);
  if (!w) return;
  // Until he has crossed the sill only the doorway shows him.
  const inside = w.d < 1.05;
  if (inside) clip = (x) => x >= DOOR[0] && x <= DOOR[1];
  const path = w.back ? { at: (d) => SERVE.at(SERVE.total - d) } : SERVE;
  const o = walk(f, S, "waiter", WAITER, path, w.back ? SERVE.total - w.d : w.d, { dir: w.dir, still: w.still, arms: 1, light: 1, size: 1.74 });
  const { x, dir, shoulder: y, ink } = o;
  // Far hand carries the tray at the shoulder; the near hand serves.
  const tx = x + dir * 8;
  const ty = y + 1;
  seg(x + dir * 2, y + 3, tx - dir * 2, ty + 2, (a, b) => { dot(f, a, b, ink.w); dot(f, a, b + 1, ink.W); });
  dot(f, tx - dir, ty + 1, ink.s);
  dot(f, tx, ty + 1, ink.s);
  bar(f, tx - 4, ty, 9, 1, S.P.marble[3]);
  bar(f, tx - 3, ty + 1, 1, 1, S.P.marble[1]);
  const glass = { gl: S.night ? 0xf0ecc0 : 0xf8fdff };
  const wine = S.night ? 0x9fcf6a : 0x7a4030;
  if (w.tray && !w.holds) drink(f, tx - 1, ty - 1, wine, w.back || sec > 20 ? 0 : 1, glass);
  drink(f, tx + 2, ty - 1, wine, 0, glass);
  const reach = w.reach ?? 0;
  const hx = Math.round(x + dir * lerp(1, 9, reach));
  const hy = Math.round(y + lerp(8, 7, reach));
  seg(x - dir, y + 1, Math.round(x + dir * lerp(-1, 3, reach)), y + 5, (a, b) => { dot(f, a, b, ink.W); dot(f, a + dir, b, ink.w); });
  seg(Math.round(x + dir * lerp(-1, 3, reach)), y + 5, hx, hy, (a, b) => dot(f, a, b, ink.W));
  dot(f, hx + dir, hy, ink.s);
  if (w.holds) drink(f, hx + dir * 2, hy, wine, sec > 20 ? 0 : 1, glass);
  clip = null;
}

const BENCH_MAN = [
  "...hhhhh...", "..hhhhhhh..", "..HHHHHHH..", "...sssss...", "...sSsSs...", "...sssss...", "...jjjjj...", "....jjj....", "..cccjccc..", ".ccccccccc.", ".cCccccCcc.", ".cCccccCcc.", ".cCccccCcc.",
  ".ccCcccCcc.", ".sscccccss.", "..ttttttt..", "..tttTttt..", "..tt...tt..", "..tT...Tt..", "..tT...Tt..", "..tT...Tt..", "..bb...bb..", ".bbb...bbb.",
];
const DOG = ["........DDd...", "........Dddd..", "........Ddeddn", "..ddddd.Dddddd", ".ddddddddddD..", "ddddddddddd...", "ddDdddddDdd...", "dDDddddDDdddd.", ".DDDDDD.DDDDDD"];

function bench(f, S, p) {
  const { P, night } = S;
  const x = 446;
  const y = 236;
  const c = P.shutter;
  const k = 0;
  shadow(f, S, x, y, 17);
  for (const [j, i0, i1, v] of [[-15, -16, 16, 3], [-14, -16, 15, 2], [-12, -15, 16, 3], [-11, -16, 16, 1], [-8, -17, 17, 3], [-7, -17, 17, 2], [-6, -16, 17, 1]]) for (let i = i0; i <= i1; i++) dot(f, x + i, y + j + (i > 9 ? 1 : 0), tone(c, v + k + ((i + 40) % 11 === 0 ? -1 : 0)));
  for (const i of [-13, 12]) { bar(f, x + i, y - 6, 2, 6, P.iron[2]); bar(f, x + i - 1, y, 4, 1, P.iron[2]); }
  if (!night) return;
  // An old man with a pipe, and his dog.
  const ink = dress(night, LOOKS.oldman, 0.5);
  const nod = wave(p, 4, 0.1) > 0.75 ? 1 : 0;
  cut(f, BENCH_MAN.slice(8), x - 5, y, ink);
  cut(f, BENCH_MAN.slice(0, 8), x - 5, y - 15 + nod, ink);
  const ember = Math.round(1 + wave(p, 9, 0.4));
  rule(f, x - 6, y - 17 + nod, x - 10, y - 15 + nod, ink.m);
  bar(f, x - 12, y - 17 + nod, 2, 2, ink.m);
  bar(f, x - 12, y - 18 + nod, 2, 1, P.glass[ember]);
  bar(f, x - 10, y - 13, 1, 2, ink.s);
  for (let q = 0; q < 9; q++) {
    const a = frac(p * 6 + q / 9);
    const sx = Math.round(x - 12 - 13 * a * a - 1.5 * Math.sin(a * 8));
    const sy = Math.round(y - 20 - 20 * a);
    if (a < 0.9) { dot(f, sx, sy, P.stone[a < 0.5 ? 4 : 3]); if (a > 0.2 && a < 0.7) dot(f, sx - 1, sy, P.stone[3]); if (a > 0.4) dot(f, sx - 2, sy - 1, P.stone[2]); }
  }
  const dog = dress(night, { d: 0xe4c48c, D: 0x9c744c, e: 0x2a2030, n: 0x2a2030 }, 0.4);
  const dx = 464;
  shadow(f, S, dx, y + 2, 7);
  cut(f, DOG, dx, y + 3, { ...dog, e: frac(p * 7) < 0.08 ? dog.D : dog.e });
  const wag = Math.round(1.4 * wave(p, frac(p * 3) < 0.4 ? 33 : 3));
  for (let i = 0; i < 4; i++) dot(f, dx - 8 - i, y + 1 - (i > 1 ? i - 1 + wag : 0), dog.d);
}

// Morning flowers: buckets on a barrow, and the woman who sells them.
function flowerCart(f, S, p) {
  const { P } = S;
  const x = 438;
  const y = 240;
  // The seller stands at the tail and rearranges her bunches.
  const ink = { ...dress(false, LOOKS.seller, 1), w: 0xfff6e4 };
  const busy = 0.5 + 0.5 * wave(p, 6);
  const lean = wave(p, 3) > 0.3 ? 1 : 0;
  const wx = x + 32;
  const wy = y - 1;
  shadow(f, S, wx, wy, 8);
  const front = [
    "...hhhhh...", "..hhhhhhh..", "..hHHHHHh..", "..Hsssss...", "...sksks...", "...sssss...", "....sss....", "..aawwwaa..", ".aaaawaaaa.", ".aAaaaaaAa.", ".aAbbbbbAa.", ".aAbbbbbAa.",
    "..AbbbbbA..", "...bbbbb...", "..AbbBbbA..", "..AbbBbbA..", "..AbbBbbAA.", ".AAbbBbbbA.", ".AAbbBbbbA.", ".AAbBbbbbA.", ".AabBbbBbA.", ".AabBbbBbaA", ".AabbbbBbaA", "AAabbbbBbaA", "AAaaaaaaaaA", "...qq.qq...",
  ];
  cut(f, front.slice(7), wx, wy, ink);
  cut(f, front.slice(0, 7), wx - lean, wy - 19, ink);
  const hx = Math.round(wx - 9 - 3 * busy);
  const hy = Math.round(wy - 16 - 2 * busy);
  seg(wx - 4, wy - 17, hx + 1, hy, (a, b) => { dot(f, a, b, ink.a); dot(f, a, b + 1, ink.A); });
  dot(f, hx, hy, ink.s);
  dot(f, hx, hy + 1, ink.S);
  bar(f, wx + 5, wy - 11, 2, 2, ink.s);
  for (const [i, j, c] of [[-1, -1, 3], [-2, -2, 4], [0, -2, 4], [-1, -2, 3]]) dot(f, hx + i, hy + j, P.tree[c]);
  for (const [i, j] of [[-3, -4], [-1, -4], [-2, -3], [0, -3], [1, -4], [-2, -5]]) dot(f, hx + i, hy + j, P.flower[(i & 1) ? 0 : 1]);
  shadow(f, S, x - 2, y, 22);
  // Bed, shafts and wheels.
  const wood = P.chair;
  rule(f, x - 20, y - 10, x - 35, y - 5, wood[1]);
  rule(f, x - 20, y - 9, x - 35, y - 4, wood[0]);
  bar(f, x - 25, y - 7, 1, 7, wood[1]);
  bar(f, x - 21, y - 14, 43, 1, wood[1]);
  for (let i = -22; i <= 21; i++) for (let j = 0; j < 6; j++) dot(f, x + i, y - 13 + j + (i < -12 ? 1 : 0), j === 0 ? wood[4] : j === 5 ? wood[0] : tone(wood, 2.5 + (j === 3 ? -1 : 0) + ((i + 60) % 9 === 0 ? -1 : 0)));
  const R = 7;
  for (const cx of [x - 11, x + 9]) for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
    const d = Math.hypot(i, j);
    if (d > R + 0.4) continue;
    if (d > R - 1.2) dot(f, cx + i, y - R + j, P.iron[i + j < 0 ? 1 : 0]);
    else if (d < 1.6 || Math.abs(i) < 0.5 || Math.abs(j) < 0.5 || Math.abs(Math.abs(i) - Math.abs(j)) < 0.5) dot(f, cx + i, y - R + j, d < 1.6 ? P.red[2] : wood[1]);
  }
  // [offset, height, colors]: sunflowers, irises, poppies, daisies, roses.
  const kinds = [[-19, 8, [0xf6b820, 0xffd94a, 0x8a5024]], [-11, 6, [0x5a5cb8, 0x8a84d8, 0xf6d868]], [-3, 8, [0xe2503c, 0xf6805a, 0x5a2a3a]], [5, 5, [0xfffaf0, 0xf0e2e6, 0xf2b83a]], [12, 7, [0xf0869a, 0xfab4b4, 0xc84a6e]], [18, 5, [0xf6b820, 0xffd94a, 0xe2803c]]];
  for (const [i, h, col] of kinds) {
    bar(f, x + i - 2, y - 17, 5, 5, P.door[2]);
    bar(f, x + i - 2, y - 17, 5, 1, P.door[4]);
    bar(f, x + i + 1, y - 16, 1, 4, P.door[3]);
    const nod = Math.round(0.7 * wave(p, 8, i / 40));
    for (let k = 0; k < 13; k++) dot(f, x + i - 3 + hash(k, i, 671) * 8 + (k % 3 ? nod : 0), y - 17 - hash(k, i, 672) * (h - 2), P.tree[1 + (k % 4)]);
    for (let k = 0; k < 7; k++) {
      const bx = Math.round(x + i - 3 + (k % 4) * 2 + hash(k, i, 673) + nod);
      const by = Math.round(y - 16 - h + (k > 3 ? 3 : 0) + hash(k, i, 674) * 2);
      dot(f, bx, by, col[0]);
      dot(f, bx + 1, by, col[1]);
      dot(f, bx, by - 1, col[1]);
      if (k % 2) dot(f, bx + 1, by - 1, col[2]);
    }
  }
}

// The shopkeeper sweeps his doorstep with long slow strokes.
function sweeper(f, S, p) {
  const s = 14.3;
  // Keep the crossing behind the shopkeeper clear for pedestrians.
  const y = Math.round(py(0, s)) + 6;
  const stroke = wave(p, 14);
  const x = 386;
  shadow(f, S, x, y, 6);
  const ink = dress(false, LOOKS.worker, 1);
  bar(f, x - 3, y - 9, 2, 9, ink.T);
  bar(f, x + 1, y - 9, 2, 9, ink.t);
  bar(f, x - 3, y, 3, 1, ink.b);
  bar(f, x + 1, y, 3, 1, ink.b);
  const bend = stroke > 0.2 ? 1 : 0;
  cut(f, MAN.slice(8), x, y - 9, ink);
  cut(f, MAN.slice(0, 8), x + 1 + bend, y - 18, ink);
  const bx = Math.round(x + 10 + 4 * stroke);
  rule(f, x + 4 + bend, y - 16, bx, y - 2, S.P.chair[1]);
  for (let i = -2; i <= 2; i++) bar(f, bx + i, y - 2 + (Math.abs(i) > 1 ? 1 : 0), 1, Math.abs(i) > 1 ? 2 : 3, S.P.chair[i % 2 ? 3 : 2]);
  seg(x, y - 16, x + 5 + bend, y - 13, (a, b) => { dot(f, a, b, ink.C); dot(f, a, b + 1, ink.C); });
  dot(f, x + 5 + bend, y - 13, ink.s);
  dot(f, x + 4 + bend, y - 15, ink.s);
  if (stroke > 0.5) for (const [i, j] of [[5, 0], [7, -1], [8, 0]]) dot(f, bx + i, y + j, S.P.warm[1]);
}

// A resident passes the lamp in the room above the shop; another puts out the light and later returns.
function rooms(f, S, p) {
  const { P, night } = S;
  if (!night) return;
  const sec = p * SECONDS;
  const g = P.glass;
  const swap = (x0, y0, w, h, fn) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) { const i = y * W + x; const c = fn(x, y, g.indexOf(f[i])); if (c !== undefined && g.includes(f[i])) f[i] = c; } };
  const a = sec - 6;
  if (a > 0 && a < 14) {
    const x = Math.round(393 + 9 * (smooth(0, 4, a) + smooth(10, 14, a)));
    swap(394, 120, 17, 24, (X, Y) => { const d = X - x; return (Y >= 129 && Y < 134 && Math.abs(d) < 2) || (Y >= 134 && Math.abs(d) < 4) ? g[0] : undefined; });
  }
  const dark = sec > 15 && sec < 27;
  if (dark) swap(496, 126, 14, 24, (x, y, k) => (sec < 15.4 || sec > 26.6 ? g[Math.max(0, k - 2)] : P.pane[1 + (k > 2 ? 1 : 0)]));
  if (sec > 9 && sec < 30) swap(217, 156, 4, 14, () => P.pane[0]);
  if (sec > 20 || sec < 3) swap(237, 96, 5, 21, () => P.pane[0]);
}

function valance(f, S, p) {
  // Scalloped cloth under the near edge stirs in the draught.
  const { P } = S;
  for (let x = 38; x <= 153; x++) {
    const y = Math.round(rimY(x)) + 1;
    const k = frac((x + 2) / 8);
    const drop = (k > 0.18 && k < 0.86 ? 3 : 2) + (k > 0.36 && k < 0.7 ? 1 : 0) + Math.round(0.55 * wave(p, 8, x / 46) + 0.1);
    for (let j = 0; j < drop; j++) put(f, x, y + j, j === drop - 1 ? P.rim[1] : tone(P.awn, (S.night ? 2.2 : 3) + (Math.floor((x + 2) / 8) % 2 ? 0 : 1.3) - (j === 0 ? 1 : 0)));
  }
}

// Strokes that slowly brighten by one tone: lamplight on plaster and boards, air in the cloth.
function findFlecks(P, night, base) {
  const flecks = [];
  for (let k = 0; k < 1000; k++) {
    const x = Math.floor(36 + hash(k, 1, 691) * 134);
    const y = Math.floor(66 + hash(k, 2, 691) * 176);
    const c = base[y * W + x];
    const cloth = P.awn.indexOf(c);
    const wall = cloth < 0 && night ? P.lit.indexOf(c) : -1;
    const r = cloth >= 0 ? P.awn : P.lit;
    const i = Math.max(cloth, wall);
    if (i < 1 || i >= r.length - 1) continue;
    const near = Math.hypot(x - LAMP.x, y - LAMP.y);
    if (night && hash(k, 3, 691) < near / 120) continue;
    const spots = [];
    const len = 4 + Math.floor(hash(k, 4, 691) * 5);
    for (let m = 0; m < len; m++) {
      const X = cloth >= 0 ? x + m : x;
      const Y = cloth >= 0 ? y + Math.round(m * 0.42) : y + m;
      for (const i of [Y * W + X, cloth >= 0 ? Y * W + W + X : Y * W + X + 1]) if (base[i] === c) spots.push(i);
    }
    flecks.push({ spots, c, up: r[i + 1], cyc: 4 + Math.floor(hash(k, 5, 691) * 7), ph: hash(k, 6, 691) });
  }
  return flecks;
}
function shimmer(f, S, p) {
  for (const { spots, c, up, cyc, ph } of S.flecks) if (wave(p, cyc, ph) > 0.45) for (const i of spots) if (f[i] === c) f[i] = up;
}

// The night air moves: faint strokes grow, drift with the smoke and fade.
function breeze(f, S, p) {
  const r = S.P.sky;
  for (let k = 0; k < 110; k++) {
    const a = frac(p * (2 + (k % 3)) + hash(k, 1, 695));
    const len = Math.round(9 * Math.sin(Math.PI * a) * (0.6 + 0.6 * hash(k, 2, 695)));
    const x0 = Math.round(hash(k, 3, 695) * (W + 20) - 12 * a);
    const y0 = Math.round(2 + hash(k, 4, 695) * 150);
    const tilt = (noise(x0 / 60, y0 / 34, 24) - 0.5) * 1.6;
    for (let m = 0; m < len; m++) {
      const X = x0 + m;
      const Y = y0 + Math.round(m * tilt * 0.5);
      if (X < 0 || Y < 0 || X >= W || !S.open[Y * W + X]) continue;
      const i = r.indexOf(f[Y * W + X]);
      if (i >= 0 && i < r.length - 1) f[Y * W + X] = r[i + 1];
    }
  }
}

function glints(f, p) {
  for (const [x, y, w, low, high, h] of STONES) {
    const v = wave(p, 4 + Math.floor(h * 6), h * 7);
    if (v > 0.35) for (let i = 0; i < w; i++) put(f, x + i, y, v > 0.8 ? high : low);
  }
}

// ---------------------------------------------------------------- scene

function settle(S, base) {
  // Shadows of things that never move.
  for (const [x, y, s] of Object.values(TABLES)) shadow(base, S, x, y, Math.round(s * 0.42));
  if (S.night) return;
  // Dappled shade of the plane tree falls to the left across the stones.
  S.shade = [];
  S.spot = Array.from({ length: 160 * 46 }, (_, i) => noise((364 + (i % 160)) / 5, (220 + Math.floor(i / 160)) / 2.2, 682) > 0.34);
  for (let y = 224; y < 262; y++) for (let x = 372; x < W; x++) {
    const d = Math.hypot((x - 446) / 72, (y - 242) / 17) + (noise(x / 7, y / 3, 681) - 0.5) * 0.7;
    if (d < 0.92) S.shade.push([x, y, mix(base[y * W + x], S.P.cool[0], 0.34)]);
  }
}

function build(mode) {
  const night = mode === "dark";
  const P = PAL[mode];
  const sky = paintSky(P, night);
  const L = new Layer();
  // Paints on top and reports which pixels were touched, so nearer walls can hide those who walk behind them.
  const cover = (paint) => {
    const under = L.c;
    L.c = new Uint32Array(N).fill(0xffffffff);
    paint();
    const hit = L.c.map((c) => (c === 0xffffffff ? 0 : 1));
    for (let i = 0; i < N; i++) if (hit[i]) under[i] = L.c[i];
    L.c = under;
    return hit;
  };
  paintLane(L, P, night);
  paintGround(L, P, night);
  const far = L.m.slice();
  const row = cover(() => { paintLaneSide(L, P, night); paintRow(L, P, night); });
  const cafe = cover(() => { paintCafe(L, P, night); paintAwning(L, P, night); });
  const lane = far.map((m, i) => (m && !row[i] && !cafe[i] ? 1 : 0));
  const base = sky.slice();
  L.over(base);
  const S = { mode, night, P, base, open: L.m.map((v) => 1 - v), lane, cafe, tree: growTree(P, night) };
  settle(S, base);
  S.flecks = findFlecks(P, night, base);
  return S;
}

const cache = {};

function render(mode, phase) {
  const S = (cache[mode] ??= build(mode));
  const tick = Math.round(frac(phase) * SECONDS * 30) % (SECONDS * 30);
  const p = tick / (SECONDS * 30);
  const sec = tick / 30;
  const { night, cafe, P } = S;
  const f = S.base.slice();

  shimmer(f, S, p);
  breeze(f, S, p);
  if (night) stars(f, S, p);
  else { clouds(f, S, p); swallows(f, S, p); }
  smoke(f, S, p, 427, 87, 3, 26, 700);
  smoke(f, S, p, 63, 25, 3, 26, 720);
  rooms(f, S, p);
  if (night) glints(f, p);
  else shade(f, S, p);
  cart(f, S, p);

  // Strollers: a couple turns into the lane, someone else comes out of it.
  const behind = (x, y) => !cafe[y * W + x];
  clip = behind;
  const inn = STROLL_IN.total * p;
  walk(f, S, night ? "gent" : "bluewoman", night ? MAN : WOMAN, { at: (d) => STROLL_IN.at(d) }, inn);
  const mate = { at: (d) => { const q = STROLL_IN.at(d); return { ...q, y: q.y + 1.2 }; } };
  if (inn > 0.8) walk(f, S, night ? "lady" : "redwoman", WOMAN, mate, inn - 0.72, night ? {} : { size: 1.2 });
  const outP = frac(p + 0.85);
  walk(f, S, night ? "worker" : "gent", MAN, STROLL_OUT, STROLL_OUT.total * outP);
  clip = null;
  if (!night) sweeper(f, S, p);

  valance(f, S, p);
  lantern(f, S, p);

  // The terrace, from back to front.
  const T = TABLES;
  const chair = (rows, x, y, flip, scale) => { const l = night ? clamp(lampLight(x, y) * 1.2) : 1; cut(f, rows, x, y, chairInk(S, l), flip, scale); };
  const g = { gl: night ? 0xe8e2b0 : 0xf8fdff };
  const absinthe = night ? 0x9fcf6a : 0x7a4030;
  const wine = night ? 0xb83a34 : 0x9c4a34;
  if (night) {
    sit(f, S, "dark", SIT_MAN, T.back2[0] - 9, T.back2[1], 1, 0.68, { nod: wave(p, 5) > 0.8 });
    table(f, S, ...T.back2);
    sit(f, S, "green", SIT_BARE, T.back2[0] + 9, T.back2[1], -1, 0.68, { wave: Math.max(0, wave(p, 7, 0.3)) });
    sit(f, S, "bluewoman", SIT_WOMAN, T.back1[0] - 10, T.back1[1], 1, 0.74, { nod: wave(p, 4, 0.6) > 0.7 });
    table(f, S, ...T.back1);
    drink(f, T.back1[0] + 2, tableTop(T.back1[2], T.back1[1]) - 1, wine, 1, g);
    sit(f, S, "dark", SIT_BARE, T.back1[0] + 10, T.back1[1], -1, 0.74, { wave: Math.max(0, wave(p, 9, 0.8)) });
    const la = sips(sec, 5, 19, 31);
    const lb = sips(sec, 11.5, 25);
    sit(f, S, "worker", SIT_MAN, T.pair[0] - 12, T.pair[1], 1, 0.86, { lift: la, glass: wine, nod: la < 0.05 && wave(p, 6, 0.2) > 0.82 });
    table(f, S, ...T.pair);
    const pt = tableTop(T.pair[2], T.pair[1]) - 1;
    if (la <= 0) drink(f, T.pair[0] - 4, pt, wine, 1, g);
    if (lb <= 0) drink(f, T.pair[0] + 3, pt, wine, 0.5, g);
    sit(f, S, "bluewoman", SIT_WOMAN, T.pair[0] + 12, T.pair[1], -1, 0.86, { lift: lb, glass: wine, level: 0.5, wave: lb < 0.05 ? Math.max(0, wave(p, 8, 0.5)) : 0 });
  } else {
    chair(CHAIR, T.back2[0] - 8, T.back2[1], false, 0.7);
    table(f, S, ...T.back2);
    chair(CHAIR, T.back2[0] + 8, T.back2[1], true, 0.7);
    chair(CHAIR, T.back1[0] - 9, T.back1[1], false, 0.78);
    table(f, S, ...T.back1);
    chair(CHAIR, T.back1[0] + 9, T.back1[1], true, 0.78);
    chair(CHAIR, T.pair[0] - 11, T.pair[1], false, 0.9);
    table(f, S, ...T.pair);
    chair(CHAIR, T.pair[0] + 11, T.pair[1], true, 0.9);
  }
  chair(CHAIR, T.out1[0] - 11, T.out1[1], false, 0.92);
  table(f, S, ...T.out1);
  chair(CHAIR, T.out1[0] + 11, T.out1[1] + 1, true, 0.92);

  waiter(f, S, sec);

  // The guest he serves drinks up between the two visits.
  const ls = sips(sec, 11, 15.5, 19.5);
  const level = sec < SET_DOWN || sec > 21 ? 0 : sec < 13 ? 1 : sec < 17.5 ? 0.5 : 0.25;
  const [vx, vy, vs] = T.serve;
  table(f, S, vx, vy, vs);
  if (sec >= SET_DOWN && sec < TAKEN && ls <= 0) drink(f, vx - 2, tableTop(vs, vy) - 1, absinthe, level, g);
  sit(f, S, night ? "gent" : "green", night ? SIT_BARE : SIT_MAN, vx + 14, vy, -1, 1, { lift: ls, glass: absinthe, level, nod: ls < 0.05 && wave(p, 5, 0.3) > 0.7 });

  chair(CHAIR, T.red[0] - 14, T.red[1], false, 1.12);
  table(f, S, ...T.red);
  const lr = sips(sec, 1.5, 14, 27);
  const rt = tableTop(T.red[2], T.red[1]) - 1;
  if (lr <= 0) drink(f, T.red[0] + 2, rt, wine, 0.5, g);
  if (night) bar(f, T.red[0] - 4, rt - 4, 2, 5, P.shutter[1]);
  sit(f, S, "redwoman", SIT_WOMAN, T.red[0] + 15, T.red[1], -1, 1.05, { lift: lr, glass: wine, level: 0.5, nod: lr < 0.05 && wave(p, 7, 0.1) > 0.75 });

  chair(CHAIR, T.out2[0] - 13, T.out2[1], false, 1.1);
  table(f, S, ...T.out2);
  chair(CHAIR_BACK, T.out2[0] + 6, T.out2[1] + 6, false, 1.15);
  if (night) bench(f, S, p);
  else flowerCart(f, S, p);
  tree(f, S, p);
  table(f, S, ...T.out3);
  chair(CHAIR_BIG, T.out3[0] + 17, T.out3[1] + 2, true, 1);

  chair(CHAIR_BIG, T.near1[0] - 18, T.near1[1] + 1, false, 1.05);
  table(f, S, ...T.near1);
  chair(CHAIR_BIG, T.near2[0] - 19, T.near2[1] - 1, false, 1.05);
  table(f, S, ...T.near2);
  chair(CHAIR_BIG, T.near2[0] + 18, T.near2[1] + 2, true, 1.05);

  if (night) {
    // The black cat comes for the evening, waits by the table and slips away.
    const y = 265;
    const go = 82;
    const walkTo = 7.5;
    if (sec > 5 && sec < 5 + walkTo) { const d = ((sec - 5) / walkTo) * (go + 14); catWalk(f, S, -14 + d, y, 1, d); }
    else if (sec >= 5 + walkTo && sec < 27) catSit(f, S, go, y, p, false, sec > 19 && sec < 22);
    else if (sec >= 27 && sec < 27 + walkTo) { const d = ((sec - 27) / walkTo) * (go + 14); catWalk(f, S, go - d, y, -1, d); }
    moths(f, S, p);
  } else {
    // By day she sleeps on the first chair.
    const breath = wave(p, 9) > 0.2;
    cut(f, [breath ? "..k.k..kk.." : "..k.k......", "..kkkkkkkk.", ".kkkkKkkkkk", ".kkkkkKkkkk", "KkkkkkkkkkK", ".KKKKKKKKK."], T.near1[0] - 15, T.near1[1] - 11, CAT_INK(S));
    pigeons(f, S, p);
  }
  return rgb24(f);
}

export default function cafeTerrace() {
  return { width: W, height: H, fps: 30, seconds: SECONDS, render };
}
