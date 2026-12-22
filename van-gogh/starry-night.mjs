// The Starry Night. Dark keeps the painted night. Light is the same sky at daybreak: the moon turns
// into a low sun and the stars fade to pale whorls.

import {
  TAU, blur, brushwork, clamp, currents, dab, easel, finish, frac, glow, hash, lerp, masked, pick, plume, relight,
  shape, smooth, strokes, swallow, sway, swell, wave,
} from "./engine.mjs";

const W = 540;
const H = 428;
const K = W / 1280; // positions below are measured on the 1280-pixel source
const at = (...points) => points.map((v) => v * K);

// x, y, radius of the halo
const STARS = [
  [138, 45, 62], [297, 35, 34], [443, 40, 46], [530, 68, 34], [783, 90, 64], [903, 236, 54],
  [302, 176, 46], [418, 331, 34], [454, 539, 86], [170, 485, 40], [60, 457, 30],
].map((s) => at(...s));
const MOON = at(1163, 178, 142);

// x, y, half width, half height
const WINDOWS = [
  [621, 863, 6, 13], [876, 868, 9, 11], [941, 836, 9, 5], [983, 886, 5, 8], [1014, 885, 5, 9], [776, 940, 8, 12], [1137, 931, 6, 10],
].map((s) => at(...s));

const CYPRESS = at(
  246, 50, 262, 90, 262, 180, 264, 262, 286, 312, 302, 420, 320, 500, 326, 610, 338, 588, 348, 640, 354, 700, 364, 724, 360, 640,
  379, 588, 394, 652, 432, 690, 472, 742, 492, 800, 502, 850, 530, 800, 558, 784, 528, 832, 512, 872, 542, 900, 592, 950, 598, 1016,
  168, 1016, 158, 900, 164, 800, 196, 742, 188, 620, 198, 500, 208, 440, 188, 330, 194, 316, 216, 420, 226, 318, 238, 322, 243, 290,
  230, 220, 238, 130,
);
const LAND = at(
  0, 742, 100, 748, 196, 740, 330, 760, 470, 742, 560, 700, 620, 716, 700, 690, 780, 650, 860, 634, 930, 650, 1000, 640, 1100, 612,
  1130, 566, 1190, 560, 1176, 530, 1236, 510, 1290, 520, 1290, 1020, 0, 1020,
);

export default function starryNight() {
  const art = easel("starry-night", W, H);
  const lab = art.small;

  // ---- masks
  const tree = shape(W, H, CYPRESS, 1);
  const cypress = masked(W, H, (x, y, i) => tree[i] * smooth(-0.075, -0.045, lab[i * 3 + 2]) * smooth(0.6, 0.48, lab[i * 3]));
  const solid = blur(cypress, W, H, 1);
  const land = shape(W, H, LAND, 1);
  const spire = shape(W, H, at(722, 636, 738, 800, 712, 800), 1);
  const halo = masked(W, H, (x, y) => {
    let v = smooth(MOON[2], MOON[2] * 0.86, Math.hypot(x - MOON[0], y - MOON[1]));
    for (const [sx, sy, r] of STARS) v = Math.max(v, smooth(r, r * 0.82, Math.hypot(x - sx, y - sy)));
    return v;
  });
  const sky = masked(W, H, (x, y, i) => (1 - land[i]) * (1 - spire[i]) * (1 - smooth(0.15, 0.6, solid[i])));
  const painted = masked(W, H, (x, y, i) => (x > 8 && x < W - 9 ? sky[i] : 0)); // not the bare canvas margin
  const openSky = masked(W, H, (x, y, i) => painted[i] * (1 - halo[i]));
  const fields = masked(W, H, (x, y, i) => land[i] * (1 - smooth(0.1, 0.5, solid[i])) * (y > 700 * K ? 1 : 0));

  // ---- light
  const tones = {
    dark: relight(art, (c, x, y, i) => {
      // The night itself, with slightly deeper shadows and cleaner yellows.
      const s = sky[i];
      c[0] = c[0] + 0.05 * (c[0] - 0.5) - 0.015 - 0.02 * (1 - s);
      const warm = smooth(0.02, 0.1, c[2]) * Math.max(halo[i], 1 - s);
      c[2] *= 1.04 + 0.08 * warm;
    }),
    light: relight(art, (c, x, y, i) => {
      const s = sky[i];
      const t = solid[i];
      const [L, a, b] = c;
      const low = smooth(250 * K, 640 * K, y - 0.12 * (x - W / 2)); // warmth rises from the horizon
      const cool = smooth(0.02, -0.08, b);
      // Sky: cobalt becomes cerulean, the pale band above the hills catches the sun.
      const skyL = 0.5 + 0.62 * (L - 0.24) + 0.05 * low;
      const skyA = a * 0.7 - 0.028 * cool + low * (1 - cool) * 0.022;
      const skyB = b * lerp(0.74, 0.5, low) + (1 - cool) * low * 0.02;
      // Land: morning greens in the olive trees, lilac hills.
      const landL = 0.38 + 0.98 * (L - 0.16);
      const green = smooth(760 * K, 830 * K, y);
      const landA = a * lerp(1, 0.7, green) - 0.022 * green * cool;
      const landB = b * lerp(0.6, 0.22, green) + 0.038 * green;
      // Cypress: sunlit green with its red-brown strokes kept.
      const treeL = 0.2 + 1.1 * (L - 0.1);
      c[0] = lerp(lerp(landL, skyL, s), treeL, t);
      c[1] = lerp(lerp(landA, skyA, s), a * 1.25 - 0.012, t);
      c[2] = lerp(lerp(landB, skyB, s), b * 1.2 + 0.03, t);
      // The moon becomes the sun.
      const d = Math.hypot(x - MOON[0], y - MOON[1]) / MOON[2];
      const sun = smooth(1.25, 0.2, d);
      c[0] += sun * 0.06;
      c[1] += sun * 0.022;
      c[2] += sun * 0.035;
    }),
  };

  // ---- brush directions: a stream from left to right that rolls into two clockwise eddies
  const whirl = (x, y, [cx, cy, reach, force]) => {
    const [dx, dy] = [x - cx, y - cy];
    const w = force * Math.exp(-(dx * dx + dy * dy) / (reach * reach));
    return [(-dy / reach) * w, (dx / reach) * w];
  };
  const EDDIES = [
    [...at(655, 335, 175), 5],
    [...at(872, 488, 100), 6],
    ...STARS.map(([x, y, r]) => [x, y, r * 0.9, 7]),
    [MOON[0], MOON[1], MOON[2] * 0.95, 7],
  ];
  const stream = brushwork(art, (x, y) => {
    let u = 1;
    let v = y > 560 * K ? -0.35 : x < 230 * K ? 0.55 : x < 480 * K ? -0.5 : 0;
    for (const e of EDDIES) {
      const [a, b] = whirl(x, y, e);
      u += a;
      v += b;
    }
    return [u, v, 0.3];
  });
  const flame = brushwork(art, (x) => [0.12 * Math.sin(x * 0.2), -1, 0.5]);
  const rustle = brushwork(art, () => [1, 0.25, 0.3]);

  // ---- paint in motion
  const air = currents(tones, stream, openSky, { count: 700, seed: 3, length: [30, 74], trail: [9, 24], speed: 10, shadow: 0.26 });
  const thick = currents(tones, stream, masked(W, H, (x, y, i) => {
    const [a, b] = [Math.hypot(x - 655 * K, (y - 330 * K) * 1.15), Math.hypot(x - 880 * K, y - 480 * K)];
    return openSky[i] * Math.max(smooth(185 * K, 150 * K, a), smooth(105 * K, 85 * K, b));
  }), { count: 150, seed: 8, length: [44, 96], width: [1.1, 1.7], trail: [14, 30], speed: 14, shadow: 0.2 });
  const bark = currents(tones, flame, masked(W, H, (x, y, i) => smooth(0.4, 0.7, solid[i])), {
    count: 120, seed: 5, length: [24, 64], trail: [10, 22], speed: 7, shadow: 0.1, width: [0.6, 1.1],
  });
  const olive = currents(tones, rustle, fields, { count: 110, seed: 6, length: [16, 28], trail: [6, 10], speed: 4, shadow: 0.35, width: [0.6, 1] });

  // Halos: dashes of paint circle every star, the way van Gogh laid them.
  const rings = [];
  [...STARS, MOON].forEach(([sx, sy, sr], s) => {
    const moon = s === STARS.length;
    const count = Math.round(sr * (moon ? 1.5 : 1.15));
    for (let n = 0; n < count; n++) {
      const h = (k) => hash(n, s, k + 40);
      const r = sr * lerp(moon ? 0.56 : 0.3, 0.98, Math.sqrt((n + 0.5) / count));
      const span = lerp(16, 34, h(1)) / r;
      const from = h(2) * TAU;
      const path = [];
      for (let q = 0; q <= span * r; q++) path.push(sx + Math.cos(from + q / r) * r, sy + Math.sin(from + q / r) * r);
      if (path.some((v, p) => v < 1 || v > (p % 2 ? H : W) - 2)) continue;
      const trail = lerp(5, 11, h(3));
      const color = {};
      for (const mode of ["light", "dark"]) color[mode] = pick(tones[mode], path, h(6) < 0.18, painted, 3);
      rings.push({ path, width: lerp(0.7, 1.15, h(4)), trail, cycles: Math.round(lerp(3, 7, h(5))), phase: h(7), color, star: s, r: r / sr });
    }
  });
  const halos = strokes({ W, H }, rings, painted);

  // Each star breathes in turn: its light runs outward through the rings.
  const pulse = (s, t) => frac(4 * t + s * 0.381966);
  const breath = (k, t) => 0.75 + 0.6 * swell(k.r - 0.32, k.r + 0.32, pulse(k.star, t) * 1.7 - 0.2);

  // The tip of the cypress and the small flames beside it lean with the wind.
  const tips = masked(W, H, (x, y) => {
    const main = smooth(330 * K, 60 * K, y) * smooth(40 * K, 22 * K, Math.abs(x - 249 * K));
    const left = smooth(470 * K, 330 * K, y) * smooth(300 * K, 325 * K, y) * smooth(26 * K, 12 * K, Math.abs(x - 198 * K));
    const right = smooth(740 * K, 600 * K, y) * smooth(570 * K, 592 * K, y) * smooth(34 * K, 14 * K, Math.abs(x - 376 * K));
    const curl = smooth(880 * K, 800 * K, y) * smooth(770 * K, 788 * K, y) * smooth(50 * K, 24 * K, Math.abs(x - 538 * K));
    return Math.max(main, left, right, curl);
  });
  const lean = sway(art, tips, (x, y, t, out) => {
    out[0] = 2.6 * wave(t, 3, y * 0.004 + x * 0.002) + 0.9 * wave(t, 7, y * 0.008);
    out[1] = 0;
  }, 96);

  // Smoke from two chimneys.
  const grey = { dark: [120, 142, 178], light: [224, 218, 214] };
  const smoke = strokes({ W, H }, [
    ...plume(552 * K, 832 * K, { height: 42, color: grey, seed: 1 }),
    ...plume(905 * K, 838 * K, { height: 38, color: grey, seed: 2 }),
  ]);

  // Shooting stars at night, swifts around the steeple in the morning.
  const comet = (frame, t, start, x0, y0, x1, y1) => {
    const u = frac(t - start) * 22;
    if (u >= 1.25) return;
    for (let n = 0; n < 9; n++) {
      const head = u - n * 0.028;
      if (head < 0 || head > 1) continue;
      const p = (q) => [lerp(x0, x1, q) * K, (lerp(y0, y1, q) - 46 * Math.sin(Math.PI * q)) * K];
      const [ax, ay] = p(head);
      const [bx, by] = p(Math.max(0, head - 0.026));
      const fade = Math.sin(Math.PI * clamp(head)) ** 0.5 * (1 - n / 9);
      dab(frame, W, H, bx, by, ax, ay, 0.7, 1.5 - n * 0.12, n < 2 ? [255, 250, 214] : n < 5 ? [244, 222, 120] : [150, 190, 226], fade);
    }
  };
  const swift = (frame, t, n) => {
    const a = TAU * (2 * t + n * 0.137) * (n % 2 ? 1 : -1);
    const path = (q) => [
      (722 + n * 26 + (150 + n * 22) * Math.cos(q)) * K,
      (560 - n * 17 + (52 + n * 7) * Math.sin(q) + 20 * Math.sin(3 * q + n)) * K,
    ];
    const [x, y] = path(a);
    const [x2, y2] = path(a + (n % 2 ? 0.02 : -0.02));
    const m = Math.hypot(x2 - x, y2 - y);
    const beating = swell(0, 0.6, frac(7 * t + n * 0.29));
    swallow(frame, W, H, x, y, (x2 - x) / m, (y2 - y) / m, 0.2 + beating * wave(t, 72, n * 0.3), 5.4 + (n % 3) * 0.8, [34, 44, 82]);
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
      lean(frame, tone, t);
      air(frame, mode, t);
      thick(frame, mode, t);
      halos(frame, mode, t, breath);
      bark(frame, mode, t);
      olive(frame, mode, t);
      smoke(frame, mode, t);
      // Star cores flare as each breath begins.
      STARS.forEach(([x, y, r], s) => {
        const p = pulse(s, t);
        const flare = swell(0, 0.42, p);
        glow(frame, W, H, x, y, r * 0.5, night ? [150, 120, 40] : [70, 60, 20], flare * 1.1);
      });
      // Windows: someone moves past the lamp, a candle gutters.
      if (night)
        WINDOWS.forEach(([x, y, w, h], n) => {
          const flicker = 0.5 + 0.28 * wave(t, 5 + n, n * 0.37) + 0.22 * wave(t, 13 + 2 * n, n * 0.71);
          glow(frame, W, H, x, y, Math.max(w, h) * 2.1, [190, 122, 22], flicker);
        });
      if (night) {
        comet(frame, t, 0.18, 560, 150, 890, 60);
        comet(frame, t, 0.7, 1010, 330, 560, 640);
      } else for (let n = 0; n < 5; n++) swift(frame, t, n);
      return finish(frame);
    },
  };
}
