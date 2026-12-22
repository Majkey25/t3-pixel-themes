// Café Terrace at Night. Dark keeps the painted night: gaslight wanders over the cobbles, moths circle
// the lamp and a cat crosses the square. Light is the same terrace on a clear morning.

import {
  TAU, brushwork, clamp, currents, dab, easel, finish, frac, glow, haloes, lerp, masked, mix, moth, pick, plume,
  relight, shape, smooth, strokes, swallow, sway, swell, wave,
} from "./engine.mjs";

const W = 474;
const H = 590;
const K = W / 1280; // positions are measured on the 1280-pixel source
const at = (...points) => points.map((v) => v * K);

const SKY = at(
  430, -9, 1086, -9, 1060, 60, 1040, 92, 1040, 200, 1010, 208, 976, 290, 988, 370, 948, 376, 942, 330, 932, 330, 930, 368, 890, 390, 884, 440,
  862, 420, 860, 495, 820, 516, 812, 470, 798, 440, 784, 470, 784, 584, 718, 588, 704, 575, 722, 500, 645, 470, 655, 240, 435, 134,
);
const TREE = at(1290, 106, 1216, 150, 1176, 190, 1090, 238, 1072, 330, 1040, 392, 946, 490, 996, 545, 1060, 560, 1082, 632, 1160, 596, 1200, 646, 1290, 606);
const COBBLES = at(
  188, 1290, 850, 1302, 800, 1200, 745, 1090, 700, 965, 760, 935, 1000, 948, 1090, 972, 1290, 940, 1290, 1610, -9, 1610, -9, 1500, 80, 1430, 150, 1430, 188, 1380,
);
const AWNING = at(206, 240, 320, 300, 520, 410, 702, 538, 666, 806, 560, 770, 442, 730, 380, 640, 330, 500, 292, 400, 226, 306);
const HOUSE = at(192, 600, 230, 500, 206, 420, 292, 420, 380, 650, 442, 730, 640, 800, 636, 940, 500, 940, 300, 960, 296, 1080, 186, 1200);
const FLOOR = at(300, 1080, 520, 990, 690, 1000, 745, 1100, 800, 1240, 188, 1238);
// Figures and furniture standing on the cobbles.
const PROPS = [
  at(790, 915, 842, 915, 836, 1050, 794, 1050), at(894, 860, 990, 860, 1000, 1025, 896, 1025), at(780, 1070, 955, 1070, 940, 1245, 780, 1235),
  at(690, 975, 880, 975, 880, 1075, 730, 1110), at(1050, 1235, 1290, 1370, 1290, 1410, 1050, 1260), at(410, 1290, 640, 1290, 640, 1345, 410, 1345),
  at(572, 1290, 612, 1290, 655, 1610, 575, 1610), // the gutter
];
const STARS = [
  [470, 20, 26], [915, 60, 28], [650, 137, 17], [762, 47, 10], [502, 90, 12], [567, 84, 11], [876, 197, 17], [725, 225, 10], [805, 320, 23],
  [690, 400, 17], [755, 440, 12], [761, 520, 13], [872, 373, 11], [907, 281, 9],
].map((s) => at(...s));
const WINDOWS = [
  [1036, 378, 5, 22], [1006, 384, 5, 22], [897, 471, 5, 14], [835, 592, 5, 14], [813, 592, 5, 14], [898, 622, 5, 26], [923, 622, 5, 28],
  [972, 582, 7, 30], [1033, 598, 5, 22], [1077, 586, 6, 24], [750, 793, 5, 13], [767, 795, 5, 13], [866, 818, 6, 18], [1185, 830, 22, 60],
  [1066, 830, 20, 58], [682, 858, 6, 8], [28, 1060, 26, 130],
].map((s) => at(...s));
const LAMP = at(493, 780);

export default function cafeTerrace() {
  const art = easel("cafe-terrace", W, H);
  const lab = art.small;

  const props = PROPS.map((p) => shape(W, H, p));
  const sky = shape(W, H, SKY, 1);
  const tree = masked(W, H, ((all) => (x, y, i) => all[i] * smooth(0, -0.03, lab[i * 3 + 1]))(shape(W, H, TREE, 1)));
  const boughs = shape(W, H, TREE, 2);
  const cobbles = masked(W, H, ((all) => (x, y, i) => (props.some((p) => p[i]) ? 0 : all[i]))(shape(W, H, COBBLES)));
  const awning = shape(W, H, AWNING);
  const house = shape(W, H, HOUSE);
  const floor = shape(W, H, FLOOR);
  const canvas = masked(W, H, (x, y, i) => Math.max(awning[i], house[i]) * smooth(0.02, 0.06, lab[i * 3 + 2]));
  const ground = masked(W, H, (x, y) => smooth(935 * K, 1000 * K, y));

  const tones = {
    dark: relight(art, (c, x, y, i) => {
      const warm = smooth(0.03, 0.1, c[2]);
      c[0] = c[0] * 1.03 - 0.012 + 0.035 * warm;
      c[1] *= 1.05;
      c[2] *= 1.06;
    }),
    light: relight(art, (c, x, y, i) => {
      const [L, a, b] = c;
      const s = sky[i];
      const cool = smooth(0.02, -0.06, b);
      // Morning sun: open every shadow, but let his black outlines hold the drawing together.
      const street = smooth(690 * K, 750 * K, x) * (1 - ground[i]);
      const leafy = tree[i];
      const day = (L < 0.2 ? 0.19 + 1.75 * L : 0.54 + 0.7 * (L - 0.2)) + 0.13 * street * cool * (1 - leafy) + 0.07 * leafy;
      const lamp = street * smooth(0.02, 0.09, b) * smooth(-0.02, 0.01, a); // windows no longer burn
      const landA = lerp(a * lerp(0.9, 1.25, leafy) + 0.008 * cool * (1 - leafy), 0.004, lamp * 0.7);
      const landB = lerp(b * lerp(1, 0.42, cool) + 0.02 * ground[i] + 0.012 * street + 0.03 * leafy, 0.03, lamp * 0.7);
      // Sky: a clean cerulean. The stars fade to tufts of cloud.
      const star = smooth(0.5, 0.74, L);
      const skyL = lerp(0.79 + 0.42 * (L - 0.42), 0.865, star) - 0.05 * smooth(300 * K, 0, y);
      c[0] = lerp(day, skyL, s);
      c[1] = lerp(landA, lerp(a * 0.4 - 0.036, -0.028, star), s);
      c[2] = lerp(landB, lerp(b * 0.46 - 0.004, -0.04, star), s);
    }),
  };

  const cloth = brushwork(art, () => [1, 0.35, 0.3]);
  const stone = brushwork(art, () => [1, 0.04, 0.4]);
  const branch = brushwork(art, () => [-1, 0.35, 0.3]);
  const air = brushwork(art, () => [0.5, 1, 0.3]);

  const heaven = currents(tones, air, masked(W, H, (x, y, i) => sky[i] * STARS.every(([sx, sy, r]) => Math.hypot(x - sx, y - sy) > r * 1.6)), {
    count: 110, seed: 2, length: [16, 34], trail: [6, 13], speed: 5, shadow: 0.45, width: [0.8, 1.5],
  });
  const canopy = currents(tones, cloth, canvas, { count: 350, seed: 3, length: [18, 46], trail: [7, 17], speed: 9, shadow: 0.2, width: [0.7, 1.25] });
  const paving = currents(tones, stone, cobbles, { count: 900, seed: 5, length: [16, 26], trail: [6, 11], speed: 4.5, shadow: 0.12, width: [0.75, 1.25],
    tint: (rgb, mode, h, dark) => (dark ? rgb : mode === "dark"
      ? h < 0.68 ? [rgb[0] + 46, rgb[1] + 26, rgb[2] * 0.6] : [rgb[0] * 0.72, rgb[1] * 0.92, rgb[2] + 40]
      : h < 0.6 ? [rgb[0] + 34, rgb[1] + 28, rgb[2] + 6] : [rgb[0] * 0.86, rgb[1] + 4, rgb[2] + 24]).map((v) => clamp(v, 0, 255)) });
  const boards = currents(tones, stone, masked(W, H, (x, y, i) => floor[i] * smooth(0.06, 0.09, lab[i * 3 + 2]) * smooth(0.03, 0.05, lab[i * 3 + 1])), {
    count: 70, seed: 6, length: [16, 30], trail: [6, 12], speed: 6, shadow: 0.2, width: [0.6, 1.1],
  });
  const leaves = currents(tones, branch, tree, { count: 185, seed: 7, length: [16, 30], trail: [6, 11], speed: 6, shadow: 0.3, width: [0.7, 1.2] });

  // Pools of light wander over the square. A stone wakes up only while a pool lies on it.
  const pools = (x, y, t) => {
    let v = 0;
    for (const [cx, cy, ax, ay, r, n, q] of [
      [520, 1400, 190, 40, 260, 1, 0], [980, 1180, 170, 95, 210, 1, 0.45], [840, 1440, 260, 60, 230, 2, 0.2], [240, 1500, 130, 40, 190, 1, 0.7],
    ]) {
      const dx = (x / K - cx - ax * wave(t, n, q)) / r;
      const dy = ((y / K - cy - ay * wave(t, n, q + 0.25)) * 2) / r;
      v = Math.max(v, smooth(1, 0.35, Math.hypot(dx, dy)));
    }
    return v;
  };
  const lit = (k, t) => pools(k.x, k.y, t) * (0.85 + 0.25 * wave(t, 9, k.phase));

  // Light spreads from each star in short turning petals.
  const rays = haloes({ W, H }, STARS, sky, {
    color: (n, fade) => {
      const dark = mix([24, 84, 178], pick(tones.dark, STARS[n], false, sky, 5), fade);
      return { dark, light: dark };
    },
  });
  const twinkle = (s, t) => swell(0, 0.5, frac((3 + (s % 3)) * t + s * 0.381966));

  // Wind in the tree, a ripple along the hem of the awning, people shifting their weight.
  const wind = sway(art, masked(W, H, (x, y, i) => boughs[i] * smooth(1215 * K, 960 * K, x)), (x, y, t, out) => {
    const g = 0.4 + 0.6 * swell(0, 0.7, frac(3 * t + 0.1));
    out[0] = g * 2.4 * wave(t, 6, x * 0.008 + y * 0.004);
    out[1] = g * 1.6 * wave(t, 9, x * 0.012);
  }, 96);
  const hem = sway(art, masked(W, H, (x, y, i) => shape0(x, y)), (x, y, t, out) => {
    out[0] = 0.5 * wave(t, 6, y * 0.02);
    out[1] = 1.5 * wave(t, 6, -x * 0.012);
  }, 96);
  function shape0(x, y) {
    // A band along the front edge of the awning, from (442, 730) to (666, 806).
    const u = (x / K - 430) / 236;
    if (u < 0 || u > 1.02) return 0;
    const d = y / K - lerp(726, 800, u);
    return smooth(-60, -8, d) * smooth(26, 8, d) * smooth(0, 0.15, u);
  }
  const people = [
    [945, 1022, 60, 165, 5, 0], [815, 1050, 34, 140, 3, 0.3], [537, 1055, 30, 170, 4, 0.55], [852, 962, 26, 110, 3, 0.8], [700, 945, 24, 95, 4, 0.1],
  ];
  const crowd = sway(art, masked(W, H, (x, y) => {
    let v = 0;
    for (const [px, py, w, h] of people) v = Math.max(v, smooth(w, w * 0.72, Math.abs(x / K - px)) * smooth(py + 4, py - 24, y / K) * smooth(py - h - 14, py - h, y / K));
    return v;
  }), (x, y, t, out) => {
    out[0] = out[1] = 0;
    for (const [px, py, w, h, n, q] of people)
      if (Math.abs(x / K - px) < w && y / K < py + 4 && y / K > py - h - 14) {
        const up = (py - y / K) / h;
        out[0] = (1.5 * wave(t, n, q) + 0.5 * wave(t, n * 3, q)) * up;
        out[1] = 0.5 * Math.abs(wave(t, n * 2, q)) * up;
      }
  }, 96);

  const steam = strokes({ W, H }, [[570, 1156, 1], [436, 1020, 2], [620, 1034, 3], [868, 1084, 4]].flatMap(([x, y, seed]) =>
    plume(x * K, y * K, { height: 26, lean: 0.12, curl: 2.2, count: 5, cycles: 5, width: [0.5, 0.85], alpha: 0.42, seed,
      color: { light: [252, 250, 240], dark: [236, 226, 178] } })));

  // A black cat trots across the square, stops to look at the terrace, and goes on.
  const cat = (frame, t) => {
    const u = clamp((t - 0.12) / 0.62);
    if (u <= 0 || u >= 1) return;
    const pause = smooth(0.42, 0.62, u);
    const go = u < 0.42 ? u / 0.42 * 0.5 : u < 0.62 ? 0.5 : 0.5 + ((u - 0.62) / 0.38) * 0.5;
    const x = lerp(W + 22, 70 * K - 24, go);
    const y = lerp(1452, 1516, go) * K;
    const moving = u < 0.42 || u >= 0.62;
    const step = TAU * go * 21;
    const ink = [17, 18, 38];
    const rim = [214, 146, 34];
    const big = 1.22;
    const put = (x0, y0, x1, y1, r0, r1, c = ink, a = 1) =>
      dab(frame, W, H, x + x0 * big, y + y0 * big, x + x1 * big, y + y1 * big, r0 * big, r1 * big, c, a);
    put(-9, 0.6, 10, 0.6, 1.2, 1.2, [20, 26, 60], 0.45); // shadow
    for (const [lx, q] of [[-6.4, 0], [-4.8, Math.PI], [6, Math.PI * 0.5], [7.4, Math.PI * 1.5]]) {
      const swing = moving ? Math.sin(step + q) * 2.9 : 0;
      const lift = moving ? Math.max(0, Math.cos(step + q)) * 1.3 : 0;
      put(lx, -5, lx + swing * 0.4, -2.6, 1.2, 0.85);
      put(lx + swing * 0.4, -2.6, lx + swing, -lift, 0.85, 0.7);
    }
    const bob = moving ? 0.35 * Math.sin(step * 2) : 0;
    put(-6, -7.4 + bob, 6.6, -7 + bob, 2.5, 2.4);
    let [tx, ty] = [8.6, -8];
    for (let k = 1; k <= 7; k++) {
      const [nx, ny] = [8.6 + k * 1.05, -8 - k * 1.25 + 1.5 * Math.sin(TAU * (8 * t) - k * 0.55) * (k / 7)];
      put(tx, ty, nx, ny, 0.95, 0.85);
      [tx, ty] = [nx, ny];
    }
    const look = moving ? 0 : swell(0.44, 0.61, u); // turns its head up to the lamp
    const [hx, hy] = [-9.2 + look * 0.8, -9.8 + bob - look * 0.9];
    put(-6.5, -8 + bob, hx, hy, 2, 2);
    put(hx, hy, hx - 1.2, hy + 0.3, 2.15, 1.5);
    put(hx - 0.8, hy - 1.6, hx - 1.3, hy - 3.3, 0.85, 0.25);
    put(hx + 1.1, hy - 1.6, hx + 1.4, hy - 3.3, 0.85, 0.25);
    put(-5, -9.5 + bob, 5.4, -9.1 + bob, 0.5, 0.45, rim, 0.75); // gaslight along its back
    put(hx - 1, hy - 1.7, hx + 1, hy - 1.8, 0.35, 0.35, rim, 0.6);
    if (pause) put(hx - 1.5, hy - 0.2, hx - 1.4, hy - 0.2, 0.5, 0.5, [250, 220, 96], look);
  };

  // Morning pigeons potter about, peck and hop.
  const pigeon = (frame, t, n) => {
    const leg = frac(t + n * 0.23);
    const [x0, y0, range, dir] = [[700, 1420, 90, 1], [985, 1340, 110, -1], [1090, 1500, 80, 1], [420, 1530, 70, -1]][n];
    const walk = 0.5 - 0.5 * Math.cos(TAU * leg);
    const way = (leg < 0.5 ? 1 : -1) * dir;
    const x = (x0 + dir * range * (walk * 2 - 1)) * K;
    const y = y0 * K;
    const busy = frac(12 * t + n * 0.31);
    const peck = busy < 0.45 ? Math.abs(Math.sin(TAU * 2 * (busy / 0.45))) : 0;
    const nod = 0.7 * Math.sin(TAU * (24 * t + n * 0.4));
    const put = (a, b, c, d, r0, r1, color, alpha = 1) => dab(frame, W, H, x + a * way * 1.3, y + b * 1.3, x + c * way * 1.3, y + d * 1.3, r0 * 1.3, r1 * 1.3, color, alpha);
    put(-3, 0.4, 4, 0.4, 0.9, 0.9, [92, 100, 142], 0.45);
    for (const q of [0, 0.5]) put(0.3 + q, -2, 0.3 + q + 1.1 * Math.sin(TAU * (24 * t + q)), 0, 0.35, 0.3, [186, 84, 66]);
    put(-4.6, -3.2, 1.6, -4.2, 0.9, 2.1, [96, 108, 146]);
    put(-3.4, -3.9, 0.4, -4.6, 0.6, 1, [150, 160, 188]);
    const [hx, hy] = [lerp(3.3 + nod * 0.5, 4.6, peck), lerp(-7.4, -1.6, peck)];
    put(1.6, -4.8, hx, hy, 1.4, 1, [66, 118, 112]);
    put(hx, hy, hx + 0.4, hy, 1.15, 1, [70, 78, 122]);
    put(hx + 1, hy + 0.2, hx + 2, hy + 0.6, 0.45, 0.2, [226, 160, 70]);
  };

  // Leaves let go of the tree and rock down to the stones.
  const falling = (frame, mode, t, n) => {
    const u = frac(t * (1 + (n % 2)) + n * 0.618034) * 1.5;
    if (u >= 1) return;
    const x = (1130 - n * 26 - 330 * u) * K + 11 * Math.sin(TAU * (2.4 * u + n * 0.3));
    const y = lerp(590 + n * 12, 1090 + n * 70, u ** 1.15) * K;
    const a = 0.8 * Math.cos(TAU * (2.4 * u + n * 0.3));
    const size = 2.6 * Math.min(1, u * 12, (1 - u) * 9);
    const ink = mode === "dark" ? [[62, 122, 48], [120, 136, 40]][n % 2] : [[112, 158, 58], [196, 176, 62]][n % 2];
    dab(frame, W, H, x - Math.cos(a) * size, y - Math.sin(a) * size, x + Math.cos(a) * size, y + Math.sin(a) * size, size * 0.18, size * 0.44, ink);
  };

  return {
    width: W,
    height: H,
    fps: 12,
    render(mode, phase) {
      const t = frac(phase);
      const night = mode === "dark";
      const tone = tones[mode];
      const frame = new Float32Array(tone.plate);
      wind(frame, tone, t);
      hem(frame, tone, t);
      crowd(frame, tone, t);
      heaven(frame, mode, t);
      if (night) {
        rays(frame, mode, t, (k, now) => 0.7 + 0.5 * twinkle(k.star, now));
        STARS.forEach(([x, y, r], s) => glow(frame, W, H, x, y, r * 2.2 + 2, [120, 116, 70], twinkle(s, t)));
      }
      canopy(frame, mode, t);
      paving(frame, mode, t, lit);
      boards(frame, mode, t);
      leaves(frame, mode, t);
      steam(frame, mode, t);
      if (night) {
        // The gas flame breathes. Its light catches the wall around it.
        const flame = 0.62 + 0.2 * wave(t, 7) + 0.12 * wave(t, 17, 0.3) + 0.06 * wave(t, 41, 0.6);
        glow(frame, W, H, LAMP[0], LAMP[1], 26, [150, 104, 34], flame);
        dab(frame, W, H, LAMP[0], LAMP[1] + 3, LAMP[0] + 0.5 * wave(t, 19), LAMP[1] - 2.5 - flame * 2.5, 1.5, 0.5, [255, 246, 186], 0.9);
        WINDOWS.forEach(([x, y, w, h], n) => {
          const f = 0.45 + 0.3 * wave(t, 3 + (n % 5), n * 0.37) + 0.2 * wave(t, 11 + n, n * 0.71);
          glow(frame, W, H, x, y, Math.max(w * 2.4, h * 0.9, 4), [170, 104, 20], f, h > 2.4 * w ? 1.4 : 1);
        });
        for (let n = 0; n < 3; n++) {
          const x = LAMP[0] + (11 + 5 * n) * wave(t, 5 + n, n * 0.33) + 4 * wave(t, 17, n * 0.2);
          const y = LAMP[1] + (8 + 2 * n) * wave(t, 7 - n, n * 0.61) + 3 * wave(t, 13, n * 0.4);
          moth(frame, W, H, x, y, 0.3 * wave(t, 9, n), Math.abs(wave(t, 60, n * 0.21)), 2.3 + n * 0.2, [255, 250, 214], [120, 84, 40]);
        }
        cat(frame, t);
      } else {
        for (let n = 0; n < 4; n++) pigeon(frame, t, n);
        for (let n = 0; n < 4; n++) {
          const q = (n % 2 ? 3 : 2) * t + n * 0.29;
          const p = (v) => [(800 + n * 12 + (150 - n * 14) * Math.cos(TAU * v)) * K, (230 + 40 * n + (92 - 10 * n) * Math.sin(TAU * v) + 26 * Math.sin(TAU * 2 * v + n)) * K];
          const [x, y] = p(q);
          const [x2, y2] = p(q + 0.003);
          const m = Math.hypot(x2 - x, y2 - y);
          const beating = swell(0, 0.6, frac(7 * t + n * 0.29));
          swallow(frame, W, H, x, y, (x2 - x) / m, (y2 - y) / m, 0.2 + beating * wave(t, 72, n * 0.3), 6.6 - n * 0.5, [40, 58, 110]);
        }
      }
      for (let n = 0; n < 5; n++) falling(frame, mode, t, n);
      return finish(frame);
    },
  };
}
