// Pixel tools shared by the four Van Gogh scenes. Native Node only.
//
// A frame is a Uint32Array of 0xRRGGBB. Every animated value is a function of the loop phase p in
// [0, 1): whole-cycle waves, or events that are out of sight when they wrap.

export const W = 512;
export const H = 288;
export const N = W * H;
export const SECONDS = 36;
export const TAU = Math.PI * 2;

export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const frac = (v) => v - Math.floor(v);
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const wave = (p, cycles, phase = 0) => Math.sin(TAU * (cycles * p + phase));

export function hash(x, y = 0, s = 0) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function noise(x, y, s = 0) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  return lerp(lerp(hash(ix, iy, s), hash(ix + 1, iy, s), fx), lerp(hash(ix, iy + 1, s), hash(ix + 1, iy + 1, s), fx), fy);
}

// Polyline y(x) through sorted knots.
export function line(knots) {
  return (x) => {
    if (x <= knots[0][0]) return knots[0][1];
    for (let i = 1; i < knots.length; i++)
      if (x <= knots[i][0]) {
        const [x0, y0] = knots[i - 1];
        const [x1, y1] = knots[i];
        return lerp(y0, y1, (x - x0) / (x1 - x0));
      }
    return knots.at(-1)[1];
  };
}

export const hex = (s) => parseInt(s, 16);
export const ramp = (s) => s.split(" ").map(hex);
export const pick = (r, v) => r[clamp(Math.floor(v * r.length), 0, r.length - 1)];
export function mix(a, b, t) {
  const r = (a >> 16) + ((b >> 16) - (a >> 16)) * t;
  const g = ((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t;
  const l = (a & 255) + ((b & 255) - (a & 255)) * t;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(l);
}

export const put = (f, x, y, c) => {
  x = Math.floor(x);
  y = Math.floor(y);
  if (x >= 0 && y >= 0 && x < W && y < H) f[y * W + x] = c;
};
export const blend = (f, x, y, c, a) => {
  x = Math.floor(x);
  y = Math.floor(y);
  if (x >= 0 && y >= 0 && x < W && y < H && a > 0) f[y * W + x] = mix(f[y * W + x], c, Math.min(1, a));
};
// Adds light without washing out the color beneath it.
export const glow = (f, x, y, c, a) => {
  x = Math.floor(x);
  y = Math.floor(y);
  if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return;
  const v = f[y * W + x];
  const lift = (n) => {
    const old = (v >> n) & 255;
    return Math.round(old + (255 - old) * (((c >> n) & 255) / 255) * Math.min(1, a)) << n;
  };
  f[y * W + x] = lift(16) | lift(8) | lift(0);
};

// Each character names a color in ink. Any other character is empty.
export function sprite(f, rows, x, y, ink, flip = false) {
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const c = ink[row[flip ? row.length - 1 - i : i]];
      if (c !== undefined) put(f, x + i, y + j, c);
    }
  });
}

// Static artwork with an opacity mask. Paint once, then stamp it over each frame.
export class Layer {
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
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (!this.m[i]) continue;
        const c = src[i];
        if ([i - 1, i + 1, i - W, i + W].some((k) => !this.m[k] || src[k] === c)) continue;
        if ([i - W - 1, i - W + 1, i + W - 1, i + W + 1].some((k) => src[k] === c)) continue;
        this.c[i] = src[hash(x, y, 5) < 0.5 ? i - 1 : i + 1];
      }
    return this;
  }
  over(f) {
    const { c, m } = this;
    for (let i = 0; i < N; i++) if (m[i]) f[i] = c[i];
  }
}

export function rgb24(f) {
  const out = Buffer.allocUnsafe(N * 3);
  for (let i = 0; i < N; i++) out.writeUIntBE(f[i], i * 3, 3);
  return out;
}
