// Sunflowers. Light keeps the painted yellow on yellow, and two honeybees work the heads. Dark is the
// same bouquet by candlelight against a Prussian-blue wall, with a moth and fireflies.

import {
  TAU, bee, blur, brushwork, clamp, currents, dab, easel, finish, fireflies, frac, glow, hash, lerp, masked, moth,
  relight, shape, smooth, sway, swell, wave,
} from "./engine.mjs";

const W = 464;
const H = 590;
const K = W / 1280; // positions are measured on the 1280-pixel source
const at = (...points) => points.map((v) => v * K);

// x, y, radius, then the point the stem holds it by
const HEADS = [
  [745, 170, 160, 742, 350], [445, 295, 165, 520, 420], [548, 460, 145, 600, 610], [190, 470, 180, 280, 560], [738, 578, 175, 720, 720],
  [1160, 490, 125, 1060, 580], [1030, 770, 165, 930, 820], [800, 865, 160, 700, 960], [632, 935, 165, 640, 1100], [605, 1080, 140, 620, 1150],
  [400, 720, 230, 520, 900], [270, 1175, 110, 340, 1100], [960, 1140, 170, 800, 1100], [945, 440, 170, 950, 620],
].map((h) => at(...h));

const VASE = at(446, 1150, 800, 1040, 880, 1200, 884, 1330, 850, 1420, 760, 1556, 700, 1570, 556, 1546, 500, 1450, 436, 1320, 432, 1230);
const SIGNATURE = at(430, 1225, 600, 1225, 600, 1375, 430, 1375);
const EDGE = 1322 * K; // back edge of the table

export default function sunflowers() {
  const art = easel("sunflowers", W, H, [4, 4, 1272, 1618]); // leaves out the dark edge of the stretcher
  const lab = art.small;
  const N = W * H;

  // ---- the wall: everything pale that touches the picture frame above the table
  const paleness = (i) => lab[i * 3] - 1.6 * Math.max(0, lab[i * 3 + 2] - 0.1); // petals are as light, but yellower
  const pale = blur(Float32Array.from({ length: N }, (_, i) => paleness(i)), W, H, 1);
  const open = new Uint8Array(N);
  const queue = [];
  const visit = (i) => {
    if (open[i] || pale[i] < 0.735 || i >= Math.round(EDGE) * W) return;
    open[i] = 1;
    queue.push(i);
  };
  for (let x = 0; x < W; x++) visit(x);
  for (let y = 0; y < EDGE; y++) {
    visit(y * W);
    visit(y * W + W - 1);
  }
  // Pockets of wall enclosed by stems and petals.
  const vase = shape(W, H, VASE, 1);
  for (let i = 0; i < N; i++) if (pale[i] > 0.785 && vase[i] < 0.01) visit(i);
  while (queue.length) {
    const i = queue.pop();
    const x = i % W;
    if (x) visit(i - 1);
    if (x < W - 1) visit(i + 1);
    if (i >= W) visit(i - W);
    visit(i + W);
  }
  const hard = Float32Array.from(open);
  const near = blur(hard, W, H, 1);
  const body = blur(hard, W, H, 2);
  // Solid inside, so cracks in the paint stay wall; decided pixel by pixel along the petals.
  const wall = masked(W, H, (x, y, i) =>
    Math.max(smooth(0.62, 0.86, body[i]), near[i] > 0.02 ? smooth(0.66, 0.77, paleness(i)) : 0) * (1 - vase[i] * (y > 1160 * K ? 1 : 0)));
  const table = masked(W, H, (x, y, i) => smooth(EDGE - 1, EDGE + 1, y) * (1 - vase[i]));
  const flowers = masked(W, H, (x, y, i) => (1 - wall[i]) * (1 - table[i]) * smooth(1.05, 0.95, y / EDGE) * (1 - smooth(1180 * K, 1200 * K, y) * vase[i]));
  const signature = shape(W, H, SIGNATURE);
  const signed = [];
  for (let i = 0; i < N; i++) if (signature[i]) signed.push(i);

  // ---- light
  const CANDLE = at(800, 1080);
  const tones = {
    light: relight(art, (c) => {
      c[0] = c[0] * 1.02 + 0.004;
      c[1] *= 1.05;
      c[2] *= 1.05;
    }),
    dark: relight(art, (c, x, y, i) => {
      const [L, a, b] = c;
      const light = Math.exp(-(((x - CANDLE[0]) / 190) ** 2) - ((y - CANDLE[1]) / 300) ** 2);
      const w = wall[i];
      const t = table[i];
      const v = vase[i] * (1 - w);
      // Wall: Prussian blue. The impasto of the yellow paint survives as ridges in the blue.
      const wallL = 0.235 + 1.25 * (L - 0.885) + 0.1 * light;
      const wallA = -0.018 + 0.012 * light + (a + 0.01) * 0.4;
      const wallB = -0.068 + 0.03 * light + (b - 0.11) * 0.5;
      // Flowers glow, warmest where the candle reaches them.
      const green = smooth(-0.01, -0.06, a);
      const rim = 1 - 0.5 * near[i]; // a dark contour where a petal meets the blue
      const bloomL = ((0.66 + 0.36 * light) * (0.6 + 1.28 * (L - 0.6)) - 0.03 * green) * rim;
      const bloomA = a * 0.95 + 0.01 + 0.016 * light;
      const bloomB = b * lerp(0.95 + 0.1 * light, 0.55, green);
      const tableL = 0.14 + 0.7 * (L - 0.55) + 0.27 * light;
      const tableA = 0.026 + 0.02 * light + a * 0.4;
      const tableB = 0.012 + 0.09 * light + (b - 0.13) * 0.5;
      const vaseL = 0.05 + (0.42 + 0.36 * light) * L;
      c[0] = lerp(lerp(lerp(bloomL, vaseL, v), tableL, t), wallL, w);
      c[1] = lerp(lerp(lerp(bloomA, a * 0.9 + 0.02, v), tableA, t), wallA, w);
      c[2] = lerp(lerp(lerp(bloomB, b * 0.85, v), tableB, t), wallB, w);
    }),
  };

  // ---- petals and seeds grow outward from the heart of each flower
  const owner = (x, y) => {
    let best = 0;
    let score = Infinity;
    HEADS.forEach(([hx, hy, r], n) => {
      const d = Math.hypot(x - hx, y - hy) / r;
      if (d < score) {
        score = d;
        best = n;
      }
    });
    return [best, score];
  };
  const bloom = brushwork(art, (x, y) => {
    const [hx, hy] = HEADS[owner(x, y)[0]];
    return [x - hx, y - hy, 0.6];
  }, 1);
  const plaster = brushwork(art, () => [1, 0.3, 0.2]);

  const petals = currents(tones, bloom, flowers, { count: 1600, seed: 3, length: [16, 30], trail: [6, 12], speed: 5, shadow: 0.32, soften: [0.45, 0.35], width: [0.6, 1.2] });
  const breath = (k, t) => {
    k.head ??= owner(k.x, k.y);
    return 0.42 + 0.75 * swell(k.head[1] - 0.6, k.head[1] + 0.6, 2.2 * frac(3 * t + k.head[0] * 0.381966) - 0.6);
  };
  const daub = currents(tones, plaster, masked(W, H, (x, y, i) => (wall[i] > 0.95 ? 1 : 0)), {
    count: 170, seed: 5, length: [16, 32], trail: [6, 12], speed: 4, shadow: 0.5, width: [0.8, 1.4],
  });
  const grain = currents(tones, plaster, masked(W, H, (x, y, i) => (table[i] > 0.95 && y > EDGE + 8 ? 1 : 0)), {
    count: 120, seed: 6, length: [18, 40], trail: [7, 15], speed: 5, shadow: 0.35, width: [0.7, 1.2],
  });

  // ---- a draught moves through the room. Each head nods on its stem, one after another.
  const free = [0, 3, 5, 6, 11, 12, 13];
  const nods = free.map((n, order) => {
    const [hx, hy, r, sx, sy] = HEADS[n];
    const start = order / free.length;
    const area = masked(W, H, (x, y, i) => smooth(r * 1.2, r * 0.92, Math.hypot(x - hx, y - hy)) * smooth(r * 0.05, r * 0.5, Math.hypot(x - sx, y - sy)) * (1 - signature[i]) * (1 - vase[i]));
    return sway(art, area, (x, y, t, out) => {
      const u = frac(2 * t - start) * 2.7;
      const angle = u < 1 ? 0.055 * swell(0, 1, u) * Math.sin(TAU * 1.5 * u) * (n % 2 ? -1 : 1) : 0;
      out[0] = -(y - sy) * angle;
      out[1] = (x - sx) * angle;
    }, 96);
  });

  // ---- visitors. Each stop is a flower heart; the loop closes on itself.
  const ROUTES = [
    { stops: at(745, 545, 1035, 740, 745, 150, 205, 455), size: 11.5, shift: 0 },
    { stops: at(640, 900, 1165, 470, 440, 285, 480, 745), size: 9.5, shift: 0.115 },
  ];
  const rest = 0.44;
  const visitor = ({ stops, shift }, t, wild) => {
    const legs = stops.length / 2;
    const q = frac(t + shift) * legs;
    const n = Math.floor(q);
    const u = q - n;
    const [x0, y0, x1, y1] = [stops[2 * n], stops[2 * n + 1], stops[(2 * n + 2) % (2 * legs)], stops[(2 * n + 3) % (2 * legs)]];
    if (u < rest) {
      const walk = u / rest;
      // Potters over the seeds, then turns round to leave.
      const a = 0.9 * Math.sin(TAU * walk) + n;
      return { x: x0 + 5 * Math.sin(Math.PI * walk) * Math.cos(a * 2), y: y0 + 3.5 * Math.sin(TAU * walk), landed: true, walk, n };
    }
    const f = (u - rest) / (1 - rest);
    const e = f * f * (3 - 2 * f);
    const up = Math.sin(Math.PI * f);
    return {
      x: lerp(x0, x1, e) + up * (12 * Math.sin(TAU * 1.5 * f + n) + wild * Math.sin(TAU * 4 * f)),
      y: lerp(y0, y1, e) - up * (26 + 8 * Math.sin(TAU * 2 * f + n)) + up * wild * Math.cos(TAU * 5 * f),
      landed: false, f, n,
    };
  };

  const DUST = Array.from({ length: 34 }, (_, n) => ({
    x: lerp(120, 1160, frac(n * 0.618034)) * K, y: lerp(150, 1230, hash(n, 1, 9)) * K, n, cycles: 1 + (n % 3),
  }));
  const LAMPS = [[110, 200], [1130, 260], [930, 90], [90, 880], [1180, 1010], [330, 90], [1090, 1180], [60, 640]].map(([x, y], n) => [
    x * K, y * K, 14 + 5 * (n % 3), 11 + 4 * (n % 2), n, 11,
  ]);

  return {
    width: W,
    height: H,
    fps: 12,
    render(mode, phase) {
      const t = frac(phase);
      const night = mode === "dark";
      const tone = tones[mode];
      const frame = new Float32Array(tone.plate);
      for (const nod of nods) nod(frame, tone, t);
      daub(frame, mode, t);
      grain(frame, mode, t);
      petals(frame, mode, t, breath);

      // Pollen hangs in the light.
      for (const { x, y, n, cycles } of DUST) {
        const u = frac(cycles * t + n * 0.381966);
        const a = swell(0, 1, u);
        const px = x + 9 * Math.sin(TAU * (u + n * 0.3)) + 14 * u;
        const py = y + 26 * u;
        dab(frame, W, H, px, py, px + 0.6, py + 0.4, 0.75 * a + 0.1, 0.5 * a, night ? [255, 206, 96] : n % 3 ? [226, 138, 12] : [255, 250, 206], a);
        if (night && n % 3 === 0) glow(frame, W, H, px, py, 5, [150, 92, 24], a);
      }
      // Two petals let go and rock down to the table.
      for (const [n, sx, sy, start] of [[0, 1120, 850, 0.3], [1, 250, 800, 0.78]]) {
        const u = frac(t - start) * 2.6;
        if (u >= 1) continue;
        const fall = Math.min(1, u / 0.62);
        const swing = (1 - fall * 0.7) * Math.sin(TAU * 2.2 * fall + n * 2);
        const x = sx * K + swing * 15 - (n ? 8 : -6) * fall;
        const y = lerp(sy, 1440 + n * 34, fall ** 1.25) * K;
        const a = fall < 1 ? 0.9 * Math.cos(TAU * 2.2 * fall + n * 2) * (1 - fall * 0.6) : 0.2;
        const size = 6.2 * Math.min(1, u * 14, (1 - u) * 7);
        const [c, s] = [Math.cos(a) * size, Math.sin(a) * size];
        const [deep, gold] = night ? [[116, 62, 18], [214, 146, 40]] : [[176, 104, 14], [236, 180, 40]];
        const [bx, by] = [x - s * 0.22, y + c * 0.22]; // the belly of the curled petal
        for (const [color, wide, drop] of [[deep, 0.36, 0.7], [gold, 0.27, 0]]) {
          dab(frame, W, H, x - c, y - s + drop, bx, by + drop, size * 0.12, size * wide, color);
          dab(frame, W, H, bx, by + drop, x + c, y + s + drop, size * wide, 0.2, color);
        }
        dab(frame, W, H, x - c * 0.7, y - s * 0.7, bx + c * 0.5, by + s * 0.5, 0.35, 0.2, deep, 0.6);
      }

      if (night) {
        const v = visitor({ stops: at(745, 520, 205, 430, 445, 250, 1160, 450), shift: 0.05 }, t, 7);
        const beat = v.landed ? 0.75 + 0.25 * Math.sin(TAU * 2 * v.walk) : Math.abs(wave(t, 72));
        moth(frame, W, H, v.x, v.y, 0.2 * wave(t, 5), beat, 6.2, [226, 206, 170], [84, 58, 48]);
        fireflies(frame, W, H, t, LAMPS);
      } else
        for (const route of ROUTES) {
          const v = visitor(route, t, 3);
          const next = visitor(route, t + 0.0012, 3);
          let angle = Math.atan2(next.y - v.y, next.x - v.x);
          if (!v.landed) angle = Math.cos(angle) >= 0 ? clamp(angle, -0.7, 0.7) : angle > 0 ? Math.max(angle, Math.PI - 0.7) : Math.min(angle, 0.7 - Math.PI);
          if (v.landed) {
            // Pollen shaken loose where it lands.
            for (let q = 0; q < 9; q++) {
              const p = clamp(v.walk * 1.5 - hash(q, v.n, 5) * 0.4);
              if (p <= 0 || p >= 1) continue;
              const px = v.x + (hash(q, v.n, 6) - 0.5) * 24 * (0.3 + p);
              const py = v.y + 4 + 18 * p * p + (hash(q, v.n, 7) - 0.5) * 6;
              dab(frame, W, H, px, py, px, py + 0.5, 0.9 * (1 - p) + 0.2, 0.5, [255, 220, 84], 1 - p * 0.5);
            }
          }
          bee(frame, W, H, v.x, v.y - (v.landed ? 0 : wave(t, 48) * 0.6), angle, route.size, wave(t, 120, 0.13), v.landed && v.walk > 0.08 && v.walk < 0.93);
        }
      // Nothing ever passes over his name.
      for (const i of signed) for (let k = i * 3; k < i * 3 + 3; k++) frame[k] = tone.plate[k];
      return finish(frame);
    },
  };
}
