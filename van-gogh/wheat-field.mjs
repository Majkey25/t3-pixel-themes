// Wheat Field with Cypresses, redrawn as a wide pixel-art valley.
//
// The wind blows from left to right everywhere: clouds, smoke, trees and wheat agree. The sun by
// day and the moon by night both light the valley from the upper left.
import {
  W, H, N, SECONDS, TAU, clamp, lerp, frac, smooth, wave, hash, noise, line, ramp, hex, pick, mix,
  put, blend, glow, sprite, Layer, rgb24,
} from "./pixel.mjs";

// Ramps run dark to light. Day shadows lean lilac and lights lean cream. Night shadows lean blue
// green and lights lean silver.
const PAL = {
  light: {
    sky: ramp("86c3d3 95cdd5 a4d6d6 b3ddd7 c3e4d9 d3ebdb e3f0de"),
    skyBlue: ramp("7db0da 92c0e0 aacfe5"),
    cloud: ramp("8b9acb a3b1da bbc6e5 d2d9ec e6e8ef f5f2e8 fffdf2"),
    far: ramp("9db8da b0c8e0 c4d8e6"),
    hill: ramp("40629c 5478ae 6d90c0 8cabd0 aac4dd c8dae6"),
    field: ramp("6f9a62 8fb46c b1c87c d3d78e e8dc98 f2e6b0"),
    ground: ramp("a07b46 bf9a55 d6b768 e6cf84 f2e3a6"),
    bush: ramp("1f4644 2d5f4d 427b52 619659 8bb267 bccd82"),
    olive: ramp("3f5f5e 587f73 789c88 9bb9a0 c0d3b6 e3ead0"),
    shrub: ramp("3f7354 5b9360 7db06b a2c87c c9dd98"),
    cypress: ramp("0f2b33 173c3b 225241 366c47 58894e 8aa85d c0c673"),
    bark: ramp("3d3140 5a4650 7d6462 a88d79"),
    wheat: ramp("93703a b58a3c cfa03e e2b74c efcd66 f8e08a fff2b8"),
    rust: ramp("9c5f2c bd7a35 d89a48"),
    green: ramp("7b8c40 a0a94b c5c263"),
    grass: ramp("2f5f4a 45804f 64a058 88bb66 b0d07c d8e29c"),
    path: ramp("a88c74 c6a884 dcc49c ecdab6 f8edd2"),
    stone: ramp("937f88 b09a92 ccb49e e2ceae f1e3c4 fbf4dd"),
    shade: ramp("726a8e 877ea0 9f95b0 b9adbd"),
    roof: ramp("8a4338 aa5a42 c77650 de966a f0ba8e"),
    shutter: ramp("5c7dad 84a3c7 b2cadd"),
    glass: ramp("3e4f70 5d7793 9fc0cb"),
    ink: ramp("2c2a42 474360"),
    poppy: ramp("9c2a31 cf3d31 ee613f ff9668"),
    white: ramp("b9bcd6 e4e6ea fffdf4"),
    corn: ramp("4a62b4 7490d6 aabdea"),
    smoke: ramp("b7bcd8 d3d8e6 ecedee"),
    straw: ramp("b98a42 dfb65e f9e29a"),
    skin: ramp("c48462 eab890"),
    beard: ramp("9c4a2c c86d3a"),
    blue: ramp("33508c 4a70b0 7398d0"),
    cloth: ramp("4f4560 746880 a294a4"),
    linen: ramp("bdb8cc e3dfe2 fbf6ec"),
    fur: ramp("5b4a4a 83695c b08f70 dcc29a"),
    wing: ramp("e8873a f6c04c fff0a8"),
    lilac: ramp("8a7cc4 b7aee2 e6e0f6"),
  },
  dark: {
    sky: ramp("051826 08212f 0b2b3b 0f3747 154553 1d5560 28666b"),
    skyBlue: ramp("0c2a4a 113558 184468"),
    cloud: ramp("0f2f42 183f52 245364 386c78 5c8f92 9cc2b5 e6f2d8"),
    far: ramp("17404f 1d4c59 265a63"),
    hill: ramp("07202f 0b2a3b 113748 1a4757 2a5c67 477c7e"),
    field: ramp("0a2630 10323a 193f43 26504e 3b665c 5a8170"),
    ground: ramp("12262f 1d353a 2d4a48 456358 6b8570"),
    bush: ramp("04131e 071d29 0c2a34 153c42 265752 4a7c6b"),
    olive: ramp("0b202d 14323e 224951 38686a 638f88 a6c6b2"),
    shrub: ramp("0a2430 11343d 1c494c 306562 578a7a"),
    cypress: ramp("020d18 051723 092430 10343c 1d4a4b 3a6e63 77a28a"),
    bark: ramp("0a1622 14252f 24383f 45595a"),
    wheat: ramp("0f1f29 1c2f35 303f40 4d5747 717353 9d9867 d3ca90"),
    rust: ramp("1f2c33 343c3b 555343"),
    green: ramp("12303a 1f4748 386059"),
    grass: ramp("061824 0b2631 12373e 1e4e4d 356d62 639a81"),
    path: ramp("1b2e3a 293f48 3b5459 56706e 82998b"),
    stone: ramp("15263a 21364a 32495a 4a6470 6f8a8b a6b8a8"),
    shade: ramp("0b1829 112236 192f44 253f53"),
    roof: ramp("171a2d 26273b 3a374a 564e5e 80777b"),
    shutter: ramp("122b43 1d4059 2f5b74"),
    glass: ramp("0a1826 1b3a4e 3f6c7c"),
    ink: ramp("050c18 0d1828"),
    poppy: ramp("351a31 57283c 80404c ae6e66"),
    white: ramp("3f6377 7fa3a6 cfe0cf"),
    corn: ramp("14284e 24406e 45699a"),
    smoke: ramp("1e4356 2f5a69 4a7a80"),
    moon: ramp("cfdcb8 ecefc6 fdfbe2"),
    straw: ramp("3c4447 5f6457 8f8d6c"),
    skin: ramp("8a5a44 d09262"),
    beard: ramp("3a2c33 4d3a3a"),
    blue: ramp("0b1c36 14294a 223d60"),
    cloth: ramp("121c2c 1d2b3b 31424e"),
    fur: ramp("16242f 30434a 6d7f7a b4c2ae"),
    flame: ramp("d9772f ffb650 ffedab"),
    fly: ramp("a8d25a f3ffa8"),
  },
};

// ---------------------------------------------------------------- sky

const SKY_H = 182;
const FLOW = 3; // streak cells that pass a point per loop
const CELL = 14; // pixels per cell, so clouds roll at about 1.2 px per second
const MOON = { x: 62, y: 37, r: 10 };

// Smooth curve through [x, y, halfWidth] knots, sampled about once per pixel.
function curve(knots) {
  const out = [];
  const at = (i) => knots[clamp(i, 0, knots.length - 1)];
  for (let i = 0; i < knots.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const n = Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) * 1.2);
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push([0, 1, 2].map((j) =>
        0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t)));
    }
  }
  out.push(knots.at(-1));
  return out;
}

// A cloud is a ribbon of paint that may roll up, clockwise, into a volute at its end.
function ribbon({ knots, cx, cy, turns = 0 }) {
  const pts = curve(knots);
  if (turns) {
    const [x, y, w] = pts.at(-1);
    const r0 = Math.hypot(x - cx, (y - cy) / 0.86);
    const a0 = Math.atan2((y - cy) / 0.86, x - cx);
    const n = Math.ceil(turns * TAU * r0 * 0.75);
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const r = r0 * Math.pow(1 - t, 0.85) + 1;
      const a = a0 + turns * TAU * t;
      pts.push([cx + r * Math.cos(a), cy + r * 0.86 * Math.sin(a), Math.max(1.4, w * Math.pow(1 - t, 0.7))]);
    }
  }
  return pts;
}

// A bank is heaped puffs, [x, y, radius], with ribbons swept over them.
const CLOUDS = {
  light: [
    // Thin lilac veils high up.
    { knots: [[-20, 20, 3], [24, 10, 6], [70, 6, 6], [118, 9, 4], [150, 16, 1]], tone: -0.12 },
    { knots: [[212, 14, 1], [246, 6, 5], [290, 5, 7], [334, 1, 5]], tone: -0.12 },
    { knots: [[176, 118, 1], [214, 100, 4], [256, 84, 6], [300, 80, 5], [336, 86, 1]], tone: -0.16 },
    // The great white bank on the upper left.
    { puffs: [[-4, 70, 20], [150, 62, 17], [172, 50, 14], [28, 48, 21], [116, 40, 19], [58, 30, 19], [88, 34, 20], [18, 72, 16], [50, 64, 18], [132, 66, 14], [98, 66, 17]] },
    { knots: [[-20, 60, 5], [4, 46, 9], [28, 30, 11], [52, 24, 11]], cx: 54, cy: 42, turns: 1.7 },
    { knots: [[66, 70, 4], [80, 50, 8], [100, 32, 11], [124, 27, 11]], cx: 126, cy: 45, turns: 1.8 },
    // One long stroke sweeps under the bank and rolls over in the middle of the sky.
    { knots: [[-20, 104, 2], [34, 96, 6], [92, 95, 8], [146, 88, 9], [190, 70, 9], [220, 46, 9], [244, 34, 9]], cx: 248, cy: 51, turns: 1.6 },
    { knots: [[150, 104, 1], [186, 92, 4], [214, 78, 5], [238, 78, 3], [262, 84, 1]], tone: -0.05 },
    // The great curl in front of the tall cypress, with the stroke that feeds it.
    { puffs: [[338, 42, 14], [420, 40, 13], [404, 58, 14], [352, 28, 14]] },
    { knots: [[272, 78, 1], [304, 62, 5], [330, 38, 9], [356, 18, 12], [384, 12, 12]], cx: 384, cy: 37, turns: 2.1 },
    { knots: [[404, 92, 1], [420, 82, 5], [438, 58, 8], [456, 32, 9], [484, 16, 10]], cx: 488, cy: 38, turns: 1.8 },
    // Heaped puffs over the hills, flat underneath.
    { puffs: [[-6, 124, 13], [48, 128, 10], [12, 116, 13], [32, 120, 12]] },
    { knots: [[-20, 126, 3], [-8, 112, 6], [10, 105, 7]], cx: 12, cy: 116, turns: 1.3 },
    { puffs: [[84, 134, 10], [118, 135, 9], [100, 131, 13]], tone: -0.04 },
    { puffs: [[204, 134, 9], [274, 132, 12], [222, 124, 13], [244, 118, 15], [262, 124, 12]] },
    { knots: [[214, 130, 2], [226, 114, 6], [242, 105, 7]], cx: 246, cy: 117, turns: 1.4 },
    { puffs: [[322, 128, 11], [402, 118, 13], [340, 112, 15], [386, 104, 15], [364, 104, 17], [420, 124, 10]] },
    { knots: [[326, 126, 3], [340, 106, 8], [360, 92, 9]], cx: 364, cy: 107, turns: 1.6 },
    { knots: [[380, 120, 2], [392, 104, 6], [406, 99, 6]], cx: 408, cy: 109, turns: 1.2 },
    { puffs: [[482, 118, 12], [514, 106, 18], [496, 104, 14]] },
    { knots: [[472, 122, 2], [482, 102, 7], [500, 91, 9], [526, 94, 9]] },
  ],
  dark: [
    { knots: [[140, 96, 1], [196, 84, 3], [250, 66, 5], [306, 60, 4], [350, 66, 1]], tone: -0.1 },
    { knots: [[-20, 104, 2], [30, 92, 6], [76, 88, 7], [112, 76, 7]], cx: 116, cy: 90, turns: 1.5 },
    { knots: [[-20, 82, 1], [12, 74, 4], [44, 74, 4], [72, 80, 1]] },
    { puffs: [[338, 44, 11], [416, 44, 10], [400, 58, 12]], tone: -0.06 },
    { knots: [[272, 80, 1], [304, 64, 4], [330, 40, 8], [356, 20, 11], [384, 14, 11]], cx: 384, cy: 38, turns: 2 },
    { knots: [[404, 92, 1], [420, 82, 4], [438, 58, 7], [456, 34, 8], [484, 19, 9]], cx: 488, cy: 40, turns: 1.7 },
    { puffs: [[-6, 126, 12], [46, 130, 9], [12, 119, 12], [32, 123, 11]] },
    { knots: [[-20, 128, 3], [-8, 114, 6], [10, 108, 6]], cx: 12, cy: 118, turns: 1.3 },
    { puffs: [[206, 136, 8], [274, 134, 10], [222, 127, 12], [244, 122, 13], [262, 127, 11]] },
    { knots: [[214, 132, 2], [226, 117, 6], [242, 109, 6]], cx: 246, cy: 120, turns: 1.4 },
    { puffs: [[322, 130, 10], [402, 121, 12], [340, 115, 14], [386, 108, 14], [364, 108, 15]] },
    { knots: [[326, 128, 3], [340, 109, 7], [360, 97, 8]], cx: 364, cy: 110, turns: 1.6 },
    { puffs: [[482, 121, 11], [514, 110, 16], [496, 108, 13]] },
    { knots: [[472, 124, 2], [482, 106, 6], [500, 95, 8], [526, 98, 8]] },
  ],
};

// Which stroke of cloud owns each pixel, the tone of the paint there, and the way the brush runs.
function paintSky(mode, P) {
  const own = new Int16Array(W * SKY_H).fill(-1);
  const tone = new Float32Array(W * SKY_H);
  const fx = new Float32Array(W * SKY_H);
  const fy = new Float32Array(W * SKY_H);
  const near = new Float32Array(W * SKY_H).fill(1e9);
  const reach = 26;
  const day = mode === "light";
  // Streaks inside a cloud: a lattice that repeats every FLOW cells along the brush, so it can
  // slide by FLOW cells per loop and close.
  const along = new Float32Array(W * SKY_H);
  const across = new Float32Array(W * SKY_H);
  let id = 0;
  // Open sky near a cloud remembers which way that cloud was brushed.
  const echo = (q, d, tx, ty) => {
    if (own[q] >= 0 || d >= near[q]) return;
    near[q] = d;
    fx[q] = tx;
    fy[q] = ty;
  };
  const puff = (x, y, r, shift = 0, box = [y - r, y + r]) => {
    const cells = FLOW * Math.max(1, Math.round((TAU * r * 0.7) / (FLOW * CELL)));
    for (let j = Math.max(0, Math.ceil(y - r - reach)); j <= Math.min(SKY_H - 1, y + r + reach); j++)
      for (let i = Math.max(0, Math.ceil(x - r - reach)); i <= Math.min(W - 1, x + r + reach); i++) {
        const q = j * W + i;
        const d = Math.hypot(i - x, (j - y) * 1.12) || 0.1;
        const nx = (i - x) / d;
        const ny = ((j - y) * 1.12) / d;
        const R = r * (0.9 + 0.22 * noise(nx * 2.4 + 5, ny * 2.4 + 5, 90 + id));
        if (d > R) { echo(q, d - R, -ny, nx); continue; }
        const e = d / R;
        own[q] = id;
        fx[q] = -ny;
        fy[q] = nx;
        const light = -(nx * 0.45 + ny * 0.9) * e;
        along[q] = (Math.atan2(ny, nx) / TAU + 1) * cells;
        across[q] = d / 2.8 + 3;
        // Heaped puffs share one light: the bank is bright on top and lilac underneath.
        const bank = 1 - (2 * (j - box[0])) / (box[1] - box[0]);
        tone[q] = shift + (day ? 0.67 + 0.22 * light + 0.17 * bank : 0.3 + 0.13 * light + 0.1 * bank + (light > 0.7 && e > 0.84 && bank > 0.1 ? 0.34 : 0));
      }
    id++;
  };
  for (const cloud of CLOUDS[mode]) {
    const shift = cloud.tone ?? 0;
    if (cloud.puffs) {
      const box = [Math.min(...cloud.puffs.map(([, y, r]) => y - r)), Math.max(...cloud.puffs.map(([, y, r]) => y + r))];
      for (const [x, y, r] of cloud.puffs) puff(x, y, r, shift, box);
      continue;
    }
    if (cloud.turns) {
      const [x, y] = cloud.knots.at(-1);
      puff(cloud.cx, cloud.cy, Math.hypot(x - cloud.cx, y - cloud.cy) * 1.02, -0.12);
    }
    const pts = ribbon(cloud);
    const best = new Map();
    pts.forEach(([x, y, w], k) => {
      const a = pts[Math.max(0, k - 2)];
      const b = pts[Math.min(pts.length - 1, k + 2)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const tx = (b[0] - a[0]) / l;
      const ty = (b[1] - a[1]) / l;
      const half = w * (0.8 + 0.4 * noise(k / 8, id, 3));
      const R = half + reach;
      for (let j = Math.max(0, Math.ceil(y - R)); j <= Math.min(SKY_H - 1, y + R); j++)
        for (let i = Math.max(0, Math.ceil(x - R)); i <= Math.min(W - 1, x + R); i++) {
          const d = Math.hypot(i - x, j - y);
          const q = j * W + i;
          if (d > half) { echo(q, d - half, tx, ty); continue; }
          const e = d / half;
          if (best.has(q) && best.get(q)[0] <= e) continue;
          best.set(q, [e, k, tx, ty, ((i - x) * ty - (j - y) * tx) / half, (i - x) / half, (j - y) / half, w]);
        }
    });
    for (const [q, [, k, tx, ty, side, nx, ny, w]] of best) {
      own[q] = id;
      fx[q] = tx;
      fy[q] = ty;
      // side is 1 on the left hand of the brush, which is the crest of the curl.
      const light = -(nx * 0.45 + ny * 0.9);
      const body = clamp(w / 8, 0.25, 1); // thin tails stay flat
      along[q] = k / CELL / 1.2; // the curve is sampled 1.2 times per pixel
      across[q] = side * 2.8 + 9;
      tone[q] = shift + (day
        ? 0.66 + body * (0.17 * side + 0.15 * light - (side < -0.7 ? 0.2 : 0))
        : 0.34 + body * (0.16 * side + 0.12 * light + (side > 0.6 && light > 0.1 ? 0.4 : 0)));
    }
    id++;
  }
  // Open sky: long quiet waves that bend around the clouds and, at night, ring the moon.
  const base = new Uint32Array(N);
  const cloudy = own.reduce((n, id) => n + (id >= 0), 0);
  const at = new Uint32Array(cloudy);
  const slot = new Float32Array(cloudy);
  const streak = new Float32Array(cloudy * FLOW);
  let n = 0;
  for (let y = 0; y < SKY_H; y++)
    for (let x = 0; x < W; x++) {
      const q = y * W + x;
      if (own[q] >= 0) {
        const row = Math.floor(across[q]);
        const e = smooth(0, 1, across[q] - row);
        at[n] = q;
        slot[n] = along[q] + FLOW;
        for (let i = 0; i < FLOW; i++) streak[n * FLOW + i] = lerp(hash(i, row, 40 + own[q]), hash(i, row + 1, 40 + own[q]), e) - 0.5;
        n++;
        continue;
      }
      const s = 0.32 * Math.sin(x / 38 + y / 21) + 0.16 * Math.sin(x / 17 - y / 30);
      const k = clamp(1 - near[q] / reach) * 0.85;
      let vx = lerp(1, fx[q], k);
      let vy = lerp(s, fy[q], k);
      tone[q] = Math.pow(y / 165, 0.9) + (noise(x / 50, y / 7, 11) - 0.5) * 0.3;
      if (!day) {
        const mx = x - MOON.x;
        const my = y - MOON.y;
        const d = Math.hypot(mx, my) || 1;
        const pull = clamp(1.5 - d / 34);
        vx = lerp(vx, -my / d, pull);
        vy = lerp(vy, mx / d, pull);
        tone[q] = Math.max(tone[q], 1.12 - d / 38 + (noise(x / 9, y / 4, 12) - 0.5) * 0.16);
      }
      const l = Math.hypot(vx, vy) || 1;
      fx[q] = vx / l;
      fy[q] = vy / l;
      base[q] = pick(P.sky, tone[q]);
    }
  const swell = day ? 0.4 : 0.3;
  const roll = (f, p) => {
    for (let k = 0; k < n; k++) {
      const u = slot[k] - FLOW * p;
      const i = Math.floor(u);
      const e = u - i;
      const a = i % FLOW;
      const b = a === FLOW - 1 ? 0 : a + 1;
      f[at[k]] = pick(P.cloud, tone[at[k]] + swell * lerp(streak[k * FLOW + a], streak[k * FLOW + b], e * e * (3 - 2 * e)));
    }
  };
  return { base, roll, own, tone, fx, fy };
}

// Brush dashes. Each one is a short window that creeps along its own fixed path, so a dash changes
// only at its two ends and the sky flows without repainting itself.
function skyDashes({ own, tone, fx, fy }, P) {
  const dashes = [];
  for (let gy = 0; gy < SKY_H; gy += 4)
    for (let gx = -4; gx < W + 4; gx += 9) {
      const s = gx * 7 + gy * 131;
      let x = gx + hash(s, 1, 61) * 9;
      let y = gy + hash(s, 2, 61) * 4;
      if (x < 0 || y < 0 || x >= W || y >= SKY_H) continue;
      const q0 = Math.floor(y) * W + Math.floor(x);
      const id = own[q0];
      const cloud = id >= 0;
      const thick = hash(s, 3, 61) < (cloud ? 0.7 : 0.5);
      const reach = 20 + 26 * hash(s, 4, 61);
      const path = [];
      let last = -1;
      for (let k = 0; k < reach; k++) {
        const i = Math.floor(x);
        const j = Math.floor(y);
        if (i < 0 || j < 0 || i >= W || j >= SKY_H) break;
        const q = j * W + i;
        if (own[q] !== id) break;
        if (q !== last) {
          const flat = Math.abs(fx[q]) > Math.abs(fy[q]);
          const q2 = flat ? q + W : q + 1;
          path.push(q, thick && q2 < W * SKY_H && own[q2] === id ? q2 : q);
          last = q;
        }
        x += fx[q];
        y += fy[q];
      }
      const n = path.length / 2;
      if (n < 7) continue;
      const v = tone[path[n & ~1]] + (hash(s, 5, 61) - 0.5) * (cloud ? 0.3 : 0.34);
      const blue = !cloud && hash(s, 6, 61) < 0.24;
      dashes.push({
        id, path: Uint32Array.from(path), n,
        len: Math.min(n * 0.7, 6 + 9 * hash(s, 7, 61)),
        ph: hash(s, 8, 61),
        c: blue ? pick(P.skyBlue, v) : pick(cloud ? P.cloud : P.sky, v),
      });
    }
  return dashes.sort((a, b) => a.id - b.id);
}

function paintStars(sky) {
  const stars = [];
  for (let i = 0; stars.length < 34 && i < 900; i++) {
    const x = 4 + Math.floor(hash(i, 1, 63) * (W - 8));
    const y = 4 + Math.floor(Math.pow(hash(i, 2, 63), 1.2) * 98);
    const big = stars.length < 7;
    if (Math.hypot(x - MOON.x, y - MOON.y) < 36 || stars.some((q) => Math.hypot(x - q.x, y - q.y) < (big ? 60 : 17))) continue;
    // Keep clear of cloud and of the tall cypress.
    if ([-5, 0, 5].some((d) => sky.own[y * W + x + d] >= 0 || sky.own[Math.max(0, y + d) * W + x] >= 0) || (x > 436 && x < 482)) continue;
    stars.push({ x, y, big, cyc: 3 + Math.floor(hash(i, 3, 63) * 4), ph: hash(i, 4, 63), v: hash(i, 5, 63) });
  }
  return stars;
}

function drawNightSky(f, S, p) {
  const { P } = S;
  for (const { x, y, big, cyc, ph, v } of S.stars) {
    const t = Math.round(wave(p, cyc, ph) * 1.4); // a few slow steps, no flicker
    if (big) {
      // A star the way he painted them: a core inside a ring of short dashes.
      for (let k = 0; k < 14; k++) {
        const a = (TAU * k) / 14;
        if (k % 7 < 5) blend(f, x + 0.5 + 3.6 * Math.cos(a), y + 0.5 + 3.4 * Math.sin(a), P.cloud[5], 0.34 + t * 0.1);
      }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) blend(f, x + dx, y + dy, P.cloud[6], 0.6 + t * 0.16);
      put(f, x, y, P.moon[2]);
    } else blend(f, x, y, P.cloud[6], 0.5 + v * 0.3 + t * 0.14);
  }
  for (let y = -MOON.r; y <= MOON.r; y++)
    for (let x = -MOON.r; x <= MOON.r; x++) {
      const d = Math.hypot(x, y);
      if (d > MOON.r + 0.2) continue;
      const sea = noise((x + 40) / 4, (y + 40) / 3.2, 64);
      put(f, MOON.x + x, MOON.y + y, P.moon[sea > 0.62 && d < MOON.r - 2 ? 0 : x + y > MOON.r * 0.75 || d > MOON.r - 0.8 ? 1 : 2]);
    }
}

function drawDashes(f, dashes, p) {
  for (const { path, n, len, ph, c } of dashes) {
    const head = Math.floor(frac(p + ph) * (n + len));
    const to = Math.min(n - 1, head);
    for (let k = Math.max(0, Math.ceil(head - len)); k <= to; k++) {
      f[path[2 * k]] = c;
      // Tapered ends.
      if (k < to && k > head - len + 1) f[path[2 * k + 1]] = c;
    }
  }
}

// ---------------------------------------------------------------- wind

// Gusts are fronts on the ground plane, so one world speed crosses the near wheat in seconds and
// crawls along the far trees. The pattern repeats after a whole number of fronts per loop.
const FRONTS = [[560, 2, 5, 1], [373, 3, 6, 0.45]]; // length, fronts per loop, seed, strength

// The part of the wind that never changes at one spot.
function windAt(x, y) {
  const s = clamp((y - 150) / 138, 0.18, 1);
  return FRONTS.map(([length, count, seed, power]) => ({
    at: ((x - 256) / s + 90 / s) / length,
    count,
    power: Array.from({ length: count }, (_, k) => power * (0.6 + 0.5 * noise(1.7 / s, k * 7.3, seed))),
  }));
}

function gust(wind, p) {
  let g = 0;
  for (const { at, count, power } of wind) {
    const ph = at - count * p;
    const i = Math.floor(ph);
    const u = ph - i;
    if (u > 0.3) g += smooth(1, 0.9, u) * smooth(0.3, 0.78, u) * power[((i % count) + count) % count];
  }
  return Math.min(1, g);
}

// ---------------------------------------------------------------- hills and fields

const NEAR_RIDGE = [
  [-4, 149], [10, 145], [22, 148], [36, 139], [44, 142], [52, 140], [66, 146], [80, 141], [92, 147], [108, 142], [120, 145], [138, 139],
  [150, 142], [168, 134], [176, 138], [196, 129], [206, 134], [222, 125], [238, 131], [250, 126], [262, 131], [278, 120], [288, 125], [304, 116],
  [312, 121], [330, 126], [344, 117], [354, 121], [372, 111], [380, 117], [396, 123], [410, 114], [424, 120], [440, 110], [452, 112], [466, 101],
  [480, 96], [488, 103], [500, 99], [516, 107],
];
const FAR_RIDGE = [
  [-4, 138], [16, 133], [34, 137], [58, 129], [74, 134], [100, 131], [126, 136], [150, 130], [184, 127], [204, 121], [230, 119], [246, 123],
  [270, 114], [296, 112], [318, 116], [346, 110], [366, 105], [398, 113], [430, 106], [456, 103], [484, 92], [516, 97],
];
const ridge = line(NEAR_RIDGE);
const farRidge = line(FAR_RIDGE);
const wheatTop = line([[-4, 207], [60, 205], [125, 201], [170, 197], [230, 194], [300, 191], [360, 192], [420, 197], [470, 201], [516, 199]]);
const rise = line([[-4, 176], [12, 177], [40, 178], [92, 179], [112, 181], [130, 185], [156, 188], [190, 186], [230, 182], [300, 178], [350, 179], [400, 182], [516, 180]]);

function paintHills(L, P) {
  for (let x = 0; x < W; x++) {
    const top = Math.round(farRidge(x) + (hash(x >> 1, 1, 71) - 0.5) * 2);
    for (let y = top; y < 176; y++) L.set(x, y, pick(P.far, 0.12 + (y - top) / 40 + (noise(x / 9 + y / 7, y / 5, 72) - 0.5) * 0.6));
  }
  // Every summit throws a crooked spine to the plain, and each kink in it throws a rib to the left.
  // Paint left of a spine faces the light, paint right of it falls into shade.
  const spines = [];
  NEAR_RIDGE.forEach(([x, y], i) => {
    if (!i || i === NEAR_RIDGE.length - 1 || y >= NEAR_RIDGE[i - 1][1] || y >= NEAR_RIDGE[i + 1][1]) return;
    const knots = [[y, x]];
    const way = hash(i, 9, 73) < 0.62 ? 1 : -1;
    let cx = x;
    let cy = y;
    for (let k = 0; cy < 172; k++) {
      cy += 4 + 13 * hash(i, k, 73);
      cx += way * (hash(i, k, 79) < 0.7 ? 3 + 9 * hash(i, k, 74) : -1 - 5 * hash(i, k, 74));
      knots.push([cy, cx]);
      if (hash(i, k, 80) < 0.6) {
        const out = way * (hash(i, k, 81) < 0.75 ? -1 : 1);
        spines.push({ from: cy, to: cy + 26, at: line([[cy, cx], [cy + 7, cx + out * (3 + 6 * hash(i, k, 76))], [cy + 16, cx + out * (6 + 9 * hash(i, k, 77))], [cy + 27, cx + out * (16 + 12 * hash(i, k, 78))]]), w: 0.35 + 0.4 * hash(i, k, 82) });
      }
    }
    spines.push({ from: y, to: 180, at: line(knots), w: 1 });
  });
  for (let y = 90; y < 180; y++) {
    const now = spines.filter((q) => q.from <= y && q.to >= y).map((q) => ({ x: q.at(y), w: q.w, d: y - q.from }));
    for (let x = 0; x < W; x++) {
      const top = Math.round(ridge(x) + (hash(x >> 1, 2, 71) - 0.5) * 1.6);
      if (y < top) continue;
      const deep = y - top;
      const haze = clamp((y - 138) / 34);
      const stroke = noise((x + deep * 0.9) / 2.8, (y - x * 0.35) / 6, 75) - 0.5;
      let v = 0.5 + stroke * 0.36;
      for (const q of now) {
        const d = x - q.x;
        const reach = (3 + q.d * 0.42) * q.w;
        if (d >= 0 && d < reach + stroke * 5) v = Math.min(v, 0.2 + stroke * 0.3 + (d / reach) * 0.1);
        else if (d < 0 && -d < 2 + reach * 0.6 + stroke * 4) v = Math.max(v, 0.76 + stroke * 0.3);
        if (d >= 0 && d < 1 && q.w === 1) v = 0;
      }
      if (deep < 1) v = Math.max(v, 0.2);
      L.set(x, y, pick(P.hill, clamp(lerp(v, 0.7 + stroke * 0.3, haze * 0.75), 0, 0.99)));
    }
  }
}

function paintFields(L, P) {
  // Strips of far crops, each with its own slope and colour.
  const strips = [
    [line([[-4, 166], [60, 164], [130, 167], [220, 163], [300, 160], [380, 163], [516, 162]]), 0.5, 0.18],
    [line([[-4, 170], [90, 171], [180, 169], [260, 166], [330, 168], [420, 167], [516, 168]]), 0.86, 0.2],
    [line([[-4, 173], [80, 174], [150, 174], [240, 172], [310, 172], [400, 173], [516, 173]]), 0.3, 0.24],
  ];
  for (const [top, tone, vary] of strips)
    for (let x = 0; x < W; x++)
      for (let y = Math.round(top(x) + (noise(x / 5, tone * 9, 81) - 0.5) * 2); y < 210; y++)
        L.set(x, y, pick(P.field, clamp(tone + (noise(x / 14, y / 1.7, 82) - 0.5) * 2 * vary, 0, 0.99)));
  // Hedges and lone trees along the strips.
  for (let i = 0; i < 74; i++) {
    const x = hash(i, 1, 83) * W;
    const y = 163 + Math.floor(hash(i, 2, 83) * 3) * 4 + hash(i, 3, 83) * 2;
    const r = 2 + 3.2 * hash(i, 4, 83);
    for (let j = -r; j <= 1; j++)
      for (let k = -r * 1.5; k <= r * 1.5; k++)
        if ((k / 1.5) ** 2 + j * j < r * r * (0.8 + 0.4 * hash(k, j, i))) L.set(x + k, y + j, pick(P.bush, clamp(0.42 - k * 0.05 - j * 0.09 + (hash(k >> 1, j, i) - 0.5) * 0.2, 0, 0.8)));
  }
  // The near ground: dry grass on the rise, stubble in front of the farm.
  for (let x = 0; x < W; x++)
    for (let y = Math.round(rise(x)); y < H; y++) {
      const green = clamp(1.1 - (y - rise(x)) / 11) + (noise(x / 16, y / 4, 84) - 0.5) * 0.9;
      const v = 0.55 + (noise(x / 8, y / 1.5, 85) - 0.5) * 0.8;
      L.set(x, y, green > 0.5 ? pick(P.field, clamp(v * 0.8, 0, 0.99)) : pick(P.ground, clamp(v, 0, 0.99)));
    }
}

// The farm road crosses the picture behind the stacks. A path leaves it and winds to the viewer.
const roadMid = line([[-4, 189], [30, 187], [70, 190], [110, 193], [150, 194], [200, 196]]);
const pathMid = line([[189, 62], [198, 71], [207, 73], [219, 64], [236, 47], [254, 36], [270, 34], [292, 44]]);
const pathHalf = line([[189, 3], [207, 4.5], [236, 8], [270, 14], [292, 20]]);

function paintRoads(L, P) {
  // s runs along the road, u across it from -1 to 1.
  const ruts = (x, y, s, u) => {
    const rut = Math.abs(Math.abs(u) - 0.45) < 0.15;
    const v = 0.66 + (noise(s / 9, u * 3 + 9, 91) - 0.5) * 0.7 - (rut ? 0.2 : 0) + (Math.abs(u) > 0.84 ? -0.24 : 0);
    L.set(x, y, pick(P.path, clamp(v, 0, 0.99)));
  };
  for (let x = 0; x < 200; x++) {
    const m = roadMid(x) + (noise(x / 9, 3, 92) - 0.5) * 1.4;
    for (let y = Math.round(m - 2); y <= m + 2.4; y++) ruts(x, y, x, (y - m) / 2.6);
  }
  for (let y = 189; y < H; y++) {
    const h = pathHalf(y);
    const a = pathMid(y) - h - (noise(y / 3, 1, 93) - 0.5) * 3;
    const b = pathMid(y) + h + (noise(y / 3, 2, 93) - 0.5) * 3;
    for (let x = Math.round(a); x <= b; x++) ruts(x, y, (y - 189) * 0.9, ((x - a) / (b - a)) * 2 - 1);
  }
  // The trodden way up to the door.
  for (let y = 178; y < 190; y++) for (let x = Math.round(54 + (y - 178) * 0.6 - 2 - (y - 178) * 0.1); x < 59 + (y - 178) * 0.75; x++) L.set(x, y, pick(P.path, 0.5 + (noise(x / 3, y, 94) - 0.5) * 0.7));
}

// ---------------------------------------------------------------- farmhouse

// Fills between two polylines y(x), so ridges sag and eaves wander.
function between(L, x0, x1, top, bottom, color) {
  for (let x = Math.ceil(x0); x <= x1; x++)
    for (let y = Math.round(top(x)); y <= Math.round(bottom(x)); y++) {
      const c = color(x, y);
      if (c !== undefined) L.set(x, y, c);
    }
}

// Rubble wall: limewash over uneven stones. bare says where the wash has come off.
function rubble(r, seed, bare, tilt = 0) {
  return (x, y) => {
    const row = Math.floor((y + noise(x / 7, seed, 101) * 2.4 + x * tilt) / 3.4);
    const cell = x / 5.2 + hash(row, seed, 102) * 5 + noise(row, x / 6, seed) * 0.8;
    const id = Math.floor(cell);
    const joint = frac(cell) < 0.17 || frac((y + noise(x / 7, seed, 101) * 2.4 + x * tilt) / 3.4) < 0.24;
    const wash = noise(x / 7, y / 5, seed + 1);
    if (wash > bare) return pick(r, clamp(0.76 + (noise(x / 5, y / 3, seed + 2) - 0.5) * 0.5, 0, 0.99));
    return pick(r, joint ? 0.22 : clamp(0.42 + hash(id, row, seed) * 0.42, 0, 0.99));
  };
}

// Canal tiles: each column is a rounded gutter with its own fade and a few slipped tiles.
function tiles(r, left, right, top, bottom, columns, seed) {
  return (x, y) => {
    const v = (y - top(x)) / Math.max(1, bottom(x) - top(x));
    const u = ((x - lerp(left[0], left[1], v)) / (lerp(right[0], right[1], v) - lerp(left[0], left[1], v))) * columns;
    if (u < 0 || u > columns) return;
    const col = Math.floor(u);
    const course = Math.floor(v * 4 + hash(col, seed, 111) * 0.7);
    const t = frac(u);
    return pick(r, clamp((t < 0.3 ? 0.74 : t < 0.68 ? 0.56 : 0.2) + (hash(col, course, seed) - 0.5) * 0.44 + (v < 0.1 ? 0.2 : 0), 0, 0.99));
  };
}

function paintHouse(L, P, night) {
  const R = P.roof;
  const flat = (y) => () => y;
  // Pigeon tower behind the barn.
  between(L, 17, 25, line([[17, 129], [25, 128]]), flat(152), rubble(P.stone, 7, 0.5));
  between(L, 26, 31, line([[26, 128], [31, 129]]), flat(152), rubble(P.shade, 8, 0.35));
  {
    const top = line([[13, 130], [18, 125], [23, 120], [25, 120], [29, 124], [34, 130]]);
    const low = line([[13, 131], [20, 132], [26, 131], [34, 132]]);
    between(L, 13, 34, top, low, (x, y) => pick(R, clamp((x < 25 ? 0.72 : 0.3) + (hash(x >> 1, (y + (x >> 2)) >> 1, 9) - 0.5) * 0.5, 0, 0.99)));
    L.rect(24, 117, 1, 3, P.stone[1]);
    L.rect(23, 118, 1, 1, P.stone[3]);
  }
  // Rows of pigeon holes, chipped by use.
  for (const [x, y] of [[19, 135], [22, 134], [20, 138], [23, 138]]) L.rect(x, y, x === 22 ? 1 : 2, 2, P.ink[1]);
  L.rect(18, 141, 7, 1, P.stone[5]);

  // Barn wing.
  between(L, 7, 36, line([[7, 157], [36, 156]]), line([[7, 180], [20, 181], [36, 180]]), rubble(P.stone, 11, 0.62, 0.03));
  {
    const top = line([[11, 148], [18, 147], [27, 149], [36, 147]]);
    const low = line([[4, 159], [12, 160], [22, 159], [30, 160], [37, 158]]);
    between(L, 4, 37, (x) => Math.max(top(x), x < 11 ? 159 - (x - 4) * 1.6 : 0), low, tiles(R, [11, 4], [37, 37], top, low, 11, 12));
    for (let x = 5; x < 37; x++) if (hash(x >> 1, 3, 13) < 0.6) L.set(x, Math.round(low(x)) + 1, R[0]);
  }
  // Arched barn door, one leaf open a hand's width.
  between(L, 13, 24, line([[13, 169], [14, 167], [17, 165], [20, 165], [23, 167], [24, 169]]), flat(180), (x, y) => (y < 167 || x === 13 || x === 24 ? P.stone[5] : undefined));
  between(L, 14, 23, line([[14, 169], [16, 167], [21, 167], [23, 169]]), flat(180), (x, y) => (x === 19 ? P.ink[0] : pick(P.bark, [0.6, 0.8, 0.5, 0.7, 0.4, 0, 0.3, 0.55, 0.7, 0.45][x - 14] + (y === 171 || y === 177 ? 0.24 : 0))));

  // Main house: the long front takes the light, the gable end is in shade.
  between(L, 35, 76, line([[35, 146], [76, 145]]), line([[35, 180], [50, 181], [76, 181]]), rubble(P.stone, 21, 0.44, -0.02));
  between(L, 77, 91, line([[77, 144], [80, 138], [83, 133], [87, 140], [91, 148]]), line([[77, 181], [84, 180], [91, 180]]), rubble(P.shade, 22, 0.4, 0.05));
  // Corner stones, long and short.
  for (const [y, w] of [[148, 2], [152, 3], [156, 2], [161, 3], [165, 2], [170, 3], [174, 2]]) {
    L.rect(77 - w, y, w, 3, P.stone[4]);
    L.rect(77 - w, y + 3, w, 1, P.stone[2]);
    L.rect(77, y, w - 1, 3, P.shade[3]);
  }
  {
    const top = line([[38, 133], [46, 132], [58, 134], [68, 133], [76, 131], [83, 131]]);
    const low = line([[31, 147], [40, 148], [52, 147], [63, 149], [72, 147], [79, 147]]);
    between(L, 31, 83, (x) => Math.max(top(x), x < 38 ? 147 - (x - 31) * 2 : 0), (x) => (x > 79 ? 147 - (x - 79) * 4 : low(x)), tiles(R, [38, 31], [83, 79], top, low, 19, 23));
    for (let x = 32; x < 79; x++) if (hash(x >> 1, 5, 13) < 0.65) L.set(x, Math.round(low(x)) + 1, R[0]);
    for (let x = 38; x < 84; x++) L.set(x, Math.round(top(x)) - (hash(x >> 2, 7, 13) < 0.7 ? 1 : 0), R[x % 5 === 0 ? 1 : (x >> 1) % 3 ? 3 : 4]);
    // The verge tiles run down the gable.
    for (let k = 0; k <= 11; k++) {
      L.rect(83 + k * 0.95, 131 + k * 1.75, 2, 2, R[k % 3 ? 1 : 2]);
      L.set(82 + k * 0.95, 132 + k * 1.75, R[0]);
    }
  }
  // Shade under the eaves.
  for (let x = 35; x < 77; x++) L.tint(x, 149, P.shade[1], 0.5);
  for (let x = 8; x < 35; x++) L.tint(x, 161, P.shade[1], 0.5);
  // Chimney, a little out of plumb.
  for (let y = 122; y < 134; y++) L.rect(66 + (y < 127 ? 1 : 0), y, 5, 1, P.stone[y % 4 === 1 ? 1 : 3]);
  for (let y = 122; y < 133; y++) L.rect(70 + (y < 127 ? 1 : 0), y, 2, 1, P.shade[y % 4 === 1 ? 0 : 2]);
  L.rect(66, 121, 7, 1, P.stone[4]);
  L.rect(67, 120, 5, 1, P.stone[1]);

  // Windows. No two are the same size or at the same height.
  const pane = (x, y, w, h) => {
    L.rect(x - 1, y - 1, w + 2, h + 2, P.stone[5]);
    L.rect(x - 1, y + h, w + 3, 1, P.stone[2]);
    L.rect(x, y, w, h, P.glass[0]);
    L.rect(x, y, 1, 2, P.glass[2]);
    L.rect(x + 1, y, 1, 1, P.glass[1]);
  };
  const shutter = (x, y, h, sag = 0) => {
    for (let k = 0; k < 2; k++) for (let j = 0; j < h; j++) L.set(x + k, y + j + (k ? sag : 0), P.shutter[(j + k) % 3 === 0 ? 0 : k ? 1 : 2]);
  };
  pane(41, 153, 3, 5); shutter(38, 152, 7); shutter(45, 153, 6);
  pane(54, 152, 3, 6); shutter(51, 152, 7, 1); shutter(58, 152, 7);
  pane(68, 153, 3, 5); shutter(65, 153, 6); shutter(72, 152, 7, 1);
  pane(40, 168, 3, 5); shutter(37, 167, 7, 1); shutter(44, 168, 6);
  pane(67, 168, 4, 5); shutter(64, 168, 6); shutter(72, 168, 6);
  L.rect(83, 154, 2, 4, P.ink[0]);
  L.rect(82, 158, 4, 1, P.shade[3]);
  L.rect(82, 168, 3, 4, P.ink[0]);
  L.rect(82, 172, 4, 1, P.shade[3]);
  // Front door under a stone arch, with a worn step.
  between(L, 52, 60, line([[52, 168], [54, 165], [58, 165], [60, 167]]), flat(180), () => P.stone[5]);
  between(L, 53, 59, line([[53, 169], [55, 167], [58, 167], [59, 168]]), flat(180), (x, y) => P.shutter[x === 56 ? 0 : (x + y) % 5 ? 0 : 1]);
  L.rect(58, 174, 1, 1, P.stone[5]);
  if (night) {
    // Kitchen light falls on the wall around its windows and on the yard below them.
    for (const [x, y, w] of [[41, 170, 7], [69, 170, 8]])
      for (let j = -6; j <= 15; j++) for (let i = -w; i <= w; i++) {
        const d = Math.hypot(i, j * (j > 0 ? 0.62 : 1.1)) / w;
        if (d < 1 && !(x + i > 77)) L.tint(x + i, y + j, hex("f0a24e"), d < 0.6 ? 0.26 : 0.13);
      }
  }
  L.rect(51, 181, 11, 1, P.stone[4]);
  L.rect(52, 182, 9, 1, P.stone[1]);
}

// ---------------------------------------------------------------- trees

// A crown of short curved dashes over a dark heart. Each lobe is [x, y, rx, ry].
function crown(L, r, lobes, seed, { dense = 1, silver = 0 } = {}) {
  const leaves = [];
  lobes.forEach(([cx, cy, rx, ry], n) => {
    for (let y = -ry; y <= ry; y++)
      for (let x = -rx; x <= rx; x++) {
        const e = Math.hypot(x / rx, y / ry);
        if (e < 0.9 + 0.2 * noise(x / 3 + 20, y / 3 + 20, seed + n) - 0.12) L.set(cx + x, cy + y, pick(r, clamp(0.16 - (x / rx) * 0.1 - (y / ry) * 0.14, 0, 0.4)));
      }
    const count = Math.round(rx * ry * 0.3 * dense);
    for (let i = 0; i < count; i++) {
      const s = seed * 100 + n * 1000 + i;
      const a = TAU * hash(s, 1, 121);
      const e = Math.sqrt(hash(s, 2, 121));
      const nx = Math.cos(a) * e;
      const ny = Math.sin(a) * e;
      const light = -(nx * 0.5 + ny * 0.85);
      const d = Math.hypot(nx, ny) || 1;
      const up = hash(s, 3, 121) < 0.4;
      leaves.push({
        x: cx + nx * rx, y: cy + ny * ry, z: n * 4 + hash(s, 4, 121) * 3 + light,
        dx: up ? 0.5 * (nx + 0.4) : -ny / d, dy: up ? -0.9 : nx / d,
        len: 2 + Math.floor(3.4 * hash(s, 5, 121)), wide: hash(s, 6, 121) < 0.45,
        v: clamp(0.46 + 0.36 * light + (hash(s, 7, 121) - 0.5) * 0.4, 0, 0.99),
        ph: hash(s, 8, 121), silver: hash(s, 9, 121) < silver, r, wind: windAt(cx + nx * rx, 196),
      });
    }
  });
  return leaves.sort((a, b) => a.z - b.z);
}

function drawCrown(f, leaves, p) {
  for (const q of leaves) {
    const g = gust(q.wind, p);
    // The threshold differs from leaf to leaf, so a gust ripples through the crown.
    const push = Math.floor(g * 1.9 + q.ph * 0.9) + (q.ph > 0.7 && wave(p, 7, q.ph * 5) > 0.5 ? 1 : 0);
    const c = pick(q.r, clamp(q.v + (q.silver && g > 0.35 + q.ph * 0.4 ? 0.26 : 0), 0, 0.99));
    for (let k = 0; k < q.len; k++) {
      const x = q.x + push + q.dx * k;
      const y = q.y + q.dy * k + 0.09 * k * k * (q.dx > 0 ? 1 : 0);
      put(f, x, y, c);
      if (q.wide && k < q.len - 1) put(f, Math.abs(q.dx) > 0.6 ? x : x + 1, Math.abs(q.dx) > 0.6 ? y + 1 : y, c);
    }
  }
}

// Half width of each cypress by height, base to tip: a flame, not a cone.
const CYPRESSES = [
  { x: 420, base: 201, top: 110, lean: 4, half: line([[0, 6], [0.07, 10], [0.25, 12.5], [0.45, 11.5], [0.62, 8], [0.72, 7], [0.84, 4], [0.94, 1.8], [1, 0.5]]), seed: 131, sway: 2.2 },
  { x: 458, base: 205, top: 33, lean: -4, half: line([[0, 8], [0.06, 14], [0.2, 18], [0.34, 18.5], [0.46, 15.5], [0.54, 15.5], [0.66, 11.5], [0.76, 10], [0.87, 5.5], [0.95, 2.6], [1, 0.6]]), seed: 132, sway: 3.2 },
];

function flames({ x, base, top, lean, half, seed, sway }) {
  const licks = [];
  const tall = base - top;
  const spine = (t) => x + lean * Math.sin(t * 2.6) + 1.8 * Math.sin(t * 8 + seed);
  for (let y = top + 6; y <= base; y += 4) {
    const t = (base - y) / tall;
    const w = half(t);
    const n = Math.max(1, Math.round(w / 2.3));
    // The sides first, then the middle, so tongues at the rim tuck in behind.
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => Math.abs(b - (n - 1) / 2) - Math.abs(a - (n - 1) / 2));
    for (const i of order) {
      const s = seed * 999 + y * 17 + i;
      const u = n === 1 ? 0 : clamp(((i + 0.5 + (hash(s, 1, 133) - 0.5) * 0.8) / n) * 2 - 1, -1, 1);
      const swirl = Math.sin(y / 11 + u * 2 + seed);
      const len = Math.min(y - top + 2, lerp(11, 22, hash(s, 2, 133)) * (0.6 + 0.5 * Math.min(1, w / 14)));
      licks.push({
        x: spine(t) + u * (w - 2), y: y + (hash(s, 3, 133) - 0.5) * 3, t, len, u,
        out: u * 0.42 + swirl * 0.16, curl: -u * 1.1 - swirl * 0.9,
        fat: w > 5 ? 2 + 1.7 * hash(s, 6, 133) : 1.6,
        v: clamp(0.44 - 0.25 * u + swirl * 0.09 + (hash(s, 7, 133) - 0.5) * 0.44, 0, 0.99), ph: hash(s, 8, 133),
        warm: u > -0.6 && hash(s, 9, 133) < 0.05,
      });
    }
  }
  const core = Array.from({ length: Math.round(tall * 0.92) }, (_, k) => {
    const w = half(k / tall) * 0.72;
    return [spine(k / tall) - w, base - k, 2 * w, k / tall];
  });
  return { licks, core, sway, x, wind: windAt(x, base) };
}

function drawCypress(f, tree, P, p) {
  const r = P.cypress;
  const g = gust(tree.wind, p);
  // The whole flame leans with the gust, then rocks back with a slow period of its own.
  const lean = tree.sway * (0.7 * g + 0.42 * wave(p, 8, tree.x / 50) + 0.2 * wave(p, 5, tree.x / 90));
  const bend = (h) => lean * h * h;
  for (const [x, y, w, t] of tree.core) for (let i = 0; i < w; i++) put(f, x + i + Math.round(bend(t)), y, r[1]);
  for (const q of tree.licks) {
    const flick = 0.9 * wave(p, 9, q.t * 1.3 + q.ph * 0.35) * q.t;
    const c = q.warm ? mix(P.rust[0], r[2], 0.45) : pick(r, q.v);
    const edge = pick(r, q.v - 0.32);
    for (let k = 0; k < q.len; k++) {
      const s = k / q.len;
      const x = Math.round(q.x + bend(q.t) + q.out * k + q.curl * s * s * 4 + (bend(Math.min(1, q.t + 0.09)) - bend(q.t)) * s + flick * s * s);
      const w = Math.max(1, Math.round(q.fat * (1 - s * s) + 0.4));
      const y = q.y - k;
      put(f, x + w, y, edge);
      for (let i = 0; i < w; i++) put(f, x + i, y, c);
    }
  }
}

function paintTrunks(L, P) {
  const limb = (knots, w0, w1) => {
    const pts = curve(knots.map(([x, y]) => [x, y, 0]));
    pts.forEach(([x, y], k) => {
      const w = Math.max(1, Math.round(lerp(w0, w1, k / pts.length)));
      for (let i = 0; i < w; i++) L.set(x - w / 2 + i, y, P.bark[i === 0 ? 3 : i < w * 0.6 ? 2 : 1]);
    });
  };
  // Olives twist as they grow. The hedge hides the foot of the nearer one.
  limb([[203, 197], [206, 191], [202, 185], [208, 178]], 4, 2);
  limb([[457, 208], [458, 200], [458, 192]], 5, 4);
  limb([[419, 204], [420, 196]], 4, 3);
}

// ---------------------------------------------------------------- wheat, grass and flowers

const bank = line([[300, 292], [322, 286], [344, 277], [372, 268], [402, 261], [436, 256], [470, 249], [496, 245], [516, 243]]);
const onPath = (x, y) => Math.abs(x - pathMid(y)) - pathHalf(y);
const verge = (y) => 1 + (y - 200) * 0.09;

// The rows follow the swell of the ground.
const rowBend = (x, t) => 0.55 * (28 * t * (1 - t) * Math.sin(x / 88 + 0.7) + 5 * t * (1.2 - t) * Math.sin(x / 41 + t * 5));
const stubble = (x, y) => x > 84 && x < 152 && y < 212 - Math.abs(x - 112) * 0.16;

function growPlants(P, dim) {
  const plants = [];
  const rows = 19;
  for (let r = 0; r < rows; r++) {
    const t = r / (rows - 1);
    const gap = 2.5 + 7.5 * t; // between this row and the next
    const step = 2.1 + 2.7 * t;
    for (let lane = 0; lane < 2; lane++)
      for (let x = -16; x < W + 6; x += step) {
        const s = r * 4096 + lane * 1024 + Math.round(x * 3);
        const px = x + (hash(s, 1, 141) - 0.5) * step * 0.9;
        const top = wheatTop(px) + 2;
        const y = lerp(top, 303, 0.42 * t + 0.58 * t * t) + rowBend(px, t) - lane * gap * 0.3 + (hash(s, 2, 141) - 0.5) * gap * 0.26;
        if (y < top || y > bank(px) + 1 || onPath(px, Math.min(y, 291)) < verge(y) + 1) continue;
        // Stubble: the scythe has already opened a bay beside the farm.
        if (stubble(px, y)) continue;
        const patch = noise(px / 30, r * 1.7, 142) - 0.5;
        const k = hash(s, 3, 141);
        plants.push({
          kind: 0, x: px, y, h: 5 + 13 * t + 2.4 * (hash(s, 4, 141) - 0.5) * (0.5 + t), t, ph: hash(s, 5, 141),
          v: clamp(0.74 - dim + patch * 0.4 + (hash(s, 6, 141) - 0.5) * 0.17 - (r % 3 === 1 ? 0.07 : 0) - (lane ? 0.13 : 0), 0.12, 0.95),
          r: k < 0.05 ? P.green : k < 0.1 ? P.rust : P.wheat,
        });
      }
  }
  const grass = (x, y, h, s) => plants.push({ kind: 1, x, y, h, ph: hash(s, 1, 143), v: clamp(0.55 + (noise(x / 13, y / 6, 144) - 0.5) * 0.8 + (hash(s, 2, 143) - 0.5) * 0.4, 0.05, 0.99), r: P.grass });
  const flower = (kind, x, y, h, s) => plants.push({ kind, x, y, h, ph: hash(s, 3, 143), v: hash(s, 4, 143), r: P.grass });
  // The green bank on the near right.
  for (let i = 0; i < 1500; i++) {
    const x = 296 + hash(i, 1, 145) * 222;
    const y = bank(x) + hash(i, 2, 145) * (296 - bank(x));
    grass(x, y, 4 + 5 * hash(i, 3, 145) + (y - 244) * 0.05, i);
  }
  // Verges of the path.
  for (let i = 0; i < 520; i++) {
    const y = 199 + 96 * Math.pow(hash(i, 1, 146), 0.7);
    const side = hash(i, 2, 146) < 0.5 ? -1 : 1;
    const x = pathMid(Math.min(y, 291)) + side * (pathHalf(Math.min(y, 291)) + hash(i, 3, 146) * verge(y));
    grass(x, y, 2 + (y - 195) * 0.06, i + 4000);
  }
  // Poppies gather where the plough turns: the bank and the path. A few stray into the corn.
  const heads = [
    [322, 285], [331, 281], [338, 284], [346, 279], [357, 276], [363, 281], [372, 272], [378, 278], [391, 268], [433, 262], [441, 268], [452, 258], [459, 266], [466, 256],
    [474, 262], [481, 254], [487, 266], [494, 252], [501, 260], [507, 250], [446, 277], [470, 276], [492, 279], [423, 281], [402, 284], [509, 274], [385, 285], [353, 287],
    [80, 284], [86, 276], [92, 288], [77, 271], [98, 281], [107, 287], [70, 262], [68, 252], [88, 267], [116, 281], [126, 288], [74, 244], [80, 236], [8, 284], [3, 274], [12, 268], [6, 259], [22, 240], [138, 285], [152, 289],
    [176, 283], [194, 288], [212, 281], [228, 287], [251, 283], [268, 288], [284, 280], [300, 284], [237, 270], [166, 268], [311, 270],
  ];
  heads.forEach(([x, y], i) => flower(2, x, y, (5 + (y - 200) * 0.09) * (0.85 + 0.4 * hash(i, 1, 147)), i));
  [[347, 286], [369, 285], [396, 277], [429, 272], [455, 283], [478, 284], [498, 270], [483, 273], [410, 288], [506, 285], [101, 289], [15, 279]].forEach(([x, y], i) => flower(3, x, y, 6 + 3 * hash(i, 2, 147), i + 100));
  [[335, 287], [362, 287], [417, 276], [438, 285], [464, 270], [488, 288], [510, 264], [90, 281], [74, 256], [18, 287], [120, 285]].forEach(([x, y], i) => flower(4, x, y, 7 + 4 * hash(i, 3, 147), i + 200));
  for (const q of plants) q.wind = windAt(q.x, q.y);
  return plants.sort((a, b) => a.y - b.y);
}

// The shadowed foot of the crop and the turf, seen between the stalks.
function paintSoil(L, P) {
  for (let y = 188; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (y > bank(x) - 1) {
        L.set(x, y, pick(P.grass, clamp(0.36 + (noise((x + y * 0.8) / 9, (y - x * 0.18) / 2.2, 151) - 0.5) * 0.7, 0, 0.99)));
        continue;
      }
      const gap = onPath(x, y);
      if (y > 199 && gap > 0 && gap < verge(y)) L.set(x, y, pick(P.grass, 0.4 + (noise(x / 4, y / 2, 152) - 0.5) * 0.7));
      if (y < wheatTop(x) || gap < verge(y)) continue;
      if (stubble(x, y + 1)) {
        if ((x + (y >> 1) * 3) % 4 === 0 && y % 3) L.set(x, y, P.wheat[hash(x, y, 153) < 0.5 ? 4 : 2]);
        continue;
      }
      L.set(x, y, pick(P.wheat, clamp(0.2 + (noise((x + y) / 4, y / 3, 154) - 0.5) * 0.5, 0, 0.5)));
    }
}

// One stem that bends more the higher it gets. Returns the tip.
function drawPlant(f, S, q, p) {
  const { P } = S;
  const g = gust(q.wind, p);
  // Stems step through a few fixed bends at their own thresholds, so a gust reads as a wave.
  const lazy = q.ph < 0.4 ? 0.07 * wave(p, 7 + Math.floor(q.ph * 10), q.ph * 7) : 0;
  const bend = Math.round((0.2 + 0.74 * g + lazy + q.ph * 0.12) * 7) / 7;
  let x = q.x;
  let y = q.y;
  if (q.kind === 0) {
    const ear = q.h > 9 ? 0.44 : 0.4;
    const v = clamp(q.v + (S.night ? 0.3 : 0.18) * g, 0, 0.99); // moonlight catches the backs of bent ears
    const c = pick(q.r, v);
    const stalk = pick(P.wheat, v - 0.42);
    const back = pick(P.wheat, v - 0.24);
    const foot = pick(q.r, v - 0.14);
    for (let k = 0; k < q.h; k++) {
      const s = k / q.h;
      if (s < ear) put(f, x, y, stalk);
      else {
        if (q.h > 9 && s < 0.92) put(f, x + 1, y, back);
        put(f, x, y, s < 0.66 ? foot : c);
      }
      const a = bend * s * 1.25;
      x += Math.sin(a);
      y -= Math.cos(a);
    }
    // The beard on the ripe ears.
    if (q.h > 12) put(f, x + 1, y - 1, back);
    return;
  }
  for (let k = 0; k < q.h; k++) {
    put(f, x, y, q.kind === 1 ? pick(q.r, clamp(q.v - 0.22 + (0.34 * k) / q.h, 0, 0.99)) : q.r[1]);
    const a = bend * (k / q.h) * (q.kind === 1 ? 1.1 : 0.7);
    x += Math.sin(a);
    y -= Math.cos(a);
  }
  if (q.kind === 1) return;
  x = Math.round(x);
  y = Math.round(y);
  if (q.kind === 2) {
    const R = P.poppy;
    if (q.h < 9) sprite(f, [".c.", "bcb", ".a."], x - 1, y - 1, { a: R[0], b: R[1], c: R[2] });
    else sprite(f, q.v < 0.5 ? [".cdc.", "bcccb", "bbabb", ".aa.."] : ["..dc.", ".cccb", "bcabb", ".bba."], x - 2, y - 2, { a: R[0], b: R[1], c: R[2], d: R[3] }, q.v > 0.7);
  } else if (q.kind === 3) sprite(f, [".w.w.", "wwyww", ".wsw."], x - 2, y - 1, { w: P.white[2], s: P.white[1], y: P.wheat[3] });
  else sprite(f, ["b.b", "aba", ".a."], x - 1, y - 1, { a: P.corn[0], b: P.corn[2] });
}

// ---------------------------------------------------------------- life on the farm

// A straw stack: a leaning loaf thatched from the top down.
function paintStack(L, P, x, base, half, tall, seed, dim) {
  for (let k = 0; k <= tall; k++) {
    const t = k / tall;
    const w = half * Math.pow(1 - Math.pow(t, 2.1), 0.62) * (0.94 + 0.12 * noise(k / 3, seed, 161)) + (t < 0.2 ? -1.2 : 0);
    const mid = x + 1.8 * t * t + (seed === 1 ? 0 : -1.5 * t);
    for (let i = Math.round(mid - w); i <= mid + w; i++) {
      const u = (i - mid) / (w + 0.01);
      const strand = noise((i - mid) / (0.9 + 1.4 * (1 - t)) + 30, k / 5 - Math.abs(u) * 1.2, 162 + seed) - 0.5;
      let v = 0.62 - 0.36 * u + 0.12 * t + strand * 0.5 - dim;
      if (t < 0.24 && Math.abs(u) < 0.94) v -= 0.12;
      L.set(i, base - k, pick(u > 0.62 ? P.ground : P.wheat, clamp(v + (u > 0.62 ? 0.1 : 0), 0.02, 0.97)));
    }
  }
  L.rect(x + 1, base - tall - 2, 1, 3, P.bark[2]);
  // Loose straw at the foot, and shade on the side away from the light.
  for (let i = 0; i < half * 2.4; i++) L.set(x - half + i, base + 1 + (hash(i, seed, 163) < 0.3 ? 1 : 0), i > half ? P.ground[0] : P.wheat[2 + (i % 3)]);
  for (let i = 0; i < half * 0.9; i++) L.rect(x + half * 0.7 + i, base - 1 + i * 0.1, 1, 2, P.ground[0]);
}

// Smoke climbs out of the kitchen chimney and the same wind lays it over to the right.
function drawSmoke(f, S, p) {
  const n = 12;
  for (let i = 0; i < n; i++) {
    const t = frac(3 * p + i / n);
    const x = 69 + 7 * t + 24 * t * t + 1.6 * Math.sin(TAU * (t * 1.3 + i / 5));
    const y = 119 - 27 * t;
    const r = (1.7 + 2.4 * Math.sqrt(t)) * clamp((1 - t) * 3.2);
    for (let b = -4; b <= 4; b++)
      for (let a = -5; a <= 5; a++) {
        const d = Math.hypot(a * 0.85, b) + 0.7 * noise(a / 2 + i * 9, b / 2 + 9, 171);
        if (d < r) blend(f, x + a, y + b, S.P.smoke[a + b < -r * 0.35 ? 2 : a + b > r * 0.7 ? 0 : 1], t < 0.45 ? 0.9 : 0.62);
      }
  }
}

const seg = (f, x0, y0, x1, y1, c, c2) => {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  for (let k = 0; k <= n; k++) {
    const x = Math.round(lerp(x0, x1, k / n));
    const y = Math.round(lerp(y0, y1, k / n));
    put(f, x, y, c);
    if (c2 !== undefined) put(f, x, y + 1, c2);
  }
};

// The mower: slow strokes with a rest to look at the sky. t is seconds.
function drawMower(f, S, p) {
  const { P } = S;
  const t = frac(p + 0.1) * SECONDS;
  const x = 88;
  const y = 207;
  const work = t < 27;
  const u = work ? frac(t / 3) : 0;
  // Sweep to the left in a second, then carry the blade back.
  const swing = work ? (u < 0.36 ? smooth(0, 0.36, u) : 1 - smooth(0.44, 1, u)) : 0;
  const ink = { h: P.straw[2], H: P.straw[1], j: P.straw[0], f: P.skin[1], r: P.beard[0], s: P.linen[2], S: P.linen[1], a: P.linen[0], b: P.blue[1], B: P.blue[0], k: P.ink[0] };
  sprite(f, ["..sSS.", ".ssSSa", ".ssSSa", ".sSSa.", ".bbbB."], x - 3, y - 12, ink);
  sprite(f, [".bbBB.", ".bB.bB", ".bB.bB", ".bB.bB", ".kk.kk"], x - 3, y - 7, ink);
  sprite(f, ["..hh..", ".hhHH.", "jhhHHj", "..ff..", "..rf.."], x - 3, y - 17, ink);
  if (work) {
    // The blade follows a flat arc in front of him, just over the ears.
    const a = lerp(0.1, 3, swing);
    const hx = x + 4 * Math.cos(a);
    const hy = y - 8;
    const bx = x + 12 * Math.cos(a);
    const by = y - 5 + 3 * Math.sin(a);
    seg(f, x + (a < 1.5 ? 1 : -1), y - 11, hx, hy, P.linen[1], P.linen[0]);
    seg(f, hx - 1.4 * Math.cos(a), hy - 2, bx, by, P.bark[1]);
    seg(f, bx, by, bx - 6 * Math.sin(a), by + 1 + Math.abs(Math.cos(a)), P.white[2], P.hill[1]);
    put(f, hx, hy, P.skin[1]);
  } else {
    // Resting on the upright scythe, one hand to the brow for a while.
    seg(f, x + 5, y, x + 5, y - 15, P.bark[2]);
    seg(f, x + 5, y - 15, x + 11, y - 13, P.white[2], P.hill[1]);
    seg(f, x + 1, y - 10, x + 5, y - 9, P.linen[1]);
    put(f, x + 5, y - 9, P.skin[1]);
    if (t > 29 && t < 34) {
      seg(f, x - 3, y - 10, x - 4, y - 12, P.linen[1]);
      put(f, x - 3, y - 13, P.skin[1]);
      put(f, x - 2, y - 14, P.skin[1]);
    }
  }
}

// Hay cart and donkey, from the left edge of the picture to the hedge.
function drawCart(f, S, p) {
  const { P } = S;
  const dist = p * 166;
  const x = Math.floor(-30 + dist);
  const ground = (dx) => Math.round(roadMid(x + dx) + 1);
  const y = ground(5);
  const step = Math.floor(dist / 2.2) % 4;
  const ink = {
    1: P.wheat[2], 2: P.wheat[3], 3: P.wheat[5], w: P.bark[1], W: P.bark[2], k: P.ink[0], d: P.fur[1], D: P.fur[2], e: P.fur[0], m: P.fur[3],
    h: P.straw[2], H: P.straw[1], f: P.skin[1], b: P.blue[1], B: P.blue[0],
  };
  sprite(f, ["..3323.....", ".33232221..", "3232322211.", "2322222121.", ".WWWWWWWWWw", ".wwwwwwwww."], x, y - 11, ink);
  // The carter dozes on the front board.
  sprite(f, [".hh.", "hhHH", ".ff.", ".bb.", "bbB.", ".bbb", "...b"], x + 9, y - 13, ink);
  seg(f, x + 11, y - 6, x + 17, y - 6, P.bark[2]);
  const wheel = Math.floor(dist / 2.7) % 2
    ? [".kkk.", "kWkWk", "kkWkk", "kWkWk", ".kkk."] : [".kkk.", "k.W.k", "kWWWk", "k.W.k", ".kkk."];
  sprite(f, wheel, x + 3, y - 5, ink);
  const g = ground(20);
  const nod = step === 1 ? 1 : 0;
  sprite(f, ["e.e..", "eDD..", ".DDDm", ".dDmm", "dD..."], x + 22, g - 12 + nod, ink);
  sprite(f, [".DDDDDDDD", "dDDDDDDDd", "dddDDDdd.", "e.ddddd.."], x + 15, g - 8, ink);
  const legs = [["d.e...d.e", "d.e...d.e", "k..k..k.k"], [".de...d.e", ".de..d..e", ".kk..k..k"], ["e.d...e.d", "e.d...e.d", "k.k...k.k"], [".ed...ed.", "e..d..ed.", "k..k..kk."]][step];
  sprite(f, legs, x + 15, g - 4, ink);
}

// Three hens glean the stubble below the barn. Each pecks, walks a little and comes back.
function drawHens(f, S, p) {
  const { P } = S;
  for (const [hx, y, c, d, ph] of [[13, 198, P.white[2], P.white[0], 0], [28, 200, P.rust[1], P.rust[0], 0.37], [37, 196, P.white[1], P.cloth[2], 0.71]]) {
    const t = frac(p + ph);
    const go = smooth(0.1, 0.2, t) - smooth(0.6, 0.7, t);
    const x = Math.round(hx + 6 * go);
    const right = t < 0.5;
    const walking = (t > 0.1 && t < 0.2) || (t > 0.6 && t < 0.7);
    const peck = !walking && frac(t * 12) < 0.4 && hash(Math.floor(t * 12), hx, 181) < 0.6;
    sprite(f, peck ? ["dcc..", ".cccc", "..k.r"] : ["d..cr", "dccc.", ".ccc.", "..k.."], x, y - (peck ? 2 : 3), { c, d, r: P.poppy[1], k: P.straw[0] }, !right);
  }
}

// ---------------------------------------------------------------- the painter and the hare

function drawPainter(f, S, p) {
  const { P } = S;
  const x = 388;
  const y = 246;
  const t = frac(p + 0.35) * SECONDS;
  const ink = {
    y: P.straw[2], Y: P.straw[1], o: P.straw[0], h: P.beard[0], r: P.beard[1], f: P.skin[1], F: P.skin[0], k: P.ink[0], w: P.linen[2],
    b: P.blue[1], B: P.blue[0], c: P.blue[2], t: P.cloth[1], T: P.cloth[0], u: P.cloth[2], s: P.bark[1], S: P.bark[2],
  };
  // Easel, with today's picture on it: gold below, white cloud above, two dark trees.
  seg(f, x + 24, y + 2, x + 29, y + 22, P.bark[1]);
  seg(f, x + 21, y + 12, x + 18, y + 23, P.bark[2]);
  seg(f, x + 27, y + 12, x + 30, y + 24, P.bark[2]);
  const art = { q: P.sky[0], v: P.sky[2], w: P.cloud[6], l: P.cloud[2], g: P.cypress[1], G: P.cypress[3], m: P.hill[2], y: P.wheat[3], Y: P.wheat[5], b: P.bark[2], B: P.bark[0], r: P.poppy[1] };
  sprite(f, [
    ".bbbbbbbbbb.", ".bvwwqqvgvB.", ".bwlwwvvgqB.", ".bvwwlwvGvB.", "bqvwwvvggqB.", "bvvqwwqgGvB.", "bmmvmgmgGmB.", "bmmmmgmgGmB.",
    "bYyYygYgGyB.", "byYyyYyYyYB.", "byyYyyYyrGB.", "bBBBBBBBBBB.",
  ], x + 19, y + 1, art);
  sprite(f, ["BSSSSSSSSSSB"], x + 18, y + 13, { S: P.bark[3], B: P.bark[1] });
  // Head: he works for a while, then looks up at the trees.
  const look = t % 12 > 8.4 && t % 12 < 11;
  sprite(f, ["....yyyy.....", "...yyyyyY....", "...oooooo....", ".YyyyyyyyyYo.", "....hffff....", "....hffkff...", "....hhrrr....", ".....rrrr...."], x + (look ? 1 : 0), y - (look ? 1 : 0), ink);
  sprite(f, [
    "...wbbbb.........", "..cbbbbbb........", "..cbbbbbbb.......", ".Bcbbbbbbb.......", ".Bbbbbbbb........", ".BBbbbbbb........", "..Bbbbbbuutt.....",
    "..BBBttuttttt....", "..sssssTTTttt....", "...s....s.ttt....", "...s...s..ttT....", "..s....s..tTT....", "..s.....s.kkk....", "..s.....s.kkkk...",
  ], x, y + 8, ink);
  // Palette on the knee.
  sprite(f, [".SSSS.", "SrSySS", ".SSSS."], x + 9, y + 13, { S: P.bark[3], r: P.poppy[1], y: P.wheat[4] });
  // Small dabs with a pause between them.
  const dab = look ? 0 : clamp(Math.sin(TAU * t / 1.5) * 1.4, 0, 1) * (Math.sin(TAU * t / 6) > -0.4 ? 1 : 0);
  const spot = Math.floor(t / 6) % 3;
  const hx = x + 14 + (look ? -1 : dab * 1.6);
  const hy = y + [8, 6, 10][spot] + (look ? 3 : 0);
  seg(f, x + 6, y + 10, x + 10, y + 12, P.blue[2], P.blue[1]);
  seg(f, x + 10, y + 12, hx, hy + 1, P.blue[2], P.blue[1]);
  put(f, hx, hy, P.skin[1]);
  put(f, hx, hy + 1, P.skin[0]);
  seg(f, hx + 1, hy - 0.4, hx + 4, hy - 1.4, P.bark[0]);
}

const HARE = [
  "...e.e....", "...eme....", "...eme....", "...DDD....", "..DDDkD...", "..dDDDDm..", "...dDm....", "..dDDm....", ".dDDDm....", ".dDDDm....", "tdDDDDm...", "tddDDdmm..",
];

// By day a hare rises out of the corn beside the path, listens, and sinks back.
function drawHare(f, S, p) {
  const t = frac(p + 0.55) * SECONDS;
  const up = smooth(6, 7.2, t) * 0.55 + smooth(9, 9.8, t) * 0.45 - smooth(17, 17.6, t);
  if (up <= 0) return;
  const rows = Math.round(up * 15);
  hareAt(f, S, 96, 234, rows, t > 12.5, frac(t / 2.3) < 0.12);
}

function hareAt(f, S, x, y, rows, flip, twitch) {
  const F = S.P.fur;
  const art = HARE.slice(0, rows).map((r, j) => (twitch && j < 2 ? r.replace("e.e", "e..") : r));
  sprite(f, art, x, y - rows, { e: F[1], m: F[3], D: F[2], d: F[1], k: S.P.ink[0], t: F[3] }, flip);
}

// At night it has the painter's place to itself.
function drawNightHare(f, S, p) {
  const t = p * SECONDS;
  const low = (t > 10 && t < 17) || (t > 26 && t < 31);
  const x = 409;
  const F = S.P.fur;
  if (!low) return hareAt(f, S, x, 271, 12, t > 20, frac(t / 2.7) < 0.12);
  const art = ["....ee......", ".....eeDD...", "..dDDDDDkD..", ".dDDDDDDDDm.", "tdDDDDDdDm..", "tddDDdd.dd.."];
  sprite(f, art, x - 1, 265, { e: F[1], m: F[3], D: F[2], d: F[1], k: S.P.ink[0], t: F[3] }, t > 20);
}

// ---------------------------------------------------------------- night: a lantern comes home

const PANES = { kitchen: [[40, 168, 3, 5], [67, 168, 4, 5]], bedroom: [54, 152, 3, 6] };

function drawHomecoming(f, S, p) {
  const { P } = S;
  const t = p * SECONDS;
  const lit = (x, y, w, h, level) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(f, x + i, y + j, P.flame[clamp(level - (j > h - 2 ? 1 : 0) + (i === 0 && j < 2 ? 1 : 0), 0, 2)]);
    put(f, x + (w >> 1), y + (h >> 1), P.flame[0]);
  };
  // The fire in the kitchen breathes slowly.
  PANES.kitchen.forEach(([x, y, w, h], i) => lit(x, y, w, h, wave(p, 7, i * 0.3) + wave(p, 11, i) > 0.9 ? 2 : 1));
  if (t > 25.4 && t < 34) lit(...PANES.bedroom, t < 26 || t > 33.4 ? 0 : 1);

  // Along the road from the hedge, up to the door, inside.
  const legs = [[1.5, 142, 194], [16.5, 72, 191], [20, 58, 182], [22.6, 49, 180]];
  const open = smooth(19.4, 20.2, t) - smooth(22.8, 23.6, t);
  if (open > 0) {
    const w = Math.round(open * 6);
    for (let y = 168; y < 181; y++) for (let x = 59 - w; x < 59; x++) put(f, x, y, P.flame[y < 171 || x < 55 ? 1 : 2]);
    for (let k = 0; k < 7; k++) for (let x = 53 - k * 0.6; x < 53 + w + k * 0.9; x++) glow(f, x, 181 + k, P.flame[1], 0.34 - k * 0.045);
  }
  if (t < legs[0][0] || t >= 22.6) return;
  const i = legs.findLastIndex(([at]) => at <= t);
  const [t0, x0, y0] = legs[i];
  const [t1, x1, y1] = legs[Math.min(i + 1, 3)];
  const k = clamp((t - t0) / Math.max(0.01, t1 - t0));
  const x = Math.round(lerp(x0, x1, k));
  const y = Math.round(i === 0 ? roadMid(x) + 1 : lerp(i === 1 ? roadMid(72) + 1 : y0, y1, k));
  const inside = i === 2;
  const step = Math.floor((i === 0 ? 142 - x : 72 - x + (194 - y)) / 2) % 4;
  const wall = f.slice(165 * W, 185 * W);
  // Lantern light on the road and the grass, in three flat steps. It fades into the lit doorway.
  const shine = 1 - smooth(20, 21.4, t);
  const lx = x - 4;
  const ly = y - 4;
  if (shine > 0)
    for (let b = -11; b <= 9; b++)
      for (let a = -13; a <= 13; a++) {
        const d = Math.hypot(a * 0.85, b * 1.15);
        if (d < 11) glow(f, lx + a, ly + b, P.flame[1], (d < 4 ? 0.42 : d < 7.5 ? 0.24 : 0.11) * shine);
      }
  const ink = { h: P.straw[2], H: P.straw[1], f: P.skin[1], b: P.blue[2], B: P.blue[0], t: P.cloth[1], k: P.ink[0], c: P.cloth[2] };
  sprite(f, [".hhH.", "hhhHH", ".ff..", ".bbB.", "cbbBB", "cbbBB", ".bBB."], x - 2, y - 11, ink);
  sprite(f, [[".t.B.", ".t.B.", ".k.k.", "....."], ["..tB.", "..tB.", "..kk.", "....."], [".B.t.", ".B.t.", ".k.k.", "....."], ["..Bt.", "..Bt.", "..kk.", "....."]][step].slice(0, 3), x - 2, y - 4, ink);
  // Once through the door he walks out of sight behind the wall.
  if (inside && k > 0.3) for (let j = 165; j < 185; j++) for (let a = 40; a < 53; a++) f[j * W + a] = wall[(j - 165) * W + a];
  if (!inside) {
    put(f, x - 3, y - 6, P.cloth[2]);
    put(f, lx, ly - 2, P.ink[1]);
    put(f, lx, ly - 1, P.flame[2]);
    put(f, lx, ly, P.flame[2]);
    put(f, lx - 1, ly, P.flame[1]);
    put(f, lx, ly + 1, P.flame[0]);
  }
}

// ---------------------------------------------------------------- wings and lights

// Swallows circle on wide closed loops: a few beats, then a long glide.
function drawSwallows(f, S, p) {
  const { P } = S;
  for (const [cx, cy, rx, ry, turns, ph, tilt] of [[84, 104, 56, 17, 2, 0.1, 0.5], [70, 96, 44, 22, -2, 0.62, -0.4], [404, 158, 36, 16, 2, 0.35, 0.3], [250, 112, 90, 14, 1, 0.8, 0.2]]) {
    const at = (q) => { const a = TAU * (turns * q + ph); return [cx + rx * Math.cos(a), cy + ry * Math.sin(a) + tilt * 14 * Math.sin(2 * a)]; };
    const [x, y] = at(p);
    const [nx] = at(p + 0.0006);
    const go = (nx - x) / 0.0006 / (TAU * Math.abs(turns) * rx);
    const beat = frac(p * 12 + ph * 3);
    const up = beat < 0.36 ? Math.floor(beat * 36) % 3 : 1;
    const ink = { k: P.ink[0], b: P.ink[1], w: P.white[2] };
    const side = [["b....b.", ".b..b..", "kkbbkk.", "..kkw.."], ["bb...bb", "k.kkkw.", "...kk.."], ["kkbbkk.", ".bkkbw.", "b...b.."]][up];
    const end = [["b...b", ".b.b.", "..k.."], ["bbkbb", "..w.."], ["..k..", ".b.b.", "b...b"]][up];
    if (Math.abs(go) < 0.42) sprite(f, end, x - 2, y - 1, ink);
    else sprite(f, side, x - 3, y - 2, ink, go < 0);
  }
}

// A barn owl quarters the field from edge to edge, once per loop.
function drawOwl(f, S, p) {
  const { P } = S;
  const x = -20 + p * 552;
  const y = 214 + 9 * wave(p, 2, 0.2) + 3 * wave(p, 5, 0.1) - 14 * smooth(0.72, 0.95, p);
  const c = frac(p * 9);
  const pose = c < 0.42 ? Math.floor(c * 9.5 * 2) % 4 : 1;
  const F = P.fur;
  const ink = { w: P.moon[1], W: P.moon[2], g: F[3], d: F[2], k: P.ink[0] };
  const level = ["gWW.............", ".dgWWW......gWW.", "..ddgWWWWWgWWW..", ".....dgWWWWWww..", ".d...ggwwwwwWWW.", "dddggwwwwwwWkWkW", ".dd..gwwwwwwWWW.", ".......gwww..W.."];
  const [art, face] = [
    [["...gW...........", "...gWW....gW....", "...dgWW..gWW....", "....dgWWgWW.....", "....ddgWWWWww...", ".d...dgwwwwwWWW.", "dddggwwwwwwWkWkW", ".dd..gwwwwwwWWW.", ".......gwww..W.."], 6],
    [level, 5],
    [[".d....ggwwwwWWW.", "dddggwwwwwwWkWkW", ".dd.dgWWWwwwWWW.", "....dgWWWWw..W..", "....dgWWW.......", "...ddgWW........", "...dgWW.........", "...gW..........."], 1],
    [level, 5],
  ][pose];
  sprite(f, art, x, y - face, ink);
}

// Fireflies drift over the ears and glow on and off, each at its own pace.
function drawFireflies(f, S, p) {
  const { P } = S;
  for (let i = 0; i < 34; i++) {
    const zone = i % 3; // left field, right field, the middle
    const hx = zone === 0 ? 8 + 122 * hash(i, 1, 191) : zone === 1 ? 384 + 120 * hash(i, 1, 191) : 130 + 250 * hash(i, 1, 191);
    const hy = 208 + 62 * hash(i, 2, 191);
    const x = hx + 9 * wave(p, 1 + (i % 2), hash(i, 3, 191)) + 3 * wave(p, 5, hash(i, 4, 191));
    const y = hy + 6 * wave(p, 2, hash(i, 5, 191)) + 2 * wave(p, 7, hash(i, 6, 191));
    const on = wave(p, 5 + Math.floor(5 * hash(i, 7, 191)), hash(i, 8, 191));
    const level = on > 0.55 ? 3 : on > 0.2 ? 2 : on > -0.05 ? 1 : 0;
    if (!level) continue;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) glow(f, x + a, y + b, P.fly[0], 0.16 * level);
    if (level === 3) for (const [a, b] of [[1, 1], [-1, 1], [1, -1], [-1, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]) glow(f, x + a, y + b, P.fly[0], 0.2);
    put(f, x, y, P.fly[level > 1 ? 1 : 0]);
  }
}

function drawButterflies(f, S, p) {
  const { P } = S;
  for (const [cx, cy, r, ph, ink, beats] of [
    [452, 240, 13, 0.1, P.wing, 118], [486, 244, 11, 0.56, P.lilac, 131], [364, 262, 12, 0.8, P.lilac, 109], [92, 256, 12, 0.3, P.wing, 124], [22, 262, 9, 0.7, P.lilac, 113],
  ]) {
    const x = Math.round(cx + r * wave(p, 2, ph) + 5 * wave(p, 5, ph * 3));
    const y = Math.round(cy + r * 0.5 * wave(p, 3, ph * 2) + 3 * wave(p, 8, ph));
    const shut = frac(p * beats + ph) < 0.4;
    sprite(f, shut ? [".b", ".c", "ka"] : ["b.b", "cac", "a.a"], x, y, { a: ink[0], b: ink[2], c: ink[1], k: P.ink[1] });
  }
}

// ---------------------------------------------------------------- scene

function scene(mode) {
  const P = PAL[mode];
  const night = mode === "dark";
  const sky = paintSky(mode, P);
  const land = new Layer();
  paintHills(land, P);
  paintFields(land, P);
  paintRoads(land, P);
  paintHouse(land, P, night);
  paintSoil(land, P);
  paintTrunks(land, P);
  const leaves = [
    ...crown(land, P.bush, [[300, 181, 12, 7], [322, 180, 13, 9], [346, 177, 16, 12], [372, 180, 15, 11], [394, 184, 14, 10], [408, 189, 9, 7]], 1),
    ...crown(land, P.olive, [[204, 176, 17, 12], [192, 181, 11, 8], [217, 181, 12, 8]], 2, { silver: 0.5 }),
    ...crown(land, P.olive, [[158, 166, 21, 14], [142, 174, 13, 10], [176, 174, 15, 11], [156, 178, 16, 8]], 3, { silver: 0.5 }),
    ...crown(land, P.bush, [[101, 172, 9, 8], [108, 176, 8, 6]], 4),
    ...crown(land, P.bush, [[500, 180, 17, 13], [478, 188, 13, 9]], 5),
  ];
  land.clean();
  // Drawn after the road traffic, which passes behind them.
  const near = new Layer();
  const front = crown(near, P.shrub, [[486, 194, 13, 9], [470, 197, 9, 7], [404, 197, 9, 6], [438, 201, 9, 5]], 6);
  const hedge = crown(near, P.bush, [[137, 190, 10, 9], [150, 189, 12, 10], [163, 191, 10, 8]], 7);
  paintStack(near, P, 117, 205, 11, 20, 1, night ? 0.2 : 0);
  paintStack(near, P, 100, 198, 7, 12, 2, night ? 0.2 : 0);
  const S = { mode, P, night, sky, dashes: skyDashes(sky, P), stars: night ? paintStars(sky) : [], land, near, leaves, front: [...front, ...hedge], trees: CYPRESSES.map(flames), plants: growPlants(P, night ? 0.13 : 0) };
  // People and animals stand among the plants, sorted by the row their feet are on.
  S.actors = (night ? [[273, drawNightHare]] : [[207, drawMower], [241, drawHare], [271, drawPainter]]).map(([y, draw]) => ({ y, draw }));
  return S;
}

function frame(S, p) {
  const { P, night } = S;
  const f = S.sky.base.slice();
  S.sky.roll(f, p);
  drawDashes(f, S.dashes, p);
  if (night) drawNightSky(f, S, p);
  S.land.over(f);
  drawSmoke(f, S, p);
  drawCrown(f, S.leaves, p);
  if (night) drawHomecoming(f, S, p);
  else {
    drawCart(f, S, p);
    drawHens(f, S, p);
  }
  for (const t of S.trees) drawCypress(f, t, P, p);
  S.near.over(f);
  drawCrown(f, S.front, p);
  let a = 0;
  for (const q of S.plants) {
    while (a < S.actors.length && S.actors[a].y < q.y) S.actors[a++].draw(f, S, p);
    drawPlant(f, S, q, p);
  }
  while (a < S.actors.length) S.actors[a++].draw(f, S, p);
  if (night) {
    drawOwl(f, S, p);
    drawFireflies(f, S, p);
  } else {
    drawSwallows(f, S, p);
    drawButterflies(f, S, p);
  }
  return f;
}

export default function wheatField() {
  const scenes = {};
  return {
    width: W, height: H, fps: 30, seconds: SECONDS,
    render(mode, p) {
      const S = (scenes[mode] ??= scene(mode));
      return rgb24(frame(S, frac(p)));
    },
  };
}
