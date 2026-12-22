// The Starry Night, seen from further back: the cypress, the turning sky, Saint-Remy in its valley
// and the wheat in front of it. Dark is the night of the painting, light is a windy morning there.
//
// The sky is one mesh of streamlines ("lanes") traced through a hand-drawn wind. Every sky pixel
// knows its lane and its distance along it, and brush dashes travel down the lanes. Only the ends
// of the dashes change from frame to frame, so the whole sky moves and still compresses well.

import {
  W, H, N, SECONDS, TAU, clamp, lerp, frac, smooth, wave, hash, noise, line, hex, ramp, pick,
  put, blend, glow, sprite, Layer, rgb24,
} from "./pixel.mjs";

// ---------------------------------------------------------------- color

// Ramps run dark to light. Night leans violet in the shade and sea green in the light; morning
// leans blue in the shade and cream in the light.
const PAL = {
  dark: {
    sky: ramp("0c1138 111b50 16286a 1c3883 254c9a 3262ac 457ab8 5e94c1 80aec7 a6c6c6 cbd9b8 e9e6ac"),
    warm: ramp("2b2f55 4c4a63 76684f a98d52 d3bd74"),
    halo: ramp("2f62a8 4f8ab6 7fb0ac b0c993 d9d67f f2de77 fbeb9c fff9d4"),
    white: ramp("3a6cb0 6296bf 8fb9c6 b7d3c4 d8e4c6 eef0cb faf6d2 fffdec"),
    core: ramp("d9772b f3a934 ffd95f fff6cf"),
    ridge: ramp("090f34 0d1742 142252 1c3066 28427c"),
    hill: ramp("0e1a4e 152666 1e367e 2b4b98 4068ae 6590be"),
    slope: ramp("1c3278 294690 395da5 507cb6 74a0c2 a0c2c6"),
    field: ramp("0a1738 10244a 183656 224c62 33666e 52857a 82a888"),
    olive: ramp("081230 0e2146 183858 28566e 437c86 70a596 a8cda6"),
    cypress: ramp("04080f 08111a 0d1c1f 152a26 22392a 3a4c30 5f6a3c"),
    bark: ramp("1c1518 38241f 5a3a28"),
    plaster: ramp("18234e 24366a 385084 57749c 829fb0 b4c9be"),
    slate: ramp("10183e 1b2856 2a3f74 446094 6a8bae 9cb8bc"),
    tile: ramp("241a3a 42283f 6a3c3e 93583f bb7c48 d9a35e"),
    shutter: ramp("142a5a 1f4a6e"),
    ink: hex("050820"),
    unlit: ramp("0a1232 13204a 24386c"),
    window: ramp("b8682a f0ac38 ffdc6e fff4be"),
    spill: hex("f0ac38"),
    stone: ramp("0b1232 151f48 233260 3a5180 5f7c9a 92aeb0"),
    wheat: ramp("0e1a3e 192c4a 2b4350 485e50 6f7650 958f55 bdb068"),
    grass: ramp("081330 0d2040 143350 1e4a56 2f6458 4f805f 80a070"),
    path: ramp("1a274e 2a3d66 415a80 63809a 90a9a8"),
    poppy: ramp("4a1f3e 7c3040 a84a48"),
    cornflower: ramp("2a3f90 5674c4"),
    iris: ramp("1f2468 4448a0 7c84cc"),
    smoke: ramp("3a5c98 6a8fb6 a4c0c4"),
    coat: ramp("0d1b48 1b3672 33599c 5b85b8"),
    straw: ramp("5a4630 a8853f e8c75c fff0a0"),
    skin: ramp("7a4838 c07f55"),
    hair: ramp("5a2620 9c4628"),
    wool: ramp("41598a 8aa6bc cfdccb"),
    coal: hex("060a1c"),
    wood: ramp("16142e 34283c 5e4640 8c6c4a"),
    cloak: ramp("0c1230 1d2650 4a4a60"),
    wing: ramp("2a3560 7d8fae c5cfc4"),
  },
  light: {
    sky: ramp("63a9d3 76b6da 8ac3e0 9fcfe5 b3dae8 c6e4ea d7ebea e5f1e7 f0f4e2 f8f4da fdf3d0 fffaea"),
    warm: ramp("bccfd9 d6d8d2 ecdfc4 f8e3b4 fbe8b0"),
    halo: ramp("a9d6e6 c3e3e9 dbedea eef4e4 fbf4d3 ffeeb0 fff3c4 fffdf0"),
    white: ramp("93c8e2 aed7e8 c8e5ec ddeeed ecf5ea f7f8e8 fdfbea ffffff"),
    core: ramp("f7b84a ffd66b ffeb9c fffdf0"),
    ridge: ramp("5380b2 6593c0 79a6cb 8fb8d4 a8c9da"),
    hill: ramp("5a8dbd 6f9fc9 88b3d3 a2c6da bcd7dd d8e7da"),
    slope: ramp("79adb8 92bfba adcfba c8ddbb e0e9c0 f3f2cc"),
    field: ramp("5c9a78 78ae78 98c07e b8d08a d4de9a eaeab0 f8f3c8"),
    olive: ramp("3c6e6c 52877c 6fa189 92b998 b5cfa6 d5e1b6 f0f1ca"),
    cypress: ramp("12363a 194740 245a46 36724a 538c50 7ca658 b2c268"),
    bark: ramp("4a3034 74483a a06a46"),
    plaster: ramp("a98f9c c9aca6 e2c8b2 f3dfc2 fcf0d6 fffbea"),
    slate: ramp("56699a 6e84ae 8ca2c0 aebfce cfd9d6 ecefe0"),
    tile: ramp("7c4450 a5574c c97250 e2925e f2b47a fbd49c"),
    shutter: ramp("3a7a9a 5fa3b4"),
    ink: hex("3b4676"),
    unlit: ramp("2c4472 456a98 9cc4d6"),
    window: ramp("2c4472 456a98 9cc4d6 e6f2ea"),
    spill: hex("fff2c0"),
    stone: ramp("6f6c8c 8f889e b0a5ab cfc1b6 e8dbc4 faf0d8"),
    wheat: ramp("a8783c c6943e deb048 f0c95a f9dd78 fdeb9c fff6c6"),
    grass: ramp("3f8064 569866 76b06a 9bc472 bdd67e dbe592 f1f0b0"),
    path: ramp("b89a8a d0b49a e4ccac f2e0c0 fbf0d6"),
    poppy: ramp("b43a3c e0533f f67e58"),
    cornflower: ramp("4a68c4 7c9ce4"),
    iris: ramp("4a3f9c 7566c6 b3a4ea"),
    smoke: ramp("b9c6d6 dbe3e4 f8f6ec"),
    coat: ramp("28508c 3a70b0 5a94c8 92c0dc"),
    straw: ramp("a87434 dba63e f7d062 fff0a8"),
    skin: ramp("b87050 eeb088"),
    hair: ramp("9c4426 d06a34"),
    wool: ramp("b3a9b6 ece2d4 fffcf0"),
    coal: hex("3a3a56"),
    wood: ramp("4a3440 76503f a87a4e d6ac72"),
    cloak: ramp("4a4468 6d6484 a08c94"),
    wing: ramp("34456e 5a6f98 f4f2e6"),
  },
};

// ---------------------------------------------------------------- the wind

const SKY = 206; // rows the sky may show in
const BIG = { x: 212, y: 92, a: 72, b: 51, q: 0.3 };
const SMALL = { x: 319, y: 129, a: 37, b: 25, q: 0.34 };
const ORB = { x: 452, y: 49, r: 45 };
// x, y, halo radius, heart: 0 orange, 1 yellow, 2 white
const STARS = [
  [33, 20, 14, 1], [104, 11, 7, 0], [152, 16, 11, 1], [190, 20, 8, 0], [106, 47, 11, 1], [297, 25, 14, 1],
  [352, 62, 13, 2], [138, 95, 8, 1], [11, 121, 7, 2], [42, 139, 10, 2], [160, 147, 19, 2],
];

// Strokes that give the wind its heading. Each runs downwind.
const GUIDES = [
  [[-10, 6], [40, 0], [90, 24], [130, 30], [170, 4], [240, 4], [320, 6], [390, 8], [420, -8]],
  [[-10, 40], [16, 52], [40, 66], [70, 76], [104, 70], [126, 56], [148, 40], [178, 32], [213, 30], [249, 36], [277, 54], [291, 78], [296, 96]],
  [[-10, 74], [20, 92], [50, 106], [84, 108], [112, 98], [140, 80], [160, 70]],
  [[-10, 108], [24, 128], [70, 130], [110, 120], [136, 118], [154, 128], [183, 146], [222, 152], [257, 144], [284, 130], [294, 112], [318, 102], [346, 110], [361, 128], [370, 140]],
  [[-10, 172], [40, 162], [100, 172], [150, 174], [210, 164], [270, 162], [320, 164], [366, 158], [410, 140], [460, 118], [520, 92]],
  [[-10, 196], [60, 186], [130, 194], [220, 182], [300, 176], [380, 170], [440, 144], [520, 116]],
  [[300, 48], [330, 44], [356, 40], [382, 54], [398, 80], [424, 98], [460, 100], [494, 84], [520, 60]],
  [[372, 84], [390, 104], [420, 114], [470, 106], [520, 80]],
  [[386, 34], [400, 14], [424, 0], [470, -6]],
];

const segs = (pts) => pts.slice(1).map(([x, y], i) => [pts[i][0], pts[i][1], x, y]);
function nearest(list, x, y) {
  let best = 1e9;
  for (const [x0, y0, x1, y1] of list) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const t = clamp(((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy));
    best = Math.min(best, (x - x0 - dx * t) ** 2 + (y - y0 - dy * t) ** 2);
  }
  return Math.sqrt(best);
}

const GUIDE_SEGS = GUIDES.flatMap(segs);
function wind(x, y) {
  let vx = 0;
  let vy = 0;
  for (const [x0, y0, x1, y1] of GUIDE_SEGS) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const n = Math.hypot(dx, dy);
    const t = clamp(((x - x0) * dx + (y - y0) * dy) / (n * n));
    const d2 = (x - x0 - dx * t) ** 2 + (y - y0 - dy * t) ** 2;
    const w = 1 / (d2 + 20) ** 1.5;
    vx += (dx / n) * w;
    vy += (dy / n) * w;
  }
  let n = Math.hypot(vx, vy) || 1;
  vx /= n;
  vy /= n;
  for (const c of [BIG, SMALL]) {
    const ex = (x - c.x) / c.a;
    const ey = (y - c.y) / c.b;
    const r = Math.hypot(ex, ey);
    const w = 1 - smooth(0.8, 1.3, r);
    if (w <= 0) continue;
    // Clockwise on screen, drawn inward.
    const tx = c.a * (-ey - c.q * ex);
    const ty = c.b * (ex - c.q * ey);
    const m = Math.hypot(tx, ty) || 1;
    vx = lerp(vx, tx / m, w);
    vy = lerp(vy, ty / m, w);
  }
  // The current parts around each star.
  for (const [sx, sy, r] of [...STARS, [ORB.x, ORB.y, ORB.r]]) {
    const dx = x - sx;
    const dy = y - sy;
    const d = Math.hypot(dx, dy) || 1;
    const w = 1 - smooth(r * 0.9, r * 1.3 + 5, d);
    if (w <= 0) continue;
    const out = (vx * dx + vy * dy) / d;
    vx -= (out * dx * w) / d;
    vy -= (out * dy * w) / d;
  }
  n = Math.hypot(vx, vy) || 1;
  return [vx / n, vy / n];
}

// Evenly spaced streamlines, then the nearest lane and the distance along it for every pixel.
function traceLanes(sep) {
  const X0 = -8;
  const Y0 = -6;
  const cols = Math.ceil((W + 16) / sep);
  const rows = Math.ceil((SKY + 12) / sep);
  const grid = Array.from({ length: cols * rows }, () => []);
  const cell = (x, y) => Math.floor((y - Y0) / sep) * cols + Math.floor((x - X0) / sep);
  const inside = (x, y) => x > X0 && y > Y0 && x < X0 + cols * sep && y < Y0 + rows * sep;
  const blocked = (x, y, lim, self, at) => {
    const cx = Math.floor((x - X0) / sep);
    const cy = Math.floor((y - Y0) / sep);
    for (let j = Math.max(0, cy - 1); j <= Math.min(rows - 1, cy + 1); j++)
      for (let i = Math.max(0, cx - 1); i <= Math.min(cols - 1, cx + 1); i++)
        for (const q of grid[j * cols + i]) {
          if (q.lane === self && Math.abs(q.s - at) < sep * 3) continue;
          if ((q.x - x) ** 2 + (q.y - y) ** 2 < lim * lim) return true;
        }
    return false;
  };
  const lanes = [];
  const seeds = [[2, 100]];
  const step = 0.6;
  const grow = (x, y) => {
    if (!inside(x, y) || blocked(x, y, sep * 0.95, -1, 0)) return;
    const id = lanes.length;
    const pts = [{ x, y, s: 0, lane: id }];
    grid[cell(x, y)].push(pts[0]);
    for (const dir of [1, -1]) {
      let px = x;
      let py = y;
      for (let s = step; s < 700; s += step) {
        const [ax, ay] = wind(px, py);
        const [vx, vy] = wind(px + ax * step * 0.5 * dir, py + ay * step * 0.5 * dir);
        px += vx * step * dir;
        py += vy * step * dir;
        if (!inside(px, py) || blocked(px, py, sep * 0.55, id, s * dir)) break;
        const q = { x: px, y: py, s: s * dir, lane: id };
        grid[cell(px, py)].push(q);
        pts.push(q);
      }
    }
    if (pts.length * step < 9) {
      for (const q of pts) grid[cell(q.x, q.y)] = grid[cell(q.x, q.y)].filter((k) => k !== q);
      return;
    }
    lanes.push(pts);
    for (let k = 0; k < pts.length; k += 5) {
      const [vx, vy] = wind(pts[k].x, pts[k].y);
      seeds.push([pts[k].x - vy * sep, pts[k].y + vx * sep], [pts[k].x + vy * sep, pts[k].y - vx * sep]);
    }
  };
  for (let k = 0; k < seeds.length; k++) grow(...seeds[k]);
  const lane = new Int32Array(W * SKY);
  const along = new Float32Array(W * SKY);
  for (let y = 0; y < SKY; y++)
    for (let x = 0; x < W; x++) {
      let best = 1e9;
      const cx = Math.floor((x + 0.5 - X0) / sep);
      const cy = Math.floor((y + 0.5 - Y0) / sep);
      for (let R = 1; best === 1e9 && R < 6; R++)
        for (let j = Math.max(0, cy - R); j <= Math.min(rows - 1, cy + R); j++)
          for (let i = Math.max(0, cx - R); i <= Math.min(cols - 1, cx + R); i++)
            for (const q of grid[j * cols + i]) {
              const d = (q.x - x - 0.5) ** 2 + (q.y - y - 0.5) ** 2;
              if (d < best) {
                best = d;
                lane[y * W + x] = q.lane;
                along[y * W + x] = q.s;
              }
            }
    }
  return { lane, along, count: lanes.length };
}

// ---------------------------------------------------------------- the sky

// Broad currents: polyline, half width, tone in ramp steps.
const CURRENTS = [
  [GUIDES[1].map(([x, y]) => [x, y + 5]), 13, 3.6],
  [GUIDES[2], 9, 1.4],
  [GUIDES[3].slice(0, 9), 8, 1.2],
  [GUIDES[4], 13, 4.4],
  [GUIDES[5], 15, 3.6],
  [[[60, 22], [130, 34], [200, 12], [270, 10]], 9, -1.2],
  [[[287, 88], [283, 118], [249, 140]], 8, -2],
  [[[368, 92], [392, 118], [380, 140]], 10, -1.6],
  [[[100, 122], [128, 128]], 11, -1.8],
].map(([pts, w, t]) => [segs(pts), w, t]);

// Tones across one arm of a swirl, from the pale crest to the dark trough behind it.
const ARM = [3.2, 3.6, 3, 2, 1.2, 1.6, 0.6, -0.4, -1.4, -2, -1.2, -0.2, 0.8, 0.2, 1.4, 2.4];

// One lane's worth of brush strokes: a tone offset for every pixel along it.
function dashes(len, seed, min = 7, max = 20, spread = 1) {
  const t = new Float32Array(len);
  for (let s = 0, k = 0; s < len; k++) {
    let n = min + Math.floor(hash(k, 1, seed) * (max - min));
    if (len - s - n < min + 2) n = len - s;
    const v = [-1, -0.55, -0.2, 0.15, 0.5, 1.1][Math.floor(hash(k, 2, seed) * 6)] * spread;
    const gap = 1 + (hash(k, 3, seed) < 0.3);
    // Values above 40 mark the ochre strokes that ride the bright currents.
    for (let i = 0; i < n; i++) t[s + i] = (n < 12 && hash(k, 4, seed) < 0.13 ? 50 : 0) + v - (i >= n - gap ? 1.1 : 0);
    s += n;
  }
  return t;
}

function makeSky() {
  const { lane, along, count } = traceLanes(2.7);
  const lanes = Array.from({ length: count }, (_, k) => {
    const len = 74 + Math.floor(hash(k, 1, 7) * 44);
    return { len, tab: dashes(len, 1000 + k), off: hash(k, 2, 7) * len };
  });
  const n = W * SKY;
  const tone = new Float32Array(n);
  const arm = new Float32Array(n);
  const armW = new Float32Array(n);
  for (let y = 0; y < SKY; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let t = 2.1 + 2 * smooth(20, 190, y) + (noise(x / 34, y / 15, 21) - 0.5) * 2;
      for (const [s, w, v] of CURRENTS) t += v * Math.exp(-((nearest(s, x, y) / w) ** 2));
      for (const c of [BIG, SMALL]) {
        const ex = (x + 0.5 - c.x) / c.a;
        const ey = (y + 0.5 - c.y) / c.b;
        const r = Math.hypot(ex, ey);
        const w = 1 - smooth(0.78, 1.12, r);
        if (w <= 0) continue;
        t = lerp(t, 4.6, w);
        armW[i] = w;
        arm[i] = frac((Math.atan2(ey, ex) + Math.log(r + 0.03) / c.q) / Math.PI + 8);
      }
      t += 2.2 * Math.exp(-Math.max(0, Math.hypot(x - ORB.x, y - ORB.y) - ORB.r) / 12);
      tone[i] = t;
    }
  return { lane, along, lanes, tone, arm, armW };
}

function drawSky(f, S, P, p) {
  const { lane, along, lanes, tone, arm, armW } = S.sky;
  const top = P.sky.length - 1;
  for (let i = 0; i < W * SKY; i++) {
    const L = lanes[lane[i]];
    let k = Math.floor(along[i] + L.off - p * L.len) % L.len;
    if (k < 0) k += L.len;
    let d = L.tab[k];
    const warm = d > 40;
    if (warm) d -= 50;
    let t = tone[i] + d;
    if (armW[i] > 0) t += armW[i] * ARM[Math.floor(frac(arm[i] - p) * 16)];
    f[i] = warm && t > 5.5 ? P.warm[clamp(Math.floor(t - 5), 0, 4)] : P.sky[clamp(Math.floor(t), 0, top)];
  }
}

// ---------------------------------------------------------------- stars, moon and sun

// Concentric strokes around a light. A ring turns by whole repeats of its own pattern.
const RING = 2.2;
function makeHalo([x, y, r], hole, seed) {
  const rings = [];
  for (let j = 0; hole + j * RING < r + 2; j++) {
    const c = TAU * (hole + j * RING + 1);
    const m = Math.max(1, Math.round(c / 95));
    const len = Math.max(6, Math.round(c / m));
    rings.push({ len, m, tab: dashes(len, seed * 60 + j, 5, 13, 0.9) });
  }
  const px = [];
  for (let dy = -r - 2; dy <= r + 2; dy++)
    for (let dx = -r - 2; dx <= r + 2; dx++) {
      const d = Math.hypot(dx, dy);
      const X = x + dx;
      const Y = y + dy;
      if (d < hole || d >= r + 1 || X < 0 || X >= W || Y < 0) continue;
      const j = Math.floor((d - hole) / RING);
      const a = (Math.atan2(dy, dx) / TAU + 1) % 1;
      const e = (d - hole) / (r - hole);
      px.push({
        i: Y * W + X, ring: rings[j], k: a * rings[j].m * rings[j].len,
        t: 6.6 - 6.4 * e ** 0.85, loose: e > 0.66, rim: e > 0.5 && d < r, arm: frac(a + Math.log(d + 1) / 2.2),
      });
    }
  return { x, y, r, px, cyc: 3 + Math.floor(hash(seed, 1, 31) * 4), ph: hash(seed, 2, 31) };
}

function drawHalo(f, h, r, p, curl = 0) {
  const pulse = 0.55 * wave(p, h.cyc, h.ph) + 0.3 * wave(p, h.cyc * 2 + 1, h.ph * 3);
  for (const q of h.px) {
    const n = q.ring.len;
    let d = q.ring.tab[((Math.floor(q.k - p * n) % n) + n) % n];
    if (d > 40) { // a few strokes of pure white around the rim, as thick as the paint in the original
      if (q.rim) {
        f[q.i] = r[7];
        continue;
      }
      d -= 50;
    }
    if (q.loose && d < -0.4) continue; // the sky shows between the outer strokes
    f[q.i] = r[clamp(Math.floor(q.t + d + pulse + curl * (ARM[Math.floor(frac(q.arm - p) * 16)] - 0.8)), 0, 7)];
  }
}

function disc(f, x, y, r, color) {
  for (let dy = -Math.ceil(r); dy <= r + 1; dy++)
    for (let dx = -Math.ceil(r); dx <= r + 1; dx++) {
      const d = Math.hypot(dx, dy);
      if (d <= r) {
        const c = color(dx, dy, d);
        if (c !== undefined) put(f, x + dx, y + dy, c);
      }
    }
}

function drawLights(f, S, P, mode, p) {
  if (mode === "dark") {
    S.halos.forEach((h, k) => {
      const kind = STARS[k][3];
      drawHalo(f, h, kind === 2 ? P.white : P.halo, p);
      const r = Math.max(1.5, h.r * 0.26);
      disc(f, h.x, h.y, r, (dx, dy, d) => (kind === 0 ? P.core[d < r * 0.6 ? 0 : 1] : kind === 1 ? P.core[d < r * 0.5 ? 1 : 2] : P.core[d < r * 0.6 ? 3 : 2]));
    });
    drawHalo(f, S.orb, P.halo, p);
    disc(f, ORB.x, ORB.y, 15, (dx, dy, d) => {
      const inner = Math.hypot(dx - 5.5, dy + 2.5);
      if (inner < 12) return P.halo[brush(dx + 40, dy + 40, 1.2, 77, 2.4, 6) > 0.1 ? 6 : 5];
      return P.core[d > 13.6 || brush(dx + 40, dy * 1.4 + 40, 1.4, 78, 2, 7) < -0.25 ? 0 : inner < 13.2 ? 2 : 1];
    });
  } else {
    // By day the wind rolls little clouds where the stars were.
    for (const h of S.curls) drawHalo(f, h, P.white, p, 1.1);
    drawHalo(f, S.orb, P.halo, p);
    disc(f, ORB.x, ORB.y, 15, (dx, dy, d) => P.core[d > 13.7 ? 0 : d > 11.6 ? 1 : d > 8.5 || dy > 4 - dx * 0.4 ? 2 : 3]);
  }
}

// ---------------------------------------------------------------- the brush

// Tone of the painted stroke under a point, in [-0.5, 0.5]. Strokes lie along `angle`.
function brush(x, y, angle, seed, wide = 2.2, long = 11) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const lane = Math.floor((y * c - x * s + (noise(x / 22, y / 14, seed) - 0.5) * 5) / wide);
  const cell = Math.floor((x * c + y * s) / (long * (0.7 + 0.6 * hash(lane, 1, seed))) + hash(lane, 2, seed) * 9);
  return hash(lane, cell, seed + 1) - 0.5;
}

// Fills a polygon. The outline wanders by up to `wob` pixels, the way a hand draws it.
function poly(L, pts, paint, seed = 1, wob = 0.7) {
  const xs = pts.map((q) => q[0]);
  const ys = pts.map((q) => q[1]);
  for (let y = Math.floor(Math.min(...ys)) - 1; y <= Math.max(...ys) + 1; y++)
    for (let x = Math.floor(Math.min(...xs)) - 1; x <= Math.max(...xs) + 1; x++) {
      const sx = x + 0.5 + (noise(x / 4.5, y / 4.5, seed) - 0.5) * 2 * wob;
      const sy = y + 0.5 + (noise(x / 4.5, y / 4.5, seed + 1) - 0.5) * 2 * wob;
      let hit = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[j];
        if (ay > sy !== by > sy && sx < ((bx - ax) * (sy - ay)) / (by - ay) + ax) hit = !hit;
      }
      if (hit) L.set(x, y, paint(x, y));
    }
}

const SCRATCH = new Layer();
const fresh = () => (SCRATCH.m.fill(0), SCRATCH);

// Lays the scratch drawing on a layer inside a dark contour, as the painting outlines its houses.
function inked(L, ink, lights) {
  const { m, c } = SCRATCH;
  // A house in front hides the lamps behind it. A sliver of a window is worse than none.
  for (const w of lights) if (w.panes.filter(([x, y]) => !m[y * W + x]).length < w.panes.length * 0.7) w.panes = [];
  for (let y = 1; y < H - 1; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (m[i]) L.set(x, y, c[i]);
      else if (ink !== undefined && ((x > 0 && m[i - 1]) || (x < W - 1 && m[i + 1]) || m[i + W])) L.set(x, y, ink);
    }
}

// The scratch drawing as rows, so each row can lean on its own.
function lift(props) {
  const { m, c } = SCRATCH;
  const rows = [];
  for (let y = 0; y < H; y++) {
    const at = [];
    for (let x = 0; x < W; x++) if (m[y * W + x]) at.push(x, c[y * W + x]);
    if (at.length) rows.push([y, at]);
  }
  return { rows, ...props };
}

// A sprite inside a one-pixel contour, so small figures stand clear of the wheat.
function figure(f, rows, x, y, ink, contour) {
  const flat = Object.fromEntries(Object.keys(ink).map((k) => [k, contour]));
  for (const [i, j] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) sprite(f, rows, x + i, y + j, flat);
  sprite(f, rows, x, y, ink);
}

function sway(f, s, bend) {
  for (const [y, at] of s.rows) {
    const d = Math.round(bend(y));
    for (let k = 0; k < at.length; k += 2) {
      const x = at[k] + d;
      if (x >= 0 && x < W) f[y * W + x] = at[k + 1];
    }
  }
}

// ---------------------------------------------------------------- hills and valley

const BACK = line([[318, 190], [340, 183], [356, 178], [371, 173], [388, 170], [404, 168], [418, 163], [429, 158], [437, 150], [446, 148], [453, 150], [459, 142], [466, 137], [475, 139], [483, 135], [493, 138], [502, 133], [512, 131]]);
const LEFT = line([[0, 193], [15, 189], [34, 190], [57, 197], [88, 199], [114, 194], [133, 187], [149, 182], [163, 183], [178, 189], [193, 195], [214, 197], [242, 193]]);
const HUMP = line([[214, 200], [232, 192], [250, 183], [270, 175], [290, 170], [307, 167], [322, 168], [337, 172], [350, 179], [364, 187], [380, 194]]);
const SLOPE = line([[322, 203], [342, 197], [362, 189], [386, 182], [414, 177], [444, 173], [476, 171], [512, 171]]);
const NEAR = line([[0, 206], [28, 203], [61, 207], [104, 205], [139, 200], [170, 203], [215, 204], [262, 199], [300, 201], [345, 206], [392, 205], [440, 207], [482, 203], [512, 204]]);
const TRACK = line([[336, 205], [362, 200], [388, 193], [415, 188], [446, 184], [480, 182], [512, 182]]);

function hill(L, r, top, x0, x1, base, seed, { angle = 0.5, tone = 0.5, ink, wide = 2.4, long = 10, rough = 0 }) {
  for (let x = x0; x <= x1; x++) {
    const y0 = Math.round(top(x) - rough * noise(x / 3, 2, seed) - rough * 0.6 * noise(x / 1.4, 5, seed));
    // The side that turns to the light is brighter.
    const face = clamp((top(x + 5) - top(x - 5)) * 0.035, -0.16, 0.16) * (x < ORB.x ? 1 : -1);
    for (let y = y0; y <= base; y++) {
      const u = y - y0;
      let v = tone + face + brush(x, u + (y0 - top(x)) * 0.4, angle, seed, wide, long) * 0.5 - 0.12 * smooth(2, 26, u);
      if (u < 3) v += 0.18;
      L.set(x, y, u === 0 && ink !== undefined ? ink : pick(r, clamp(v, 0, 0.999)));
    }
  }
}

function paintHills(P) {
  const L = new Layer();
  hill(L, P.ridge, BACK, 318, W - 1, 214, 101, { angle: 1.2, tone: 0.42, ink: P.ridge[0], rough: 3.2, long: 6 });
  hill(L, P.hill, LEFT, 0, 244, 214, 104, { angle: 0.42, tone: 0.5, ink: P.hill[0] });
  hill(L, P.hill, HUMP, 214, 380, 214, 107, { angle: -0.5, tone: 0.52, ink: P.hill[0] });
  hill(L, P.slope, SLOPE, 322, W - 1, 218, 110, { angle: -0.62, tone: 0.5, ink: P.hill[1], long: 13 });
  // The drovers' track over the pale slope.
  for (let x = 340; x < W; x++) {
    const y = Math.round(TRACK(x) + (noise(x / 7, 1, 113) - 0.5) * 1.6);
    L.set(x, y, P.slope[5]);
    if (hash(x >> 2, 1, 114) < 0.6) L.set(x, y + 1, P.slope[hash(x >> 2, 2, 114) < 0.5 ? 4 : 1]);
  }
  // Valley floor: strips of field with their own crop, split by dark hedges.
  for (let x = 0; x < W; x++)
    for (let y = Math.round(NEAR(x)); y < H; y++) {
      const u = y - NEAR(x);
      const strip = Math.floor(u / 6.5 + noise(x / 40, 1, 121) * 1.4);
      const plot = Math.floor((x + strip * 37 + u * 1.2) / (44 + 18 * hash(strip, 1, 122)));
      let v = 0.42 + (hash(plot, strip, 123) - 0.5) * 0.42 + brush(x, y, 0.06 * (hash(strip, 4, 122) - 0.5), 124, 2.1, 13) * 0.36;
      if (u < 1) v = 0.05;
      L.set(x, y, pick(P.field, clamp(v, 0, 0.999)));
    }
  return L.clean();
}

// ---------------------------------------------------------------- trees

// Olive or garden bush: round billows, each brushed in curls about its own middle.
function clump(r, bark, cx, by, w, h, seed, trunk = true) {
  const L = fresh();
  const lx = clamp((ORB.x - cx) / 160, -0.8, 0.8);
  if (trunk) for (const [ox, dir] of [[(hash(seed, 7, 1) - 0.5) * w * 0.4, hash(seed, 8, 1) - 0.5]])
    for (let k = 0; k < h * 0.5; k++) {
      const x = cx + ox + dir * Math.max(0, k - 2) + (noise(k / 2, ox, seed) - 0.5) * 2;
      L.set(x, by - k, bark[1]);
      L.set(x + 1, by - k, bark[lx > 0 ? 2 : 0]);
    }
  const foot = by - (trunk ? h * 0.12 : 0);
  const puffs = [];
  const n = 5 + Math.round(w / 5);
  for (let k = 0; k < n; k++) {
    const u = (k + 0.5) / n * 2 - 1 + (hash(k, 1, seed) - 0.5) * 0.3;
    const rad = h * (0.24 + 0.13 * hash(k, 2, seed));
    const reach = Math.sqrt(Math.max(0, 1 - u * u));
    puffs.push([cx + u * (w / 2 - rad * 0.7), foot - rad - hash(k, 3, seed) * Math.max(0, reach * (h - 2 * rad)), rad]);
  }
  puffs.sort((a, b) => a[1] - b[1]);
  for (const [px, py, rad] of puffs)
    for (let y = Math.floor(py - rad); y <= py + rad; y++)
      for (let x = Math.floor(px - rad); x <= px + rad; x++) {
        const dx = x + 0.5 - px;
        const dy = y + 0.5 - py;
        const d = Math.hypot(dx, dy) + (noise(x / 2.5, y / 2.5, seed + 3) - 0.5) * 1.4;
        if (d > rad) continue;
        const ring = Math.floor(d / 1.7);
        const dash = Math.floor((Math.atan2(dy, dx) / TAU + 1) * Math.max(3, d * 1.2) + hash(ring, 1, seed) * 5);
        const lit = (dx * lx - dy * 0.75) / rad;
        let v = 0.42 + 0.34 * lit + (hash(ring, dash, seed + 4) - 0.5) * 0.36 + 0.12 * (foot - y) / h;
        if (d > rad - 1 && lit < 0.1) v = 0.06;
        L.set(x, y, pick(r, clamp(v, 0, 0.999)));
      }
  return lift({ by, h, amp: Math.min(1.5, h / 11), cyc: 8 + Math.floor(hash(seed, 5, 1) * 5), ph: hash(seed, 6, 1) });
}
// Crowns lean downwind and spring back. The foot never moves.
const rustle = (s, p) => (y) => s.amp * clamp((s.by - y) / s.h) ** 1.3 * (0.35 + wave(p, s.cyc, s.ph - y / 40));

// ---------------------------------------------------------------- the cypress

const CYPRESS_X = line([[13, 80], [22, 82], [34, 80], [47, 76], [58, 76], [69, 80], [86, 83], [106, 80], [128, 78], [152, 81], [184, 80], [216, 83], [264, 85]]);
const FLAME = line([[13, 0.4], [22, 1.6], [36, 2.4], [52, 2.8], [62, 3.8], [74, 6.4], [90, 8.4], [110, 11], [135, 14], [165, 18.5], [200, 24], [228, 28], [250, 28], [262, 22], [269, 12]]);
// Side flames: tip x, tip y, foot x, foot y, half width, bow.
const TONGUES = [
  [67, 80, 74, 150, 6, -2.5], [97, 106, 88, 186, 7.5, 3], [60, 122, 70, 214, 9, -3], [102, 146, 92, 226, 9.5, 3.5],
  [53, 172, 68, 256, 11, -4], [113, 150, 104, 268, 15, 5], [50, 212, 66, 268, 12, -3], [128, 196, 113, 269, 13, 5], [137, 232, 122, 268, 8, 4],
];
const INNER = [
  [74, 96, 77, 176, 4.4, -3], [88, 112, 85, 200, 5, 3], [71, 142, 74, 232, 6.4, -4], [93, 158, 95, 246, 7, 4],
  [63, 184, 69, 260, 6.6, -4], [82, 172, 84, 264, 7, 4], [107, 184, 103, 266, 7.4, 4], [74, 206, 75, 268, 7, -3],
  [59, 228, 66, 267, 6, -3], [121, 214, 114, 267, 6.6, 4], [93, 218, 94, 269, 6.4, 3], [104, 232, 106, 268, 5.6, -3],
];

function flame(P, seed, y0, y1, center, half, lit) {
  const L = fresh();
  const r = P.cypress;
  for (let y = Math.floor(y0); y <= y1; y++) {
    const c = center(y);
    const w = half(y) * (1 + (noise(y / 4, 3, seed) - 0.5) * 0.35);
    for (let x = Math.floor(c - w); x <= c + w; x++) {
      const u = (x + 0.5 - c) / Math.max(0.8, w);
      if (Math.abs(u) > 1) continue;
      // Long strokes climb the flame in waves and gather at its tip.
      const s = u * half(y) + 2.8 * Math.sin(y / 11 + seed) + 0.9 * Math.sin(y / 4.7 + seed * 2);
      const lane = Math.floor(s / 1.7);
      const dash = Math.floor(y / (9 + 7 * hash(lane, 1, seed)) + hash(lane, 2, seed) * 7);
      let v = 0.36 + lit + 0.2 * u + (hash(lane, dash, seed + 1) - 0.5) * 0.46;
      if (u > 0.72 || (w < 2.5 && u > 0)) v += 0.24;
      if (u < -0.7) v -= 0.2;
      const brown = hash(lane, dash, seed + 2) < 0.1 && w > 4 && Math.abs(u) < 0.75;
      L.set(x, y, brown ? P.bark[hash(lane, dash, seed + 3) < 0.6 ? 1 : 2] : pick(r, clamp(v, 0, 0.999)));
    }
  }
  return lift({});
}

function makeCypress(P) {
  const tongue = ([tx, ty, fx, fy, w, bow], k, lit) => {
    const t = (y) => clamp((y - ty) / (fy - ty));
    return flame(P, 300 + k * 7, ty, fy, (y) => lerp(tx, fx, t(y) ** 0.75) + bow * Math.sin(t(y) * TAU * 0.85), (y) => 0.5 + w * t(y) ** 0.7 * (1 - 0.45 * smooth(0.75, 1, t(y))), lit);
  };
  return [
    ...TONGUES.map((q, k) => tongue(q, k, -0.05)),
    flame(P, 290, 13, 266, CYPRESS_X, FLAME, 0),
    ...INNER.map((q, k) => tongue(q, k + 20, 0.03 + 0.07 * hash(k, 1, 299))),
  ];
}
// A wave climbs the tree every five seconds and the thin tip swings the furthest.
const cypressBend = (p) => (y) => 2.7 * clamp((262 - y) / 250) ** 1.7 * (0.25 + 0.75 * wave(p, 7, y / 150) + 0.35 * wave(p, 11, y / 110 + 0.3));

// ---------------------------------------------------------------- the village

// Window shapes. k frame, 1 to 3 glass from dim to bright.
const PANES = [
  ["kkkk", "k3k2", "k2k2", "kkkk", "k2k1"], [".kk.", "k32k", "k22k", "k21k"], ["333", "k2k", "212"], ["k3k", "k2k", "k2k", "k1k"],
  ["32", "22", "21"], ["3k2", "2k2"], ["k33k", "kkkk", "k22k"], [".3.", "323", "222", "212"],
];

function house(L, P, lights, o) {
  const { x, y, g, s, h, r, seed } = o;
  const d = o.flip ? -1 : 1;
  const j = (k, a = 1.6) => (hash(k, 9, seed) - 0.5) * a;
  const X = (u) => x + d * u;
  const T = fresh();
  const wall = P[o.wall ?? "plaster"];
  const roof = P[o.roof];
  const plaster = (tone) => (px, py) => pick(wall, clamp(tone + brush(px, py, 0.2, seed, 1.8, 6) * 0.26 - (y - py < 2 ? 0.16 : 0) + (o.pale ?? 0), 0, 0.999));
  const eaves = [X(g) + j(5, 0.8), y - h + j(6)];
  const far = [X(g + s) + j(7), y - h + j(8, 2.2)];
  const apex = [X(g * 0.5) + j(9), y - h - r];
  const end = [X(g * 0.5 + s) + j(10), y - h - r + 0.6 + j(11, 2)];
  const back = [X(0) + j(3, 0.8), y - h + j(4)];
  poly(T, [[X(g), y + 1], [X(g + s) + j(2), y + j(12)], far, eaves], plaster(o.flip ? 0.36 : 0.64), seed);
  poly(T, [[X(0), y + j(13)], [X(g), y + 1], eaves, apex, back], plaster(o.flip ? 0.7 : 0.42), seed);
  const sagX = lerp(apex[0], end[0], 0.55);
  const shingles = (px, py) => {
    const row = Math.floor((py - lerp(apex[1], end[1], (px - apex[0]) / (end[0] - apex[0]))) / 1.8 + 0.3);
    const cell = Math.floor((px + row * 1.7 + hash(row, 1, seed) * 5) / (2.6 + 2.4 * hash(row, 2, seed)));
    return pick(roof, clamp((o.flip ? 0.4 : 0.56) + (hash(cell, row, seed) - 0.5) * 0.56 + (row <= 0 ? 0.2 : 0), 0, 0.999));
  };
  poly(T, [apex, [sagX, (apex[1] + end[1]) / 2 + 1.3], end, [far[0] + d * 1.4, far[1] + 1.8], [lerp(eaves[0], far[0], 0.5), (eaves[1] + far[1]) / 2 + 2.6], [eaves[0] + d * 0.4, eaves[1] + 1.8]], shingles, seed);
  // Barge boards on the gable.
  for (const [a, b] of [[apex, back], [apex, eaves]])
    for (let k = 0; k <= 24; k++) {
      const t = k / 22;
      T.set(lerp(a[0], b[0], t), lerp(a[1], b[1], t) - 0.4, roof[a === apex && b === back ? 1 : 3]);
    }
  for (const [u, w, up] of o.chimneys ?? []) {
    const cy = lerp(apex[1], end[1], clamp((u - g * 0.5) / s));
    for (let yy = -up; yy < 3; yy++) for (let i = 0; i < w; i++)
      T.set(X(u) + i + (yy < -up / 2 ? j(20, 1) : 0), cy + yy, yy === -up ? roof[4] : wall[clamp((i === w - 1 ? 3 : 1) + (hash(i, yy, seed) < 0.3 ? 1 : 0), 0, 5)]);
  }
  for (const [u, w, dh] of o.doors ?? [])
    for (let k = 0; k < dh; k++) for (let i = 0; i < w; i++)
      if (k < dh - 1 || (i > 0 && i < w - 1) || w < 3) T.set(X(u) + i, y - k, i === 0 ? P.bark[0] : P.bark[(k + i) % 3 === 0 ? 2 : 1]);
  const lit = [];
  for (const [u, v, kind, on, shutters] of o.windows ?? []) {
    const rows = PANES[kind];
    const wx = Math.round(X(u));
    const wy = Math.round(y - v);
    sprite2(T, rows, wx, wy, { k: P.ink, 1: P.unlit[0], 2: P.unlit[1], 3: P.unlit[2] });
    if (shutters) rows.forEach((row, k) => {
      if (shutters & 1) T.set(wx - 1, wy + k, P.shutter[k & 1]);
      if (shutters & 2) T.set(wx + row.length, wy + k, P.shutter[(k + 1) & 1]);
    });
    if (on) lit.push(lamp(rows, wx, wy, on, Math.round(y + 2), seed + u));
  }
  inked(L, P.ink, lights);
  lights.push(...lit);
}
const lamp = (rows, x, y, on, foot, seed) => ({
  panes: rows.flatMap((row, j) => [...row].flatMap((ch, i) => (ch >= "1" && ch <= "3" ? [[x + i, y + j, Number(ch)]] : []))),
  x: x + rows[0].length / 2, on, foot, seed,
});
const sprite2 = (L, rows, x, y, ink) => rows.forEach((row, j) => [...row].forEach((ch, i) => ink[ch] !== undefined && L.set(x + i, y + j, ink[ch])));

const ALWAYS = [[-1, 2]];
// x is the outer corner of the gable, g its width, s the length of the side wall, h the wall and r the
// roof height. A window is [from the corner, up, shape, lit spans in loop phase, shutters].
const HOUSES_BACK = [
  { x: 143, y: 217, g: 7, s: 11, h: 6, r: 5, roof: "slate", seed: 401, windows: [[9, 5, 4, ALWAYS]] },
  { x: 176, y: 221, g: 7, s: 10, h: 7, r: 5, roof: "tile", seed: 402, flip: true, windows: [[12, 5, 5, [[0.2, 0.9]]]], chimneys: [[9, 2, 4]] },
  { x: 236, y: 215, g: 6, s: 10, h: 5, r: 5, roof: "slate", seed: 404, windows: [[2, 5, 4, [[-1, 0.35], [0.7, 2]]]] },
  { x: 250, y: 220, g: 8, s: 13, h: 7, r: 6, roof: "tile", seed: 403, windows: [[2, 6, 4, ALWAYS], [14, 5, 5]] },
  { x: 288, y: 216, g: 6, s: 9, h: 6, r: 4, roof: "slate", seed: 405, flip: true, windows: [[10, 5, 5, ALWAYS]] },
  { x: 330, y: 218, g: 7, s: 12, h: 6, r: 5, roof: "slate", seed: 406, windows: [[2, 5, 4, ALWAYS], [13, 4, 5]] },
  { x: 366, y: 219, g: 8, s: 12, h: 8, r: 6, roof: "tile", seed: 407, flip: true, windows: [[3, 6, 4, [[-1, 0.6]]], [14, 5, 5, ALWAYS]], chimneys: [[12, 2, 5]] },
  { x: 367, y: 224, g: 7, s: 11, h: 9, r: 5, roof: "slate", seed: 411, windows: [[11, 7, 3, ALWAYS]] },
  { x: 433, y: 217, g: 6, s: 10, h: 6, r: 5, roof: "tile", seed: 408, windows: [[2, 7, 4, ALWAYS]] },
  { x: 466, y: 221, g: 8, s: 13, h: 8, r: 7, roof: "slate", seed: 409, flip: true, windows: [[3, 6, 4, [[-1, 0.5], [0.85, 2]]]] },
  { x: 468, y: 216, g: 6, s: 9, h: 6, r: 4, roof: "tile", seed: 412, windows: [[9, 4, 4]] },
  { x: 495, y: 222, g: 8, s: 14, h: 9, r: 6, roof: "tile", seed: 410, windows: [[3, 7, 4, ALWAYS], [12, 6, 5, ALWAYS]], chimneys: [[9, 2, 5]] },
];
const HOUSES_FRONT = [
  // The farm on the left, with its stove lit.
  { x: 5, y: 243, g: 14, s: 26, h: 12, r: 10, roof: "tile", seed: 420, windows: [[5, 10, 1, ALWAYS, 0], [18, 9, 0, ALWAYS, 3], [32, 9, 6, [[-1, 0.42], [0.74, 2]], 1]], doors: [[25, 4, 8]], chimneys: [[23, 4, 7], [9, 2, 3]] },
  { x: 146, y: 240, g: 12, s: 18, h: 9, r: 8, roof: "slate", seed: 421, windows: [[4, 8, 3, ALWAYS], [22, 7, 0, [[0.15, 0.8]], 2]], doors: [[15, 3, 6]], chimneys: [[17, 3, 5]] },
  { x: 208, y: 247, g: 13, s: 22, h: 9, r: 9, roof: "tile", seed: 422, flip: true, windows: [[7, 8, 1, ALWAYS], [27, 7, 6, ALWAYS, 1]], doors: [[18, 3, 6]] },
  { x: 214, y: 241, g: 10, s: 15, h: 11, r: 8, roof: "slate", seed: 423, windows: [[3, 9, 7, [[-1, 0.3], [0.55, 2]]], [16, 8, 3, ALWAYS]], chimneys: [[16, 3, 5]] },
  { x: 280, y: 245, g: 13, s: 21, h: 9, r: 9, roof: "tile", seed: 424, windows: [[4, 8, 0, ALWAYS, 1], [18, 7, 6], [27, 7, 3, ALWAYS]], doors: [[22, 3, 6]] },
  { x: 349, y: 238, g: 11, s: 16, h: 11, r: 8, roof: "slate", seed: 425, flip: true, windows: [[5, 10, 1, ALWAYS], [20, 7, 4, [[0.1, 0.65]]]], chimneys: [[15, 3, 5]] },
  { x: 346, y: 246, g: 12, s: 24, h: 8, r: 9, roof: "tile", seed: 426, windows: [[4, 7, 3, ALWAYS], [17, 6, 6, ALWAYS, 2], [28, 6, 4]] },
  // Beside the church: someone carries a candle up to bed and comes down again before dawn.
  { x: 437, y: 238, g: 12, s: 15, h: 14, r: 8, roof: "tile", seed: 427, windows: [[4, 7, 0, [[-1, 0.3], [0.86, 2]]], [5, 15, 4, [[0.33, 0.52], [0.8, 0.84]]], [19, 8, 6, ALWAYS, 1]], doors: [[15, 3, 7]] },
  { x: 460, y: 247, g: 12, s: 17, h: 8, r: 9, roof: "tile", seed: 429, windows: [[4, 7, 7, ALWAYS], [16, 6, 5, ALWAYS]] },
  { x: 484, y: 244, g: 14, s: 24, h: 11, r: 10, roof: "slate", seed: 428, windows: [[5, 10, 1, ALWAYS], [18, 8, 0, [[-1, 0.62], [0.68, 2]], 3]], doors: [[25, 4, 8]], chimneys: [[12, 4, 6]] },
];

function paintChurch(L, P, lights) {
  const T = fresh();
  const wall = (tone) => (x, y) => pick(P.plaster, clamp(tone + brush(x, y, 1.4, 440, 1.7, 6) * 0.26 - (y > 230 ? 0.15 : 0), 0, 0.999));
  const roof = (tone) => (x, y) => pick(P.slate, clamp(tone + brush(x, y, 0.9, 441, 1.7, 5) * 0.4, 0, 0.999));
  // Nave roof, choir, two steep gables, then the tower with its needle.
  poly(T, [[415, 233], [415, 219], [427, 220.5], [428.5, 233]], wall(0.62), 442);
  poly(T, [[414, 211], [421, 212.4], [430, 221.6], [414, 221]], roof(0.62), 442);
  poly(T, [[390, 206], [403, 204.6], [410, 206], [412, 220], [386, 220]], roof(0.36), 443);
  poly(T, [[384, 233], [384.6, 217], [390.6, 205.4], [397, 217.4], [397, 233.6]], wall(0.5), 444);
  poly(T, [[396, 234], [396, 216], [402.4, 203], [408.6, 216], [408.4, 234]], wall(0.68), 445);
  for (const [ax, ay, bx, by, k] of [[390.6, 204.6, 383.4, 217.6, 1], [390.6, 204.6, 397, 216.4, 4], [402.4, 202, 395, 216.4, 1], [402.4, 202, 409, 216, 4]])
    for (let t = 0; t <= 1; t += 0.05) T.set(lerp(ax, bx, t), lerp(ay, by, t), P.slate[k]);
  poly(T, [[406, 234], [406.6, 201], [414.6, 200.4], [415.6, 234]], (x, y) => pick(P.plaster, clamp((x > 411 ? 0.86 : 0.48) + brush(x, y, 0.1, 446, 2, 5) * 0.24, 0, 0.999)), 446, 0.5);
  // The spire leans a hair to the west, like the real one in the painting.
  poly(T, [[404.6, 201.6], [408, 186], [409.8, 168], [410.5, 150], [411.4, 150], [412.4, 168], [414, 186], [416.6, 201.4]], (x, y) => pick(P.slate, clamp((x >= 411 ? 0.8 : 0.4) + brush(x, y, 1.45, 447, 1.4, 7) * 0.34, 0, 0.999)), 447, 0.35);
  inked(L, P.ink, lights);
  for (const [x, y] of [[411, 148], [411, 147], [411, 146], [411, 145], [410, 146], [412, 146]]) L.set(x, y, P.ink);
  const arch = [".3.", "323", "222", "212", "212", "111"];
  const slit = ["3", "2", "2", "1"];
  for (const [rows, x, y, on] of [[arch, 401, 219, ALWAYS], [slit, 390, 212], [["32", "22", "21", "11"], 389, 222, ALWAYS], [["k", "2", "1", "1"], 409, 206], [["k", "2", "1", "1"], 412, 206], [slit, 420, 224, ALWAYS], [slit, 424, 224], [slit, 410, 217]]) {
    sprite2(L, rows, x, y, { k: P.ink, 1: P.unlit[0], 2: P.unlit[1], 3: P.unlit[2] });
    if (on) lights.push(lamp(rows, x, y, on, 236, x));
  }
}

// Lamps, and the warm strokes they lay on the ground below. Night only.
function drawWindows(f, S, P, p) {
  for (const w of S.lights) {
    let a = 0;
    for (const [from, to] of w.on) a = Math.max(a, Math.min(smooth(from, from + 0.012, p), 1 - smooth(to - 0.012, to, p)));
    a = Math.round(a * 3) / 3;
    if (!a || !w.panes.length) continue;
    // A slow breath in the flame, one step at a time.
    const dim = wave(p, 5 + (w.seed % 4), w.seed * 0.37) + 0.6 * wave(p, 11 + (w.seed % 5), w.seed * 0.61) > 1.1 ? 1 : 0;
    for (const [x, y, v] of w.panes) blend(f, x, y, P.window[v - dim], a);
    for (let j = 0; j < 5; j++)
      for (let i = -3 - j; i <= 3 + j; i++) {
        const x = Math.floor(w.x + i);
        const y = w.foot + j;
        if (x < 0 || x >= W || S.front.m[y * W + x] || S.village.m[y * W + x]) continue;
        if (brush(x, y, 0, w.seed + 60, 1, 4) > -0.1 + j * 0.07) glow(f, x, y, P.spill, a * (0.4 - j * 0.07));
      }
  }
}

// ---------------------------------------------------------------- foreground

const WALL = [
  line([[0, 251], [18, 249], [40, 250], [60, 252]]),
  line([[118, 254], [150, 256], [196, 258], [244, 256], [290, 259], [342, 257], [384, 254], [400, 253]]),
  line([[420, 253], [452, 251], [486, 252], [512, 250]]),
];
const BANK = line([[0, 256], [30, 254], [58, 256], [86, 260], [112, 261], [130, 266], [150, 274], [164, 288]]);
const LANE_X = line([[252, 410], [262, 412], [272, 419], [280, 429], [288, 441]]);
const LANE_W = line([[252, 5], [264, 6], [276, 9], [288, 13]]);

function stones(L, r, top, x0, x1, seed) {
  for (let c = 0; c < 3; c++)
    for (let x = x0 - Math.floor(hash(c, 1, seed) * 5), k = 0; x < x1; k++) {
      const w = 3 + Math.floor(hash(k, c, seed) * 6);
      const h = c === 0 ? 2 + (hash(k, c, seed + 1) < 0.45) : 3;
      const y = Math.round(top(x + w / 2) + c * 2.7 - (c === 0 ? hash(k, 3, seed) * 1.4 : 0));
      const tone = 0.34 + 0.42 * hash(k, c, seed + 2) + (c === 0 ? 0.14 : 0);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        if (x + i < x0 || x + i >= x1) continue;
        const corner = j === 0 && (i === 0 || i === w - 1);
        L.set(x + i, y + j, pick(r, clamp(corner || i === w - 1 || j === h - 1 ? tone * 0.45 : j === 0 ? tone + 0.2 : tone, 0, 0.999)));
      }
      x += w;
    }
}

function paintFront(P) {
  const L = new Layer();
  // Soil under the wheat, and the lane from the gate in the wall.
  for (let x = 100; x < W; x++)
    for (let y = 258; y < H; y++)
      L.set(x, y, y < 268 + noise(x / 9, 1, 502) * 5
        ? pick(P.grass, clamp(0.42 + brush(x, y, 0.05, 500, 1.8, 7) * 0.6, 0, 0.999))
        : pick(P.wheat, clamp(0.16 + brush(x, y, 0.05, 501, 2, 9) * 0.3, 0, 0.999)));
  stones(L, P.stone, WALL[0], 0, 62, 510);
  stones(L, P.stone, WALL[1], 118, 402, 511);
  stones(L, P.stone, WALL[2], 419, W, 512);
  for (let y = 252; y < H; y++)
    for (let x = Math.floor(LANE_X(y) - LANE_W(y) - 2); x <= LANE_X(y) + LANE_W(y) + 2; x++) {
      const e = Math.abs(x - LANE_X(y)) / LANE_W(y) + (noise(x / 3, y / 2, 503) - 0.5) * 0.5;
      if (e > 1) continue;
      const rut = Math.abs(Math.abs(x - LANE_X(y)) / LANE_W(y) - 0.48) < 0.16;
      L.set(x, y, pick(P.path, clamp(0.62 + brush(x, y, 0.12, 504, 1.7, 7) * 0.45 - (rut ? 0.24 : 0) - (e > 0.8 ? 0.2 : 0), 0, 0.999)));
    }
  // Trampled straw where the painter stands.
  for (let y = 274; y < H; y++)
    for (let x = 436; x < 492; x++)
      if (((x - 464) / 26) ** 2 + ((y - 281) / 7) ** 2 + (noise(x / 4, y / 3, 505) - 0.5) * 0.7 < 1)
        L.set(x, y, pick(P.wheat, clamp(0.44 + brush(x, y, 0.3, 506, 1.6, 6) * 0.5, 0, 0.999)));
  // The grass bank the cypress grows from.
  for (let x = 0; x < 166; x++) {
    const y0 = Math.round(BANK(x) + (noise(x / 4, 1, 507) - 0.5) * 3);
    for (let y = y0; y < H; y++) {
      let v = 0.52 + brush(x, y - BANK(x) * 0.7, 0.12, 508, 2.1, 10) * 0.5 - 0.1 * smooth(4, 30, y - y0);
      if (y - y0 < 2) v += 0.16;
      // The tree's own shade falls away from the light, to the left.
      if (((x - 66) / 44) ** 2 + ((y - 267) / 8) ** 2 < 1) v -= 0.24;
      L.set(x, y, pick(P.grass, clamp(v, 0, 0.999)));
    }
  }
  L.clean();
  for (let k = 0; k < 150; k++) {
    const x = Math.floor(hash(k, 1, 520) * 160);
    const y = Math.floor(BANK(x) + 2 + hash(k, 2, 520) * 30);
    const n = 2 + Math.floor(hash(k, 3, 520) * 4);
    for (let i = 0; i < n; i++) L.set(x + (i > n / 2 ? 1 : 0), y - i, P.grass[i > n / 2 ? 5 : 4]);
  }
  return L;
}

// Every stalk of wheat: foot, height, ear. Sorted from the wall to the viewer.
const STALKS = [];
for (let r = 0; r < 10; r++)
  for (let x = 122 + hash(r, 0, 530) * 3; x < W + 4; x += 1.7 + 1.5 * hash(Math.floor(x * 4), r, 531)) {
    const y = 268 + r * 2.9 + noise(x / 26, r, 532) * 5 - 4 * smooth(430, 512, x);
    if (y > BANK(x) + 3 && x < 166) continue;
    if (Math.abs(x - LANE_X(y)) < LANE_W(Math.min(287, y)) + 1.5) continue;
    if (((x - 464) / 27) ** 2 + ((y - 281) / 8) ** 2 < 1) continue;
    const k = STALKS.length;
    STALKS.push({ x, y, h: 8 + Math.floor(hash(k, 1, 533) * 5), tone: 0.45 * hash(k, 2, 533) + 0.55 * smooth(0.25, 0.75, noise(x / 17, r / 2.2, 535)), drift: noise(x / 30, y / 12, 534), bloom: hash(k, 3, 533) });
  }
// Irises from the asylum garden, gone wild on the bank.
for (const [x, y, h] of [[7, 268, 8], [11, 271, 11], [14, 267, 9], [18, 273, 12], [22, 269, 9], [25, 274, 11], [30, 271, 9], [34, 275, 12], [39, 272, 8], [4, 275, 12], [44, 277, 10], [49, 274, 8], [21, 279, 11], [37, 281, 10]])
  STALKS.push({ x, y, h, tone: 0, drift: x / 60, iris: true });
STALKS.sort((a, b) => a.y - b.y);

function drawWheat(f, P, p) {
  const r = P.wheat;
  for (const s of STALKS) {
    // Gusts roll through the field from left to right.
    const lean = 1.8 + 1.5 * wave(p, 6, -s.x / 120 - s.y / 70 + s.drift * 0.6);
    const bloom = s.iris ? P.iris : s.bloom < 0.022 ? P.poppy : s.bloom < 0.034 ? P.cornflower : null;
    const n = bloom ? s.h + 1 : s.h;
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const x = Math.round(s.x + lean * t * t * 1.7);
      const y = Math.round(s.y) - k;
      if (bloom) put(f, x, y, s.iris ? P.grass[4] : P.field[2]);
      if (s.iris && k < n * 0.7) { // sword leaves on both sides
        put(f, s.x - 1 - t * 2.4, y, P.grass[3]);
        put(f, s.x + 1 + t * 2.4 + lean * t * 0.6, y, P.grass[5]);
      }
      if (!bloom) {
        const c = r[clamp(Math.floor((k > n - 5 ? 3.5 : 0.6 + 2.6 * t) + s.tone * 2.5), 0, 6)];
        put(f, x, y, c);
        if (k > n - 5 && k < n - 1) put(f, x + 1, y, c); // the ear
      }
    }
    if (!bloom) continue;
    const x = Math.round(s.x + lean * 1.7);
    const y = Math.round(s.y) - n;
    put(f, x, y, bloom[1]);
    put(f, x + 1, y, bloom[bloom.length - 1]);
    put(f, x - 1, y, bloom[1]);
    put(f, x, y - 1, bloom[bloom.length - 1]);
    put(f, x, y + 1, bloom[0]);
  }
}

// ---------------------------------------------------------------- smoke

// Strokes that climb a hand-drawn path from a chimney and join the wind.
function makeSmoke(pts, wide, seed) {
  const path = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const n = Math.hypot(x1 - x0, y1 - y0) * 2;
    for (let k = 0; k < n; k++) path.push([lerp(x0, x1, k / n), lerp(y0, y1, k / n), (y1 - y0) / (n / 2), (x1 - x0) / (n / 2)]);
  }
  const px = new Map();
  path.forEach(([x, y, ty, tx], s) => {
    const w = 0.8 + wide * (s / path.length) ** 0.8;
    for (let v = -w; v <= w; v += 0.4) {
      const X = Math.floor(x - ty * v);
      const Y = Math.floor(y + tx * v);
      if (X < 0 || X >= W || Y < 0) continue;
      const i = Y * W + X;
      if (!px.has(i)) px.set(i, { i, s: s / 2, lane: Math.floor(v / 1.8) + 8, e: s / path.length });
    }
  });
  const tabs = Array.from({ length: 16 }, (_, k) => dashes(120, seed + k, 5, 13));
  return { px: [...px.values()], tabs };
}
function drawSmoke(f, s, P, p) {
  for (const q of s.px) {
    const k = ((Math.floor(q.s - p * 120) % 120) + 120) % 120;
    const d = s.tabs[q.lane][k] % 50;
    if (d < -0.9 + 1.4 * q.e) continue;
    blend(f, q.i % W, Math.floor(q.i / W), P.smoke[d > 0.4 ? 2 : d > -0.3 ? 1 : 0], q.e < 0.35 ? 0.8 : q.e < 0.7 ? 0.6 : 0.4);
  }
}

// ---------------------------------------------------------------- life

const SHEPHERD = [
  ["..hhh....", ".hhhhh...", "..ssr..w.", ".cCCC..w.", ".cCCCcsw.", "ccCCc..w.", "ccCCC..w.", ".cCCC..w.", "..k.k..w."],
  ["..hhh....", ".hhhhh...", "..ssr..w.", ".cCCC..w.", ".cCCCcsw.", "ccCCc..w.", "ccCCC..w.", ".cCCC..w.", "..kk...w."],
];
const SHEEP = [
  [".www...", "wWWWwk.", "wWWWwkk", ".www...", ".k..k.."],
  [".www...", "wWWWwk.", "wWWWwkk", ".www...", "..kk..."],
];
const DOG = [["....kk", "k.kkkk", ".kkkk.", ".k..k."], ["....kk", "kkkkkk", ".kkkk.", "..kk.."]];

// A shepherd comes round the olives and leads the flock over the hill, by lantern at night.
function drawFlock(f, P, mode, p) {
  const lead = 366 + 186 * p;
  const at = (x) => [Math.floor(x), Math.floor(TRACK(x + 3)) + 1];
  const wool = { w: P.wool[1], W: P.wool[2], k: P.coal };
  [14, 22, 29, 38].forEach((back, k) => {
    // Each animal dawdles and catches up on its own rhythm.
    const [x, y] = at(lead - back + 1.6 * wave(p, 3 + k, k * 0.3));
    sprite(f, SHEEP[(x >> 1) & 1], x, y - 5 + (k & 1), wool);
  });
  const [dx, dy] = at(lead - 47 + 3 * wave(p, 4));
  sprite(f, DOG[(dx >> 1) & 1], dx, dy - 4, { k: P.coal });
  const [x, y] = at(lead);
  const lx = x + 7;
  const ly = y - 5 + (x & 1 ? 0 : 1);
  if (mode === "dark") for (let j = -8; j <= 8; j++) for (let i = -9; i <= 9; i++) {
    const d = Math.hypot(i, j * 1.15);
    if (d < 9) blend(f, lx + i, ly + j, P.spill, d < 3.2 ? 0.62 : d < 5.8 ? 0.34 : 0.14);
  }
  sprite(f, SHEPHERD[(x >> 1) & 1], x, y - 9, { h: P.straw[1], s: P.skin[1], r: P.hair[1], c: P.cloak[0], C: P.cloak[1], k: P.coal, w: P.wood[2] });
  if (mode === "light") return;
  put(f, lx, ly, P.core[3]);
  put(f, lx, ly + 1, P.core[2]);
  put(f, lx + 1, ly, P.core[2]);
  put(f, lx + 1, ly + 1, P.core[1]);
}

const PAINTER = [
  "......uyy......", ".....uyYYy.....", ".....tttttt....", "..uyyyYYYYYyu..", "...ttttttttt...", "....ssrrrR.....", "....sSrrrR.....",
  "....rrrRR......", ".....dbbbb.....", "....dbbBBBb....", "...ddbbbBBBb...", "...dbbbbBBBb...", "...dbdbbbBBb...", "...dbdbbbBBb...",
  "...dbdbbbbBb...", "....ddbbbbbb...", "....ddbbbbb....", "....pppdppp....", "....ppp.ppp....", "....ppp.ppp....", "....pp..pp.....", "...kkk..kkk....",
];
const CANVAS = [
  "wwwwwwwwwwwwwww", "wabbhbbbabbbhhw", "wakbbbccbbahyhw", "wakbcddcbbbhhhw", "wakbcdbdcccbbbw", "wbkbbccdbdbcddw", "wkkkbbbcccddbbw", "wkkkeeabbeeefbw", "wkkkaeyafaeyeaw", "wkkkaaaeaaaaaew", "wwwwwwwwwwwwwww",
];
// The painter works at the edge of the wheat, at night with candles on the brim of the hat.
function drawPainter(f, P, mode, p) {
  const x = 463;
  const y = 260;
  // Dabs in bursts, then a pause to look up at the sky.
  const look = wave(p, 5) > 0.72;
  const dab = (wave(p, 23) + 0.6 * wave(p, 9, 0.2)) * smooth(0, 0.35, 0.72 - wave(p, 5));
  const c = { a: P.sky[1], b: P.sky[4], c: P.sky[6], d: P.sky[9], h: P.halo[4], y: P.core[1], k: P.cypress[2], e: P.hill[1], f: P.tile[4], w: P.wood[3] };
  if (mode === "dark") for (let j = -9; j <= 21; j++) for (let i = -20; i <= 20; i++) {
    const d = Math.hypot(i, j * 1.1);
    if (d < 20) glow(f, x + 7 + i, y + 3 + j, P.spill, d < 7 ? 0.3 : d < 13 ? 0.18 : 0.08);
  }
  const ex = x - 17;
  for (const [x0, x1] of [[ex + 3, ex], [ex + 11, ex + 14], [ex + 7, ex + 8]])
    for (let k = 0; k < 12; k++) put(f, Math.round(lerp(x0, x1, k / 11)), y + 10 + k, P.wood[k % 4 === 0 ? 2 : 1]);
  for (let k = 0; k < 3; k++) put(f, ex + 7, y - 2 - k, P.wood[2]);
  sprite(f, CANVAS, ex, y, c);
  for (let i = 0; i < 17; i++) put(f, ex - 1 + i, y + 11, P.wood[i % 5 ? 3 : 2]);
  figure(f, PAINTER.slice(8), x, y + 7, { d: P.coat[0], b: P.coat[1], B: P.coat[2], p: P.wood[1], k: P.coal }, P.ink);
  const hy = look ? -2 : -1;
  figure(f, PAINTER.slice(0, 8), x + (look ? 1 : 0), y + hy, { y: P.straw[2], Y: P.straw[3], t: P.straw[0], u: P.straw[1], s: P.skin[1], S: P.skin[0], r: P.hair[1], R: P.hair[0] }, P.ink);
  // Sleeve, hand and brush.
  const hx = x - 1 - (dab > 0.5 ? 1 : 0);
  const hyy = y + 7 + Math.round(dab * 2);
  for (let k = 0; k <= 6; k++) {
    const X = Math.round(lerp(x + 5, hx + 1, k / 6));
    const Y = Math.round(lerp(y + 11, hyy, k / 6));
    put(f, X, Y, P.coat[2]);
    put(f, X, Y + 1, P.coat[0]);
  }
  put(f, hx, hyy, P.skin[1]);
  put(f, hx, hyy + 1, P.skin[0]);
  put(f, hx - 1, hyy, P.wood[3]);
  put(f, hx - 2, hyy - 1, P.wood[3]);
  if (mode === "light") return;
  const cy = y + hy;
  const flick = Math.round(wave(p, 19) + wave(p, 31, 0.3));
  [[2, 2], [7, -1], [12, 2]].forEach(([i, j], k) => {
    const X = x + (look ? 1 : 0) + i;
    put(f, X, cy + j, P.wool[2]);
    put(f, X, cy + j - 1, P.core[2]);
    if ((flick + k) % 3) put(f, X, cy + j - 2, P.core[1]);
  });
}

const CAT_SIT = ["k...k...", "kk.kk...", "kkskk...", "kekek...", "wkkkw...", ".wwkk...", ".wwksk..", ".kwkksk.", ".kwkkkk.", ".kwkkkk."];
const CAT_WALK = [
  ["k......k.k.", "k......kkkk", ".k.....kkek", ".kkskskkkkw", "..kkskskww.", "..kkkkkkk..", "..k.k..k.k.", ".k..k..k..k"],
  ["k......k.k.", ".k.....kkkk", ".k.....kkek", ".kkskskkkkw", "..kkskskww.", "..kkkkkkk..", "...kk..kk..", "...k.k..kk."],
];
// The farm cat keeps watch on the wall, slips behind the cypress and strolls back in from the left.
function drawCat(f, P, mode, p) {
  const ink = { k: P.tile[3], s: P.tile[mode === "dark" ? 2 : 1], w: P.wool[2], e: mode === "dark" ? P.core[2] : P.coal };
  const top = (x) => Math.round(WALL[0](x)) - 1;
  if (p < 0.46 || p > 0.93) {
    const x = 27;
    const y = top(x + 3) - 9;
    figure(f, CAT_SIT, x, y, { ...ink, e: wave(p, 7, 0.2) > 0.97 ? ink.k : ink.e }, P.ink);
    // The tail lies along the wall and only its tip is awake.
    const tip = Math.round(1.4 * wave(p, 9));
    [[7, 0], [8, 0], [9, 0], [10, -(tip > -1)], [11, -1 - tip]].forEach(([i, j]) => put(f, x + i, y + 9 + j, ink.k));
    return;
  }
  if (p >= 0.66 && p < 0.74) return;
  const X = Math.floor(p < 0.66 ? 26 + (p - 0.46) * 220 : -16 + ((p - 0.74) / 0.19) * 42);
  figure(f, CAT_WALK[(X >> 1) & 1], X, top(X + 5) - 7, ink, P.ink);
}

const OWL = [["w.......w", "wWWwwwWWw", "...wWw...", "....w...."], ["..w...w..", ".wWwwwWw.", ".w.wWw.w.", "....w...."], [".........", ".wwwwwww.", "wW.wWw.Ww", "w...w...w"]];
const SWALLOW = [["k...k", ".kkk.", "..k.."], ["kk.kk", "..k..", "..k.."], [".....", "kkkkk", "..k.."]];
function drawBirds(f, S, P, mode, p) {
  if (mode === "dark") {
    // A barn owl leaves the cypress and hunts over the farm.
    const t = (p - 0.56) / 0.26;
    if (t < 0 || t > 1) return;
    const x = 84 - 100 * t;
    const y = 142 + 26 * Math.sin(Math.PI * Math.min(1, t * 1.25)) - 16 * t;
    const beat = Math.floor(t * 28);
    figure(f, OWL[beat % 9 < 3 ? [1, 2, 0][beat % 9] : 0], x, y, { w: P.wing[1], W: P.wing[2] }, P.ink);
    return;
  }
  // Swallows ride the great swirl, swifts wheel round the spire.
  const fly = (x, y, k) => {
    const beat = Math.floor(p * 180 + k * 7) % 14;
    sprite(f, SWALLOW[beat < 4 ? [0, 2, 1, 2][beat] : 2], x - 2, y - 1, { k: P.wing[0] });
  };
  for (let k = 0; k < 5; k++) {
    const a = TAU * (p + [0, 0.08, 0.13, 0.5, 0.62][k]);
    const r = [0.86, 0.78, 0.92, 0.7, 0.84][k];
    fly(BIG.x + BIG.a * r * Math.cos(a), BIG.y + BIG.b * r * Math.sin(a), k);
  }
  for (let k = 0; k < 3; k++) {
    const a = TAU * (3 * p + [0, 0.12, 0.55][k]);
    fly(411 + (20 + 4 * k) * Math.cos(a), 160 + k * 5 + 7 * Math.sin(a), k + 8);
  }
}

function drawSmallLife(f, P, mode, p) {
  if (mode === "dark") {
    for (let k = 0; k < 16; k++) {
      const bank = k < 9;
      const x = (bank ? 6 + hash(k, 1, 601) * 112 : 390 + hash(k, 1, 601) * 118) + 6 * wave(p, 1 + (k % 3), hash(k, 2, 601));
      const y = 262 + hash(k, 3, 601) * 20 + 4 * wave(p, 2 + (k % 2), hash(k, 4, 601));
      const a = Math.round(3 * smooth(0.2, 0.9, wave(p, 4 + (k % 5), hash(k, 5, 601)))) / 3;
      if (!a) continue;
      blend(f, x, y, P.halo[6], a);
      for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) glow(f, x + i, y + j, P.halo[4], a * 0.35);
    }
    return;
  }
  for (let k = 0; k < 5; k++) {
    const x = [14, 40, 116, 420, 498][k] + 9 * wave(p, 2 + (k % 2), k * 0.21) + 3 * wave(p, 7, k * 0.4);
    const y = [262, 270, 268, 266, 262][k] + 4 * wave(p, 3 + (k % 3), k * 0.37);
    const c = [P.wool[2], P.core[1], P.sky[2]][k % 3];
    const open = Math.floor(p * 216 + k * 3) % 6 < 3;
    put(f, x, y, P.coal);
    put(f, x - 1, y - (open ? 1 : 0), c);
    put(f, x + 1, y - (open ? 1 : 0), c);
    if (open) {
      put(f, x - 1, y, c);
      put(f, x + 1, y, c);
    }
  }
}

// Shadows of clouds cross the hills by day. Each one drifts a slot to the right and becomes the next.
const SHADE = [[-150, 190, 50, 9], [-6, 205, 62, 12], [140, 192, 58, 8], [286, 186, 48, 10], [428, 196, 66, 12], [580, 184, 54, 9], [700, 190, 50, 9]];
function drawShade(f, S, P, p) {
  for (let k = 0; k + 1 < SHADE.length; k++) {
    const [x, y, a, b] = SHADE[k].map((v, i) => lerp(v, SHADE[k + 1][i], p));
    for (let Y = Math.max(130, Math.floor(y - b)); Y < y + b; Y++)
      for (let X = Math.max(0, Math.floor(x - a)); X < Math.min(W, x + a); X++) {
        const d = ((X - x) / a) ** 2 + ((Y - y) / b) ** 2 + (noise((X - Math.floor(x) + 200) / 9, Y / 3, 610) - 0.5) * 0.5;
        if (d < 1 && S.hills.m[Y * W + X]) blend(f, X, Y, P.hill[0], 0.2);
      }
  }
}

// ---------------------------------------------------------------- scene

// x, foot, width, height. Sorted by foot so nearer trees overlap farther ones.
const GROVE_BACK = [
  [350, 203, 26, 16], [372, 204, 24, 18], [388, 205, 20, 14], [432, 205, 24, 13], [452, 207, 22, 15], [474, 206, 26, 14], [496, 207, 22, 16], [511, 205, 18, 13],
  [228, 204, 20, 9], [246, 206, 24, 12], [266, 205, 20, 10], [284, 208, 26, 13], [306, 206, 22, 12], [324, 208, 24, 14], [340, 209, 22, 12],
  [4, 209, 20, 12], [22, 211, 24, 13], [40, 210, 18, 11], [132, 206, 18, 9], [150, 207, 22, 11], [168, 208, 18, 9], [190, 207, 16, 8],
  [422, 212, 20, 12], [446, 213, 22, 11], [484, 213, 20, 12], [506, 212, 18, 11], [208, 212, 26, 13], [226, 213, 18, 10], [272, 214, 18, 10], [310, 213, 24, 13],
];
const GROVE_MID = [
  [198, 229, 22, 15], [184, 232, 16, 10], [136, 232, 16, 12], [248, 232, 18, 12], [268, 234, 24, 15], [310, 231, 22, 14], [326, 233, 16, 10],
  [379, 238, 16, 13], [429, 238, 13, 10], [471, 233, 18, 12], [508, 236, 14, 11],
  [2, 249, 14, 10], [48, 250, 20, 13], [136, 252, 20, 11], [152, 254, 16, 7], [180, 254, 24, 10], [246, 254, 22, 9], [264, 255, 16, 7], [322, 256, 26, 11], [338, 257, 16, 7],
  [388, 252, 18, 9], [428, 250, 16, 8], [446, 249, 20, 10], [482, 251, 16, 7], [507, 250, 18, 9],
];
const BUSHES = [[126, 273, 26, 12], [54, 272, 22, 9], [92, 275, 26, 8], [6, 292, 38, 19], [44, 293, 32, 13], [140, 284, 28, 12], [112, 291, 32, 13]];

function build(P) {
  const lights = [];
  const village = new Layer();
  for (const o of HOUSES_BACK) house(village, P, lights, o);
  const front = new Layer();
  for (let y = 233; y < 256; y++) for (let x = 396; x < 418; x++) {
    const mid = 403 + 7 * smooth(236, 253, y) + (noise(y / 5, 1, 640) - 0.5) * 3;
    if (Math.abs(x - mid) < 2.2 + (y - 233) * 0.1) front.set(x, y, pick(P.path, clamp(0.55 + brush(x, y, 0.1, 641, 1.6, 6) * 0.5, 0, 0.999)));
  }
  paintChurch(front, P, lights);
  for (const o of HOUSES_FRONT) house(front, P, lights, o);
  const grove = (list, seed, trunk) => list.map(([x, y, w, h], k) => clump(P.olive, P.bark, x, y, w, h, seed + k * 11, trunk));
  return {
    lights, village, front,
    hills: paintHills(P),
    back: grove(GROVE_BACK, 700, true),
    mid: grove(GROVE_MID, 900, true),
    bushes: BUSHES.map(([x, y, w, h], k) => clump(P.grass, P.bark, x, y, w, h, 1200 + k * 11, false)),
    ground: paintFront(P),
    cypress: makeCypress(P),
  };
}

const SMOKE = [
  makeSmoke([[30, 213], [30, 206], [33, 199], [32, 192], [36, 184], [45, 178], [56, 175], [66, 170], [76, 162]], 3.6, 650),
  makeSmoke([[231, 216], [232, 209], [236, 202], [235, 195], [241, 187], [253, 182], [268, 179], [284, 172]], 3, 670),
  makeSmoke([[498, 216], [498, 209], [502, 202], [500, 195], [505, 187], [515, 181], [526, 178]], 3.4, 690),
];

export default function starryNight() {
  const sky = makeSky();
  const shared = { sky, halos: STARS.map((s, k) => makeHalo(s, Math.max(1.5, s[2] * 0.26), k + 1)), orb: makeHalo([ORB.x, ORB.y, ORB.r], 15, 20), curls: STARS.map(([x, y, r], k) => makeHalo([x, y, r], 0, k + 40)) };
  const scenes = { light: { ...shared, ...build(PAL.light) }, dark: { ...shared, ...build(PAL.dark) } };
  return {
    width: W, height: H, fps: 30, seconds: SECONDS,
    render(mode, phase) {
      const p = frac(phase);
      const P = PAL[mode];
      const S = scenes[mode];
      const f = new Uint32Array(N);
      drawSky(f, S, P, p);
      drawLights(f, S, P, mode, p);
      drawBirds(f, S, P, mode, p);
      S.hills.over(f);
      if (mode === "light") drawShade(f, S, P, p);
      drawFlock(f, P, mode, p);
      for (const s of S.back) sway(f, s, rustle(s, p));
      S.village.over(f);
      S.front.over(f);
      if (mode === "dark") drawWindows(f, S, P, p);
      for (const s of SMOKE) drawSmoke(f, s, P, p);
      for (const s of S.mid) sway(f, s, rustle(s, p));
      S.ground.over(f);
      drawCat(f, P, mode, p);
      drawWheat(f, P, p);
      drawPainter(f, P, mode, p);
      for (const s of S.cypress) sway(f, s, cypressBend(p));
      for (const s of S.bushes) sway(f, s, rustle(s, p));
      drawSmallLife(f, P, mode, p);
      return rgb24(f);
    },
  };
}
