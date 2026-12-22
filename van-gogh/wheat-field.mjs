// Wheat Field with Cypresses. Light keeps the painted mistral afternoon. Dark is the same field after
// sunset: rose-edged clouds, first stars and fireflies over the wheat.

import {
  brushwork, currents, dab, easel, finish, fireflies, frac, glow, haloes, hash, lerp, masked, mix, moth, relight,
  shape, smooth, swallow, sway, swell, wave,
} from "./engine.mjs";

const W = 508;
const H = 398;
// The photograph has a black surround and a raw canvas edge. This window lies fully inside the paint.
const WINDOW = [19, 20, 559, 438];
// Positions are measured on the photograph at twice its size.
const X = (v) => (v / 2 - WINDOW[0]) * (W / WINDOW[2]);
const Y = (v) => (v / 2 - WINDOW[1]) * (H / WINDOW[3]);
const at = (...points) => points.map((v, i) => (i % 2 ? Y(v) : X(v)));

const CYPRESSES = at(
  997, 62, 1012, 88, 1028, 90, 1032, 170, 1037, 260, 1057, 340, 1062, 390, 1087, 430, 1094, 520, 1087, 585, 1040, 610, 1000, 570, 972, 582,
  940, 612, 900, 645, 860, 665, 850, 600, 842, 530, 878, 498, 893, 450, 918, 420, 934, 356, 944, 395, 960, 400, 956, 330, 973, 250, 988, 170, 988, 100,
);
const HEAVEN = at(
  20, 676, 60, 650, 138, 640, 148, 590, 168, 548, 250, 558, 258, 520, 290, 502, 340, 518, 370, 506, 412, 548, 440, 543, 520, 518, 570, 503,
  650, 483, 700, 463, 760, 458, 790, 478, 830, 453, 890, 443, 960, 400, 1060, 385, 1100, 378, 1112, 348, 1190, 343, 1190, 20, 20, 20,
);
const WHEAT = at(
  20, 728, 110, 702, 200, 716, 222, 757, 340, 742, 450, 717, 472, 692, 560, 677, 850, 690, 1000, 693, 1190, 697, 1190, 742, 1080, 768,
  960, 818, 850, 862, 760, 892, 700, 866, 640, 874, 560, 856, 480, 878, 400, 940, 20, 940,
);
const OLIVES = at(
  138, 642, 150, 590, 170, 550, 250, 560, 260, 520, 290, 503, 340, 520, 370, 508, 412, 550, 440, 572, 505, 620, 470, 690, 350, 737, 232, 752, 190, 692,
);
const HEDGE = at(500, 630, 620, 575, 690, 520, 760, 530, 830, 580, 850, 650, 960, 580, 1150, 600, 1170, 690, 700, 672, 500, 668);
const MEADOW = at(1190, 752, 1080, 772, 960, 822, 850, 868, 740, 940, 1190, 940);

const STARS = [[300, 332, 4.6], [1095, 150, 6], [858, 98, 5.4], [108, 190, 4], [600, 372, 4.4], [742, 78, 3.6], [1112, 262, 4.2], [128, 402, 3.8], [560, 110, 4.4]]
  .map(([x, y, r]) => [X(x), Y(y), r]);

export default function wheatField() {
  const art = easel("wheat-field", W, H, WINDOW);

  const cypress = shape(W, H, CYPRESSES, 1);
  const sky = masked(W, H, ((all) => (x, y, i) => all[i] * (1 - cypress[i]))(shape(W, H, HEAVEN, 1)));
  const wheat = shape(W, H, WHEAT, 1);
  const olives = shape(W, H, OLIVES, 1);
  const hedge = masked(W, H, ((all) => (x, y, i) => all[i] * (1 - cypress[i]))(shape(W, H, HEDGE, 1)));
  const meadow = shape(W, H, MEADOW, 1);

  const tones = {
    light: relight(art, (c, x, y, i) => {
      // The photograph is a little dull. Bring back the midday light.
      c[0] = c[0] * 1.02 + 0.055;
      c[1] *= 1.14;
      c[2] *= 1.1;
      c[2] += 0.012 * wheat[i];
    }),
    dark: relight(art, (c, x, y, i) => {
      const [L, a, b] = c;
      const s = sky[i];
      const low = smooth(70, 250, y); // afterglow near the hills
      const cloud = smooth(0.66, 0.88, L);
      const gap = smooth(-0.015, -0.05, a); // his green openings between the clouds
      // Sky: deep ultramarine overhead, clouds still holding rose and apricot light above the hills.
      const skyL = 0.13 + 0.92 * (L - 0.44) + low * (0.06 + 0.1 * cloud);
      const skyA = a * 0.5 - 0.004 + cloud * lerp(0.01, 0.062, low) + low * 0.018;
      const skyB = b * 0.7 - 0.092 + cloud * lerp(0.045, 0.125, low) + low * 0.022 + gap * 0.02;
      // Land: the wheat keeps an ember of gold, greens sink to blue.
      const gold = smooth(0.05, 0.11, b);
      const landL = 0.06 + 0.8 * (L - 0.16) + 0.02 * gold;
      const landA = a * 0.95 + 0.006 + 0.008 * gold;
      const landB = b * lerp(0.5, 0.9, gold) - 0.03 * (1 - gold);
      c[0] = lerp(landL, skyL, s);
      c[1] = lerp(landA, skyA, s);
      c[2] = lerp(landB, skyB, s);
    }),
  };

  // ---- wind. One gust crosses the field three times per loop, leaning on everything it passes.
  const gust = (x, y, t) => {
    const u = frac(3 * t - (x + 0.5 * (y - 330)) / 660);
    return u < 0.1 ? smooth(0, 0.1, u) : smooth(0.27, 0.1, u);
  };

  const aloft = brushwork(art, (x, y) => [1, 0.25 * Math.sin(x * 0.03) - 0.1, 0.25]);
  const field = brushwork(art, () => [1, 0.18, 0.3]);
  const flame = brushwork(art, (x) => [0.15 * Math.sin(x * 0.3), -1, 0.5]);

  const clouds = currents(tones, aloft, sky, { count: 390, seed: 4, length: [22, 60], trail: [8, 20], speed: 8, shadow: 0.34, soften: [0.1, 0.55], width: [0.7, 1.35] });
  const ears = currents(tones, field, wheat, { count: 350, seed: 7, length: [14, 34], trail: [6, 13], speed: 9, shadow: 0.3, width: [0.65, 1.15] });
  const trees = currents(tones, flame, cypress, { count: 100, seed: 9, length: [18, 42], trail: [7, 14], speed: 7, shadow: 0.3, width: [0.6, 1.1] });
  const leaves = currents(tones, field, masked(W, H, (x, y, i) => Math.max(olives[i], hedge[i], meadow[i])), {
    count: 165, seed: 10, length: [14, 26], trail: [5, 9], speed: 5, shadow: 0.35, width: [0.6, 1],
  });
  const rays = haloes({ W, H }, STARS, sky, {
    spread: 2.6, density: 2.5, alpha: 0.76, color: (n, fade) => {
      const dark = mix([52, 78, 170], n % 3 ? [222, 212, 142] : [244, 196, 92], (fade - 0.2) * 1.35);
      return { dark, light: dark };
    },
  });
  const combed = (k, t) => 0.28 + 0.95 * gust(k.x, k.y, t);
  const stirred = (k, t) => 0.55 + 0.55 * gust(k.x, k.y, t);

  // The stalks themselves bend as the gust runs through them.
  const depth = (y) => smooth(Y(670), Y(930), y);
  const bend = sway(art, masked(W, H, (x, y, i) => Math.max(wheat[i], 0.6 * meadow[i])), (x, y, t, out) => {
    const g = gust(x, y, t);
    const lean = g * (1.1 + 3.1 * depth(y)) * (1 + 0.25 * wave(t, 18, x * 0.021));
    out[0] = lean;
    out[1] = lean * 0.42;
  }, 96, true);
  const crowns = sway(art, masked(W, H, (x, y) =>
    Math.max(smooth(Y(330), Y(50), y) * smooth(24, 13, Math.abs(x - X(1008))), smooth(Y(470), Y(352), y) * smooth(18, 9, Math.abs(x - X(934)))),
  ), (x, y, t, out) => {
    out[0] = 0.6 * wave(t, 6, y * 0.006) + 3 * gust(x, 330, t);
    out[1] = 0;
  }, 96);

  // Swallows hunt low over the wheat, then climb into the clouds.
  const flight = (n, q) => {
    const a = 2 * Math.PI * q;
    return [
      W * (0.46 + 0.05 * n) + W * (0.4 - 0.05 * n) * Math.cos(a + n) + 26 * Math.sin(3 * a + n * 2),
      Y(505 - n * 44) + (62 + 9 * n) * Math.sin(2 * a + n * 1.7) + 17 * Math.sin(3 * a + n),
    ];
  };
  const LAMPS = Array.from({ length: 17 }, (_, n) => [
    lerp(24, W - 26, frac(n * 0.618034 + 0.1)), lerp(Y(640), Y(900), hash(n, 1, 77)), 12 + 14 * hash(n, 2, 77), 6 + 9 * hash(n, 3, 77), n, 8 + 3 * hash(n, 4, 77),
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
      bend(frame, tone, t);
      crowns(frame, tone, t);
      clouds(frame, mode, t);
      if (night) {
        const shine = (n, now) => 0.62 + 0.38 * wave(now, 3 + (n % 4), n * 0.37);
        rays(frame, mode, t, (k, now) => 0.55 + 0.6 * shine(k.star, now));
        STARS.forEach(([x, y, r], n) => {
          glow(frame, W, H, x, y, r * 2.8, [150, 136, 70], shine(n, t));
          dab(frame, W, H, x - r * 0.18, y, x + r * 0.2, y + 0.2, r * 0.34, r * 0.26, [250, 236, 168]);
          dab(frame, W, H, x - 0.3, y - 0.2, x + 0.3, y - 0.2, 0.3 + 0.7 * shine(n, t), 0.4, [255, 252, 226]);
        });
      }
      ears(frame, mode, t, combed);
      leaves(frame, mode, t, stirred);
      trees(frame, mode, t, stirred);
      for (let n = 0; n < (night ? 2 : 4); n++) {
        const q = (n % 2 ? 2 : 1) * t + n * 0.27;
        const [x, y] = flight(n, q);
        const [x2, y2] = flight(n, q + 0.002);
        const m = Math.hypot(x2 - x, y2 - y);
        const beating = swell(0, 0.55, frac(9 * t + n * 0.37));
        swallow(frame, W, H, x, y, (x2 - x) / m, (y2 - y) / m, 0.25 + beating * wave(t, 72, n * 0.21), 9 - n * 1.1, night ? [16, 18, 40] : [30, 38, 74], night ? null : [226, 214, 190]);
      }
      if (night) fireflies(frame, W, H, t, LAMPS);
      else
        for (const n of [0, 1]) {
          // Two white butterflies above the poppies.
          const x = X(790 - n * 330) + 26 * wave(t, 2, n * 0.4) + 8 * wave(t, 7, n * 0.3);
          const y = Y(812) + 11 * wave(t, 3, n * 0.2) + 4 * wave(t, 11, n * 0.6);
          moth(frame, W, H, x, y, 0.3 * wave(t, 5, n), Math.abs(wave(t, 36, n * 0.17)), 3.3, [250, 246, 226], [70, 62, 50]);
        }
      return finish(frame);
    },
  };
}
