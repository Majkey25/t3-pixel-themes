// Country worlds: hand-painted layers for Amber Orchard, Sky Harbor, Windmill Meadow and
// Snowline Express. enhance() repaints one 384x216 frame in place.
//
// Every moving value is a function of the wrapped loop phase p: whole-cycle sines, conveyors whose
// last slot equals the next object's first slot, or actors that start and end out of sight. So the
// frame at t = 1 is identical to the frame at t = 0. Static paint is cached per scene and mode.
import { mix } from "./pixel.mjs";

const W = 384;
const H = 216;
const N = W * H;
const TAU = Math.PI * 2;

// ---------------------------------------------------------------- math

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const frac = (v) => v - Math.floor(v);
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const wave = (p, cycles, offset = 0) => Math.sin(TAU * (cycles * p + offset));
// Rises, holds and falls inside [a, b]; zero outside.
const during = (p, a, b, edge = 0.02) => smooth(a, a + edge, p) * (1 - smooth(b - edge, b, p));

function hash(x, y, s) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise(x, y, s) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smooth(0, 1, x - ix);
  const fy = smooth(0, 1, y - iy);
  return lerp(lerp(hash(ix, iy, s), hash(ix + 1, iy, s), fx), lerp(hash(ix, iy + 1, s), hash(ix + 1, iy + 1, s), fx), fy);
}

// Angular 1D noise in [-1, 1] for rock and torn edges.
function jag(v, s) {
  const i = Math.floor(v);
  return lerp(hash(i, 7, s), hash(i + 1, 7, s), v - i) * 2 - 1;
}

// Flat Voronoi facet: [cell value, distance to the nearest crack].
function facet(x, y, s) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let a = 9;
  let b = 9;
  let id = 0;
  for (let j = iy - 1; j <= iy + 1; j++) for (let i = ix - 1; i <= ix + 1; i++) {
    const d = (i + hash(i, j, s) - x) ** 2 + (j + hash(i, j, s + 1) - y) ** 2;
    if (d < a) { b = a; a = d; id = hash(i, j, s + 2); } else if (d < b) b = d;
  }
  return [id, Math.sqrt(b) - Math.sqrt(a)];
}

// Distance along a stream that nears the viewer. Its ripples grow by 1 / k per row, so each step down
// the screen covers less water. y / scale(y) runs the other way and makes the current climb.
const downstream = (y, y0, k) => k * Math.log(1 + (y - y0) / k);

// Polyline through sorted [x, y] knots, and a rounded version of it.
const path = (knots, ease = (v) => v) => (x) => {
  if (x <= knots[0][0]) return knots[0][1];
  for (let i = 1; i < knots.length; i++) if (x <= knots[i][0]) {
    const [x0, y0] = knots[i - 1];
    const [x1, y1] = knots[i];
    return lerp(y0, y1, ease((x - x0) / (x1 - x0)));
  }
  return knots.at(-1)[1];
};
const spline = (k) => (x) => {
  let i = 1;
  while (i < k.length - 1 && x > k[i][0]) i++;
  const [x1, y1] = k[i - 1];
  const [x2, y2] = k[i];
  const y0 = (k[i - 2] ?? k[i - 1])[1];
  const y3 = (k[i + 1] ?? k[i])[1];
  const t = clamp((x - x1) / (x2 - x1));
  return 0.5 * (2 * y1 + (y2 - y0) * t + (2 * y0 - 5 * y1 + 4 * y2 - y3) * t * t + (3 * y1 - y0 - 3 * y2 + y3) * t * t * t);
};

// ---------------------------------------------------------------- color and pixels

const ramp = (s) => s.split(" ").map((c) => parseInt(c, 16));
const pick = (r, v) => r[clamp(Math.floor(v * r.length), 0, r.length - 1)];
const lum = (c) => (0.3 * (c >> 16) + 0.59 * ((c >> 8) & 255) + 0.11 * (c & 255)) / 255;
const inks = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, parseInt(v, 16)]));

const layer = () => new Int32Array(N).fill(-1);
const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? -1 : y * W + x);
function put(f, x, y, c) {
  const i = at(Math.round(x), Math.round(y));
  if (i >= 0) f[i] = c;
}
function blend(f, x, y, c, a) {
  const i = at(Math.round(x), Math.round(y));
  if (i >= 0 && f[i] >= 0 && a > 0) f[i] = a >= 1 ? c : mix(f[i], c, a);
}
function stroke(f, x0, y0, x1, y1, c, a = 1) {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
  for (let i = 0; i <= n; i++) {
    const x = lerp(x0, x1, i / n);
    const y = lerp(y0, y1, i / n);
    if (a >= 1) put(f, x, y, c); else blend(f, x, y, c, a);
  }
}
function box(f, x, y, w, h, c, a = 1) {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (a >= 1) put(f, x + i, y + j, c); else blend(f, x + i, y + j, c, a);
}
function over(f, L) {
  for (let i = 0; i < N; i++) if (L[i] >= 0) f[i] = L[i];
}

// Light: scales what is already painted, so a lamp reveals texture instead of fogging it.
function shine(c, tint, k) {
  const v = lum(c) * 2.3 + 0.12;
  const ch = (n) => Math.min(255, lerp((c >> n) & 255, ((tint >> n) & 255) * v, k * 0.72) * (1 + k * 0.45));
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}
// Haze: screens a tint over what is painted.
function screen(c, tint, k) {
  const ch = (n) => { const v = (c >> n) & 255; return Math.round(v + ((255 - v) * ((tint >> n) & 255) * k) / 255); };
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}
// A pool of light in a few flat steps. squash < 1 lays it on the ground.
function pool(f, x, y, r, tint, k, op = shine, squash = 1, steps = 6) {
  const ry = r * squash;
  for (let j = Math.max(0, Math.ceil(y - ry)); j <= Math.min(H - 1, y + ry); j++) {
    for (let i = Math.max(0, Math.ceil(x - r)); i <= Math.min(W - 1, x + r); i++) {
      const d = 1 - Math.hypot((i - x) / r, (j - y) / ry) + (hash(i, j, 5) - 0.5) * 0.05;
      const v = Math.ceil(d * steps) / steps;
      const q = j * W + i;
      if (v > 0 && f[q] >= 0) f[q] = op(f[q], tint, k * v * v);
    }
  }
}

const art = (s) => s.trim().split("\n").map((r) => r.trim());
function sprite(f, x, y, rows, ink, flip = false, a = 1) {
  x = Math.round(x);
  y = Math.round(y);
  for (let j = 0; j < rows.length; j++) for (let i = 0; i < rows[j].length; i++) {
    const c = ink[rows[j][flip ? rows[j].length - 1 - i : i]];
    if (c != null) { if (a >= 1) put(f, x + i, y + j, c); else blend(f, x + i, y + j, c, a); }
  }
}
// Actor position on a timeline of [time, x, y] keys. Returns [x, y, dx, moving].
function trail(keys, p) {
  let i = 1;
  while (i < keys.length - 1 && p >= keys[i][0]) i++;
  const [t0, x0, y0] = keys[i - 1];
  const [t1, x1, y1] = keys[i];
  const u = clamp((p - t0) / (t1 - t0));
  return [lerp(x0, x1, u), lerp(y0, y1, u), Math.sign(x1 - x0), x0 !== x1 || y0 !== y1];
}

// ---------------------------------------------------------------- sky

function paintSky(r, horizon, seed, tear = 0.09) {
  const L = layer();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = y / horizon + (noise(x / 44, y / 1.3, seed) - 0.5) * tear + (noise(x / 13, y, seed + 1) - 0.5) * tear * 0.4;
    L[y * W + x] = pick(r, clamp(v, 0, 0.999));
  }
  return L;
}

function paintDisc(L, x, y, r, tones, halo, craters) {
  pool(L, x, y, r * 3.1, halo, 0.34, screen, 1, 5);
  pool(L, x, y, r * 1.7, halo, 0.3, screen, 1, 3);
  for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
    const d = Math.hypot(i, j) / (r + 0.3);
    if (d > 1) continue;
    let v = 1.1 - d * 0.55;
    if (craters) v -= noise(i / 5 + 9, j / 5 + 9, craters) > 0.57 ? 0.36 : 0;
    put(L, x + i, y + j, pick(tones, clamp(v, 0, 0.999)));
  }
}

// Stars breathe on whole cycles. Painted only where the sky layer is still visible.
function drawStars(f, p, seed, count, maxY, dim, bright, open = () => true) {
  for (let i = 0; i < count; i++) {
    const x = Math.floor(hash(i, 1, seed) * W);
    const y = Math.floor(hash(i, 2, seed) ** 1.5 * maxY);
    if (!open(x, y)) continue;
    const k = 0.5 + 0.5 * wave(p, 2 + (i % 5), hash(i, 3, seed));
    const big = i % 13 === 0;
    blend(f, x, y, bright, big ? 0.7 + 0.3 * k : 0.28 + 0.5 * k * hash(i, 4, seed));
    if (big) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) blend(f, x + dx, y + dy, dim, 0.25 + 0.5 * k);
  }
}

function drawMeteor(f, p, at0, x, y, dx, dy, c) {
  const a = (p - at0) / 0.026;
  if (a <= 0 || a >= 1) return;
  for (let k = 0; k < 26; k++) blend(f, x + dx * (a - k * 0.011), y + dy * (a - k * 0.011), c, Math.sin(Math.PI * a) * (1 - k / 26));
}

// ---------------------------------------------------------------- clouds

// A cloud is a heap of shaded puffs on a torn flat base. The cloud keeps its place while each puff
// swells on the windward side, drifts through it at about a pixel per second and thins out.
function heap(seed, w, h, count, loft = 1) {
  return Array.from({ length: count }, (_, j) => {
    const small = j / count > 0.42;
    const u = hash(j, 1, seed) * 2 - 1;
    const env = (1 - u * u) ** 0.6 * (0.5 + 0.5 * noise(u * 2.2 + 9, seed, 51));
    const r = h * (small ? 0.1 + 0.1 * hash(j, 3, seed) : 0.2 + 0.17 * hash(j, 3, seed)) * (0.6 + env * 0.55) + 1.4;
    const up = small ? (0.55 + 0.45 * hash(j, 2, seed)) * loft : hash(j, 2, seed) * 0.85;
    return [u * w * 0.5, -up * Math.max(0, h * env - r * (small ? 0.3 : 1)), r, (small ? 0.25 : 0) * h + (1 - up) * h * 0.4];
  });
}
const DRIFT = 40; // pixels a puff travels in its 36 seconds
function billow(slots, seed, count, loft = 1) {
  const clouds = slots.map(([x, y, w, h], i) => ({ x, y, h, puffs: heap(seed + i, w, h, Math.round(count * 1.3), loft) }));
  return (p) => clouds.map(({ x, y, h, puffs }, i) => ({
    x, y, h,
    puffs: puffs.map(([dx, dy, q, z], j) => {
      const u = frac(p + hash(j, 4, seed + i));
      return [dx + DRIFT * (0.5 - u), dy, q * smooth(0, 0.24, u) * (1 - smooth(0.76, 1, u)), z];
    }).filter((q) => q[2] > 0.7),
  }));
}
const zbuf = new Float32Array(N);
const tone = new Float32Array(N);
function drawCloud(f, c, r, sunX, alpha = 1, open = null) {
  let [x0, x1, y0] = [W, 0, H];
  for (const [dx, dy, q] of c.puffs) {
    x0 = Math.min(x0, c.x + dx - q); x1 = Math.max(x1, c.x + dx + q); y0 = Math.min(y0, c.y + dy - q);
  }
  x0 = clamp(Math.floor(x0), 0, W); x1 = clamp(Math.ceil(x1), 0, W - 1); y0 = clamp(Math.floor(y0), 0, H);
  const y1 = Math.min(H - 1, c.y + 2);
  for (let y = y0; y <= y1; y++) if (x1 >= x0) zbuf.fill(-1, y * W + x0, y * W + x1 + 1);
  let lx = clamp((sunX - c.x) / 110, -0.8, 0.8);
  const n = Math.hypot(lx, 0.72);
  lx /= n;
  const ly = -0.72 / n;
  for (const [dx, dy, q, pz] of c.puffs) {
    const cx = c.x + dx;
    const cy = c.y + dy;
    for (let y = Math.max(y0, Math.floor(cy - q)); y <= Math.min(y1, cy + q); y++) for (let x = Math.max(x0, Math.floor(cx - q)); x <= Math.min(x1, cx + q); x++) {
      const nx = (x + 0.5 - cx) / q;
      const ny = (y + 0.5 - cy) / q;
      const d = 1 - nx * nx - ny * ny;
      const i = y * W + x;
      const z = pz + Math.sqrt(Math.max(0, d)) * q;
      if (d <= 0 || z <= zbuf[i]) continue;
      zbuf[i] = z;
      const t = nx * lx + ny * ly + (noise((x - c.x + 500) / 4.4, (y - c.y + 300) / 3, 62) - 0.5) * 0.5;
      tone[i] = 0.2 + 0.44 * clamp((c.y - y) / c.h) + 0.36 * smooth(0.3, 0.8, t) - 0.13 * smooth(0.25, 0.9, -t);
    }
  }
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * W + x;
    if (zbuf[i] < 0 || (open && !open(i))) continue;
    if (y > c.y - 3 && noise((x - c.x + 400) / 6, y / 1.3, 61) < (y - c.y + 4) / 7) continue;
    f[i] = mix(f[i], pick(r, clamp(tone[i], 0, 0.999)), alpha);
  }
}

// ---------------------------------------------------------------- terrain

// One crag: a jagged pillar with a lit plane, a shadow plane and a zigzag ridge between them, cut
// into flat facets with bedding ledges. Layered back to front, crags build a cliff.
function crag(L, r, { l, rr, bl, br, top, base, seed, ridge = 0.45, slope = 0.2, bright = 0, dip = 0.2, grain = 1 }) {
  const mid = lerp(l, rr, ridge);
  const tip = lerp(bl, br, ridge + 0.1);
  for (let x = Math.floor(Math.min(l, bl) - 5); x <= Math.max(rr, br) + 5; x++) {
    const crown = top + Math.abs(x - mid) * slope + (jag(x / 5, seed) + 0.5) * 2;
    const foot = base - Math.max(0, Math.abs(x - tip) - 0.8) * 1.5 + jag(x / 1.7, seed + 12) * 1.6;
    for (let y = Math.max(0, Math.round(crown)); y <= foot; y++) {
      const t = clamp((y - top) / (base - top));
      const e = t ** 0.8;
      const xl = lerp(l, bl, e) + jag(y / 6, seed + 1) * 2.4 + jag(y / 2.6, seed + 2);
      const xr = lerp(rr, br, e) + jag(y / 5, seed + 3) * 2.4 + jag(y / 2.6, seed + 4);
      if (x < xl || x > xr) continue;
      const zig = lerp(xl, xr, ridge + 0.1 * jag(y / 8, seed + 5)) + jag(y / 3.5, seed + 6) * 1.6;
      const lit = x > zig;
      const [id, crack] = facet((x + y * 0.36) / (8.5 * grain), (y - x * 0.22) / (13 * grain), seed + 7);
      const [id2] = facet((x - y * 0.25) / 3.4, y / 4.6, seed + 8);
      let v = (lit ? 0.62 - (0.2 * (x - zig)) / (xr - zig + 1) : 0.27) + (id - 0.5) * (lit ? 0.3 : 0.2) + (id2 - 0.5) * 0.14 + bright + 0.1 - 0.22 * t;
      if (crack < 0.06) v -= 0.14;
      const bed = frac((y - x * dip + jag(x / 9, 199) * 2) / 12.5);
      if (bed < 0.08) v += 0.14; else if (bed > 0.92) v -= 0.1;
      if (y - crown < 2) v += lit ? 0.24 : 0.13; else if (x - zig >= 0 && x - zig < 1.3) v += 0.16;
      if (x - xl < 1.5) v -= 0.12;
      put(L, x, y, pick(r, clamp(v, 0, 0.999)));
    }
  }
}

// Turf between a top line and a ragged front edge, brushed in horizontal clusters.
function turf(L, r, x0, x1, topAt, edgeAt, seed, bright = 0) {
  for (let x = x0; x <= x1; x++) {
    const y0 = Math.round(topAt(x) + jag(x / 3, seed) * 0.7);
    const y1 = Math.round(edgeAt(x) + hash(x >> 1, 3, seed) * 3 + jag(x / 6, seed + 1) * 1.4);
    for (let y = y0; y <= y1; y++) {
      const t = (y - y0) / Math.max(1, y1 - y0);
      let v = 0.72 - t * 0.38 + (noise(x / 7, y / 2, seed + 2) - 0.5) * 0.5 + (noise(x / 2.6, y / 1.5, seed + 3) - 0.5) * 0.2 + bright;
      if (y === y0) v += 0.18;
      if (y >= y1 - 1) v -= 0.26;
      put(L, x, y, pick(r, clamp(v, 0, 0.999)));
    }
  }
}

// ---------------------------------------------------------------- hand-shaped edges

// A drawn contour: offsets at even stations along an edge. Every call site lists its own slumps and
// bumps, so no two eaves, beams, walls or drifts share a ruler line.
const hand = (...v) => (u) => {
  const q = clamp(u) * (v.length - 1);
  const i = Math.min(v.length - 2, Math.floor(q));
  return lerp(v[i], v[i + 1], q - i);
};
const flat = () => 0;

// A hewn timber. bow bends its axis and girth thickens or wears it, both along its length.
function timber(L, r, x0, y0, x1, y1, w, bow = flat, girth = flat, seed = 1) {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.5);
  const steep = Math.abs(y1 - y0) > Math.abs(x1 - x0);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = Math.round(lerp(x0, x1, t) + (steep ? bow(t) : 0));
    const y = Math.round(lerp(y0, y1, t) + (steep ? 0 : bow(t)));
    const g = Math.max(1, Math.round(w + girth(t)));
    for (let k = 0; k < g; k++) {
      const v = (g === 1 ? 0.6 : 0.86 - (0.68 * k) / (g - 1)) - (hash(k, (steep ? y : x) >> 2, seed) > 0.8 ? 0.16 : 0);
      put(L, steep ? x + k : x, steep ? y : y + k, pick(r, clamp(v, 0, 0.999)));
    }
  }
}

// Overlapping shingles on the surface surf(u, v) -> [x, y], v = 0 at the ridge and 1 at the eave.
// Courses go on from the eave up. Each shingle has its own width and slip, so the eave ends ragged.
function shingles(L, r, surf, len, rise, courses, seed, lit = 0.8) {
  for (let c = courses - 1; c >= 0; c--) for (let k = 0, u = (-(c % 2) * 2) / len; u < 1; k++) {
    const wide = [4, 3, 5, 3, 4, 2.6][(k + c * 2) % 6] / len;
    const end = (c + 1 + [0.1, 0.5, 0, 0.3, 0.75, 0.15, 0.45][(k * 3 + c) % 7]) / courses;
    const tone = lit - (0.28 * c) / courses + (hash(k, c, seed) - 0.5) * 0.3;
    for (let a = Math.max(0, u); a < Math.min(1.001, u + wide); a += 0.5 / len) for (let v = c / courses; v <= end; v += 0.5 / rise) {
      const [x, y] = surf(a, v);
      put(L, x, y, pick(r, clamp(tone - (v > end - 1 / rise ? 0.26 : 0) - (a - u < 1 / len ? 0.13 : 0), 0, 0.999)));
    }
    u += wide;
  }
}

// Rubble masonry. Course heights and stone widths repeat from the lists; each stone rides its course a
// pixel high or low and has knocked-off corners. Returns a tone offset, strongly negative in joints.
function rubble(x, y, heights, widths, seed) {
  let row = 0;
  let v = Math.max(0, y);
  while (v >= heights[row % heights.length]) { v -= heights[row % heights.length]; row++; }
  let col = 0;
  let u = x + ((row * 5) % 9);
  const wide = () => widths[(col + row * 3) % widths.length];
  while (u >= wide()) { u -= wide(); col++; }
  const low = hash(col, row, seed) > 0.55 ? 1 : 0;
  if (v < low) return -0.06;
  if (v < low + 1 || u < 1 || (v < low + 2 && (u < 2 || u >= wide() - 1))) return -0.26;
  return (hash(col, row, seed + 1) - 0.5) * 0.3 + (v < low + 2 ? 0.1 : 0) - (v >= heights[row % heights.length] - 1 ? 0.07 : 0);
}

// A dry-stone wall laid stone by stone. Where heightAt drops, the upper courses are missing.
function drystone(L, r, x0, x1, baseAt, heightAt, size, seed) {
  const rise = Math.max(1, size * 0.72);
  for (let x = x0; x <= x1; x++) for (let j = 0; j < heightAt(x) - 1; j++) put(L, x, baseAt(x) - j, r[0]);
  for (let row = 0; row < 8; row++) for (let x = x0 - (row % 2) * size * 0.7, k = 0; x < x1; k++) {
    const w = size * [1.7, 1.1, 2.1, 1.3, 0.9, 1.8, 1.4][(k + row * 2) % 7];
    const cx = x + w / 2;
    if ((row + 0.55) * rise <= heightAt(cx)) {
      const y = Math.round(baseAt(cx) - row * rise + (size > 2.4 ? [0, 0.7, 0, -0.6, 0.3][(k + row) % 5] : 0));
      const n = Math.max(1, Math.round(rise));
      const tone = 0.52 + (hash(k, row, seed) - 0.5) * 0.44 + row * 0.05;
      for (let j = 0; j < n; j++) for (let i = 0; i < Math.round(w); i++) {
        const corner = n > 1 && (i === 0 || i === Math.round(w) - 1) && (j === 0 || j === n - 1);
        if (!corner) put(L, x + i, y - j, pick(r, clamp(tone + (j === n - 1 ? 0.2 : 0) - (j === 0 && n > 1 ? 0.22 : 0) - (i === Math.round(w) - 1 ? 0.12 : 0), 0, 0.999)));
      }
    }
    x += w;
  }
}

// Growth or drift against the foot of a wall: heights lists the climb per column, and a short shadow
// settles the object on the ground.
function rooted(L, r, shade, x0, x1, yAt, heights) {
  for (let x = x0; x <= x1; x++) {
    const y = Math.round(yAt(x));
    const n = heights[(x - x0) % heights.length];
    blend(L, x, y + 1, shade, 0.36);
    blend(L, x + 1, y + 2, shade, 0.18);
    for (let k = 0; k < n; k++) put(L, x, y - k, pick(r, 0.42 + 0.2 * k));
  }
}

// Snow heaped along a ledge: rise lifts the crest, hang drops the lip. Negative values leave it bare.
function heaped(L, P, x0, x1, yAt, rise, hang) {
  for (let x = x0; x <= x1; x++) {
    const u = (x - x0) / (x1 - x0);
    const a = Math.round(yAt(x) - rise(u));
    const b = Math.round(yAt(x) + hang(u));
    for (let y = a; y <= b; y++) put(L, x, y, P.snow[y === a ? 7 : y === b ? 2 : y === b - 1 ? 4 : 6]);
  }
}

// ---------------------------------------------------------------- plants

// A crown of overlapping leafy lobes [x, y, rx, ry]. Each lobe is lit on the sun side, dark below and
// broken into leaf-sized flecks with a ragged silhouette. Later lobes sit in front.
function crown(L, r, lobes, seed, lx = 0.6, bright = 0, fleck = 1, dots = null) {
  const y0 = Math.min(...lobes.map((q) => q[1] - q[3]));
  const y1 = Math.max(...lobes.map((q) => q[1] + q[3]));
  for (const [k, [cx, cy, rx, ry]] of lobes.entries()) {
    for (let y = Math.floor(cy - ry - 2); y <= cy + ry + 2; y++) for (let x = Math.floor(cx - rx - 2); x <= cx + rx + 2; x++) {
      const nx = (x - cx) / rx;
      const ny = (y - cy) / ry;
      const edge = 1 - nx * nx - ny * ny + (noise(x / 2.1, y / 1.8, seed + k) - 0.5) * 0.62;
      if (edge < 0.04) continue;
      const [id, gap] = facet(x / (3.2 * fleck), y / (2.1 * fleck), seed + 31);
      const g = (y - y0) / (y1 - y0);
      let v = 0.47 + 0.3 * (nx * lx - ny * 0.85) + (id - 0.5) * 0.36 - 0.16 * g + bright;
      if (edge < 0.2) v -= ny > 0 ? 0.13 : -0.05;
      if (gap < 0.1) v -= 0.08;
      put(L, x, y, pick(r, clamp(v, 0, 0.999)));
    }
  }
  if (dots) for (let i = 0; i < dots.n; i++) {
    const [cx, cy, rx, ry] = lobes[i % lobes.length];
    const a = hash(i, 1, seed + 40) * TAU;
    const d = 0.25 + 0.6 * hash(i, 2, seed + 40);
    const x = Math.round(cx + Math.cos(a) * rx * d);
    const y = Math.round(cy + Math.sin(a) * ry * d);
    if (dots.big) { put(L, x, y, dots.c[1]); put(L, x + 1, y, dots.c[1]); put(L, x, y + 1, dots.c[0]); put(L, x + 1, y + 1, dots.c[0]); put(L, x + 1, y - 1, dots.c[2]); } else { put(L, x, y, dots.c[1]); if (dots.pair) put(L, x, y + 1, dots.c[0]); }
  }
}

// A trunk or limb: tapered, streaked bark, lit from the side given by lx.
function limb(L, r, x0, y0, x1, y1, w0, w1, bend, seed, lx = 1, girth = flat) {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.6);
  const steep = Math.abs(y1 - y0) > Math.abs(x1 - x0);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const cx = lerp(x0, x1, t) + Math.sin(Math.PI * t) * (steep ? bend : 0);
    const cy = lerp(y0, y1, t) + Math.sin(Math.PI * t) * (steep ? 0 : bend);
    const w = lerp(w0, w1, t) + jag((steep ? cy : cx) / 5, seed) * 0.6 + girth(t);
    for (let k = -Math.ceil(w); k <= Math.ceil(w); k++) {
      if (Math.abs(k) > w) continue;
      const u = k / (w + 0.01);
      const along = steep ? cy : cx;
      const streak = noise(k * 0.85 + Math.sin(along / 9) * 0.8, along / 8, seed + 3);
      let v = 0.44 + (steep ? u * lx * 0.34 : -u * 0.36) + (streak - 0.5) * 0.55;
      if (noise(k / 1.6 + 20, along / 3.4, seed + 5) > 0.8) v -= 0.18;
      put(L, steep ? cx + k : cx, steep ? cy : cy + k, pick(r, clamp(v, 0, 0.999)));
    }
  }
}

// Copies a prepainted layer with a smooth wind displacement, so leaves ripple as a gust passes.
function drawSway(f, L, [x0, y0, x1, y1], shift) {
  for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) {
    const [dx, dy] = shift(x, y);
    const sx = clamp(Math.round(x - dx), 0, W - 1);
    const sy = clamp(Math.round(y - dy), 0, H - 1);
    const c = L[sy * W + sx];
    if (c >= 0) f[y * W + x] = c;
  }
}

// Wind strength at x: a base breeze plus gust fronts that cross the scene on whole cycles.
const gust = (p, x, ph = 0) => 0.55 + 0.32 * wave(p, 4, -x / 230 + ph * 0.1) + 0.2 * wave(p, 9, -x / 95 + ph * 0.3);

function drawTuft(f, r, x, y, h, n, seed, p, lean = 1) {
  const g = gust(p, x, hash(x, y, seed)) * lean;
  for (let b = 0; b < n; b++) {
    const bh = h * (0.55 + 0.45 * hash(b, x, seed));
    const off = b - (n - 1) / 2;
    for (let k = 0; k < bh; k++) {
      const u = k / bh;
      put(f, x + off * 1.3 + off * 0.18 * k + g * u * u * h * 0.5, y - k, r[clamp(Math.round(1 + u * (r.length - 2.4)) + (b & 1), 0, r.length - 1)]);
    }
  }
}

const HEADS = {
  daisy: art(`
    .w.w.
    wwwww
    .wyw.
    wwyww
    .s.s.`),
  poppy: art(`
    .hh..
    hrrr.
    rrkrr
    .rrs.`),
  spike: art(`
    .h.
    .r.
    hrs
    rrs
    hrs
    rrs
    .s.`),
  cup: art(`
    h.h
    rhr
    rrs
    .s.`),
  star: art(`
    .r.h.
    rhyhr
    .ryr.
    r.s.r`),
};
// q = { x, y, h, kind, ink, seed }
function drawFlower(f, green, q, p, lean = 1) {
  const g = gust(p, q.x, q.seed) * lean;
  const top = Math.round(g * q.h * 0.32);
  for (let k = 0; k < q.h; k++) {
    const u = k / q.h;
    put(f, q.x + top * u * u, q.y - k, green[u > 0.5 ? 3 : 2]);
  }
  put(f, q.x - 1, q.y - 2, green[3]);
  put(f, q.x + 1, q.y - 3, green[4]);
  const head = HEADS[q.kind];
  sprite(f, q.x + top - (head[0].length >> 1), q.y - q.h - head.length + 1, head, q.ink);
}

// Rising smoke: soft puffs that grow, drift downwind and thin out. rise and drift are in pixels.
function drawSmoke(f, p, x, y, tones, { n = 9, cycles = 4, rise = 26, drift = 16, r0 = 1, r1 = 3.6, a = 0.6, seed = 1 } = {}) {
  for (let i = 0; i < n; i++) {
    const t = frac(p * cycles + i / n);
    const cx = x + drift * t ** 1.4 + wave(p, 3, t * 1.3 + seed * 0.2) * 1.6 * t;
    const cy = y - rise * t ** 0.85;
    const r = lerp(r0, r1, t);
    const k = a * (1 - t) ** 1.2 * smooth(0, 0.08, t);
    for (let j = -Math.ceil(r); j <= r; j++) for (let q = -Math.ceil(r); q <= r; q++) {
      const d = (q * q + j * j) / (r * r + 0.4);
      if (d <= 1) blend(f, cx + q, cy + j, pick(tones, clamp(0.5 + (q - j) / (r + 1) * 0.35)), k * (d > 0.6 ? 0.6 : 1));
    }
  }
}

// Broad patches of light or shade that glide over the ground. Calls paint(index, strength > 0.56).
function drift(f, y0, y1, p, seed, paint) {
  const a = 0.3 * Math.cos(TAU * p) + 20;
  const b = 0.3 * Math.sin(TAU * p) + 20;
  for (let y = y0; y < y1; y += 2) for (let x = 0; x < W; x += 4) {
    const m = noise(x / 74 - a, y / 26 + b, seed);
    if (m > 0.56) for (let j = 0; j < 2; j++) for (let i = 0; i < 4; i++) if (f[(y + j) * W + x + i] >= 0) paint((y + j) * W + x + i, m);
  }
}

// Birds: [wing up, wing level, wing down], cycled smoothly.
const WINGS = [
  art(`
    k...k
    .k.k.
    ..k..`),
  art(`
    .....
    kk.kk
    ..k..`),
  art(`
    .....
    ..k..
    kk.kk`),
];
function drawBird(f, x, y, c, p, rate, ph, a = 1) {
  const t = frac(p * rate + ph);
  sprite(f, x - 2, y - 1, WINGS[t < 0.3 ? 0 : t < 0.5 || t > 0.85 ? 1 : 2], { k: c }, false, a);
}

// ================================================================ Amber Orchard

const AMBER = {
  light: {
    sky: ramp("c3b2c6 cfb8c4 dcbfc0 e7c7bc f0d0ba f6d9b9 fae1ba fde9c0 fff0cb"),
    disc: ramp("ffe6a4 fff0c0 fffbe6"), halo: 0xffd98a,
    cloud: ramp("c79aa8 d9adad e8c1b0 f5d5b6 fde6c4 fff5de"), cloudA: 0.92,
    ridges: [ramp("cfa6ab d9b1ae e2bdb2 ecc9b6"), ramp("bf9299 cba19f d8b0a4 e5c1aa"), ramp("ab7f80 ba8f85 cba189 dcb690 ecca9b")],
    field: ramp("9c8a52 b3a05c c7b268 d9c477 e8d48a f3e2a4"),
    ground: ramp("584f3a 6f6740 877f47 a2964f baa95a cfbb69 e2ce80 f1e09d"),
    stone: ramp("5a4752 77606a 957d79 b59c88 d2ba99 ead6b2"),
    dirt: ramp("8c6852 a88062 c39c74 d9b689 ebcda0 f8e2bb"),
    leaves: [ramp("5a2b30 7c3533 a44a34 c86636 e4873a f3aa4b fbcd70 ffe9a4"), ramp("6b3a2a 8d4f2c b06c30 d08d38 e8af48 f6cb62 fde28a fff3b8"), ramp("4d2130 6e2834 94333a b94a3f d66a48 ea8f58 f6b578 ffd9a0"), ramp("4a4630 646038 837c40 a2984a bfb258 d7c96c ead98a f8ebb0")],
    bark: ramp("35222e 4a2f36 65423f 85594a a87758 c9996d e8c08c"),
    grass: ramp("4e4a34 69663a 868042 a6994c c4b45c dfce7a f3e6a6"),
    fruit: ramp("8e2b30 c63f38 f08a62"), shade: 0x4b3550, shadeA: 0.34,
    aster: inks({ h: "cda7dc", r: "9470b8", s: "6d4f94", y: "f4c65a" }), gold: inks({ h: "ffe58e", r: "f0b63e", s: "b97a2c", k: "8e5a28" }),
    daisy: inks({ w: "fff6e2", s: "d8c3b4", y: "e9a43b" }), bird: 0x6b4a56, mist: 0xffe2bd, smoke: ramp("d9b8b2 ecd2c1 fbeada"),
  },
  dark: {
    sky: ramp("0c1030 11153d 171b4b 1f225a 2a2a68 383275 4b3c7e 634783 7f5484 9b6386"),
    disc: ramp("e3b98a f7d9a0 ffedc0"), halo: 0xb98ab0,
    cloud: ramp("2b2a5c 393468 4d4076 6a5085 906790 bd8898"), cloudA: 0.88,
    ridges: [ramp("3a3268 443a70 524478 654f80"), ramp("2f2a5a 3a3265 483b70 5e4a7c"), ramp("26234c 302a58 3e3464 524270 6e557e")],
    field: ramp("2a2b50 343459 414063 514d6e 656079 7f7788"),
    ground: ramp("11152f 181e3e 21294c 2d355b 3e436a 55547a 72698b 988ca1"),
    stone: ramp("171830 222340 323253 48466a 66607f 8c829a"),
    dirt: ramp("302d50 403b60 534c72 6b6186 877a9b a99bb2"),
    leaves: [ramp("171430 241a3c 38234a 552f54 773e58 9c5558 c27a62 e6ab7e"), ramp("1a1933 28213f 402c4a 603d51 845553 a97558 cb9a6a e8c48c"), ramp("16122c 231638 391d45 57264d 783352 994a57 ba6b62 dc9b80"), ramp("131a30 1b263b 283548 3b4854 535d5e 717568 96927a bfb594")],
    bark: ramp("0e0e22 16142e 221c3b 33294a 4a395a 69506c 94758a"),
    grass: ramp("11152a 192037 242d46 343c54 4a4f64 676878 8f8b92"),
    fruit: ramp("45182f 7c2b40 bf5f58"), shade: 0x0a0a20, shadeA: 0.42,
    aster: inks({ h: "9d92d0", r: "6a62a6", s: "443f78", y: "b99a70" }), gold: inks({ h: "bba680", r: "86705f", s: "55485a", k: "40364c" }),
    daisy: inks({ w: "c9c6dc", s: "7d7a9e", y: "b08a62" }), bird: 0x0c0d24, mist: 0x8d6a9c, smoke: ramp("4a4270 6d5c86 8f7a99"),
  },
};

const BARN = art(`
  ......rr..............
  .....rRrr......ddd....
  ....rRwRRdddd.dDDDdd..
  ....rwkkwRDDDDDDDDDDd.
  ...rRwwwwRddDDDDdddDD.
  ..rRbbbbbbRDDDddDDDDDd
  .rrbbbbbbbbRdDDDDDddDd
  .rRbbbbbbbbbrDDDgDDDgd
  ..bbbbbbbbbbcgg.gggg.g
  ..bwwwwwwwwbccCcCccCc.
  ..bwbbwwbbwbcCclLcCcCc
  ..bwwbwwbwwbcCclLcCcC.
  ..bwbwwwwbwbccCcCccCcc
  .bbwwbwwbwwbbcccCcccc.
  .b.b..bb..bbb.cc..c...`);
const FARMHOUSE = art(`
  ...kk...........
  ..kqq...tt......
  ...qqtttTTttt...
  ..tTqTTTTTTTTt..
  .tTTTttTTTTttTt.
  .TTTTTTTttTTTTTt
  tttt.ttTttt.tttt
  .wwwwwwwtwwwWWs.
  .wllwwddwwllwWs.
  .wllwWddwwllwWs.
  .wwwwwddwwwwWWs.
  ..ss.sssssss.ss.`);
const FOX = [art(`
  ...............o..o
  ...............oooo
  ww.............okooo
  wooo...oooooooooowwk
  .oooo.oooooooooooww.
  ..oooooooooooooww...
  ....ooooooooowww....
  ....oo.owwww.oo.....
  ...oo.........oo....
  ...k...........k....`), art(`
  ...............o..o
  ...............oooo
  .w.............okooo
  wwoo...oooooooooowwk
  wooooooooooooooooww.
  ..oooooooooooooww...
  ....ooooooooowww....
  ....oo.owwww.oo.....
  .....oo......oo.....
  .....k.......k......`), art(`
  ...............o..o
  ...............oooo
  ww.............okooo
  wooo...oooooooooowwk
  .oooo.oooooooooooww.
  ..oooooooooooooww...
  ....ooooooooowww....
  .....ooowwwwooo.....
  ......ooo..oo.......
  .......k...k........`)];
const FOX_SIT = art(`
  ......o..o.
  ......oooo.
  ......okooo
  ......ooowk
  .....ooww..
  ....ooowww.
  ...ooooww..
  ww.ooooow..
  wooooooo...
  .ooookok...`);
const SQUIRREL = [art(`
  .tt.....s.
  tTTt...sss
  tTt...sskSk
  tT.sssssSS.
  tTsssssSS..
  .tsss.ss...
  ..k....k...`), art(`
  .tt.....s.
  tTTt...sss
  tTt...sskSk
  .Ttsssssss.
  .Tsssssss..
  ...sskss...
  ....k.k....`)];
const SQUIRREL_SIT = art(`
  .tTt..s.
  tTTT.sss
  tTT.sskSk
  tTt.ssSS.
  .TtsssSaa
  .tTsssSaa
  ..tsssS.
  ...sskk.`);
const HEDGEHOG = [art(`
  ...hHh....
  .hHhHhHh..
  hHhHhHhHb.
  HhHhHhHbkb
  hHhHhHbbbk
  .b.b..b.b.`), art(`
  ...hHh....
  .hHhHhHh..
  hHhHhHhHb.
  HhHhHhHbkb
  hHhHhHbbbk
  ..b.b.bb..`)];
const OWL = [art(`
  o.....o
  ooooooo
  oyKoKyo
  oyyoyyo
  .oowoo.
  oBbBbBo
  oBBbBBo
  .oBBBo.
  ..k.k..`), art(`
  o.....o
  ooooooo
  ooooooo
  okkokko
  .oowoo.
  oBbBbBo
  oBBbBBo
  .oBBBo.
  ..k.k..`)];
const CRATE = art(`
  ...rRr.rRf..
  .rRfRrfRrRf.
  WWWWWW.rRrR.
  WkwwwWWWWWWW
  WkkkkwwwwwkW
  .WWWWkkkkkkw
  WWwwwWWWWWWw
  wkkkkwwwwwkw
  wWWwwkkkkkw.
  .kkwwwwwwwkk`);
const STUMP = art(`
  ..WWWWWWW..
  .WfwfffwfW.
  .wWWWWWWWk.
  .wkwwwkwwk.
  .wkwwkwwkk.
  .wwwkkwwkk.
  wwkwwwkwwkk
  wk.wkk.kwkk`);
const BASKET = art(`
  ...hhhhh...
  ..h.....h..
  .h.......h.
  .hrRrfRrRh.
  WrRfRrRfRrW
  wWwWwWwWwWk
  .wWwWwWwWk.
  .WwWwWwWwk.
  ..kkkkkkk..`);
const PUMPKIN = art(`
  ....gg...
  .poPgoPp.
  pooPooPop
  poPPooPop
  poPooopop
  .ppopopp.`);
const MUSHROOM = art(`
  .rrr.
  rwrrw
  .sss.
  ..s..`);

// Crates and windfalls: [x, y, sprite].
const PROPS = [[61, 176, CRATE], [55, 185, CRATE], [68, 187, CRATE], [118, 191, BASKET], [292, 191, STUMP], [308, 189, BASKET], [314, 199, PUMPKIN], [303, 202, PUMPKIN], [274, 196, CRATE]];
// Each terrace has settled in its own places.
const SETTLE = [flat, hand(0, 0.8, -0.5, 0.4, 0, -0.6, 0.5), hand(0, 1, -0.8, 1, -0.6, 1.2, 0, -0.6), hand(0, -1.2, 1, 1.6, -0.8, 0.4, -1.4, 1.2, 0), hand(0.6, -1.2, 1.8, 0.4, -1.6, 0, 1.4, -1.2, 1.2, 0.2), hand(0, 1.6, -0.8, -1.8, 1.2, 0.6, -1.4, 1.8, 0.2, -1)];
const HILL_EDGES = [[95, -5], [102, -5], [112, -4], [126, -1], [145, 4], [170, 9]].map(([y, bend], k) => (x) => {
  const u = (x - 208) / 190;
  return y + bend * u * u + SETTLE[k](x / W) + jag(x / (9 + k * 4), 700 + k) * (0.5 + k * 0.28);
});
// Height of each dry-stone wall along the slope. Dips are places where stones have come down.
const WALLS = [flat, hand(1, 1, 0, 1, 1.4, 0, 1, 1, 0, 0, 1.4, 1, 0, 1), hand(2, 1, 2.4, 2, 0, 1.6, 2.6, 2, 1, 0, 2, 2.6, 1.4, 0, 2, 2),
  hand(3, 3.6, 2, 1, 3.4, 4, 3, 0.8, 2.4, 3.8, 3, 1.6, 0, 2.6, 4, 3.4, 2, 3.2), hand(5, 4.6, 6.4, 5.4, 3.4, 2.6, 4.6, 5.8, 6.4, 5, 5.4, 4, 2.8, 5, 6.4, 5.8, 3.4, 5.2, 6),
  hand(7, 8.6, 6.6, 7.6, 9, 6.6, 4.4, 3.6, 6, 8.4, 7.4, 8, 9.2, 7.4, 5, 3.8, 6.2, 8.4, 7.2, 8.8, 6.4)];
const LANE_X = spline([[84, 200], [98, 203], [108, 206], [120, 216], [133, 230], [146, 238], [158, 235], [170, 222], [184, 207], [200, 199], [217, 195]]);
const LANE_W = path([[92, 1], [104, 2], [118, 4], [134, 7], [150, 10], [168, 15], [188, 23], [216, 36]]);
const onLane = (x, y, pad = 0) => Math.abs(x - LANE_X(y)) < LANE_W(y) + pad;

function fruitTree(L, P, x, y, s, kind, seed) {
  // Shadow falls toward the viewer because the sun sits low behind the hills.
  for (let j = -1; j <= s * 0.42; j++) for (let i = -s * 1.15; i <= s * 0.95; i++) {
    const d = ((i + j * 0.5) / (s * 1.05)) ** 2 + ((j - s * 0.12) / (s * 0.34)) ** 2;
    if (d < 1 - 0.3 * noise((x + i) / 2, (y + j) / 1.2, seed)) blend(L, x + i, y + j, P.shade, P.shadeA);
  }
  // Windfall leaves under the crown.
  for (let i = 0; i < s * 2.2; i++) put(L, x + (hash(i, 1, seed) - 0.5) * s * 2.5, y + (hash(i, 2, seed) - 0.15) * s * 0.42, P.leaves[kind][2 + (i % 4)]);
  const w = Math.max(0.6, s * 0.11);
  limb(L, P.bark, x, y + 1, x + s * 0.05, y - s * 0.72, w * 1.25, w * 0.8, s * 0.05, seed, 0.8);
  if (s > 8) {
    limb(L, P.bark, x, y - s * 0.5, x - s * 0.5, y - s * 1.0, w * 0.7, 0.4, 0, seed + 1, 0.8);
    limb(L, P.bark, x, y - s * 0.5, x + s * 0.5, y - s * 1.0, w * 0.7, 0.4, 0, seed + 2, 0.8);
  }
  const j = (n) => (hash(n, 9, seed) - 0.5) * 0.22;
  const lobes = s < 6 ? [[0, -1.35, 0.8, 0.6], [-0.45, -1, 0.7, 0.5], [0.45, -1.02, 0.66, 0.5], [0, -0.85, 0.7, 0.42]]
    : [[-0.15, -1.62, 0.62, 0.42], [0.42, -1.42, 0.6, 0.42], [-0.62, -1.3, 0.58, 0.42], [0.72, -1.0, 0.5, 0.36], [-0.78, -0.92, 0.46, 0.34], [0.02, -1.08, 0.72, 0.42], [0.38, -0.8, 0.5, 0.3], [-0.4, -0.78, 0.5, 0.28]];
  crown(L, P.leaves[kind], lobes.map(([a, b, c, d], n) => [x + (a + j(n)) * s, y + (b + j(n + 20)) * s, c * s, d * s]), seed, 0.5, 0, s < 9 ? 0.7 : 1,
    s > 6 ? { n: s > 14 ? 13 : 7, c: P.fruit, pair: s > 12 } : null);
}

const amberCache = {};
function amberScene(mode) {
  if (amberCache[mode]) return amberCache[mode];
  const P = AMBER[mode];
  const night = mode === "dark";
  const sky = paintSky(P.sky, 100, 11);
  paintDisc(sky, 260, 56, 19, P.disc, P.halo, night ? 61 : 0);

  // Three ridges with lit flanks, seen through thickening haze.
  const far = layer();
  const tops = [
    path([[0, 78], [28, 70], [58, 58], [84, 64], [112, 74], [150, 79], [184, 76], [222, 84], [262, 80], [300, 70], [334, 62], [360, 66], [384, 73]]),
    path([[0, 72], [22, 76], [60, 82], [96, 80], [128, 86], [170, 83], [206, 89], [250, 87], [290, 82], [326, 78], [356, 72], [384, 77]]),
    path([[0, 90], [40, 86], [90, 91], [140, 89], [190, 94], [236, 93], [280, 89], [330, 90], [384, 85]]),
  ];
  for (const [k, top] of tops.entries()) for (let x = 0; x < W; x++) {
    const crest = Math.round(top(x) + jag(x / 7, 20 + k) * 1.6 + jag(x / 2.5, 30 + k) * 0.6);
    const sunward = clamp((top(x - 6) - top(x + 6)) * (x < 260 ? 1 : -1) / 12, -1, 1);
    for (let y = crest; y < 112; y++) {
      const [id] = facet((x + (y - crest) * (x < 260 ? 0.9 : -0.9)) / 9, y / 13, 40 + k);
      let v = 0.42 + sunward * 0.12 + (id - 0.5) * 0.5 + (y - crest) / 44 + (noise(x / 9, y / 1.4, 50 + k) - 0.5) * 0.16;
      if (y === crest) v += 0.22;
      put(far, x, y, pick(P.ridges[k], clamp(v, 0, 0.999)));
    }
  }

  // Terraced slopes: brushed grass, dry-stone walls, rows of fruit trees, then the lane.
  const land = layer();
  for (let k = 0; k < 6; k++) {
    const top = HILL_EDGES[k];
    const next = HILL_EDGES[k + 1] ?? (() => H + 14);
    const r = k < 2 ? P.field : P.ground;
    const wall = [0, 1, 2, 3, 5, 7][k];
    for (let x = 0; x < W; x++) {
      const y0 = Math.round(top(x));
      const y1 = Math.min(H, Math.round(next(x)) + 8);
      const px = Math.max(1.4, k * 1.5);
      for (let y = y0; y < y1; y++) {
        const t = (y - y0) / Math.max(4, next(x) - y0);
        let v = 0.7 - 0.24 * t + (noise(x / (px * 3.2), y / (0.8 + k * 0.32), 70 + k) - 0.5) * 0.44 + (noise(x / px, y / 1.1, 80 + k) - 0.5) * 0.24;
        v += 0.12 * smooth(150, 20, Math.abs(x - 262)) - (night ? 0.1 : 0.06) * (k > 3 ? 1 : 0);
        if (y === y0) v += 0.16;
        put(land, x, y, pick(r, clamp(v, 0, 0.999)));
        // Leaf litter gathers in drifts.
        if (k > 1 && noise(x / 15, y / 5, 90) > 0.56 && hash(x, y, 91) > 0.83) put(land, x, y, P.leaves[Math.floor(hash(x, y, 92) * 3)][(night ? 2 : 3) + Math.floor(hash(x, y, 93) * (night ? 3 : 4))]);
      }
    }
    // Stones first, then grass that spills over the coping and climbs the foot.
    if (wall) {
      const height = (x) => { const d = Math.abs(x - LANE_X(top(x))) - LANE_W(top(x)); return WALLS[k](x / W) * (d < 2 ? 0 : d < 6 ? 0.35 : d < 11 ? 0.7 : 1); };
      drystone(land, P.stone, 0, W - 1, (x) => Math.round(top(x)) + wall, height, 1.1 + k * 0.5, 95 + k);
      for (let x = 0; x < W; x++) {
        const y = Math.round(top(x)) + wall;
        const h = height(x);
        if (h > 1) blend(land, x, y + 1, P.shade, P.shadeA);
        if (k < 3 || h < 1) continue;
        if (noise(x / 5, k, 97) > 0.62) for (let j = 0; j < 1 + hash(x, k, 98) * k * 0.7; j++) put(land, x, y - h + j, pick(P.grass, 0.78 - j * 0.16));
        if (noise(x / 4, k, 99) > 0.62) for (let j = 0; j < 1 + hash(x, k, 96) * k * 0.6; j++) put(land, x, y - j, pick(P.grass, 0.4 + j * 0.16));
      }
    }
  }
  // The farm at the head of the lane.
  const wood = night ? inks({ r: "8d6a86", R: "5a3f64", d: "332748", D: "453459", w: "b7a3b4", b: "6b2f4a", g: "2a1f3a", c: "4c2440", C: "592a46", l: "ffc56a", L: "ffe08c", k: "ffcf74", q: "5c4660", t: "2d2b50", T: "3f3b66", W: "8c80a4", s: "5d5680" })
    : inks({ r: "f8e0c0", R: "d8a58e", d: "7f5560", D: "a5757a", w: "fff0d8", b: "c1544a", g: "6b3a40", c: "93403f", C: "a64c45", l: "5e3a40", L: "704a48", k: "8a5a58", q: "b87a66", t: "8a6070", T: "b58a8c", W: "dcc0ac", s: "b0948a" });
  const home = { ...wood, w: night ? 0xa99cba : 0xfff3dc, d: night ? 0x4c2f44 : 0x9a5648, l: night ? 0xffcf74 : 0x7f9ba0, k: wood.b, q: wood.b };
  sprite(land, 172, 86, BARN, wood);
  sprite(land, 204, 89, FARMHOUSE, home);
  crown(land, P.leaves[3], [[168, 95, 4, 5], [166, 98, 4, 3]], 113, 0.5, -0.1, 0.6);
  crown(land, P.leaves[1], [[222, 92, 5, 5], [225, 96, 5, 4]], 114, 0.5, 0, 0.6);

  const trees = [];
  for (const [k, gap, s, off] of [[0, 13, 3.4, 4], [1, 17, 5, 5], [2, 24, 7.4, 6], [3, 34, 10.5, 8], [4, 51, 16, 12]]) for (let i = -1; i * gap < W + gap; i++) {
    const x = Math.round((i + (k % 2) * 0.5) * gap + (hash(i, k, 100) - 0.5) * gap * 0.3);
    const y = Math.round(HILL_EDGES[k](x) + off);
    if (onLane(x, y, s * 0.9) || (k < 2 && x > 160 && x < 232) || (k === 4 && x > 232 && x < 256)) continue;
    trees.push([x, y, s * (0.88 + 0.26 * hash(i, k, 101)), [0, 1, 0, 2, 1, 3, 0][Math.floor(hash(i, k, 102) * 7)], 120 + i * 7 + k * 100]);
  }
  trees.sort((a, b) => a[1] - b[1]);
  // The lane is laid before the near trees so their shadows cross it. Its two edges bay in and out
  // where the grass has crept back or carts have cut the corner.
  const bayL = hand(0, 0.6, -0.4, 1, 0.2, -0.9, 0.8, 1.6, -0.6, 0.5, 1.9, -0.9, 0.4, 1.4, 0);
  const bayR = hand(0, -0.5, 0.8, 0.2, 1.2, -0.7, -0.2, 1.4, 0.3, -1, 1.2, 1.8, -0.5, 0.6, 0.2);
  for (let y = 93; y < H; y++) {
    const w = LANE_W(y);
    const c = LANE_X(y);
    for (let x = Math.floor(c - w - 3); x <= c + w + 3; x++) {
      const t = (y - 93) / (H - 93);
      const give = 0.35 + w * 0.085;
      const [a, b] = [c - w + bayL(t) * give + jag(y / 2.3, 131), c + w - bayR(t) * give + jag(y / 2.3, 132)];
      if (x < a || x > b) continue;
      const u = ((x - a) / (b - a)) * 2 - 1;
      let v = 0.66 + (noise(x / 5, y / 1.3, 133) - 0.5) * 0.4 + (hash(x, y, 134) > 0.94 ? 0.16 : 0);
      if (w > 5) { const rut = Math.min(Math.abs(u - 0.46), Math.abs(u + 0.42)); if (rut < 0.1) v -= 0.24; else if (rut < 0.19) v += 0.1; }
      if (Math.abs(u) > 1 - 1.8 / w) v -= 0.2;
      put(land, x, y, pick(P.dirt, clamp(v, 0, 0.999)));
      if (y > 150 && hash(x, y, 135) > 0.992) { put(land, x, y, P.stone[4]); put(land, x + 1, y, P.stone[3]); blend(land, x, y + 1, P.shade, 0.4); }
      if (y > 130 && noise(x / 9, y / 4, 136) > 0.6 && hash(x, y, 137) > 0.88) put(land, x, y, P.leaves[Math.floor(hash(x, y, 138) * 3)][4 + (x & 1)]);
    }
  }
  for (let y = 116; y < H; y += 1) for (const [q, bay, dir] of [[131, bayL, 1], [132, bayR, -1]]) {
    const t = (y - 93) / (H - 93);
    if (noise(y / 5, q, 139) < 0.52) continue;
    const w = LANE_W(y);
    const x = LANE_X(y) - dir * (w - bay(t) * (0.35 + w * 0.085));
    const n = 1 + Math.round(t * 3 * hash(y, q, 138));
    for (let i = 0; i <= n; i++) put(land, x + dir * i, y - (i >> 1), pick(P.grass, 0.4 + 0.14 * i));
  }
  for (const q of trees) fruitTree(land, P, ...q);

  // Foreground furniture.
  const prop = night ? inks({ W: "8b6470", w: "5e4159", k: "2b2140", r: "7c2b40", R: "a8455",  f: "d08068", h: "6e4c60", p: "7a3b4c", o: "a3584c", P: "c67c5c", g: "3c4a50", s: "8d86a4" })
    : inks({ W: "dda566", w: "b2774c", k: "6b4240", r: "a93336", R: "d6503f", f: "f7a873", h: "9a6646", p: "c25f2c", o: "e88835", P: "f9b155", g: "6c7a40", s: "f3dfc0" });
  prop.R = night ? 0xa84553 : prop.R;
  const cap = { r: prop.r, w: night ? 0xcfc4d8 : 0xfff1dc, s: prop.s };
  const ground = (x, y, w) => { for (let j = 0; j < 3; j++) for (let i = -2 - j; i < w; i++) blend(land, x + i, y + j, P.shade, P.shadeA * (1 - j * 0.25)); };
  for (const [x, y, a] of PROPS) {
    if (y !== 176) ground(x, y + a.length - 1, a[0].length);
    sprite(land, x, y, a, prop, x === 68 || x === 274);
  }
  for (const [x, y] of [[14, 199], [19, 202], [336, 206], [122, 205]]) sprite(land, x, y, MUSHROOM, cap);
  for (const [x, y] of [[96, 200], [113, 197], [124, 199], [66, 202], [270, 204], [301, 206], [252, 190], [140, 193]]) { put(land, x, y, prop.R); put(land, x + 1, y, prop.f); put(land, x, y + 1, prop.r); put(land, x + 1, y + 1, prop.r); blend(land, x - 1, y + 2, P.shade, 0.4); blend(land, x, y + 2, P.shade, 0.4); }

  // The two great framing trees. Trunks are fixed; crowns ride the wind.
  const trunks = layer();
  const root = (x, y, x1, y1, w) => limb(trunks, P.bark, x, y, x1, y1, w, 0.6, 2, 150 + x, 0.9);
  for (let j = 0; j < 7; j++) for (let i = -34; i < 26; i++) if ((i / 32) ** 2 + ((j - 3) / 4) ** 2 < 1) { blend(land, 38 + i, 201 + j, P.shade, P.shadeA); blend(land, 356 + i, 204 + j, P.shade, P.shadeA); }
  root(36, 192, 14, 203, 4); root(41, 192, 62, 201, 4); root(38, 194, 33, 207, 4);
  limb(trunks, P.bark, 39, 200, 36, 124, 9, 6.4, 2.5, 141, 0.9, hand(1, -0.6, 0.2, 1.4, 0.4, -0.8, 0.6, 1.2, -0.4, 0.5));
  limb(trunks, P.bark, 36, 148, 104, 116, 4, 2, -3, 142);
  limb(trunks, P.bark, 34, 138, 8, 112, 3.4, 1.4, 0, 143);
  limb(trunks, P.bark, 37, 128, 58, 92, 4, 1.2, 0, 144, 0.9);
  root(354, 196, 330, 207, 4); root(359, 196, 380, 206, 4); root(357, 198, 352, 211, 4);
  limb(trunks, P.bark, 356, 204, 361, 130, 8, 5.6, -2.5, 145, -0.7, hand(1.2, 0, -0.7, 0.9, 1.5, -0.2, -0.8, 0.8, 0, 0.6));
  limb(trunks, P.bark, 360, 156, 318, 132, 3.4, 1.6, 2, 146);
  limb(trunks, P.bark, 361, 142, 384, 118, 3, 1.4, 0, 147, -0.7);
  for (const [x, y, s] of [[40, 166, 1], [355, 172, 1]]) for (let j = -3; j <= 3; j++) for (let i = -2; i <= 2; i++) { const d = Math.hypot(i / 2.4, j / 3.4); if (d < 1) put(trunks, x + i * s, y + j, P.bark[d < 0.5 ? 0 : d < 0.8 ? 4 : 1]); }
  // Moss and shelf fungus on the shaded side.
  for (let i = 0; i < 46; i++) { const y = 160 + hash(i, 1, 149) * 40; put(trunks, 31 + hash(i, 2, 149) * 4, y, P.grass[2 + (i % 3)]); }
  // Ladder against the right tree.
  // Its rails are split poles; the rungs were cut and tied by hand.
  const oak = [prop.k, prop.k, prop.w, prop.w, prop.W];
  const [poleL, poleR] = [hand(0, 0.8, 0.2, -0.8, 0, 1, 0), hand(0, -0.6, 0.8, 1.4, 0.2, -0.6, 0)];
  timber(trunks, oak, 324, 206, 340, 139, 2, poleL, hand(0.4, 0, 0, -0.5, 0), 158);
  timber(trunks, oak, 333, 207, 346, 141, 2, poleR, hand(0, 0.4, 0, 0, -0.5), 159);
  for (const [y, dy, over] of [[201, 0, 1], [195, 1, 0], [190, -1, 1], [184, 0, 0], [179, 1, 1], [173, 0, 1], [168, -1, 0], [162, 1, 0], [157, 0, 1], [151, 0, 0], [146, 1, 1]]) {
    const t = (206 - y) / 67;
    const [a, b] = [324 + 16 * t + poleL(t), 334 + 13 * t + poleR(t)];
    stroke(trunks, a - over, y, b + 1, y + dy, prop.W); stroke(trunks, a + 1, y + 1, b, y + dy + 1, prop.k);
  }

  const crowns = layer();
  crown(crowns, P.leaves[0], [[10, 100, 22, 16], [56, 86, 24, 14], [34, 92, 24, 15], [88, 100, 24, 13], [-4, 118, 22, 16], [62, 102, 28, 15], [28, 112, 28, 15], [106, 116, 20, 11], [82, 120, 26, 12], [8, 132, 24, 11], [48, 127, 30, 12]], 161, 0.6, 0, 1, { n: 24, c: P.fruit, big: true });
  crown(crowns, P.leaves[1], [[352, 98, 24, 13], [330, 106, 22, 12], [382, 102, 22, 15], [360, 114, 28, 14], [312, 122, 20, 11], [336, 124, 24, 13], [384, 126, 22, 15], [300, 134, 15, 8], [324, 138, 21, 10], [356, 132, 26, 12], [380, 146, 18, 11]], 162, -0.55, 0, 1, { n: 22, c: P.fruit, big: true });

  const clear = (x, y) => !onLane(x, y, 3) && !(y < 207 && (Math.abs(x - 38) < 14 || Math.abs(x - 357) < 13)) && !PROPS.some(([a, b, s]) => x > a - 4 && x < a + s[0].length + 3 && y > b && y < b + s.length + 9);
  const flora = [];
  for (let i = 0; i < 64; i++) {
    const x = Math.round(hash(i, 1, 171) * W);
    const y = Math.round(200 + hash(i, 2, 171) * 18);
    if (!clear(x, y)) continue;
    const drift = noise(x / 20, 3, 172);
    flora.push({ x, y, h: 5 + Math.floor(hash(i, 3, 171) * 6), seed: hash(i, 4, 171), ...(drift < 0.42 ? { kind: "star", ink: P.aster } : drift < 0.62 ? { kind: "daisy", ink: P.daisy } : { kind: "spike", ink: P.gold }) });
  }
  const tufts = Array.from({ length: 120 }, (_, i) => ({ x: Math.round(hash(i, 1, 174) * W), y: Math.round(182 + hash(i, 2, 174) ** 0.7 * 36), n: 2 + (i % 3), s: i })).filter((q) => clear(q.x, q.y));
  return (amberCache[mode] = {
    P, night, sky, far, land, trunks, crowns, prop,
    plants: [...flora, ...tufts].sort((a, b) => a.y - b.y),
    clouds: billow([[480, 46, 90, 26], [372, 50, 104, 30], [288, 24, 46, 8], [176, 30, 62, 12], [96, 44, 96, 26], [-4, 38, 90, 24], [-110, 46, 90, 26]], 180, 40),
    bank: billow(Array.from({ length: 11 }, (_, i) => [440 - i * 50, 82, 74, 12 + 8 * hash(i % 9, 1, 181)]), 190, 14),
  });
}

const LEAF = [art(`
  .a
  ab`), art(`
  ab.
  .bb`), art(`
  a.
  ba`), art(`
  .bb
  ab.`), art(`
  aa`), art(`
  a
  b`)];

function amberOrchard(f, p, mode) {
  const S = amberScene(mode);
  const { P, night, prop } = S;
  over(f, S.sky);
  if (night) {
    drawStars(f, p, 201, 150, 84, 0x8f9ad8, 0xf6f0e4, (x, y) => Math.hypot(x - 260, y - 56) > 24);
    drawMeteor(f, p, 0.42, 178, 8, -64, 24, 0xfff2d8);
  }
  for (const c of S.clouds(p)) drawCloud(f, c, P.cloud, 260, P.cloudA * 0.8);
  for (const c of S.bank(p)) drawCloud(f, c, P.cloud, 260, 0.6);
  // Geese by day, bats by night.
  for (let i = 0; i < 9; i++) {
    const u = frac(p + 0.86);
    const arm = i ? Math.ceil(i / 2) : 0;
    const x = lerp(-40, 440, u) - arm * 8;
    const y = 34 - 8 * Math.sin(u * 3) + arm * (i % 2 ? 4 : -3) + wave(p, 6, i * 0.13) * 0.8;
    if (!night) drawBird(f, x, y, P.bird, p, 51, i * 0.17);
    else if (i < 5) drawBird(f, 150 + 110 * wave(p, 1, i * 0.09) + 20 * wave(p, 5, i * 0.21), 58 + 16 * wave(p, 3, i * 0.17), P.bird, p, 135, i * 0.21);
  }
  over(f, S.far);
  // Valley mist slides along the foot of the ridges.
  for (let y = 78; y < 101; y++) for (let x = 0; x < W; x += 2) {
    const m = noise(x / 40 + 0.5 * Math.cos(TAU * p) + 9, y / 5 + 0.6 * Math.sin(TAU * p) + 9, 205) - 0.42 + (y - 88) / 70;
    if (m > 0) for (let i = y * W + x; i < y * W + x + 2; i++) f[i] = screen(f[i], P.mist, Math.min(0.5, Math.ceil(m * 7) / 8));
  }
  // A balloon hangs over the ridges by day. It climbs into one breeze and sinks back into another.
  if (!night) {
    const x = 128 + 16 * wave(p, 1);
    const y = 45 - 8 * Math.cos(TAU * p) + wave(p, 3) * 0.8;
    for (let j = -8; j <= 9; j++) { const w = j < 1 ? Math.sqrt(64 - j * j) : 8 - j * 0.72; for (let i = -Math.round(w); i <= w; i++) { const s = Math.floor(((i / (w + 0.5) + 1) / 2) * 6); put(f, x + i, y + j, mix([0xc9564a, 0xf6dcae, 0xd96a4c, 0xffe9bd, 0xe07f52, 0xf3c98c][s], j < -3 ? 0xfff0cc : 0x9c5a68, j < -3 ? 0.35 : Math.abs(i) > w - 1.2 ? 0.4 : 0.1)); } }
    stroke(f, x - 2, y + 9, x - 1, y + 12, 0x8a5f5c); stroke(f, x + 2, y + 9, x + 1, y + 12, 0x8a5f5c); box(f, x - 1, y + 12, 3, 2, 0x7a4a48);
  }
  over(f, S.land);
  drawSmoke(f, p, 208, 88, P.smoke, { rise: 24, drift: 15, seed: 3, a: 0.7 });
  if (night) { pool(f, 211, 101, 14, 0xffa552, 0.42, shine, 0.4); pool(f, 189, 100, 12, 0xffa552, 0.32, shine, 0.4); }

  // Cloud shadow and light glide over the slopes.
  drift(f, 100, H, p, 206, (i, m) => { f[i] = mix(f[i], night ? 0x6a5a92 : 0xffe9a8, Math.min(0.16, Math.ceil((m - 0.56) * 24) * 0.05)); });

  // A fox trots along the terrace, stops to listen, then moves on. By night it returns the other way.
  const foxInk = night ? inks({ o: "9a4f56", w: "c9b6c4", k: "130f24" }) : inks({ o: "d9662f", w: "fff0d8", k: "4a2a30" });
  const [fx, , , go] = trail(night ? [[0, 420, 0], [0.4, 420, 0], [0.56, 292, 0], [0.66, 292, 0], [0.92, -30, 0], [1, -30, 0]] : [[0, -30, 0], [0.1, -30, 0], [0.3, 132, 0], [0.42, 132, 0], [0.74, 410, 0], [1, 410, 0]], p);
  const fy = 176 + 5 * ((fx - 205) / 190) ** 2;
  if (go) sprite(f, fx, fy - 9 - (frac(p * 60) < 0.5 ? 1 : 0), FOX[[0, 1, 2, 1][Math.floor(frac(p * 60) * 4)]], foxInk, night);
  else sprite(f, fx + 4, fy - 9, FOX_SIT, foxInk, night !== wave(p, 9) > 0.55);

  sprite(f, ...PROPS[0], prop); // the crate stack stands in front of the fox
  over(f, S.trunks);
  // A squirrel works the left tree and the crates.
  const nut = night ? inks({ t: "4c2f48", T: "7a4a58", s: "6a4056", S: "a98796", k: "120e22", a: "b8505a" }) : inks({ t: "8c4a30", T: "c8743c", s: "a85a34", S: "f4d6b0", k: "3a2228", a: "d6503f" });
  const [sx, sy, sd, run] = trail([[0, 42, 158], [0.1, 42, 158], [0.18, 46, 194], [0.23, 55, 184], [0.27, 67, 175], [0.56, 67, 175], [0.6, 55, 184], [0.66, 46, 194], [0.76, 42, 158], [1, 42, 158]], p);
  if (run) sprite(f, sx - 5, sy - 6 - (frac(p * 120) < 0.5 ? 1 : 0), SQUIRREL[frac(p * 120) < 0.5 ? 0 : 1], nut, sd < 0);
  else sprite(f, sx - 4, sy - 7, SQUIRREL_SIT, nut, sx < 50);
  // The hedgehog carries on with its evening.
  const hog = night ? inks({ h: "4a4058", H: "7d6f86", b: "a58f9c", k: "120e22" }) : inks({ h: "5e4238", H: "a37c58", b: "e6c49a", k: "33202a" });
  const [hx] = trail([[0, 128, 0], [0.12, 128, 0], [0.42, 158, 0], [0.55, 158, 0], [0.88, 128, 0], [1, 128, 0]], p);
  const walk = (p > 0.12 && p < 0.42) || (p > 0.55 && p < 0.88);
  sprite(f, hx, 201, HEDGEHOG[walk && frac(p * 72) < 0.5 ? 1 : 0], hog, p > 0.5);
  if (p > 0.45 && p <= 0.97) box(f, hx + 4, 200, 2, 2, prop.R);

  // Rope swing under the long limb.
  const a = (0.13 + 0.07 * wave(p, 1, 0.2)) * wave(p, 7);
  const [ox, oy, len] = [98, 120, 60];
  const [ex, ey] = [ox + Math.sin(a) * len, oy + Math.cos(a) * len];
  for (let i = -7; i <= 7; i++) blend(f, ex + i, 188 + (Math.abs(i) < 5 ? 0 : 1), P.shade, P.shadeA);
  // The old ropes belly out against the swing; the seat is a split plank, thicker at one end.
  for (const o of [-4, 4]) for (let k = 0; k <= 60; k++) { const t = k / 60; put(f, lerp(ox + o * 0.8, ex + o, t) + Math.sin(Math.PI * t) * (o * 0.24 - a * 7), lerp(oy, ey - 1, t), night ? 0x8a7690 : 0x7a5240); }
  for (let i = -6; i <= 6; i++) { const y = ey - i * a * 0.9; put(f, ex + i, y, i === -6 ? prop.w : prop.W); if (i < 6) put(f, ex + i, y + 1, i < 1 ? prop.w : prop.k); if (i > -6 && i < 1) put(f, ex + i, y + 2, prop.k); }

  if (night) stroke(f, 72, 118, 72 + Math.round(1.4 * wave(p, 5, 0.1)), 144, 0x3a2a40);
  // Crowns ripple as gusts pass.
  const sway = (x, y) => { const g = gust(p, x) * smooth(150, 84, y); return [g * 2.6 + 1.1 * wave(p, 9, -x / 38 + y / 60), 0.7 * wave(p, 8, x / 30 + y / 44)]; };
  drawSway(f, S.crowns, [0, 66, 136, 150], sway);
  drawSway(f, S.crowns, [276, 78, 383, 164], sway);
  if (night) {
    const blink = frac(p * 6 + 0.3) < 0.035 || (p > 0.7 && p < 0.72);
    sprite(f, 339, 131, OWL[blink ? 1 : 0], inks({ o: "8d6f80", y: "ffd97a", K: "1a1024", w: "e8a850", b: "6a4c62", B: "d3bcc0", k: "1c1226" }));
  }

  // Leaves: some tumble from the crowns and settle, others ride the wind across the valley.
  for (let i = 0; i < 46; i++) {
    const wind = i % 2;
    const u = frac(p * (wind ? 1 + (i % 4 === 1) : 2) + hash(i, 1, 211));
    const r = P.leaves[i % 3];
    const ink = { a: r[night ? 6 : 5], b: r[night ? 4 : 3] };
    const spin = LEAF[Math.floor(frac(u * (wind ? 9 : 6) + i * 0.3) * LEAF.length)];
    if (wind) sprite(f, lerp(-14, W + 12, u) + 6 * wave(p, 4, i * 0.37), lerp(20, 150, hash(i, 2, 211)) + 46 * u + 7 * Math.sin(u * 13 + i), spin, ink);
    else {
      const x0 = i % 4 ? 8 + hash(i, 3, 211) * 110 : 296 + hash(i, 3, 211) * 80;
      const drop = Math.min(1, u / 0.72);
      const y1 = 184 + hash(i, 4, 211) * 28;
      sprite(f, x0 + 30 * drop + (drop < 1 ? 5 * Math.sin(drop * 15 + i) : 5 * Math.sin(15 + i)), lerp(132, y1, drop), drop < 1 ? spin : LEAF[4], ink, false, smooth(0, 0.05, u) * (1 - smooth(0.9, 1, u)));
    }
  }

  for (const q of S.plants) if (q.kind) drawFlower(f, P.grass, q, p); else drawTuft(f, P.grass, q.x, q.y, 4 + (q.y - 180) * 0.16 + hash(q.s, 3, 174) * 3, q.n, 175, p);

  if (night) {
    // Lanterns: one on the limb, one by the crates, both breathing softly.
    for (const [x, y, r, ph] of [[72, 148, 46, 0], [297, 187, 40, 0.4]]) {
      const k = 0.78 + 0.05 * wave(p, 9, ph) + 0.04 * wave(p, 23, ph);
      const s = x < 100 ? Math.round(1.4 * wave(p, 5, 0.1)) : 0;
        pool(f, x + s, y + 2, r, 0xffa04e, k);
      if (x < 100) pool(f, x + s, y + 34, r * 0.9, 0xff9a48, k * 0.5, shine, 0.3);
      sprite(f, x + s - 2, y - 4, art(`
        .kkk.
        k...k
        kyWyk
        kyWyk
        kyyyk
        .kkk.`), inks({ k: "3a2434", y: "ffb648", W: "fff3c4" }));
    }
    for (let i = 0; i < 26; i++) {
      const x = 14 + hash(i, 1, 221) * 356 + 9 * wave(p, 1 + (i % 3), hash(i, 2, 221)) + 3 * wave(p, 5, i * 0.3);
      const y = 142 + hash(i, 3, 221) * 66 + 6 * wave(p, 2 + (i % 2), hash(i, 4, 221));
      const k = smooth(-0.1, 0.8, wave(p, 3 + (i % 4), hash(i, 5, 221)));
      if (k > 0) { pool(f, x, y, 4.5, 0xffd860, 0.7 * k, screen, 1, 3); blend(f, x, y, 0xfff6b8, k); }
    }
  } else {
    // Low sun rakes through the valley.
    for (let y = 60; y < 196; y++) for (let x = 0; x < W; x++) {
      const a2 = Math.atan2(y - 40, x - 262);
      const m = noise(a2 * 9 + 0.8 * wave(p, 1), 4, 231) - 0.55;
      if (m > 0) { const d = Math.hypot(x - 260, y - 56); const k = Math.ceil(m * 9) / 9 * 0.34 * smooth(20, 60, d) * (1 - smooth(90, 190, d)); if (k > 0.01) { const i = y * W + x; f[i] = screen(f[i], 0xffd890, k); } }
    }
    // A pair of late butterflies.
    for (let i = 0; i < 3; i++) {
      const x = [118, 286, 262][i] + 22 * wave(p, 2, i * 0.3) + 7 * wave(p, 7, i * 0.2);
      const y = [186, 182, 194][i] + 8 * wave(p, 3, i * 0.41);
      const open = frac(p * 84 + i * 0.4) < 0.5;
      sprite(f, x, y, open ? art(`
        o.o
        oko
        o.o`) : art(`
        .o.
        .k.
        .o.`), { o: [0xf08a34, 0xfff0d0, 0xf3b44a][i], k: 0x4a2a30 });
    }
  }
}

// ================================================================ buildings, water, creatures

// A gabled cottage seen at a slight angle: gable wall of width d, long wall of width w, shingle roof.
// The contours are drawn per house: ridge and eave sag along the roof, rake and verge kink its two
// sloping ends, side and foot settle the walls. Returns the roof surface for snow and moss.
function cottage(L, { x, y, w, d, h, rh, roof, wall, stone, seam = 3, seed, ridge, eave, rake, verge, side, foot }) {
  const apex = x + d / 2;
  const top = y - h - rh;
  const surf = (a, v) => [apex + a * w + (d / 2 + 1) * v + rake(v) * (1 - a) + verge(v) * a, top + (rh + 1) * v + lerp(ridge(a), eave(a), v)];
  for (let i = -1; i <= d + w; i++) {
    const gable = i < d;
    const from = gable ? top + ridge(0) + (Math.abs(i + 0.5 - d / 2) / (d / 2)) * rh + 1 : y - h + eave((i - d) / w) - 1;
    const base = Math.round(y + foot((i + 1) / (d + w + 1)));
    for (let q = Math.round(from); q <= base; q++) {
      const t = (q - (y - h)) / h;
      if (i < side(t) || i > d + w - 1 + side(1 - t)) continue;
      const board = Math.floor((i + 9) / 8);
      const j = q - y + h + 40 + (hash(board, 3, seed) > 0.6 ? 1 : 0);
      let v = (gable ? 0.72 : 0.48) + (hash(Math.floor(j / seam), Math.floor((i + Math.floor(j / seam) * 5) / 9), seed) - 0.5) * 0.24;
      if (j % seam === 0) v -= 0.2;
      if (i <= side(t) + 0.99 || i === d) v += i === d ? 0.16 : -0.16;
      if (!gable && q < y - h + eave((i - d) / w) + 3) v -= 0.24;
      if (base - q < 2 + ((i * 5) % 7 > 3 ? 1 : 0)) put(L, x + i, q, pick(stone, clamp(0.6 - (gable ? 0 : 0.16) + rubble(i + 40, base - q, [2, 3], [3, 4, 2, 5, 3], seed + 5), 0, 0.999)));
      else put(L, x + i, q, pick(wall, clamp(v, 0, 0.999)));
    }
  }
  shingles(L, roof, surf, w, rh, Math.max(3, Math.round(rh / 2.6)), seed + 2, 0.74);
  // Ridge tiles sit unevenly; barge boards follow the kinked gable.
  for (let i = 0; i <= w; i++) { const [a, b] = surf(i / w, 0); put(L, a, b - ([1, 3, 4][Math.floor(i / 4) % 3] === 3 ? 1 : 0), pick(roof, i % 4 === 3 ? 0.45 : 0.96)); }
  for (let v = 0; v <= 1.04; v += 0.5 / rh) {
    const [a, b] = surf(0, v);
    put(L, a - 1, b, pick(roof, 0.92)); put(L, a, b, pick(roof, 0.55));
    const l = 2 * apex - a + 2 * rake(v) - 0.5;
    put(L, l, b, pick(roof, 0.34)); put(L, l + 1, b, pick(roof, 0.92));
  }
  return surf;
}
// A small window set into the wall: shaded head, uneven jambs and a worn sill. drop settles one side.
function paneWindow(L, x, y, w, h, frameC, glass, sill, drop = 0) {
  for (let i = 0; i < w; i++) {
    const top = y + (i >= w / 2 ? drop : 0);
    for (let j = 0; j < h; j++) {
      const bar = i === 0 || i === w - 1 || j === 0 || j === h - 1 || (w > 4 && i === w >> 1) || (h > 5 && j === h >> 1);
      put(L, x + i, top + j, bar ? (j === 0 ? mix(frameC, sill ?? 0x3a2838, 0.45) : frameC) : j === 1 ? mix(glass[1], 0x3a2030, 0.3) : glass[(i + j) % 5 === 0 ? 2 : j < h / 2 ? 1 : 0]);
    }
    if (sill != null) { put(L, x + i, top + h, sill); blend(L, x + i + 1, top + h + 1, 0x2a1c30, 0.3); }
  }
  if (sill != null) { put(L, x - 1, y + h, sill); if (!drop) put(L, x + w, y + h, sill); }
}
// A brick stack that leans, with a proud brick here and there and a chipped cap.
function chimney(L, x, y, h, r, lean = flat) {
  for (let j = 0; j < h; j++) {
    const a = x + Math.round(lean(j / h));
    for (let i = 0; i < 4; i++) put(L, a + i, y - j, r[clamp(4 - i + ((j + (i >> 1)) % 3 === 0 ? -1 : 0), 0, r.length - 1)]);
    if (j % 4 === 2) put(L, a + (j % 8 === 2 ? 4 : -1), y - j, r[j % 8 === 2 ? 1 : 4]);
  }
  const a = x + Math.round(lean(1));
  for (let i = -1; i < 5; i++) { put(L, a + i, y - h + 1, r[1]); if (i < 4) put(L, a + i, y - h - (i === 1 || i === 2 ? 1 : 0), r[r.length - 1]); if (i === 1 || i === 2) put(L, a + i, y - h, r[3]); }
}

// Noise that repeats every `period` cells along v, so whole-period scrolling loops.
function loopNoise(u, v, period, s) {
  const iu = Math.floor(u);
  const iv = Math.floor(v);
  const w = (k) => ((k % period) + period) % period;
  const fu = smooth(0, 1, u - iu);
  const fv = smooth(0, 1, v - iv);
  return lerp(lerp(hash(iu, w(iv), s), hash(iu + 1, w(iv), s), fu), lerp(hash(iu, w(iv + 1), s), hash(iu + 1, w(iv + 1), s), fu), fv);
}

// Falling water: streaks scroll down, the sheet frays and thins to mist at the foot.
function drawFall(f, r, p, { x, y, w, len, fade = 0.5, seed, turns = 9, lip = flat }) {
  for (let j = 0; j < len; j++) {
    const t = j / len;
    const hw = w / 2 + t * w * 0.32;
    for (let i = -Math.ceil(hw) - 1; i <= hw + 1; i++) {
      const s = loopNoise((i + 60) / (1 + t * 0.5), j / 7 - p * 8 * turns, 8, seed);
      const s2 = loopNoise((i + 60) / 2.2, j / 3.2 - p * 16 * turns, 16, seed + 1);
      const brink = Math.round(lip((i + hw) / (2 * hw))); // the sheet breaks over uneven stones
      if (j < brink || Math.abs(i) > hw - s2 * (1 + t * 2)) continue;
      const a = 1 - smooth(fade, 1, t + (s - 0.5) * 0.3);
      let v = 0.42 + (s - 0.5) * 1.05 + (s2 - 0.5) * 0.4 + 0.16 * t - Math.abs(i / hw) * 0.12;
      if (j < brink + 2) v = j === brink ? 0.95 : 0.8;
      blend(f, x + i, y + j, pick(r, clamp(v, 0, 0.999)), a * (1 - 0.18 * t));
    }
  }
}
function drawSpray(f, p, x, y, w, c, n, seed, up = 7, cycles = 12) {
  for (let i = 0; i < n; i++) {
    const t = frac(p * cycles + hash(i, 1, seed));
    const s = hash(i, 2, seed) - 0.5;
    blend(f, x + s * w * (1 + t), y - up * 4 * t * (1 - t) * (0.4 + hash(i, 3, seed)) + 3 * t * t, c, 0.75 * (1 - t));
  }
}

// ================================================================ Sky Harbor

const HARBOR = {
  light: {
    sky: ramp("6fabc6 7cb5cb 8bc0d0 9ccad3 aed4d5 c0ddd5 d2e2d1 e2e5cb efe3c2 f8dfb8 fbd8ae"),
    disc: ramp("ffe49c fff1c0 fffce8"), halo: 0xffe6a0, sun: [312, 37, 16],
    cloud: ramp("93a9bd b3bfc9 d0cfce e8dccc f8ead2 fffaea"), sea: ramp("a8a5bb c6b7c1 dfc9c0 f3dcc4 fdedd2 fffaea"),
    rock: ramp("43364f 5a4559 775866 987370 b9917e d8b293 efd2ae fceccd"), grass: ramp("29524a 3b6e50 568c55 7aaa5e a5c56c d0db84 f0efac"),
    wood: ramp("40303c 5c4142 7d5846 a1764f c4975f e0b97c f5dba4"), box: ramp("3d2632 653338 8e453a b3603f cf8450 e9b06f fbd79c"), iron: ramp("26384a 3f5668 687f8a 9fb0ac d8dccb"),
    red: ramp("5f2c3a 85383d ab4a42 cc6549 e6885a f6b280 ffd9a8"), teal: ramp("1f4a56 2d6468 43837d 66a392 95c3a5 c8e0bd"),
    wall: ramp("6a4a48 916550 b58a62 d4ae7c ebd09c f9ebc2"), cloth: ramp("6d3f3c 945443 bd7a4c dda15c f0c67a fbe3a4 fff6d2"),
    water: ramp("4c97ae 6db4c0 95cfd0 c2e8e0 f2fcf2"), blossom: ramp("7a3f5c a65874 cf7d8f e9a5a8 f8cdc2 ffeade"),
    glass: ramp("4c7084 85b0b8 cfe6de"), whale: ramp("2f4a68 446686 6488a2 8fadb8 c3d2cc eff0e0"), bird: 0x51606e, trim: 0xf6e3bb, shade: 0x3d3350, shadeA: 0.35, pale: 0xfff8e4,
    petal: 0xf6b8b6, smoke: ramp("c0c4c8 dcdcd6 f4f0e2"),
  },
  dark: {
    sky: ramp("080c2c 0c1138 111745 181d52 212560 2d2f6e 3f3b7c 574886 74568f 946798 b57a9e cd8da3"),
    disc: ramp("d9cfe8 f0e6ea fffaf0"), halo: 0xa79be0, sun: [312, 37, 16],
    cloud: ramp("232760 32346f 474583 65599a 8d77ae bda0c2"), sea: ramp("33306a 4b3f7c 6a508c 8f6699 b782a4 dda6b2"),
    rock: ramp("0c0f2b 131739 1e214a 2d2e5e 433f74 625888 8c7ba0 bba3b8"), grass: ramp("0c1f35 113046 1a4553 2b5e62 487c74 78a08a b0c4a4"),
    wood: ramp("100f28 1c1836 2d2344 453152 634560 896073 b98a88"), box: ramp("120d26 241532 3d2040 5e3048 834652 ab6a62 d69c80"), iron: ramp("0b1030 1a2348 35436c 5f6f94 9aa5bc"),
    red: ramp("1f1234 341a40 50264c 733652 99505c c07a6c e3ab8a"), teal: ramp("0b1c3a 12304c 1d4a60 316a76 57908c 8fb8a6"),
    wall: ramp("1c1738 2d2147 443057 614466 856177 b08a90"), cloth: ramp("2a1c40 4a2c4c 744352 a0605a c98564 e6ae7c f8d8a0"),
    water: ramp("23407c 35609c 5688b8 8fb6d2 d8e8f0"), blossom: ramp("2c1c48 482a5a 6e3f6e 965c84 c0859c e3b4b8"),
    glass: ramp("e08a3c ffc05c ffe9a4"), whale: ramp("0f1a44 1b2b5c 2e4478 4c6693 7f93b0 bcc3cc"), bird: 0x141a40, trim: 0x8d7a96, shade: 0x060820, shadeA: 0.45, pale: 0xcfc9ea,
    petal: 0xd09ab2, smoke: ramp("4a4680 6a5f96 9584ae"),
  },
};

const LEFT_TOP = path([[-1, 137], [16, 133], [44, 130], [74, 131], [98, 137], [114, 143], [122, 150]]);
const LEFT_EDGE = path([[-1, 156], [30, 158], [60, 157], [90, 156], [110, 154], [122, 150]]);
const RIGHT_TOP = path([[282, 152], [296, 144], [318, 137], [344, 133], [366, 135], [385, 139]]);
const RIGHT_EDGE = path([[282, 158], [310, 162], [340, 164], [362, 159], [385, 157]]);

// A deck of cross-laid boards on a bowed log. Every board has its own width and stops short or runs
// proud at both ends. Struts are hewn, each with its own bend.
function dock(L, P, x0, x1, back, front, log, struts, seed) {
  for (const [a, b, c, d, bow] of struts) timber(L, P.wood.slice(0, 5), a, b, c, d, 3, bow, hand(0.6, 0, -0.4, 0.5, 0.2), seed + a);
  const mid = (x0 + x1) / 2;
  const wide = [5, 4, 6, 3, 5, 4, 4, 6, 5, 3];
  const boards = [];
  for (let x = x0 - 4, k = 0; x < x1 + 6; k++) { boards.push([x, k]); x += wide[k % wide.length]; }
  for (let x = x0; x <= x1; x++) {
    const b = back(x);
    const e = front(x);
    // The log carries the deck: round, knotted, sagging between its posts.
    const under = Math.round(e + 5 + log((x - x0) / (x1 - x0)));
    for (let y = Math.round(e); y <= under; y++) {
      const v = (y - e) / (under - e + 0.01);
      const knot = Math.hypot(((x - x0 + 6) % 21) - 9, (v - 0.55) * 5) < 1.5;
      put(L, x, y, pick(P.wood, clamp((v < 0.24 ? 0.2 : 0.74 - v * 0.62) - (knot ? 0.26 : 0) + (hash(x >> 2, y, seed) - 0.5) * 0.14, 0, 0.999)));
    }
    for (let y = Math.round(b) - 1; y <= e + 2; y++) {
      const v = (y - b) / Math.max(1, e - b);
      const lean = x - ((x - mid) / (x1 - x0)) * (v - 0.5) * 7; // boards fan toward the viewer
      let n = boards.length - 1;
      while (n > 0 && boards[n][0] > lean) n--;
      const [bx, k] = boards[n];
      if (y < Math.round(b + [0, -1, 1, 0, 0, 1, -1, 0][k % 8]) || y > Math.round(e + [0, 1, 0, 2, 0, 1, 0, 0, 1][k % 9])) continue;
      const nail = k % 3 === 1 && lean - bx > 1.5 && lean - bx <= 2.5 && (Math.abs(y - b - 2) < 0.6 || Math.abs(y - e + 1) < 0.6);
      let t = 0.7 + (hash(k, 1, seed) - 0.5) * 0.2;
      if (lean - bx < 1) t -= 0.18;
      if (y < b + 1) t += 0.16;
      if (y > e - 0.6) t += 0.12;
      put(L, x, y, nail ? P.wood[1] : pick(P.wood, clamp(t, 0, 0.999)));
    }
  }
  // Sawn log ends with a growth ring, one a little higher than the other.
  for (const [x, dy] of [[x0, 0], [x1, 1]]) for (let j = -2; j <= 2; j++) for (let i = -1; i <= 1; i++) if (Math.abs(i) + Math.abs(j) < 3) put(L, x + i, front(x) + 3 + dy + j, P.wood[i === 0 && Math.abs(j) < 2 ? 5 : 2]);
}
// A mooring post, leaning and worn, with a rope turn that slips down one side.
function post(L, P, x, y, h, lean, girth) {
  timber(L, P.wood, x, y, x + lean, y - h, 3, flat, girth, x);
  const a = x + lean;
  for (const [i, j] of [[-1, 0], [0, -1], [1, -1], [2, -1], [3, 0]]) put(L, a + i, y - h + j, P.wood[j ? 6 : i < 0 ? 5 : 2]);
  for (let i = 0; i < 3; i++) { put(L, a + i, y - h + 3 + (i > 1 ? 1 : 0), P.trim); put(L, a + i, y - h + 5 + (i > 0 ? 1 : 0), P.wall[3]); }
  blend(L, x + 3, y, P.shade, P.shadeA); blend(L, x + 4, y + 1, P.shade, P.shadeA);
}
// tilt rocks the crate by a pixel; its slats never quite line up.
const crateAt = (L, P, x, y, s = 8, tilt = 0) => {
  for (let i = 0; i < s + 1; i++) { const dy = Math.round((i - s / 2) * tilt); for (let j = 0; j < s; j++) {
    if ((i === 0 || i === s) && (j === 0 || j === s - 1)) continue;
    const slat = j + (i > s * 0.55 && j > 2 && j < s - 2 ? 1 : 0);
    const rim = i === 0 || i === s || j === 0 || j === s - 1;
    put(L, x + i, y - s + j + dy, P.box[rim ? (j === 0 ? (i % 5 === 3 ? 5 : 6) : i === s ? 2 : 4) : Math.abs(i - 1 - j) < 1 ? 5 : slat % 3 === 0 ? 1 : 3]);
  } }
};
const barrelAt = (L, P, x, y) => {
  for (let j = 0; j < 9; j++) { const b = j === 0 || j === 8 ? 0 : 1; for (let i = -b; i < 5 + b; i++) put(L, x + i, y - 9 + j, j === 2 || j === 6 ? P.iron[2] : P.box[clamp(5 - Math.floor(((i + 1) / 7) * 4.6), 1, 6)]); }
};
const sackAt = (L, P, x, y) => sprite(L, x, y - 6, art(`
  ..kk..
  ..hw..
  .hwws.
  hwwwss
  hwwwss
  .wsss.`), { k: P.wood[1], h: P.trim, w: P.wall[4], s: P.wall[2] });

const harborCache = {};
function harborScene(mode) {
  if (harborCache[mode]) return harborCache[mode];
  const P = HARBOR[mode];
  const night = mode === "dark";
  const sky = paintSky(P.sky, 212, 311, 0.07);
  paintDisc(sky, ...P.sun, P.disc, P.halo, night ? 361 : 0);

  const isle = layer();
  const c = (l, rr, bl, br, top, base, seed, o = {}) => crag(isle, P.rock, { l, rr, bl, br, top, base, seed, slope: 0.04, dip: 0.12, ...o });
  c(-14, 26, 2, 12, 148, 190, 321, { ridge: 0.6 });
  c(70, 118, 82, 92, 150, 178, 322, { ridge: 0.4 });
  c(18, 62, 34, 46, 148, 208, 323, { ridge: 0.42 });
  c(48, 88, 58, 68, 149, 192, 324, { ridge: 0.38 });
  c(-10, 20, -8, 4, 150, 176, 325, { ridge: 0.5 });
  c(36, 58, 48, 53, 156, 186, 326, { ridge: 0.4, bright: 0.05 });
  c(92, 124, 100, 106, 150, 166, 327, { ridge: 0.35 });
  c(286, 318, 306, 314, 152, 190, 331, { ridge: 0.36 });
  c(358, 398, 374, 392, 150, 206, 332, { ridge: 0.4 });
  c(306, 360, 330, 342, 152, 216, 333, { ridge: 0.42 });
  c(336, 378, 350, 362, 154, 196, 334, { ridge: 0.4 });
  c(318, 340, 326, 331, 160, 188, 335, { ridge: 0.44, bright: 0.05 });
  c(372, 398, 380, 398, 156, 188, 336, { ridge: 0.4 });
  turf(isle, P.grass, -1, 121, LEFT_TOP, LEFT_EDGE, 341);
  turf(isle, P.grass, 283, 384, RIGHT_TOP, RIGHT_EDGE, 342);
  // Paths, pools and flowers on the turf.
  // Each spring pool has a drawn shore, closed over one turn, with stones half sunk in it.
  for (const [cx, cy, rx, ry, shore] of [
    [37, 152, 10, 3, hand(1, 1.16, 0.9, 1.2, 0.84, 1.06, 1.24, 0.9, 1.05, 0.8, 1)],
    [376, 150, 11, 4, hand(1, 0.84, 1.14, 0.96, 1.22, 0.88, 1.1, 0.8, 1.16, 1.02, 1)],
  ]) for (let j = -ry - 1; j <= ry + 1; j++) for (let i = -rx - 3; i <= rx + 3; i++) {
    const a = frac(Math.atan2(j / ry, i / rx) / TAU);
    const d = Math.hypot(i / rx, j / ry) / shore(a);
    if (d > 1.16) continue;
    const stone = Math.floor(a * 17);
    if (d < 0.86) put(isle, cx + i, cy + j, P.water[j < 0 ? 1 : 2]);
    else if ([1, 0, 1, 1, 0][stone % 5]) put(isle, cx + i, cy + j, P.rock[(j < 0 ? 3 : 5) + (stone % 2)]);
    else put(isle, cx + i, cy + j, P.grass[d < 1 ? 1 : 3]);
  }
  for (let i = 0; i < 90; i++) {
    const left = i % 2;
    const x = Math.round(left ? hash(i, 1, 343) * 60 : 330 + hash(i, 1, 343) * 54);
    const y = Math.round(lerp((left ? LEFT_TOP : RIGHT_TOP)(x) + 3, (left ? LEFT_EDGE : RIGHT_EDGE)(x) - 1, hash(i, 2, 343)));
    put(isle, x, y, [P.pale, P.blossom[4], P.red[4], P.cloth[5]][i % 4]);
    put(isle, x, y + 1, P.grass[1]);
  }
  // Trees rooted behind the houses.
  limb(isle, P.wood, 3, 136, 5, 118, 2.4, 1.6, 1, 345);
  crown(isle, P.grass, [[2, 108, 11, 9], [-4, 114, 9, 7], [11, 114, 8, 7], [4, 118, 11, 6]], 346, 0.5, 0.04);
  for (const [x, y, s] of [[84, 133, 5], [91, 135, 4]]) crown(isle, P.grass, [[x, y - s, s, s], [x + 1, y - s * 0.4, s + 1, s * 0.6]], 347 + x, 0.5, 0, 0.7);
  for (const [x, y, s] of [[333, 135, 4], [340, 134, 3]]) crown(isle, P.grass, [[x, y - s, s, s], [x + 1, y - s * 0.4, s + 1, s * 0.6]], 347 + x, -0.5, 0, 0.7);

  // Turbine towers.
  // The hubs are fixed points; the riveted plates below them bulge, dent and patch.
  for (const [x, top, base, lx, rx, bands] of [
    [29, 97, 133, hand(0, 0, 0.6, 0.2, 1, 0.4, 0.8), hand(0, 0.5, 0, 0.8, 0.3, 0.9, 0.6), [104, 112, 119]],
    [70, 110, 134, hand(0, 0.5, 0, 0.7, 0.2, 1), hand(0, 0, 0.8, 0.2, 0.9, 0.5), [117, 126]],
    [352, 111, 138, hand(0, 0.2, 0.8, 0, 0.6, 1.1), hand(0, 0.7, 0.1, 0.9, 0.4, 0.8), [118, 124, 133]],
  ]) {
    for (let y = top; y <= base; y++) {
      const t = (y - top) / (base - top);
      const [a, b] = [Math.round(1.4 + t * 1.5 + lx(t)), Math.round(1.2 + t * 1.4 + rx(t))];
      for (let i = -a; i <= b; i++) put(isle, x + i, y, P.iron[i < -a * 0.35 ? 4 : i < b * 0.45 ? (hash(y >> 2, i, 353) > 0.7 ? 2 : 3) : 1]);
    }
    for (const [n, y] of bands.entries()) { const t = (y - top) / (base - top); for (let i = -Math.round(2 + t * 1.6); i <= 2 + t * 1.6; i++) put(isle, x + i, y + (n % 2 ? i > 0 : i < 0), P.red[i < 0 ? 4 : 3]); }
    for (const [i, w] of [[-5, 3], [-2, 2], [1, 3], [4, 2]]) { box(isle, x + i, base, w, 2, P.rock[i < 0 ? 5 : 3]); put(isle, x + i, base - 1, P.rock[6]); }
    rooted(isle, P.grass.slice(2), P.shade, x - 6, x + 6, () => base + 1, [1, 2, 0, 1, 3, 1, 0, 0, 2, 1, 0, 2, 1]);
  }
  // Harbor house on the left, ferry office on the right.
  const sills = [P.rock[2], P.rock[3], P.rock[4], P.rock[5], P.rock[6]];
  cottage(isle, {
    x: 11, y: 146, w: 25, d: 17, h: 15, rh: 13, roof: P.red, wall: P.wall, stone: sills, seed: 351,
    ridge: hand(-1, 0, 1.4, 2.4, 2.2, 1, 0.2, 1, -0.4), eave: hand(0, 1.2, 0.2, 1.8, 2.2, 0.8, 0, 1.6, 2.6, 1),
    rake: hand(0, -1, 0.6, -0.8, 0.8, -0.6), verge: hand(0, 1.6, 0.2, 1.8, 0.4, 1.4), side: hand(0, 0, 1, 1, 0, -1), foot: hand(0, 1, 0, 0, 1, 1, 0, 1, 0),
  });
  chimney(isle, 41, 122, 9, P.rock.slice(1, 7), hand(0, 0, -0.6, -1));
  timber(isle, P.wood, 15, 135, 23, 135, 2, hand(1, 0, 0, 1), flat, 354);
  box(isle, 16, 137, 6, 9, P.wood[1]); for (let i = 0; i < 4; i++) for (let j = [1, 0, 0, 1][i]; j < 9; j++) put(isle, 17 + i, 137 + j, P.teal[[4, 2, 3, 2][i] - (j > 6 ? 1 : 0)]); put(isle, 20, 142, P.cloth[5]);
  box(isle, 15, 147, 8, 1, P.rock[5]); box(isle, 14, 148, 10, 1, P.rock[4]);
  paneWindow(isle, 17, 125, 5, 5, P.trim, P.glass, P.wood[2], 1);
  paneWindow(isle, 31, 135, 6, 6, P.trim, P.glass, P.wood[2]);
  paneWindow(isle, 42, 134, 6, 6, P.trim, P.glass, P.wood[2], 1);
  // Window boxes spill unevenly.
  for (const [x, y, fall] of [[30, 142, [1, 2, 1, 1, 3, 2, 1, 2]], [41, 141, [2, 1, 3, 1, 1, 2, 2, 1]]]) for (const [i, n] of fall.entries()) { for (let k = 0; k < n; k++) put(isle, x + i, y + k, P.grass[4 - k]); put(isle, x + i, y - (i * 3) % 2, [P.red[4], P.pale, P.blossom[3]][i % 3]); }
  rooted(isle, P.grass.slice(1), P.shade, 10, 53, () => 147, [1, 2, 3, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 3, 2, 1, 0, 1, 2, 1, 0, 0, 1, 3, 1, 2, 0, 1, 1, 2]);
  cottage(isle, {
    x: 290, y: 148, w: 22, d: 14, h: 13, rh: 10, roof: P.teal, wall: P.wall, stone: sills, seed: 352,
    ridge: hand(-0.4, 0.6, 0, 1.2, 2, 1.4, 0.4, -0.6), eave: hand(0.6, 0, 1.6, 0.8, 0, 1.4, 2, 0.6),
    rake: hand(0, 0.8, -0.8, 0.2, -1), verge: hand(0, 0.4, 1.8, 0.6, 1.6), side: hand(0, 1, 0, 0, -1), foot: hand(0, 0, 1, 0, 1, 0, 1),
  });
  chimney(isle, 314, 128, 7, P.rock.slice(1, 7), hand(0, 0, 0.6, 1));
  timber(isle, P.wood, 293, 138, 301, 138, 2, hand(0, 0, 1, 1), flat, 355);
  box(isle, 294, 140, 6, 8, P.wood[1]); for (let i = 0; i < 4; i++) for (let j = [0, 0, 1, 1][i]; j < 8; j++) put(isle, 295 + i, 140 + j, P.red[[4, 3, 2, 3][i] - (j > 5 ? 1 : 0)]); put(isle, 298, 144, P.cloth[5]);
  paneWindow(isle, 295, 131, 4, 4, P.trim, P.glass);
  paneWindow(isle, 307, 138, 6, 6, P.trim, P.glass, P.wood[2], 1);
  paneWindow(isle, 317, 138, 6, 6, P.trim, P.glass, P.wood[2]);
  // A striped awning sags over the office windows and ends in worn scallops.
  const droop = hand(0, 0.4, 1.4, 1, 0.2, 1.2, 1.8, 0.6);
  for (let i = 0; i < 20; i++) { const n = 3 + [0, 1, 1, 0, 1, 0, 0, 1, 2, 1][i % 10]; for (let j = 0; j < n; j++) put(isle, 305 + i + (j >> 1), 133 + j + Math.round(droop(i / 19)), (i >> 1) % 2 ? P.red[4 - (j >= n - 1 ? 1 : 0)] : j >= n - 1 ? P.wall[4] : P.trim); }

  dock(isle, P, 50, 128, path([[50, 140], [57, 138], [72, 137], [96, 135], [118, 135], [124, 136], [128, 138]]), path([[50, 145], [56, 148], [68, 149], [88, 148], [104, 149], [114, 147], [122, 144], [128, 141]]),
    hand(0, 0.8, 1.6, 0.4, -0.4, 0.8, 1.8, 2, 0.8, -0.6, 0), [[104, 153, 87, 171, hand(0, 1, 2, 1, 0)], [76, 154, 71, 171, hand(0, -1, 0, 1, 0)], [118, 150, 97, 165, hand(0, 2, 2.4, 1, 0)]], 361);
  dock(isle, P, 255, 332, path([[255, 148], [260, 146], [276, 145], [300, 146], [322, 145], [332, 147]]), path([[255, 151], [262, 154], [276, 156], [296, 155], [312, 156], [326, 155], [332, 153]]),
    hand(-0.4, 0.6, 1.8, 2, 0.8, 0, -0.4, 1, 1.6, 0.6), [[276, 160, 303, 178, hand(0, 2, 1, 1, 0)], [300, 161, 306, 177, hand(0, 1, -1, 0)], [264, 159, 302, 169, hand(0, 1, 2, 1, 0)]], 362);
  for (const [x, y, h, lean, girth] of [
    [52, 148, 10, -1, hand(0.6, 0, 0, -0.4, 0.6)], [84, 151, 11, 1, hand(0.4, 0.6, 0, 0, 0.5)], [122, 146, 11, 1, hand(0, 0.5, -0.4, 0.4)],
    [258, 154, 10, -1, hand(0.6, 0, 0.5, 0)], [284, 158, 11, 0, hand(0.2, 0.6, -0.5, 0.4, 0)], [326, 157, 9, 1, hand(0.6, 0.2, 0, 0.6)],
  ]) post(isle, P, x, y, h, lean, girth);
  for (const [x, y, s, tilt] of [[90, 146, 9, 0.12], [100, 146, 8, -0.13], [94, 137, 7, -0.16], [302, 153, 8, 0.14]]) crateAt(isle, P, x, y, s, tilt);
  // The crane is two hewn trunks and a crooked jib. Its rope block stays at the original point.
  timber(isle, P.wood, 113, 141, 112, 111, 3, hand(0, 1, 0, 0, -1, 0), hand(0.6, 0.4, 0, 0.5, -0.4, 0), 363);
  timber(isle, P.wood, 113, 127, 131, 112, 2, hand(0, 1, 1.6, 0.8, 0), hand(0, 0.5, 0, 0.5), 364);
  timber(isle, P.wood, 109, 113, 136, 110, 2, hand(0, 0.6, 0, -0.8, -0.4, 0.6), hand(0.5, 0, 0.6, 0, 0), 365);
  for (const [x, y] of [[112, 114], [113, 115], [114, 114], [115, 115]]) put(isle, x, y, P.trim);
  barrelAt(isle, P, 76, 146); barrelAt(isle, P, 70, 147); barrelAt(isle, P, 315, 154); sackAt(isle, P, 109, 147); sackAt(isle, P, 294, 154);
  // Mooring ropes sag between posts.
  for (const [a, b, y, low] of [[54, 85, 141, 0.36], [87, 123, 142, 0.62], [259, 285, 148, 0.42], [287, 327, 150, 0.58]]) for (let x = a; x <= b; x++) { const u = (x - a) / (b - a); const q = u < low ? (u / low) * 0.5 : 0.5 + ((u - low) / (1 - low)) * 0.5; put(isle, x, y + 14 * q * (1 - q), P.cloth[u < low ? 3 : 4]); }

  // Blossom tree leans over the right island.
  const bloom = layer();
  limb(bloom, P.wood, 372, 140, 368, 116, 2.6, 1.6, 2, 371);
  limb(bloom, P.wood, 369, 124, 382, 112, 1.6, 0.8, 0, 372);
  crown(bloom, P.blossom, [[366, 104, 12, 8], [380, 104, 12, 9], [358, 111, 10, 7], [372, 112, 14, 7], [386, 113, 9, 7]], 373, -0.5, 0.06);

  // Far islets under haze: [layer, bob phase].
  const islets = [[196, 132, 17, 24], [233, 142, 10, 15], [150, 118, 7, 9]].map(([x, y, w, h], i) => {
    const L = layer();
    crag(L, P.rock, { l: x - w, rr: x + w * 0.2, bl: x - w * 0.4, br: x - w * 0.1, top: y, base: y + h * 0.7, seed: 381 + i, slope: 0, grain: 0.6 });
    crag(L, P.rock, { l: x - w * 0.6, rr: x + w, bl: x - 1, br: x + w * 0.2, top: y, base: y + h, seed: 385 + i, slope: 0, grain: 0.6 });
    turf(L, P.grass, Math.round(x - w - 1), Math.round(x + w + 1), (q) => y - 2 * (1 - ((q - x) / w) ** 2), () => y + 2, 389 + i, 0.08);
    for (let k = 0; k < w / 3; k++) crown(L, P.grass, [[x - w * 0.8 + k * 4.2, y - 4 - hash(k, i, 391) * 2, 3, 3.6]], 392 + k, 0.5, 0, 0.6);
    if (i === 0) sprite(L, 197, 113, art(`
      .....T.....
      ....Tt.....
      ....TTt....
      ...TTtTt...
      ..TTTTTtt..
      ..TtTTtTTt.
      .TTTTtTTTtt
      tt.twwwt.t.
      ...wwwws...
      ..wwwwws...
      ..wwkwws...
      ..wkkwwss..
      ..wkkwws...
      .wwkkwwws..
      .wwkkwwsws.
      g.gw.gwg.gg`), { T: P.teal[4], t: P.teal[2], w: P.wall[4], s: P.wall[2], k: P.wood[1], g: P.grass[3] });
    for (let q = 0; q < N; q++) if (L[q] >= 0) L[q] = mix(L[q], P.sky[Math.min(P.sky.length - 1, Math.floor((((q / W) | 0) / 212) * P.sky.length))], 0.5 + i * 0.06);
    return L;
  });
  const deck = (n, y, w, h, s, count) => billow(Array.from({ length: n + 2 }, (_, i) => [W + 60 - i * ((W + 120) / n), y + 3 * hash(i, 1, s), w, h * (0.65 + 0.6 * hash(i, 2, s))]), s, count, 0.66);
  return (harborCache[mode] = {
    P, night, sky, isle, bloom, islets,
    high: billow([[470, 74, 100, 32], [350, 70, 110, 34], [246, 26, 60, 9], [150, 82, 60, 10], [30, 84, 110, 34], [-90, 78, 100, 30]], 401, 44),
    low: billow([[480, 118, 90, 22], [372, 116, 90, 24], [262, 104, 60, 8], [120, 110, 60, 8], [18, 118, 96, 24], [-100, 118, 90, 22]], 411, 36),
    seaBack: deck(6, 213, 150, 36, 421, 32), seaMid: deck(5, 226, 176, 34, 431, 24), seaFront: deck(4, 242, 220, 40, 441, 24),
  });
}

// Three curved cloth blades. thirds counts thirds of a turn per loop, so the rotor closes exactly.
function drawRotor(f, P, p, x, y, R, thirds, ph) {
  for (let j = -R - 2; j <= R + 2; j++) for (let i = -R - 2; i <= R + 2; i++) for (let b = 0; b < 3; b++) {
    const a = TAU * ((p * thirds + b + ph) / 3);
    const r = i * Math.cos(a) + j * Math.sin(a);
    const k = j * Math.cos(a) - i * Math.sin(a);
    if (r < 1.5 || r > R + 0.8) continue;
    if (r < R * 0.26) { if (Math.abs(k) < 0.9) put(f, x + i, y + j, P.iron[1]); continue; }
    const w = 2.7 * Math.sin(Math.PI * clamp((r - R * 0.16) / (R * 0.88))) ** 0.6;
    if (k < -w - 0.9 || k > w * 0.45 + 0.9) continue;
    put(f, x + i, y + j, k < -w || k > w * 0.45 || r > R ? P.red[1] : k > -w * 0.2 ? P.cloth[6] : k > -w * 0.62 ? P.cloth[5] : P.cloth[3]);
  }
  box(f, x - 1, y - 1, 3, 3, P.cloth[4]);
  put(f, x, y, P.cloth[6]);
  for (const [i, j] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) put(f, x + i, y + j, P.iron[0]);
}

function drawPennant(f, r, p, x, y, len, ph, dir = 1) {
  for (let i = 0; i < len; i++) {
    const h = Math.max(1, Math.round(4 * (1 - i / len)));
    const o = Math.round(wave(p, 26, ph - i / 9) * (i / len) * 1.8);
    for (let j = 0; j < h; j++) put(f, x + i * dir, y + j + o + ((4 - h) >> 1), r[clamp(3 + (j === 0 ? 1 : 0) - (wave(p, 26, ph - i / 9 + 0.2) > 0.3 ? 1 : 0), 0, r.length - 1)]);
  }
}

function drawAirship(f, S, p) {
  const { P, night } = S;
  // She waits for the dock and rides the breeze with her engine at a walk.
  const cx = Math.round(109 + 18 * wave(p, 1));
  const cy = Math.round(31 - 4 * wave(p, 2, 0.1) + 0.7 * wave(p, 5));
  const C = P.cloth;
  // Tail fins sit behind the envelope.
  for (const [dir, h, x0] of [[-1, 15, -50], [1, 11, -48]]) for (let j = 0; j < h; j++) for (let i = 0; i < 22 - j * 0.9; i++) {
    const x = cx + x0 + i + j * 0.35;
    const y = cy + dir * (3 + j);
    const rib = (i + j) % 6 === 0;
    put(f, x, y, j === h - 1 || i < 1 ? P.red[0] : pick(P.red, 0.62 - dir * 0.1 - (rib ? 0.18 : 0) - j * 0.008));
  }
  for (let i = 0; i < 16; i++) box(f, cx - 53 + i, cy - 1, 1, 3, P.red[i < 1 ? 0 : 4 - (i % 5 === 0 ? 2 : 0)]);
  // Envelope: a tapered ellipsoid with gores, seams, patches and a painted band.
  for (let i = -46; i <= 46; i++) {
    const u = i / 46;
    const h = 16 * (1 - Math.abs(u) ** (u > 0 ? 2 : 2.5)) ** 0.62;
    for (let j = -Math.ceil(h); j <= h; j++) {
      const v = j / (h + 0.01);
      const round = Math.sqrt(Math.max(0, 1 - v * v));
      let t = 0.58 - v * 0.42 + round * 0.12 + (noise((i + 60) / 7, (j + 30) / 2.4, 451) - 0.5) * 0.14 - Math.max(0, -u) * 0.08;
      const bow = u + 0.05 * round * Math.sign(u);
      let r = C;
      const seam = [-0.72, -0.4, -0.06, 0.3, 0.62].some((q) => Math.abs(bow - q * (1 + 0.1 * round)) < 0.013);
      if (Math.abs(v - 0.24) < 0.13) { r = P.teal; t += 0.12; } else if (Math.abs(v - 0.24) < 0.2) t += 0.2;
      if (u > 0.86 || u < -0.9) { r = P.red; t += 0.1; }
      if (seam) t -= 0.17;
      if (Math.abs(v + 0.42) < 0.05 || Math.abs(v - 0.62) < 0.05) t -= 0.08;
      if (Math.abs(j) > h - 1) t = v < 0 ? 0.4 : 0.02;
      put(f, cx + i, cy + j, pick(r, clamp(t, 0, 0.999)));
    }
  }
  sprite(f, cx + 5, cy - 11, art(`
    ....tttttt..
    ..ttTTTTttTT
    tttttttttt..
    ..tt..ttt...
    .t....tt....`), { t: P.teal[2], T: P.teal[4] });
  box(f, cx - 24, cy - 8, 5, 4, C[6], 0.6); for (let i = 0; i < 5; i += 2) { put(f, cx - 24 + i, cy - 9, C[1]); put(f, cx - 24 + i, cy - 4, C[1]); }
  // Rigging, then the gondola: planked hull, rail, wheelhouse, bunting and crew.
  const gx = cx - 25;
  const gy = cy + 21;
  for (const [a, b] of [[-20, 4], [-10, 12], [2, 22], [12, 34], [24, 46]]) stroke(f, cx + a, cy + 14 - Math.abs(a) * 0.14, gx + b, gy + 2, P.iron[1]);
  for (const [a, b] of [[-14, 4], [8, 40]]) stroke(f, cx + a, cy + 14, gx + b, gy + 2, P.iron[1], 0.7);
  for (let j = 0; j < 12; j++) {
    const x0 = Math.round(3 + (j > 6 ? (j - 6) * 2.2 : 0) - (j < 2 ? 2 : 0));
    const x1 = Math.round(60 - j * 0.9 - (j > 6 ? (j - 6) * 3 : 0) + (j < 2 ? 3 : 0));
    for (let i = x0; i <= x1; i++) {
      let v = 0.66 - j * 0.045 + (hash((i + j * 5) >> 3, j >> 1, 452) - 0.5) * 0.2;
      if (j % 3 === 2) v -= 0.14;
      if (j === 0) v = 0.95;
      if (i === x0 || i === x1 || j === 11) v = 0.05;
      put(f, gx + i, gy + 3 + j, pick(j === 4 || j === 5 ? P.red : P.wood, clamp(v, 0, 0.999)));
    }
  }
  for (let i = 1; i < 34; i += 3) box(f, gx + i, gy, 1, 3, P.wood[5]);
  box(f, gx, gy, 35, 1, P.wood[6]);
  for (let k = 0; k < 6; k++) { const x = gx + 9 + k * 6; box(f, x, gy + 6, 3, 3, P.wood[0]); box(f, x, gy + 6, 2, 2, P.glass[1]); put(f, x, gy + 6, P.glass[2]); }
  // Wheelhouse.
  box(f, gx + 36, gy - 4, 17, 7, P.wall[4]); box(f, gx + 36, gy + 2, 17, 1, P.wall[2]);
  for (let i = 0; i < 20; i++) { put(f, gx + 34 + i, gy - 6, P.red[5]); put(f, gx + 34 + i, gy - 5, P.red[3]); }
  for (let k = 0; k < 4; k++) { box(f, gx + 38 + k * 4, gy - 3, 3, 4, P.glass[1]); put(f, gx + 38 + k * 4, gy - 3, P.glass[2]); }
  // Captain at the rail, lookout with a scarf that streams aft.
  const hop = wave(p, 18) > 0.8 ? 1 : 0;
  sprite(f, gx + 24, gy - 5 - hop, art(`
    .kk.
    kkkk
    .ff.
    cccc
    .cc.
    .kk.`), { k: P.iron[0], f: P.wall[5], c: P.teal[3] });
  sprite(f, gx + 6, gy - 5, art(`
    .hh.
    .ff.
    rrrr
    .bb.
    .kk.`), { h: P.wood[2], f: P.wall[5], r: P.red[4], b: P.cloth[4], k: P.wood[0] });
  for (let i = 1; i < 6; i++) put(f, gx + 6 - i, gy - 3 + Math.round(wave(p, 30, -i / 6) * 0.8), P.red[4]);
  // Stern propeller: a soft disc with one bright blade.
  const spin = Math.abs(wave(p, 90));
  box(f, gx - 4, gy + 8, 9, 2, P.iron[2]);
  for (let j = -6; j <= 6; j++) { blend(f, gx - 5, gy + 9 + j, P.iron[4], 0.35); blend(f, gx - 6, gy + 9 + j, P.iron[3], 0.25); }
  for (let j = -Math.round(6 * spin); j <= 6 * spin; j++) put(f, gx - 5, gy + 9 + j, P.cloth[5]);
  drawPennant(f, P.red, p, gx + 1, gy - 6, 9, 0.2, -1);
  box(f, gx + 2, gy - 7, 1, 10, P.iron[1]);
  // Steam from the engine.
  for (let i = 0; i < 6; i++) { const t = frac(p * 14 + i / 6); const q = 1 + t * 2.4; for (let b = -Math.ceil(q); b <= q; b++) for (let a = -Math.ceil(q); a <= q; a++) if (a * a + b * b <= q * q) blend(f, gx - 9 - t * 26 + a, gy + 5 - 3 * t + b, P.smoke[b < 0 ? 2 : 1], 0.5 * (1 - t)); }
  if (night) {
    for (const [x, y] of [[gx + 62, gy + 2], [gx - 2, gy + 1]]) { pool(f, x, y, 11, 0xffb050, 0.6, screen, 1, 4); box(f, x, y - 1, 2, 3, 0xffe7a0); }
    pool(f, gx + 28, gy + 5, 26, 0xffa850, 0.45, shine, 0.5);
    // A searchlight sweeps the cloud tops.
    const a = 0.95 + 0.34 * wave(p, 3, 0.1);
    for (let j = 0; j < 130; j++) for (let i = -40; i < 125; i++) {
      const along = i * Math.cos(a) + j * Math.sin(a);
      const off = Math.abs(j * Math.cos(a) - i * Math.sin(a)) / (1 + along * 0.1);
      if (along > 3 && off < 1) blend(f, gx + 61 + i, gy + 5 + j, 0xffe6b0, (off < 0.6 ? 0.2 : 0.11) * Math.ceil(6 * Math.max(0, 1 - along / 130)) / 6);
    }
  }
}

// A sky whale rolls out of the cloud sea once per loop. Its body follows its own arc.
function drawWhale(f, P, p, start, dur, x0, y0, span, rise) {
  const u = (p - start) / dur;
  if (u <= -0.1 || u >= 1.4) return;
  const at0 = (q) => [x0 + span * q, y0 - rise * Math.sin(Math.PI * clamp(q, -0.3, 1.3))];
  for (let s = 48; s >= 0; s -= 0.4) {
    const q = u - s * 0.0074;
    const [x, y] = at0(q);
    const [ax, ay] = at0(q + 0.01);
    const n = Math.hypot(ax - x, ay - y) || 1;
    const [nx, ny] = [-(ay - y) / n, (ax - x) / n]; // unit normal, pointing to the belly
    const w = s < 30 ? 8 * Math.min(1, s / 7) ** 0.45 * (1 - (s / 64) ** 2) : Math.max(1, 6.2 * (1 - (s - 30) / 18));
    for (let k = -w; k <= w; k += 0.4) {
      const belly = k > w * 0.28 && s < 32;
      const c = belly ? P.whale[k > w * 0.78 ? 4 : k < w * 0.42 ? 3 : 5] : pick(P.whale.slice(0, 4), clamp(0.5 - (k / w) * 0.24 + (k < -w + 1.4 ? 0.36 : 0) + (noise(s / 4, k / 2 + 9, 461) - 0.5) * 0.3, 0, 0.999));
      put(f, x + nx * k, y + ny * k, c);
    }
    if (s >= 14 && s < 20) for (let k = 0; k < 9 - (s - 14) * 0.8; k++) put(f, x + nx * (4 + k) - k * 0.5, y + ny * (4 + k), P.whale[k > 5 ? 3 : 1]);
    // Flukes open across the tail stock.
    if (s > 45) for (let k = -9; k <= 9; k++) put(f, x + nx * k * 0.9 - (Math.abs(k) * (ax - x)) / n * 0.6, y + ny * k * 0.9 - (Math.abs(k) * (ay - y)) / n * 0.6, P.whale[k < 0 ? 3 : 1]);
  }
  const [hx, hy] = at0(u - 9 * 0.0074);
  put(f, hx, hy + 1, P.whale[0]); put(f, hx + 1, hy + 1, P.whale[0]); put(f, hx, hy, P.whale[5]);
  // Breath of cloud.
  const b = (u - 0.4) / 0.4;
  if (b > 0 && b < 1) { const [x, y] = at0(0.4); for (let i = 0; i < 26; i++) { const t = clamp(b * 1.5 - hash(i, 1, 462) * 0.5); const s = hash(i, 2, 462) - 0.5; if (t > 0) blend(f, x - 6 + s * 16 * t + 24 * b, y - 8 - 14 * Math.sin(t * 2.4), P.pale, 0.8 * (1 - t)); } }
}

function skyHarbor(f, p, mode) {
  const S = harborScene(mode);
  const { P, night } = S;
  over(f, S.sky);
  if (night) {
    drawStars(f, p, 471, 190, 150, 0x9a9ae8, 0xfaf4ff, (x, y) => Math.hypot(x - P.sun[0], y - P.sun[1]) > 21);
    drawMeteor(f, p, 0.7, 210, 10, 74, 30, 0xfff4ff);
  }
  for (const c of S.high(p)) drawCloud(f, c, P.cloud, P.sun[0], 0.86);
  for (const c of S.low(p)) drawCloud(f, c, P.cloud, P.sun[0], 0.7);
  for (const [i, L] of S.islets.entries()) {
    const dy = Math.round(1.5 * wave(p, 2, i * 0.31));
    for (let y = 96; y < 176; y++) for (let x = 138; x < 250; x++) { const c = L[clamp(y - dy, 0, H - 1) * W + x]; if (c >= 0) f[y * W + x] = c; }
    if (i === 0) drawFall(f, P.water.map((c) => mix(c, P.sky[6], 0.42)), p, { x: 189, y: 134 + dy, w: 3, len: 44, fade: 0.35, seed: 472, turns: 6 });
  }
  if (night) {
    // Paper lanterns lift off from the left dock.
    for (let i = 0; i < 9; i++) {
      const t = frac(p + i / 9);
      const x = 118 + 40 * t + 26 * hash(i, 1, 492) * t + 5 * wave(p, 3, i * 0.21);
      const y = 134 - 128 * t;
      const k = smooth(0, 0.06, t) * (1 - smooth(0.8, 1, t));
      if (k <= 0.02) continue;
      pool(f, x + 1, y + 1, 9, 0xff9a48, 0.5 * k, screen, 1, 4);
      sprite(f, x - 1, y - 2, art(`
        .oo.
        oyyo
        oyyo
        oYYo
        .kk.`), inks({ o: "f08a44", y: "ffc860", Y: "fff0b4", k: "6a3444" }), false, k);
    }
  }
  drawAirship(f, S, p);
  for (let i = 0; i < 7; i++) {
    const u = frac(p + 0.3 + (i > 3 ? 0.42 : 0));
    drawBird(f, lerp(404, -30, u) + (i % 4) * 9 + 4 * wave(p, 4, i * 0.2), 92 + (i % 4) * 5 + (i > 3 ? 40 : 0) - 26 * u + 3 * wave(p, 5, i * 0.17), P.bird, p, 60 + i, i * 0.23);
  }
  for (const c of S.seaBack(p)) drawCloud(f, c, P.sea, P.sun[0], 0.8);
  drawWhale(f, P, p, 0.54, 0.32, 142, 222, 120, 44);
  for (const c of S.seaMid(p)) drawCloud(f, c, P.sea, P.sun[0], 0.95);

  drawRotor(f, P, p, 70, 109, 14, 14, 0.2);
  over(f, S.isle);
  drawRotor(f, P, p, 29, 96, 20, 10, 0);
  drawRotor(f, P, p, 70, 109, 14, 14, 0.2);
  drawSway(f, S.bloom, [344, 90, 383, 142], (x, y) => [(gust(p, x) - 0.5) * 2 * smooth(140, 104, y) + 0.8 * wave(p, 8, -x / 26 + y / 40) * smooth(126, 112, y), 0]);
  drawRotor(f, P, p, 352, 110, 18, 12, 0.5);
  drawSmoke(f, p, 43, 112, P.smoke, { rise: 28, drift: 20, r1: 4, a: 0.62, seed: 4 });
  drawSmoke(f, p, 316, 121, P.smoke, { rise: 24, drift: 16, a: 0.55, seed: 6 });
  // Ripples on the spring pools, then the falls.
  for (const [x, y, w] of [[37, 151, 6], [376, 149, 7]]) for (let i = 0; i < 3; i++) { const q = frac(p * 8 + i / 3); box(f, x - w * (1 - q), y + (i % 3), 3, 1, P.water[4], Math.sin(Math.PI * q)); }
  for (const [x, y, w, len, seed, lip] of [[37, 155, 8, 63, 481, hand(2, 0, 1, 3, 0, 1)], [82, 155, 5, 47, 482, hand(1, 2, 0, 3)], [319, 162, 8, 57, 483, hand(3, 1, 0, 2, 4, 1)], [376, 155, 11, 65, 484, hand(1, 3, 0, 1, 4, 2, 0, 2)]]) {
    drawFall(f, P.water, p, { x, y, w, len, fade: 0.58, seed, lip });
    drawSpray(f, p, x, Math.min(204, y + len * 0.76), w * 1.8, P.pale, 14, seed);
  }
  if (!night) for (const [k, c] of [0xf08a7a, 0xf6b86a, 0xf6e07c, 0x9fd08a, 0x74b6d6, 0xa58fd0].entries()) for (let a = 0.1; a < 1.5; a += 0.01) { const r = 40 - k; blend(f, 344 - Math.cos(a) * r, 212 - Math.sin(a) * r, c, 0.055 * Math.sin(a * 2.02) * (0.8 + 0.2 * wave(p, 2))); }
  // Hanging vines.
  for (let i = 0; i < 26; i++) {
    const left = i < 13;
    const x = left ? 3 + i * 4.6 : 336 + (i - 13) * 3.8;
    if (Math.abs(x - 37) < 7 || Math.abs(x - 376) < 8) continue;
    const y = (left ? LEFT_EDGE : RIGHT_EDGE)(x) + 1;
    const n = 5 + Math.floor(hash(i, 1, 485) * 11);
    for (let k = 0; k < n; k++) put(f, x + wave(p, 4, i * 0.13 - k / 26) * (k / n) * 1.7, y + k, P.grass[k % 3 === 0 ? 4 : 2]);
  }

  // Cargo crane on the left dock lowers a crate over the edge and lifts it again.
  const lift = 0.5 - 0.5 * Math.cos(TAU * p * 2);
  const cx = 133 + Math.round(1.6 * wave(p, 8));
  const cy = Math.round(130 + lift * 26);
  stroke(f, 133, 112, cx, cy - 3, P.iron[1]);
  stroke(f, cx, cy - 3, cx - 4, cy, P.iron[1]); stroke(f, cx, cy - 3, cx + 4, cy, P.iron[1]);
  crateAt(f, P, cx - 4, cy + 8, 8);
  drawPennant(f, P.red, p, 115, 107, 11, 0.1);
  box(f, 114, 106, 1, 8, P.iron[1]);

  // An angler fishes the clouds from the right dock while the harbor cat waits for the catch.
  const bite = during(p, 0.3, 0.4, 0.02);
  const tip = [244, 140 + bite * 3];
  stroke(f, 256, 144, tip[0], tip[1], P.wood[5]);
  const float = [236 + 2 * wave(p, 3), 199 + 1.4 * wave(p, 5) + bite * 3];
  for (let k = 0; k <= 46; k++) { const u = k / 46; blend(f, lerp(tip[0], float[0], u * u), lerp(tip[1], float[1], u), P.pale, 0.4); }
  box(f, float[0] - 1, float[1], 2, 2, P.red[4]);
  sprite(f, 253, 136 + (bite > 0.5 ? 1 : 0), art(`
    ..yyy...
    .yyyyyy.
    ..fff...
    ..ff....
    .bbbb...
    fbbbbb..
    .ccbbb..
    ccccbb..
    cc.kkk..
    kk......`), { y: P.cloth[5], f: P.wall[5], b: P.red[3], c: P.iron[2], k: P.wood[0] });
  const flick = Math.round(wave(p, 10) * 1.2);
  sprite(f, 267, 147, art(`
    .k..k.
    .kkkk.
    .ykyk.
    .kkkk.
    kkkkk.
    kkkkk.
    kkkwkw`), { k: night ? 0x0c0f2b : 0x33303f, y: 0xf4c85c, w: P.pale });
  for (let i = 0; i < 4; i++) put(f, 273 + i, 152 - (i > 1 ? 1 + (flick > 0 ? 1 : 0) : 0), night ? 0x0c0f2b : 0x33303f);

  // A kite tugs over the left dock.
  const kx = 160 + 11 * wave(p, 2) + 3 * wave(p, 7);
  const ky = 84 + 7 * wave(p, 3, 0.2) + 2 * wave(p, 9);
  for (let k = 0; k <= 60; k++) { const u = k / 60; blend(f, lerp(124, kx, u), lerp(137, ky, u) + 9 * Math.sin(Math.PI * u), P.pale, 0.5); }
  for (let j = -6; j <= 8; j++) { const w = j < 0 ? (6 + j) * 0.8 : (8 - j) * 0.6; for (let i = -Math.round(w); i <= w; i++) put(f, kx + i, ky + j, i * j < 0 ? P.cloth[5] : P.red[i < 0 ? 4 : 3]); }
  for (let k = 0; k < 16; k++) { const x = kx - k * 0.6 + 2.2 * wave(p, 12, -k / 12) * (k / 16); put(f, x, ky + 9 + k * 0.9, k % 4 === 1 ? P.teal[4] : P.red[4]); if (k % 4 === 1) { put(f, x - 1, ky + 9 + k * 0.9, P.teal[4]); put(f, x + 1, ky + 9 + k * 0.9, P.teal[4]); } }

  drawPennant(f, P.red, p, 262, 134, 10, 0.4);
  box(f, 261, 133, 1, 12, P.iron[1]);
  // Dock lamps stand on bent iron, each with its own kink.
  for (const [x, y, kink] of [[66, 131, hand(0, 0, 1, 1, 0)], [106, 129, hand(0, -1, -1, 0, 0)], [290, 138, hand(0, 1, 0, -1, -1)]]) { for (let k = 0; k < 14; k++) put(f, x + kink(k / 13), y + 4 + k, P.iron[k > 11 ? 0 : 1]); put(f, x - 1 + kink(1), y + 17, P.iron[1]); put(f, x + 1 + kink(1), y + 17, P.iron[1]); box(f, x - 1, y, 3, 4, night ? 0xffe39a : P.glass[2]); box(f, x - 2, y - 1, 5, 1, P.iron[0]); box(f, x - 1, y + 4, 3, 1, P.iron[0]); }

  for (const c of S.seaFront(p)) drawCloud(f, c, P.sea, P.sun[0]);
  // Petals ride the updraft.
  for (let i = 0; i < 22; i++) {
    const t = frac(p * (1 + (i % 2)) + hash(i, 1, 491));
    blend(f, 368 - 150 * t * (0.5 + hash(i, 2, 491)) + 5 * Math.sin(t * 14 + i), 108 + 76 * t * hash(i, 3, 491) - 26 * t + 4 * Math.sin(t * 9 + i * 2), i % 3 ? P.petal : P.pale, smooth(0, 0.1, t) * (1 - smooth(0.75, 1, t)));
  }
  if (night) {
    for (const [x, y, r] of [[66, 133, 30], [106, 131, 30], [290, 140, 28]]) { const k = 0.62 + 0.05 * wave(p, 8, x / 90) + 0.03 * wave(p, 19, x / 50); pool(f, x, y, r, 0xffa650, k); pool(f, x, y, 9, 0xffd080, k * 0.7, screen, 1, 3); }
    for (const [x, y] of [[34, 137], [45, 137], [19, 128], [310, 140], [320, 140]]) pool(f, x, y, 13, 0xffa650, 0.42);
  } else for (let i = 0; i < 3; i++) drawBird(f, 96 + 46 * wave(p, 1, i * 0.33), 172 + 12 * wave(p, 2, i * 0.33 + 0.1), P.pale, p, 54, i * 0.4);
}

// ================================================================ Windmill Meadow

const MEADOW = {
  light: {
    sky: ramp("68b2cd 7abed1 8dc9d5 a3d4d8 bae0d8 d0e9d6 e3f0d5 f3f5d6 fdf6d2"),
    disc: ramp("ffeaa8 fff5cc fffdec"), halo: 0xfff0b8,
    cloud: ramp("9fbccb bdd2d3 d8e4d9 eef1dd fbf8e2 fffdf0"),
    ridges: [ramp("a3c4c8 b3cfcb c4dad0 d6e6d4"), ramp("86b0ac 97bfae abcdb0 c2dab4")],
    wood: ramp("4a7a72 5c8f7c 74a585 90ba8c aecd96 cbdfa6"),
    hill: ramp("5e9455 74a65a 8cb860 a5c96a bdd678 d5e28c ebeea6"), grass: ramp("2f5f48 40764a 569050 72a857 92bf60 b3d46f d3e487 eff2ae"),
    leaf: ramp("264f45 356a4a 4b8850 6aa558 8fc064 b6d676 dbe996"), leaf2: ramp("3a5f3f 527c44 709a4c 92b658 b4cd69 d5e184 f2f2ac"),
    bark: ramp("3a2a35 54393b 745142 98714f be9764 dfbf84"), dirt: ramp("8f7350 af9062 ccae78 e2c890 f3dfae"),
    stone: ramp("4d5560 6b757a 8c9692 b0b7a8 d3d4bd eeebd2"), water: ramp("2f7a90 3f94a2 57adb0 79c4bd a0d8ca c9ebda f2fcec"),
    glint: 0xfffdf0, shade: 0x2a4a4a, shadeA: 0.3, reed: ramp("3c5f42 587c48 7d9a50 a5b75e c9cf78"),
    poppy: inks({ h: "ff9a78", r: "e2523f", s: "a4313c", k: "4a2438" }), daisy: inks({ w: "fffcf0", s: "c9d6cf", y: "f2b43c" }),
    corn: inks({ h: "a9c4f4", r: "5f82d6", s: "3f59a4", y: "f4e29a" }), cup: inks({ h: "fff0a0", r: "f6c945", s: "c8922f" }), lupin: inks({ h: "e0b8ea", r: "a87acb", s: "75529c" }),
    dots: [0xfffaf0, 0xf6cf55, 0xe8674f, 0x7d9be0, 0xf0a3b4], bird: 0x456a78, fleece: inks({ w: "fffaec", s: "d3cdb8", k: "4c4450", e: "f0e4cc" }), smoke: ramp("c4d2cc dfe6d8 f7f5e4"),
    fence: ramp("5d4236 86603f b08850 d6b06c f0d494"), wall: 0xf6ead0, roof: ramp("8a4640 b8604a dc8a5e"), pane: 0x7c98a0,
    mill: ramp("7e5c4c 9c7657 b99170 d0ac84 e2c69c f0dcb6 faeecb"), cap: ramp("54292f 763a3a 964a40 b35c47 cb7450 e0935f f0b57e"), oak: ramp("3c2c30 5c4038 7c5842 9c7450 bc9364 d8b47e eed39c"),
    lamp: ramp("6f98a2 a9c9c8 e6f3e2"),
  },
  dark: {
    sky: ramp("070b22 0a1029 0e1633 121c3e 17244b 1d2d59 253866 2f4672 3c577e"),
    disc: ramp("d3d6c4 ecebd2 fffbe6"), halo: 0xa9c4ea,
    cloud: ramp("16224a 1f2d58 2b3c68 3d5179 5b7092 8c9fb0"),
    ridges: [ramp("1c2a55 23345f 2b3f6b 364d78"), ramp("17264a 1d3054 263c5f 314b6b")],
    wood: ramp("101d3c 162747 1e3452 29455e 3a5b6c 557c7e"),
    hill: ramp("112a38 17363f 1f4448 295450 38665a 4f7d68 74997c"), grass: ramp("0a1a2a 0f2633 15333c 1d4244 29544d 3b6a5a 5a876e 8bab8a"),
    leaf: ramp("08172a 0d2434 13333e 1c4548 2b5b54 447664 6f9a7e"), leaf2: ramp("0c1b2c 132a37 1c3b42 294f4c 3d6759 5a836a 86a583"),
    bark: ramp("0a1024 141a30 22263e 373a50 555467 7c7a86"), dirt: ramp("222c45 323e56 465268 5d687a 7e8890"),
    stone: ramp("111a35 1c2846 2c3b59 435671 667c8e 98adb0"), water: ramp("0a1c40 0f2850 163762 204a78 326590 5a8fb0 a8cfd8"),
    glint: 0xf4f6e0, shade: 0x040a1a, shadeA: 0.42, reed: ramp("0d2030 163040 24464a 3a5f58 5c7f6c"),
    poppy: inks({ h: "9a5f70", r: "713c58", s: "472644", k: "160f28" }), daisy: inks({ w: "c4d6dc", s: "6f8aa0", y: "a9925e" }),
    corn: inks({ h: "7f9ad8", r: "4a62a8", s: "2c3f7a", y: "9fa088" }), cup: inks({ h: "b9b27a", r: "857f56", s: "4f5548" }), lupin: inks({ h: "8f8fc8", r: "5c5f9e", s: "3a3f74" }),
    dots: [0xb6cad2, 0x92905e, 0x74465c, 0x566cae, 0x8a7494], bird: 0x060a1c, fleece: inks({ w: "a9b8c4", s: "5f7390", k: "10152c", e: "7d8ca0" }), smoke: ramp("26365c 3a4c70 5a6c88"),
    fence: ramp("171a33 272844 423e58 66596e 93808c"), wall: 0x76809a, roof: ramp("2a2042 40304e 5f4660"), pane: 0xffc766,
    mill: ramp("2b2e52 3d4169 545a80 6d7597 8a91ad a6acc2 c3c8d6"), cap: ramp("180f26 261730 3a203a 502c42 6a3e4c 875659 a97a72"), oak: ramp("120f22 221b32 362a42 4f3f54 6a5768 867480 a99a9e"),
    lamp: ramp("f0953c ffd468 fff6c4"),
  },
};

// The mill's walls batter outward and bulge; both edges are drawn, not computed.
const MILL_L = path([[82, 300], [87, 299], [91, 299.6], [96, 298], [100, 298.6], [105, 297], [109, 297.8], [114, 296], [119, 296.8], [124, 295], [129, 295.6], [136, 293.6]]);
const MILL_R = path([[82, 332], [88, 333], [92, 332.4], [97, 334], [102, 333.2], [107, 335], [112, 334.4], [117, 336], [122, 335.4], [127, 337.2], [131, 336.8], [136, 338.6]]);
// The turning sails use six flat colors per mode, so they key out exactly over any new sky.
const SAIL = { light: new Set(ramp("724d49 f8e9af e3c38b b88b64 ffefc2 ac7659")), dark: new Set(ramp("1e1924 b1b7c9 898ca3 46435a b9c0d1 3d333d")) };
// So do the two moths that circle the mill lamp at night.
const MOTH = new Set(ramp("f6e7c4 c9a77a"));

// The mill, repainted around its fixed hub at (316, 79), lamp at (327, 119) and cat's step.
function paintMill(L, P, night) {
  const slump = hand(1, 0, 1.6, 2.4, 0.6, 1.2, 2.6, 1.4, 0.2, 1.6, 2.8, 1.2, 0, 1.4);
  const eave = (x) => 84 + slump((x - 291) / 50) + 1.4 * (1 - ((x - 316) / 25) ** 2);
  for (let y = 84; y < 137; y++) for (let x = 290; x < 342; x++) {
    const [a, b] = [MILL_L(y), MILL_R(y)];
    if (x < a || x > b) continue;
    const u = (x - a) / (b - a);
    const under = y - eave(x);
    let v = 0.88 - 0.52 * u ** 1.15 + rubble(x - 288, y - 84 + 1.2 * u, [4, 5, 3, 5, 4, 3, 5, 4], [8, 6, 9, 5, 10, 7, 8, 6], 641);
    if (under < 5) v -= under < 3 ? 0.3 : 0.14;
    if (x - a < 1) v -= 0.12;
    if (b - x < 1.4) v -= 0.1;
    if (y > 129) v -= 0.05 * (y - 129) * hash(x >> 2, 1, 642); // rising damp
    put(L, x, y, pick(P.mill, clamp(v, 0, 0.999)));
  }
  // Bare patches where the lime wash has gone.
  for (const [x, y, w, h] of [[300, 108, 7, 3], [309, 111, 5, 2], [319, 98, 6, 3], [325, 105, 5, 2], [301, 124, 4, 3], [329, 128, 5, 3]]) for (let j = 0; j < h; j++) for (let i = (j * 2) % 3; i < w - ((j + 1) % 2); i++) put(L, x + i, y + j, P.mill[(i + j) % 4 === 0 ? 1 : 2]);
  // Boat-shaped cap: shingles bow out from the ridge and hang ragged over the wall.
  const cap = (a, v) => {
    const q = a * 2 - 1;
    if (Math.abs(q) > 0.84) v = Math.min(v, 1); // no lone shingle hangs past the corners
    const half = 4 + 19.4 * Math.min(1.04, v) ** 0.62 + hand(0, 1, -0.4, 0.8, 0)(v) * (q < 0 ? 1 : -0.6);
    const x = 316 + q * half;
    return [x, lerp(60 + 1.6 * q * q + (q > 0.2 ? 0.8 : 0), eave(316 + q * 25), v)];
  };
  shingles(L, P.cap, cap, 50, 26, 9, 643, 0.76);
  for (let y = 60; y < 88; y++) for (let x = 318; x < 344; x++) { const i = at(x, y); if (L[i] >= 0 && y < eave(x) + 2 && x - 318 > (88 - y) * 0.36) L[i] = mix(L[i], P.cap[0], 0.32); }
  for (const [x, y, c] of [[311, 61, 4], [312, 60, 5], [313, 60, 6], [314, 59, 6], [315, 59, 5], [316, 60, 6], [317, 60, 5], [318, 61, 5], [319, 61, 4], [320, 62, 3], [313, 61, 4], [314, 60, 4], [315, 60, 5], [316, 61, 4], [317, 61, 4]]) put(L, x, y, P.cap[c]);
  // Window: a sagging lintel, uneven jambs, deep reveal and a proud, worn sill.
  box(L, 303, 92, 10, 11, P.oak[1]);
  for (let j = 0; j < 9; j++) for (let i = 0; i < 8; i++) { const bar = i === 3 || i === 4 && j > 4 || j === 4; put(L, 304 + i, 93 + j + (i > 4 ? 1 : 0), bar ? P.oak[3] : j === 0 ? mix(P.lamp[0], P.oak[0], 0.55) : night ? P.lamp[(i + j) % 5 === 0 ? 2 : j < 4 ? 1 : 0] : mix(P.lamp[j < 4 ? 1 : 0], P.oak[0], 0.3)); }
  timber(L, P.oak, 300, 90, 315, 90, 2, hand(1, 0, 0, 0.6, 1.4), hand(0, 1, 0.4, 0), 644);
  timber(L, P.oak, 302, 92, 302, 103, 1, hand(0, 0, 1, 0), flat, 645);
  timber(L, P.oak, 312, 92, 312, 104, 2, hand(0, 0, -1, 0), hand(0, 0.4, 0), 646);
  timber(L, P.mill.slice(2), 299, 104, 317, 104, 2, hand(0, 0, 1, 1, 0.4), hand(0, 0.5, 1, 0), 647);
  for (let i = 0; i < 17; i++) blend(L, 300 + i, 107 + (i > 6 ? 1 : 0), P.mill[0], 0.4);
  // A slit window above the lamp and a string course that dips across the front.
  box(L, 321, 90, 3, 6, P.oak[1]); box(L, 322, 91, 1, 4, night ? P.lamp[1] : P.oak[0]); box(L, 320, 96, 5, 1, P.mill[5]);
  for (let x = 297; x < 335; x++) { const y = Math.round(110 + hand(0, 0.4, 1, 1.4, 1, 1.8, 1.2, 0.4)((x - 297) / 37)); if ((x * 5) % 23 < 2) continue; put(L, x, y, P.mill[x < 318 ? 6 : 4]); put(L, x, y + 1, P.mill[x < 318 ? 4 : 2]); blend(L, x, y + 2, P.mill[0], 0.45); }
  // Door under a rough stone arch, planks of different widths, a step dished by feet.
  for (let n = 0; n < 11; n++) { const a = Math.PI * (1 - n / 10); const r = [9.4, 10.2, 9, 10.6, 9.6, 11, 9.4, 10.4, 9.2, 10, 9.4][n]; for (let q = 7; q <= r; q += 0.5) for (const o of [-0.09, 0, 0.09]) put(L, 313.5 + Math.cos(a + o) * q, 126 - Math.sin(a + o) * q * 0.9, P.mill[(n % 3) + (n < 6 ? 4 : 2)]); }
  for (const [x, y] of [[304, 126], [305, 129], [304, 132], [322, 127], [321, 130], [322, 133]]) { box(L, x, y, 3, 2, P.mill[x < 310 ? 5 : 3]); put(L, x, y + 2, P.mill[0]); }
  for (let y = 119; y < 136; y++) for (let x = 307; x < 321; x++) {
    if (y < 126 && Math.hypot(x - 313.5, (y - 126) / 0.95) > 7.2) continue;
    const plank = [0, 0, 0, 1, 1, 1, 1, 2, 2, 3, 3, 3, 3, 3][x - 307];
    const edge = [310, 314, 316].includes(x) || x === 307 || x === 320;
    put(L, x, y, edge ? P.oak[0] : P.oak[[3, 2, 4, 2][plank] - (y > 133 - (plank % 2) ? 1 : 0)]);
  }
  for (const y of [122, 130]) for (let x = 308; x < 315 - (y > 125 ? 0 : 1); x++) put(L, x, y + (x > 312 ? 1 : 0), P.oak[0]);
  box(L, 318, 128, 2, 2, night ? P.lamp[1] : P.dirt[4]);
  if (night) { for (let y = 121; y < 134; y++) put(L, 319 + (y < 123 ? -1 : 0), y, P.lamp[1]); for (let x = 308; x < 319; x++) put(L, x, 135, P.lamp[x % 4 === 0 ? 0 : 1]); }
  // Plinth: slabs of uneven length and height. Its flat top at the left is where the cat sits.
  const slab = (x, y, w, h, tone) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (!((i === 0 || i === w - 1) && (j === 0 || j === h - 1))) put(L, x + i, y + j, pick(P.stone, clamp(tone - j * 0.09 + (j === 0 ? 0.16 : 0) - (i === w - 1 ? 0.14 : 0) - (hash(i >> 1, j, x) > 0.8 ? 0.1 : 0), 0, 0.999))); };
  for (let x = 292; x < 345; x++) box(L, x, 136, 1, 6, P.stone[0]);
  for (const [x, y, w, h, t] of [[290, 138, 8, 5, 0.42], [297, 139, 11, 4, 0.34], [307, 139, 7, 4, 0.4], [313, 139, 10, 4, 0.32], [322, 138, 8, 5, 0.36], [329, 139, 9, 4, 0.3], [337, 138, 9, 5, 0.34], [291, 134, 12, 4, 0.72], [302, 134, 6, 4, 0.62], [320, 134, 8, 4, 0.56], [327, 135, 10, 4, 0.5], [336, 134, 7, 4, 0.54]]) slab(x, y, w, h, t);
  for (let i = 0; i < 20; i++) { const y = 136 + (i > 4 && i < 15 ? 1 : 0); put(L, 304 + i, y, P.mill[5]); put(L, 304 + i, y + 1, P.mill[i < 12 ? 4 : 3]); if (i > 0 && i < 19) put(L, 304 + i, y + 2, P.mill[1]); }
  for (let i = 0; i < 26; i++) { const y = 139 + (i > 7 && i < 19 ? 1 : 0); put(L, 301 + i, y, P.mill[4]); put(L, 301 + i, y + 1, P.mill[i % 9 === 4 ? 1 : 3]); if (i > 1 && i < 24) put(L, 301 + i, y + 2, P.mill[0]); }
  // Lamp on a curled bracket.
  for (const [x, y] of [[321, 114], [322, 113], [323, 113], [324, 113], [325, 114], [326, 114], [327, 114], [327, 115], [322, 115], [323, 114]]) put(L, x, y, P.oak[1]);
  sprite(L, 325, 116, art(`
    .kkk.
    kkkkk
    kyWyk
    kyWyk
    kyWyk
    kkyyk
    .kkk.`), { k: P.oak[night ? 3 : 1], y: P.lamp[1], W: P.lamp[2] });
}

// The bridge in its original place: hewn posts that lean apart, sagging rails and ragged plank ends.
function paintBridge(L, P, night) {
  const deck = (x) => 134 + hand(1.4, 0.6, 0, -0.8, -1, -0.4, 0, 0.8, 1.2)((x - 75) / 47);
  for (const [x, y, w, h, c] of [[72, 136, 5, 3, 3], [76, 138, 4, 3, 2], [71, 139, 6, 3, 2], [119, 135, 4, 3, 4], [121, 137, 5, 3, 3], [118, 138, 5, 3, 2]]) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (!((i === 0 || i === w - 1) && (j === 0 || j === h - 1))) put(L, x + i, y + j, P.stone[clamp(c + (j === 0 ? 1 : 0) - (i > w - 2 ? 1 : 0), 0, 5)]);
  timber(L, P.oak, 74, 138, 122, 138, 2, hand(1, -0.4, -1.6, -2, -1.2, -0.2, 1), hand(0.6, 0, 0.4, 0, 0.6), 654);
  for (let x = 75, k = 0; x < 122; k++) {
    const w = [4, 3, 4, 5, 3, 4, 3][k % 7];
    const y = Math.round(deck(x + w / 2) + [0, -1, 0, 0, 1, 0, -1, 0][k % 8]);
    const h = [4, 5, 4, 3, 5, 4][k % 6];
    for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) if (!(i === w - 1 && j === h - 1)) put(L, x + i, y + j, P.oak[clamp((j === 0 ? 6 : j < 2 ? 4 : 3) - (i === w - 1 ? 2 : 0) - (k % 3 === 1 ? 1 : 0), 0, 6)]);
    x += w;
  }
  const tops = [[80, -1, 126], [92, 1, 127], [104, -1, 125], [116, 1, 127]];
  const rail = [[hand(0, 0.8, 1.2, 0), hand(0, 0.6, 0)], [hand(0, 1.6, 0.4, 0), hand(0.4, 0, 0.6)], [hand(0, 0.2, 1.4, 0.4), hand(0, 0.5, 0)]];
  for (let i = 0; i < 3; i++) {
    const [[a, , ya], [b, , yb]] = [tops[i], tops[i + 1]];
    timber(L, P.oak, a + 1, ya + 2, b + 1, yb + 2, 2, ...rail[i], 655 + i);
    timber(L, P.oak, a + 1, ya + 5 + (i === 1 ? 1 : 0), b + 1, yb + 5 - (i === 2 ? 1 : 0), 1, hand(0, 0.6, 0, i), flat, 658 + i);
  }
  for (const [n, [x, lean, y]] of tops.entries()) {
    timber(L, P.oak, x, deck(x) + 4, x + lean, y, 3, flat, [hand(0.6, 0, 0.4), hand(0, 0.5, 0), hand(0.5, 0.6, -0.3), hand(0.2, 0, 0.6)][n], 661 + n);
    put(L, x + lean, y - 1, P.oak[6]); put(L, x + lean + 1, y - 1 - (n % 2), P.oak[5]);
    if (n === 1) for (let k = 0; k < 3; k++) { put(L, x + k, y + 2 + (k > 1 ? 1 : 0), P.dirt[4]); put(L, x + k, y + 4, P.dirt[3]); }
  }
  timber(L, P.oak.slice(0, 5), 80, 127, 79, 115, 1, hand(0, 0, 1, 0, 0), flat, 665);
  for (const [x, y] of [[79, 114], [80, 113], [81, 113], [82, 113], [83, 114], [84, 115], [84, 116]]) put(L, x, y, P.oak[1]);
  sprite(L, 82, 117, art(`
    .kkk.
    kkkkk
    kyWk.
    kyWk.
    kyyk.
    .kk..`), { k: P.oak[night ? 3 : 1], y: P.lamp[1], W: P.lamp[2] });
}

const HILL = spline([[-1, 108], [30, 105], [62, 104], [92, 112], [122, 113], [150, 106], [178, 102], [208, 106], [238, 113], [268, 110], [292, 106], [320, 110], [348, 114], [385, 107]]);
const BANK_L = spline([[111, 131], [113, 128], [115, 126.6], [117, 121], [119, 118], [121, 113], [123, 111.6], [127, 104], [133, 96], [139, 86], [142, 80], [145, 66], [148, 63], [152, 55], [156, 53.6], [160, 48.6], [164, 51], [169, 47.6], [174, 51.4], [180, 54], [184, 50.6], [188, 52], [191, 47], [195, 42.6], [199, 30], [203, 26], [208, 13], [212, 9], [217, 0]]);
const BANK_R = spline([[111, 132], [113, 129.6], [115, 129], [117, 124.6], [119, 123], [121, 118.6], [123, 118.6], [127, 113], [134, 107], [139, 99], [143, 95], [146, 84.6], [152, 81], [156, 84.4], [160, 81.4], [165, 87], [169, 86], [174, 94], [178, 95.6], [183, 106], [187, 107.6], [193, 111.6], [197, 106.6], [201, 107], [205, 99], [209, 99.6], [213, 91], [217, 89]]);
const LANE = spline([[116, 136], [132, 141], [160, 147], [196, 150], [232, 149], [262, 145], [292, 141]]);
const inBrook = (x, y, pad = 0) => y > 111 && x > BANK_L(y) - pad && x < BANK_R(y) + pad;

// A hamlet, drawn house by house. R lit roof, r eaves and shaded tiles, q chimney, w lit wall, s shaded
// wall, p window, k door. The light comes from the left, so each right-hand wall falls into shade.
const HAMLET = [art(`
  ...........q...
  ....rRRRRRRqRR.
  ...rwrRRRRRRRR.
  ..rwwwrRRRrRRRR
  .rwwwwwrRRRRRRR
  .wwwpwwrrrrrrrr
  .wwwwwwssssssss
  .wpwkwwspssspss
  .wwwkwwssssssss
  .wwwkwwssssssss`), art(`
  .q.........
  .qRRRRRRR..
  .RRRRrRRRR.
  RRRRRRRRrRR
  RRrRRRRRRRR
  rrrrrrrrrrr
  .wwwwwwwwss
  .wpwwkwpwss
  .wwwwkwwwss
  .wwwwkwwwss`), art(`
  ....r....
  ...rwr...
  ..rwwwr..
  .rwwwwsr.
  rwwwpwssr
  .wwwwwss.
  .wpwpwss.
  .wwwwwss.
  .wwwwwss.
  .wpwkwss.
  .wwwkwss.`), art(`
  .....RRRRRRR..
  ....RRRRRRrRR.
  ....RRrRRRRRRR
  ....rrrrrrrrrr
  .RRRRwwwwwwwss
  RRRrRwpwwkwpss
  rrrrrwwwwkwwss
  .wpwwwwwwkwwss
  .wwwwwwwwkwwss`)];
const CHURCH = art(`
  ....g.............
  ...ggg............
  ....g.............
  ....R.............
  ...RRr............
  ...RRr............
  ...RRr............
  ..RRRrr...........
  ..RRRrr...........
  ..RRRrr...........
  .RRRRrrr..........
  .rrrrrrr..........
  ..wwwss...........
  ..wpwss...........
  ..wpwss...........
  ..wwwssRRRRRRRRR..
  ..wwwsRRRRRrRRRRR.
  ..wpwsRRrRRRRRRRRR
  ..wwwsrrrrrrrrrrrr
  ..wwwswwwwwwwwwss.
  ..wwwswpwwpwwpwss.
  ..wkwswpwwpwwpwss.
  ..wkwswwwwwwwwwss.
  ..wkwswwwwwwwwwss.`);

const SHEEP = [art(`
  .wwwww..
  wwwwwwkk
  wwwwwwkk
  swwwws..
  .ssss...
  .k..k...`), art(`
  .wwwww..
  wwwwwww.
  wwwwwwwk
  swwwwskk
  .ssss.k.
  .k..k...`), art(`
  ........
  ..wwww..
  .wwwwww.
  wwwwwwkk
  swwwwskk
  .ssssss.`)];
const DUCK = art(`
  ....hh.
  ....heo
  w...hh.
  wbbbbb.
  .bbbbb.`);
const DUCKLING = art(`
  .y.
  .yo
  yy.`);
const RABBIT = [art(`
  ...r.r
  ...rrr
  ..rrrk
  .rrrrr
  wrrrr.
  .rr.r.`), art(`
  ....rr
  ...rrr
  .rrrrk
  wrrrrr
  rrrr..
  r...rr`)];
const HERON = art(`
  ..kk....
  .kww....
  ..wkoo..
  ..w.....
  ..ww....
  ...w....
  ..sws...
  .sssws..
  ssssws..
  .kssw...
  ...oo...
  ...o.o..
  ...o.o..
  ..oo.oo.`);

const meadowCache = {};
function meadowScene(mode) {
  if (meadowCache[mode]) return meadowCache[mode];
  const P = MEADOW[mode];
  const night = mode === "dark";
  const sky = paintSky(P.sky, 104, 511, 0.08);
  if (night) for (let y = 0; y < 90; y++) for (let x = 0; x < W; x++) {
    // Milky Way: a soft diagonal river of light.
    const d = Math.abs(y - 8 - (x - 90) * 0.19 + 9 * (noise(x / 30, 2, 512) - 0.5)) / 15;
    const m = (1 - d) * (0.35 + 0.8 * noise(x / 11, y / 6, 513));
    if (d < 1 && m > 0.2) blend(sky, x, y, 0x5a6fae, Math.min(0.3, Math.ceil((m - 0.2) * 7) * 0.05));
    if (d < 1.1 && hash(x, y, 514) > 0.976) blend(sky, x, y, 0xdfe6ff, 0.35 + 0.4 * hash(x, y, 515));
  }
  paintDisc(sky, 54, 33, 12, P.disc, P.halo, night ? 516 : 0);

  const land = layer();
  // Two hazy ridges, then a patchwork of fields with hedges and a village.
  const ridge = [path([[0, 84], [34, 78], [60, 73], [96, 80], [140, 92], [178, 86], [206, 78], [240, 85], [286, 92], [318, 84], [350, 80], [384, 88]]), path([[0, 94], [40, 92], [84, 96], [130, 93], [170, 97], [210, 92], [252, 95], [300, 91], [340, 95], [384, 92]])];
  for (const [k, top] of ridge.entries()) for (let x = 0; x < W; x++) {
    const y0 = Math.round(top(x) + jag(x / 6, 520 + k) * 1.3);
    for (let y = y0; y < 118; y++) {
      const [id] = facet((x + (y - y0) * 0.7) / 11, y / (k ? 5 : 12), 522 + k);
      const lit = clamp((top(x + 5) - top(x - 5)) / 12, -0.5, 0.5);
      let v = 0.45 + lit * 0.35 + (id - 0.5) * (k ? 0.7 : 0.4) + (y - y0) / 70 + (noise(x / 8, y / 1.3, 524) - 0.5) * 0.14;
      if (y === y0) v += 0.2;
      put(land, x, y, pick(P.ridges[k], clamp(v, 0, 0.999)));
    }
  }
  // Strip fields run down from the village to the hill.
  for (let x = 188; x < 258; x++) for (let y = 99; y < HILL(x) + 1; y++) if (y > 99 + 2.5 * Math.abs(jag(x / 5, 529))) put(land, x, y, pick(P.wood, clamp(0.72 + (Math.floor((x + y * 2) / 9) % 2 ? 0.12 : -0.08) + (noise(x / 3, y, 528) - 0.5) * 0.3, 0, 0.999)));
  // The village stands on those fields: a church among gabled houses, with gardens round their feet.
  const roofs = { R: P.roof[2], r: P.roof[1], q: P.roof[0], w: P.wall, s: mix(P.wall, P.roof[0], 0.32), p: P.pane, k: P.roof[0], g: night ? P.dirt[4] : P.roof[0] };
  const grove = (x, y, w, h, seed) => crown(land, P.wood, [[x, y - h * 0.45, w, h * 0.55]], seed, -0.5, -0.04, 0.6);
  grove(213, 101, 2.6, 13, 561); // a poplar beside the tower
  const place = (x, foot, rows) => sprite(land, x, foot - rows.length + 1, rows, roofs);
  place(214, 102, CHURCH);
  place(231, 102, HAMLET[2]);
  place(203, 104, HAMLET[0]);
  place(237, 106, HAMLET[1]);
  place(223, 108, HAMLET[3]);
  grove(220, 108, 2.4, 5, 562);
  grove(238, 109, 2.4, 4, 563);
  grove(250, 109, 3, 8, 564);
  for (let i = 0; i < 15; i++) { const x = 192 + i * 4.4; const s = 2 + 1.6 * hash(i, 1, 527); crown(land, P.wood, [[x, HILL(x) - s * 0.7, s * 1.2, s]], 525 + i, -0.5, -0.06, 0.6); }
  // Woods on the skyline, back to front.
  for (let i = 0; i < 74; i++) {
    const x = hash(i, 1, 531) * W;
    if (x > 196 && x < 250) continue;
    const s = 5 + 5 * hash(i, 2, 531);
    const y = HILL(x) - 3 + (i / 74) * 5;
    crown(land, P.wood, [[x, y - s * 0.9, s, s * 0.95], [x - s * 0.5, y - s * 0.4, s * 0.7, s * 0.6], [x + s * 0.55, y - s * 0.35, s * 0.7, s * 0.6]], 532 + i, -0.55, (i / 74 - 0.6) * 0.12, 0.8);
  }

  // The mown hill and the near meadow: brushed grass over rolling contours.
  for (let x = 0; x < W; x++) {
    const y0 = Math.round(HILL(x));
    for (let y = y0; y < H; y++) {
      const near = smooth(138, 152, y - 4 * Math.sin(x / 38));
      const roll = Math.sin((y - HILL(x) * 0.8) / 5.5 + x / 70);
      const sz = 1 + (y - 100) / 46;
      let v = lerp(0.6 + roll * 0.09 - (y - y0) * 0.005, 0.6 - (y - 150) * 0.0034, near);
      v += (noise(x / (4.4 * sz), y / (0.85 * sz), 541) - 0.5) * 0.42 + (noise(x / (1.7 * sz), y / 1.2, 542) - 0.5) * 0.2 + (noise(x / 46, y / 14, 543) - 0.5) * 0.3;
      if (y - y0 < 2) v += 0.2;
      put(land, x, y, pick(near > noise(x / 5, y / 2, 544) ? P.grass : P.hill, clamp(v, 0, 0.999)));
      if (y > 114 && near > 0.4 && hash(x, y, 545) > 0.955 && hash(x, y - 1, 545) <= 0.955) { put(land, x, y, P.grass[6]); put(land, x, y + 1, P.grass[3]); }
    }
  }
  // Hedgerows divide the hill.
  // They wander with the ground, thicken into bushes and thin out at the gaps.
  for (const [x0, y0, x1, y1, sway, size] of [
    [136, 118, 176, 129, hand(0, 1.6, 0.4, -1.6, -0.6, 1.8, 0.6, -1), hand(2, 3.6, 2.4, 4.4, 2, 3, 1.6)],
    [250, 117, 292, 125, hand(0, -1, 1.4, 2.4, 0.6, -0.8, 0), hand(1.6, 3, 4.2, 2.2, 3.4, 2.4, 3)],
    [346, 121, 385, 127, hand(0, 1.2, -0.6, 0.8, 2, 0), hand(3, 2, 3.8, 2.6, 4)],
  ]) for (let k = 0; k <= 1; k += 0.045) { const x = lerp(x0, x1, k); const q = size(k); crown(land, P.leaf, [[x, lerp(y0, y1, k) + sway(k) - q * 0.3, q + 0.8, q]], 551 + Math.round(x), -0.5, 0.05, 0.6); }

  // A sandy lane runs from the bridge to the mill door.
  for (let x = 117; x < 294; x++) {
    const c = LANE(x);
    const w = 1.7 + noise(x / 12, 1, 553) * 1.4;
    for (let y = Math.round(c - w); y <= c + w; y++) {
      const u = (y - c) / w;
      put(land, x, y, pick(P.dirt, clamp(0.62 + (noise(x / 5, y, 554) - 0.5) * 0.5 - (Math.abs(u + 0.1) < 0.24 ? 0.2 : 0) - (u > 0.75 ? 0.24 : 0), 0, 0.999)));
    }
    if (hash(x, 1, 555) > 0.6) put(land, x, c - w, P.grass[5]);
    if (hash(x, 2, 555) > 0.5) put(land, x, c + w, P.grass[2 + (x % 3)]);
  }

  // Brook bed: earth banks, pebbles and a stone weir. Water is drawn per frame.
  const water = new Uint8Array(N);
  for (let y = 111; y < H; y++) {
    const [a, b] = [BANK_L(y), BANK_R(y)];
    const e = 1 + (y - 108) / 32;
    for (let x = Math.floor(a - e - 1); x <= b + e + 1; x++) {
      if (x < 0 || x >= W) continue;
      const wob = jag(y / 2.6, x < (a + b) / 2 ? 561 : 562) * 1.2;
      if (x > a + wob && x < b + wob) { water[y * W + x] = 1; put(land, x, y, P.water[1]); } else if (x > a + wob - e && x < b + wob + e) {
        const d = x <= a + wob ? (a + wob - x) / e : (x - b - wob) / e;
        const left = x < (a + b) / 2;
        const kind = "sgegsggesgge"[Math.floor((y + (left ? 0 : 7)) / 3) % 12]; // stone, sod or bare earth
        if (kind === "s" && d < 0.8) put(land, x, y, P.stone[(left ? 1 : 3) + (y % 3 === 0 ? 1 : 0)]);
        else if (kind === "e" && d < 0.6) put(land, x, y, P.dirt[left ? 0 : 1]);
        else put(land, x, y, d < 0.3 ? P.grass[0] : pick(P.grass, 0.3 + 0.5 * hash(x >> 1, y, 564)));
      }
    }
  }
  // Keep the entire swaying plant on dry land. Test against the actual
  // irregular banks before the rocks punch holes in the water mask.
  const bed = water.slice();
  function dryGround(x, y, height, left, right) {
    const first = Math.max(0, x - left);
    const last = Math.min(W - 1, x + right);
    for (let row = y - Math.ceil(height); row <= Math.min(y, H - 1); row++) {
      for (let col = first; col <= last; col++) if (bed[row * W + col]) return false;
    }
    return true;
  }
  const rock = (x, y, w, h, s) => { for (let j = -h; j <= 0; j++) for (let i = -w; i <= w; i++) { const d = (i / w) ** 2 + (j / h) ** 2; if (d < 1 - 0.3 * hash(i, j, s)) { const [id] = facet(i / 2.4 + 9, j / 2 + 9, s); put(land, x + i, y + j, pick(P.stone, clamp(0.52 - (i / w) * 0.2 - (j / h) * 0.34 + (id - 0.5) * 0.36, 0, 0.999))); water[(y + j) * W + x + i] = 0; } } };
  for (const [x, y, w, h] of [[55, 156, 6, 5], [83, 156, 6, 5], [50, 163, 4, 3], [87, 166, 4, 3], [48, 178, 4, 3], [99, 180, 5, 4], [106, 187, 5, 3], [110, 197, 6, 4], [101, 208, 6, 4], [34, 203, 6, 4], [25, 210, 5, 3], [69, 178, 3, 2], [76, 203, 4, 2], [97, 146, 3, 2], [66, 146, 3, 2]]) rock(x, y, w, h, 565 + x);

  // Split-rail fence. posts are [x, lean, height]; every rail lists its two heights and its own bow.
  const fence = (posts, y, rails) => {
    for (const [i, ya, yb, bow, girth] of rails) timber(land, P.fence, posts[i][0] + 1, y - ya, posts[i + 1][0] + 1, y - yb, 2, bow, girth, 575 + i);
    for (const [n, [x, lean, h]] of posts.entries()) {
      timber(land, P.fence, x - 1, y + 1, x - 1 + lean, y - h, 3, n % 2 ? hand(0, 0.6, 0) : flat, hand(0.5, 0, 0.5, -0.6), 577 + n);
      put(land, x + lean, y - h - 1, P.fence[4]); if (n % 2) put(land, x + lean - 1, y - h - 1, P.fence[3]);
      rooted(land, P.grass.slice(3), P.shade, x - 3, x + 4, () => y + 1, [[1, 2, 0, 1, 0, 3, 1, 0], [0, 3, 1, 0, 1, 1, 2, 1], [2, 1, 0, 0, 1, 2, 0, 1]][n % 3]);
    }
  };
  fence([[235, -1, 10], [247, 1, 12], [259, 0, 10], [271, 1, 11], [283, -1, 9]], 142, [
    [0, 8, 9, hand(0, 0.8, 0.4, 0), hand(0, 0.5, 0)], [0, 4, 4, hand(0, -0.6, 0.6, 0), flat],
    [1, 9, 7, hand(0, 1, 1.4, 0), flat], [1, 5, 3, hand(0, 0.6, 0), hand(0.4, 0, 0.5)],
    [2, 8, 8, hand(0, -0.8, 0, 0.6), hand(0, 0.5, 0)], [2, 4, 0, hand(0, 0.8, 0.4, 0), flat],
    [3, 9, 7, hand(0, 1.2, 0.2, 0), flat], [3, 4, 4, hand(0, 0.8, 1, 0), hand(0, 0.4)],
  ]);
  fence([[351, 1, 11], [363, -1, 10], [375, 1, 12], [387, 0, 11]], 143, [
    [0, 8, 8, hand(0, 0.8, 1.2, 0), flat], [0, 4, 3, hand(0, -0.6, 0), flat], [1, 7, 9, hand(0, 1, 0.4, 0), hand(0, 0.5, 0)], [1, 4, 4, hand(0, 0.6, 1, 0), flat],
    [2, 9, 8, hand(0, 0, 0.8, 0), flat], [2, 5, 3, hand(0, 0.8, 0), flat],
  ]);
  // Mill yard: hay barrow, flower pots, sacks, a ground shadow and climbing roses.
  for (let j = 0; j < 6; j++) for (let i = -30; i < 46; i++) if (((i - 8) / 36) ** 2 + ((j - 1) / 5) ** 2 < 1 - 0.25 * hash(i, j, 571)) blend(land, 316 + i, 141 + j, P.shade, P.shadeA);
  for (let k = 0; k < 3; k++) sprite(land, 344 + k * 3, 137 + (k & 1), art(`
    .kk.
    .hw.
    hwws
    hwws
    wwss`), { k: P.fence[1], h: P.dirt[4], w: P.dirt[3], s: P.dirt[1] });
  const cart = { h: P.dirt[4], H: P.dirt[3], y: P.dirt[2], w: P.fence[3], W: P.fence[2], d: P.fence[1], k: P.fence[0], o: P.stone[3] };
  sprite(land, 353, 131, art(`
    .....hhH.........
    ...hHhhHhHh......
    ..hhHHhHhhHhy....
    .hHhhHhHHhHhHy...
    .wwwwwwWwwwwww...
    ..WWdWWWdWWWdW.ww
    ..WdWWdWWWdWWwww.
    ...WWdWWWdWWww...
    ..kookdddddW.....
    .kodkdok..dW.....
    .okkkkko..dd.....
    .kodkdok..kd.....
    ..kookk..........`), cart);
  for (const [x, c] of [[372, 2], [377, 4]]) { box(land, x, 144, 4, 3, night ? 0x4a2c40 : 0xb4583e); box(land, x, 144, 4, 1, night ? 0x6e4454 : 0xdd8258); for (let i = 0; i < 6; i++) put(land, x - 1 + i, 141 + (i % 3), i % 2 ? P.dots[c] : P.grass[5]); }
  // Two straw skeps on their stands: coiled rope walls, a dark flight hole and a weathered board.
  const hive = night ? inks({ h: "9b9290", H: "6f6b7c", s: "474765", k: "101632", b: "2e2b49" }) : inks({ h: "f6da94", H: "dcb163", s: "a87a3e", k: "40291f", b: "7d5739" });
  for (const [x, y, flip] of [[133, 155, false], [144, 158, true]]) {
    sprite(land, x, y, art(`
      ...hh...
      ..hHHs..
      .hHHHHs.
      .ssssss.
      hhHHHHHs
      ssssssss
      hHHkkHHs
      ssskksss
      bbbbbbbb
      .b....b.`), hive, flip);
    rooted(land, P.grass.slice(3), P.shade, x, x + 8, () => y + 10, [1, 2, 0, 0, 1, 0, 3, 1, 2]);
  }
  // Tree shadows and trunks.
  for (const [x, y, rx, ry] of [[42, 139, 30, 4], [16, 142, 15, 3], [95, 126, 10, 2]]) for (let j = -ry; j <= ry; j++) for (let i = -rx; i <= rx; i++) if ((i / rx) ** 2 + (j / ry) ** 2 < 1 - 0.3 * hash((x + i) >> 1, y + j, 572) && !inBrook(x + i, y + j)) blend(land, x + i, y + j, P.shade, P.shadeA);
  limb(land, P.bark, 37, 141, 37, 112, 4.6, 3, 1, 573, -0.9, hand(0.4, -0.4, 0.9, 0, -0.5, 0.6, 0)); limb(land, P.bark, 34, 138, 24, 142, 2.4, 0.5, 0, 574); limb(land, P.bark, 40, 138, 51, 141, 2.4, 0.5, 0, 575);
  limb(land, P.bark, 37, 122, 52, 106, 2, 1, 0, 576); limb(land, P.bark, 37, 120, 22, 108, 2, 1, 0, 577);
  limb(land, P.bark, 14, 142, 14, 126, 2.2, 1.6, 0, 578, -0.9); limb(land, P.bark, 92, 126, 92, 114, 1.6, 1.2, 0, 579, -0.9);
  // Everything built stands in its own layer, over the water and the tree behind the bridge.
  const built = layer();
  paintBridge(built, P, night);
  paintMill(built, P, night);
  // Roses climb the shaded corner, clear of the cat's step and the lamp.
  for (let i = 0; i < 74; i++) {
    const y = 134 - i * 0.6;
    const x = MILL_R(y) - 1.4 + hand(0, -2, 0.6, -3, -0.4, -2.6, 0.8, -1.4, 0.4)(i / 73) + (hash(i, 1, 661) - 0.5) * 3.4;
    if (Math.hypot(x - 327, y - 119) > 7) put(built, x, y, i % 7 === 0 ? P.dots[4] : i % 11 === 0 ? P.dots[2] : P.leaf[1 + (i % 5)]);
  }
  rooted(built, P.grass.slice(2), P.shade, 288, 346, (x) => 142 + hand(0, 1, 0, 1, 0, 0, 1)((x - 288) / 58), [1, 2, 0, 1, 3, 1, 0, 0, 1, 0, 2, 1, 0, 0, 1, 1, 0, 2, 3, 1, 0, 1]);
  rooted(built, P.grass.slice(2), P.shade, 71, 79, () => 141, [2, 1, 3, 1, 0, 2, 1, 2, 1]);
  rooted(built, P.grass.slice(2), P.shade, 117, 126, () => 140, [1, 2, 1, 3, 2, 0, 1, 3, 1, 2]);

  const crowns = layer();
  crown(crowns, P.leaf2, [[92, 102, 9, 7], [86, 108, 8, 6], [98, 108, 8, 6], [92, 111, 10, 5]], 581, -0.55, 0.04);
  crown(crowns, P.leaf, [[36, 88, 15, 11], [24, 97, 15, 11], [50, 97, 14, 11], [36, 101, 18, 12], [18, 107, 12, 9], [55, 107, 12, 9], [30, 113, 15, 8], [46, 114, 14, 8]], 582, -0.6, 0.03);
  crown(crowns, P.leaf2, [[14, 116, 10, 7], [6, 122, 9, 7], [22, 122, 8, 7], [13, 127, 12, 6]], 583, -0.55, 0);

  // Small flowers in drifts across the meadow. Low enough for the dog and the cat to run over.
  const low = [];
  for (let i = 0; i < 420; i++) {
    const x = Math.round(hash(i, 1, 591) * W);
    const y = Math.round(146 + hash(i, 2, 591) ** 0.8 * 66);
    if (!dryGround(x, y, 2, 2, 3) || noise(x / 20, y / 8, 592) < 0.5 || Math.abs(y - LANE(clamp(x, 117, 293))) < 5 || (x > 288 && y < 149)) continue;
    low.push([x, y, P.dots[Math.floor(noise(x / 34, y / 15, 593) * 9) % 5], hash(i, 4, 591)]);
  }
  const plants = [];
  const kinds = [["poppy", P.poppy], ["daisy", P.daisy], ["star", P.corn], ["cup", P.cup], ["spike", P.lupin]];
  for (let i = 0; i < 150; i++) {
    const x = Math.round(hash(i, 1, 594) * W);
    const left = x < 160;
    const y = Math.round((left ? 172 : 206) + hash(i, 2, 594) * (left ? 46 : 14));
    const [kind, ink] = kinds[Math.floor(noise(x / 26, y / 30, 595) * 8) % 5];
    const h = 5 + Math.floor(hash(i, 3, 594) * (left ? 6 : 4));
    const reach = 1 + (HEADS[kind][0].length >> 1);
    if (dryGround(x, y, h + HEADS[kind].length, reach, reach + Math.ceil(h * .35)))
      plants.push({ x, y, kind, ink, h, seed: hash(i, 4, 594) });
  }
  for (let i = 0; i < 230; i++) {
    const x = Math.round(hash(i, 1, 596) * W);
    const y = Math.round((x < 160 ? 158 : 200) + hash(i, 2, 596) ** 0.8 * (x < 160 ? 60 : 20));
    const h = 4 + (y - 156) * 0.09 + hash(i, 3, 596) * 3;
    const n = 2 + (i % 3);
    const reach = Math.ceil((n - 1) * (0.65 + 0.09 * h));
    if (dryGround(x, y, h, reach, reach + Math.ceil(.54 * h))) plants.push({ x, y, n, h });
  }
  // Slide each clump up its own bank, including room for the bending tips.
  for (const [anchor, y, n] of [[45, 176, 5], [14, 201, 5], [112, 192, 5], [108, 203, 6], [94, 172, 4], [116, 186, 4], [20, 208, 5]]) {
    const direction = anchor < (BANK_L(y) + BANK_R(y)) / 2 ? -1 : 1;
    let x = anchor;
    while (x >= 0 && x < W && !dryGround(x, y + 2, 21, n + 1, n + 3)) x += direction;
    for (let k = 0; k < n; k++) {
      const root = x + k * 2 - n;
      if (root < 0 || root >= W) continue;
      plants.push({ x: root, y: y + (k % 3), reed: 9 + Math.floor(hash(anchor, k, 597) * 8), tail: k % 2 === 0 });
    }
  }
  plants.sort((a, b) => a.y - b.y);
  return (meadowCache[mode] = {
    P, night, sky, land, water, crowns, built, low, plants,
    clouds: billow([[470, 44, 110, 26], [366, 40, 100, 24], [262, 34, 86, 16], [166, 44, 96, 22], [72, 58, 74, 14], [-14, 46, 96, 24], [-120, 44, 110, 26]], 601, 42),
    far: billow([[460, 76, 80, 14], [360, 78, 90, 16], [250, 74, 70, 12], [150, 78, 80, 15], [40, 76, 80, 14], [-70, 76, 80, 14]], 611, 26),
  });
}

function windmillMeadow(f, p, mode) {
  const S = meadowScene(mode);
  const { P, night } = S;
  const src = f.slice();
  over(f, S.sky);
  if (night) {
    drawStars(f, p, 621, 130, 92, 0x8fa4e8, 0xf4f6ff, (x, y) => Math.hypot(x - 54, y - 33) > 17);
    drawMeteor(f, p, 0.28, 150, 10, 70, 26, 0xf4f8ff);
  }
  for (const c of S.far(p)) drawCloud(f, c, P.cloud, 54, night ? 0.4 : 0.55);
  for (const c of S.clouds(p)) drawCloud(f, c, P.cloud, 54, night ? 0.62 : 0.95);
  // Swallows sweep over the woods.
  if (!night) for (let i = 0; i < 8; i++) drawBird(f, 190 + 150 * wave(p, 1, i * 0.035) + 9 * wave(p, 5, i * 0.2), 74 + 13 * wave(p, 2, i * 0.04) + 5 * wave(p, 7, i * 0.23), P.bird, p, 90, i * 0.21);
  over(f, S.land);
  drawSmoke(f, p, 238, 95, P.smoke, { n: 7, rise: 20, drift: 14, r1: 2.6, a: 0.6, seed: 5 });

  // Brook: long streaks slide with the current, short glints flicker across it.
  for (let y = 111; y < H; y++) {
    const [a, b] = [BANK_L(y), BANK_R(y)];
    const fall = y >= 152 && y < 164;
    for (let x = Math.max(0, Math.floor(a - 2)); x < Math.min(W, b + 2); x++) {
      const i = y * W + x;
      if (!S.water[i]) continue;
      const u = clamp((x - a) / (b - a));
      const scale = 1 + (y - 110) / 60;
      let v;
      if (fall) v = 0.62 + (loopNoise(x / 1.5, y / 4 - p * 96, 8, 631) - 0.5) * 0.9 + (y > 160 ? 0.3 : y === 152 ? 0.4 : 0);
      else {
        const s = loopNoise((u * (b - a)) / (3.2 * scale), downstream(y, 110, 60) / 4.6 - p * (y < 152 ? 72 : 48), 8, 632);
        const g = loopNoise((x - a) / (6 * scale), downstream(y, 110, 60) / 1.1 - p * 112, 16, 633);
        v = 0.3 + 0.34 * (1 - Math.abs(u - 0.42) * 1.5) + (s - 0.5) * 0.5 + (g > 0.74 ? 0.26 : g < 0.22 ? -0.12 : 0) + (u < 0.1 ? 0.1 : u > 0.9 ? -0.14 : 0);
        if (y < 172 && y >= 164) v += (0.5 * (172 - y)) / 8 * loopNoise(x / 2, y / 2 - p * 48, 8, 634) * 1.4;
      }
      f[i] = pick(P.water, clamp(v, 0, 0.999));
      // Moon road at night, sun sparkle by day.
      const d = Math.abs(x - 72 - 5 * Math.sin(y / 9)) / (5 + (y - 165) * 0.16);
      if (!fall && y > 166 && d < 1 && loopNoise(x / 4 + 3 * wave(p, 3, y / 21), y * 0.9 - p * 32, 16, 635) > 0.5 + d * 0.3) f[i] = mix(f[i], P.glint, night ? 0.85 - d * 0.4 : 0.5 - d * 0.3);
    }
  }
  drawSpray(f, p, 69, 164, 22, P.glint, 16, 636, 5, 14);
  // Something plops: rings spread from a jumping fish.
  const ring = (cx, cy, t, r) => { if (t > 0 && t < 1) for (let a = 0; a < TAU; a += 0.09) { const x = Math.round(cx + Math.cos(a) * r * t); const y = Math.round(cy + Math.sin(a) * r * t * 0.36); if (S.water[at(x, y)]) blend(f, x, y, P.glint, 0.75 * (1 - t)); } };
  for (const [t0, x, y] of [[0.17, 62, 194], [0.63, 84, 192]]) {
    const u = (p - t0) / 0.03;
    ring(x - 5, y, (p - t0) / 0.05, 9); ring(x + 7, y, (p - t0 - 0.028) / 0.07, 13); ring(x + 7, y, (p - t0 - 0.04) / 0.07, 13);
    if (u > 0 && u < 1) { const fx = x - 5 + 12 * u; const fy = y - 26 * u * (1 - u) * 1.9; for (let k = 0; k < 5; k++) { const q = u - k * 0.05; const c = [P.stone[2], P.stone[4], P.stone[5], P.stone[3], P.stone[2]][k]; put(f, x - 5 + 12 * q, y - 49 * q * (1 - q), c); if (k > 0 && k < 4) put(f, x - 5 + 12 * q, y - 49 * q * (1 - q) + 1, P.stone[4]); } blend(f, fx, fy - 1, P.glint, 0.5); }
  }
  // A duck leads her brood around the pool.
  const duck = night ? inks({ h: "1f4a4c", e: "0a1024", o: "9a7a4a", w: "8fa4b4", b: "4c4a60" }) : inks({ h: "2f7a5c", e: "1c2a34", o: "f0a03c", w: "f4efe0", b: "a0805e" });
  const chick = { y: night ? 0x9a9468 : 0xf8d95c, o: night ? 0x8a6a48 : 0xe8893c };
  const swim = (q) => { const a = TAU * q; return [74 + 15 * Math.cos(a), 186 + 5.5 * Math.sin(a), -Math.sin(a)]; };
  for (let k = 4; k >= 0; k--) {
    const [x, y, dx] = swim(p * 2 - k * 0.055 - (k ? 0.02 : 0));
    for (let q = 2; q < 7; q++) { blend(f, x - Math.sign(dx) * q - 1, y + 2 + (q >> 2), P.glint, 0.4 - q * 0.04); }
    if (k) sprite(f, x - 1, y - 1, DUCKLING, chick, dx < 0); else sprite(f, x - 3, y - 3, DUCK, duck, dx < 0);
  }
  // Sheep graze on the hill; by night they lie down.
  for (const [i, [x, y, flip]] of [[186, 112, 0], [198, 118, 1], [214, 113, 0], [226, 121, 1], [166, 115, 1], [276, 114, 0]].entries()) {
    const walk = night ? 0 : 5 * wave(p, 1, i * 0.21);
    const up = wave(p, 3 + (i % 3), i * 0.29) > 0.45;
    for (let q = 0; q < 8; q++) blend(f, x + walk + q, y + 6, P.shade, P.shadeA);
    sprite(f, x + walk, y, SHEEP[night ? 2 : up ? 0 : 1], P.fleece, Boolean(flip));
  }
  drift(f, 100, H, p, 641, (i, m) => { f[i] = mix(f[i], night ? 0x5f7fb0 : P.shade, Math.min(0.17, Math.ceil((m - 0.56) * 22) * 0.045)); });

  // Low flowers nod in the wind.
  for (const [x, y, c, s] of S.low) { const d = Math.round((gust(p, x, s) - 0.4) * 1.1); put(f, x, y, P.grass[2]); put(f, x + d, y - 1, c); put(f, x + d + (y > 168 ? 1 : 0), y - 1, c); if (y > 176) put(f, x + d, y - 2, mix(c, 0xffffff, night ? 0.1 : 0.4)); }
  // Rabbits nibble by the hives, then hop to a better patch.
  const fur = night ? inks({ r: "5e647e", w: "b4c0cc", k: "0c1228" }) : inks({ r: "a5825e", w: "fff6e4", k: "3a2c30" });
  for (const [keys, y] of [[[[0, 122, 0], [0.2, 122, 0], [0.28, 146, 0], [0.7, 146, 0], [0.78, 122, 0], [1, 122, 0]], 178], [[[0, 152, 0], [0.34, 152, 0], [0.4, 134, 0], [0.84, 134, 0], [0.9, 152, 0], [1, 152, 0]], 186]]) {
    const [x, , dx, go] = trail(keys, p);
    const h = go ? Math.abs(wave(p, 42)) : 0;
    for (let q = 0; q < 6; q++) blend(f, x + q, y + 6, P.shade, P.shadeA);
    sprite(f, x, y - h * 4 + (!go && wave(p, 30) > 0.7 ? 1 : 0), RABBIT[go && h > 0.4 ? 1 : 0], fur, dx < 0);
  }

  // Tree crowns ripple in the breeze.
  drawSway(f, S.crowns, [0, 72, 112, 136], (x, y) => { const g = gust(p, x) * smooth(132, 86, y); return [g * 2 + 0.9 * wave(p, 9, -x / 34 + y / 50), 0.6 * wave(p, 8, x / 28 + y / 40)]; });

  over(f, S.built);

  const reeds = (q) => { const g = gust(p, q.x, q.reed); for (let k = 0; k < q.reed; k++) { const u = k / q.reed; put(f, q.x + g * u * u * 3, q.y - k, P.reed[clamp(Math.round(u * 4), 0, 4)]); } if (q.tail) { const x = q.x + g * 3; box(f, x, q.y - q.reed - 2, 2, 4, night ? 0x3a2c40 : 0x7d4f38); put(f, x, q.y - q.reed - 3, P.reed[4]); } };
  for (const q of S.plants) if (q.reed) reeds(q); else if (q.kind) drawFlower(f, P.grass, q, p); else drawTuft(f, P.grass, q.x, q.y, q.h, q.n, 596, p);
  // A heron waits on a rock, then strikes.
  const strike = during(p, 0.44, 0.48, 0.008);
  const bow = Math.round(strike * 3);
  const heron = night ? inks({ k: "0c1228", w: "a8b8c8", s: "4f6488", o: "77705e" }) : inks({ k: "2f3f54", w: "f7f4e6", s: "8aa3b4", o: "d99a4a" });
  for (const [j, row] of HERON.entries()) for (let i = 0; i < row.length; i++) { const c = heron[row[i]]; if (c != null) put(f, 31 + i + (j < 6 ? bow : 0), 188 + j + (j < 6 ? bow : 0), c); }

  if (night) {
    // Mist settles in the hollows.
    for (let y = 104; y < 176; y++) for (let x = 0; x < W; x += 2) {
      const m = noise(x / 46 + 0.5 * Math.cos(TAU * p) + 9, y / 5 + 0.6 * Math.sin(TAU * p) + 9, 671) - 0.62 + 0.1 * Math.exp(-(((y - 140) / 12) ** 2));
      if (m > 0) for (let q = 0; q < 2; q++) { const i = y * W + x + q; if (S.built[i] < 0) f[i] = screen(f[i], 0x7f9cc8, Math.min(0.26, Math.ceil(m * 8) * 0.07)); }
    }
    const k = 0.62 + 0.04 * wave(p, 7) + 0.03 * wave(p, 17);
    pool(f, 327, 120, 32, 0xffa64a, k * 0.8); pool(f, 318, 143, 46, 0xffa64a, k * 0.8, shine, 0.26); pool(f, 308, 97, 13, 0xffa64a, k * 0.4);
    pool(f, 84, 120, 26, 0xffa64a, k * 0.8); pool(f, 92, 142, 30, 0xffa64a, k * 0.6, shine, 0.4);
  }
  // The original sails turn on their own pivot, above the new cap and any lamplight. The hub block is
  // carved around that pivot.
  const sail = SAIL[mode];
  for (let y = 20; y < 137; y++) for (let x = 257; x < 375; x++) { const i = y * W + x; if (sail.has(src[i]) && Math.hypot(x - 316, y - 79) < 59) f[i] = src[i]; }
  sprite(f, 310, 73, art(`
    ...dDDDd.....
    ..DDllllDDd..
    .DllLLLllmDd.
    .DlLLLLlmmDk.
    dDllggglmmDk.
    DllgGGGgmmDkk
    DllgGGGgmmdkk
    DmlgGGGgmmdk.
    .DmmgggmmdDk.
    .DmmmmmmdDkk.
    ..DDmmddDDk..
    ...kDDDDkk...
    .....kkk.....`), { d: P.oak[1], D: P.oak[2], l: P.oak[4], L: P.oak[5], m: P.oak[3], k: P.oak[0], g: P.dirt[2], G: P.dirt[4] });
  if (night) {
    for (let y = 104; y < 136; y++) for (let x = 312; x < 342; x++) { const i = y * W + x; if (MOTH.has(src[i])) f[i] = src[i]; }
    for (let i = 0; i < 34; i++) {
      const x = 8 + hash(i, 1, 681) * 366 + 10 * wave(p, 1 + (i % 3), hash(i, 2, 681)) + 3 * wave(p, 5, i * 0.3);
      const y = 138 + hash(i, 3, 681) * 72 + 6 * wave(p, 2 + (i % 2), hash(i, 4, 681));
      const a = smooth(-0.1, 0.8, wave(p, 3 + (i % 4), hash(i, 5, 681)));
      if (a > 0 && !(S.built[at(Math.round(x), Math.round(y))] >= 0)) { pool(f, x, y, 4.5, 0xd8f060, 0.65 * a, screen, 1, 3); blend(f, x, y, 0xf6ffb8, a); }
    }
  } else {
    // Bees at the hives, butterflies over the flowers, seeds on the wind.
    for (let i = 0; i < 7; i++) { const x = 142 + 15 * wave(p, 3 + (i % 3), i * 0.19) + 4 * wave(p, 11, i * 0.31); const y = 156 + 8 * wave(p, 4 + (i % 2), i * 0.27) + 2 * wave(p, 13, i * 0.4); put(f, x, y, 0x4a3428); put(f, x + 1, y, 0xf4c040); blend(f, x + (Math.floor(p * 288 + i) % 2), y - 1, 0xffffff, 0.8); }
    for (let i = 0; i < 6; i++) {
      const x = [24, 128, 150, 262, 338, 206][i] + 20 * wave(p, 1 + (i % 2), i * 0.3) + 7 * wave(p, 7, i * 0.2);
      const y = [166, 194, 170, 198, 200, 202][i] + 8 * wave(p, 3, i * 0.41) + 3 * wave(p, 9, i * 0.17);
      const c = [0xf6a53c, 0xfff8e6, 0x7fa4ea, 0xf6e06a, 0xf08a70, 0xfff8e6][i];
      sprite(f, x, y, frac(p * 84 + i * 0.4) < 0.5 ? ["oo.oo", ".oko.", "oo.oo"] : [".o.o.", "..k..", ".o.o."], { o: c, k: 0x3c3038 });
    }
    for (let i = 0; i < 26; i++) { const u = frac(p * (1 + (i % 2)) + hash(i, 1, 691)); const x = lerp(-6, W + 6, u); const y = 96 + hash(i, 2, 691) * 96 + 9 * wave(p, 3, i * 0.3) - 12 * u; const j = at(Math.round(x), Math.round(y)); if (j >= 0 && S.built[j] < 0) { blend(f, x, y, 0xfffef2, 0.85); blend(f, x, y + 1, 0xfffef2, 0.35); } }
  }
}

// ================================================================ Snowline Express

const ALPS = {
  light: {
    sky: ramp("7fb0d6 90bddd a2c9e3 b5d5e8 c8e0ec dae9ec eaf0ea f6f3e4 fdf1dc"),
    disc: ramp("ffe9b4 fff4d6 fffdf4"), halo: 0xffe9b8, sun: [226, 24, 14],
    cloud: ramp("9db6d0 b7cbde d0dfe9 e6eef0 f7f7f2 fffefa"),
    snow: ramp("6f8fb8 87a6c8 a3bfd8 bfd5e5 d8e7ef ebf4f6 f8fbf8 fffffb"), rock: ramp("3f5478 516a8e 6883a5 84a0bc a6bfd2"), far: ramp("a3bfda b5cde2 c7dbe9 d9e7ef e9f1f3"),
    pine: ramp("1d3a4c 285062 356a72 4a8781 6da394"), pineFar: ramp("7f9fbc 91b0c8 a8c3d5 c2d6e2"),
    stone: ramp("48506e 5f6a88 7a86a0 98a3b6 b6bfca d5dadc"), ice: ramp("3f7f9c 5599b0 74b3c2 9acbd2 c0e0e0 e8f5f1"),
    red: ramp("4a1c30 74263a 9c3440 c24a48 dc6a54 f0956c"), cream: ramp("a8755a d09c6c ecc68c fae5b8"), gold: ramp("9a6430 d49a44 f6cf74 fff0b4"),
    iron: ramp("161c30 252f48 3a4864 586a86 8499ac c0ccd2"), roof: ramp("232c46 35425e 4c5c78 6d7f98"), wood: ramp("3f2a30 5f3f38 855a42 ad7c52 d0a270"),
    glass: ramp("d99a48 ffc868 ffe8a4"), dark: 0x4a3040, shade: 0x4a6a9c, shadeA: 0.32, glint: 0xffffff, steam: ramp("7389ae 9cb2cc c9d8e4 f1f5f5 ffffff"), flake: 0xffffff, flakeEdge: 0x6d8fba,
    scarf: 0xd9503f, coal: ramp("12141f 20242f 343a48 565f70"), fur: inks({ b: "94694c", B: "6e4a3a", w: "f2e6d2", k: "2c2230" }), hare: inks({ w: "ffffff", s: "b9cbdc", k: "33405c" }),
  },
  dark: {
    sky: ramp("04081a 070d24 0b1330 101a3e 16234c 1e2e5c 293c6e 374d80 47608f"),
    disc: ramp("c9d2ea e8edf6 ffffff"), halo: 0x9db6ea, sun: [44, 28, 10],
    cloud: ramp("121b3c 1a264c 26355f 384a76 526892 7f95b6"),
    snow: ramp("1a2650 253564 35497c 4b6294 6680ac 88a2c4 b2c8dc dfeaf2"), rock: ramp("0b1230 121c40 1c2952 2a3a66 3f527f"), far: ramp("1a2850 22335f 2d406e 3c5180 526a96"),
    pine: ramp("060e20 0b1a30 12293f 1e3d50 335a68"), pineFar: ramp("172449 1e2f57 293d68 3a5079"),
    stone: ramp("10162e 1a2340 283355 3b486c 556488 7a8aa8"), ice: ramp("08122e 0e1f44 18325e 28497c 4873a0 a4c6da"),
    red: ramp("1e0e26 3a1630 5e2038 87303f a94c48 cc7a5c"), cream: ramp("4a3044 7a4e50 aa7860 d6aa7c"), gold: ramp("5c3c3c 9a6a44 dca458 ffe09a"),
    iron: ramp("060a18 0d1428 182240 2a375a 4a5b7c 8596b0"), roof: ramp("0a1126 121b38 1e2b4e 344468"), wood: ramp("140f22 251a2e 3f2c3c 604650 86686a"),
    glass: ramp("e88f34 ffbe54 ffeaa0"), dark: 0x3a1c2c, shade: 0x060c24, shadeA: 0.45, glint: 0xdfeaff, steam: ramp("2c3a66 46588a 6f84ae a0b4d2 d2deec"), flake: 0xf2f7ff, flakeEdge: 0x2c3d6c,
    scarf: 0x9a3a46, coal: ramp("05070f 0c101c 182034 2e3a54"), fur: inks({ b: "4a3c50", B: "2f2740", w: "8c8aa0", k: "0a0c1c" }), hare: inks({ w: "c3d2e6", s: "6b82aa", k: "0c1430" }),
  },
};

const RAIL_Y = 164;
const TRAIN_LEN = 262;
// Leave the viaduct empty for 12 seconds between crossings.
const PASS = 970;
const trainX = (p) => ((49 + PASS * p + 268) % PASS) - 268;
// Time since the engine's nose last passed x, in units of 1.5 seconds.
const sincePass = (p, x) => frac(p - (x - 49 - TRAIN_LEN) / PASS) * 24;

const ARCHES = [164, 215, 266];
// Shores of the river, with coves, spits and ice shelves. The middle and half width guide the floes.
const SHORE_L = path([[169, 205], [173, 203], [176, 198], [179, 197], [182, 190], [185, 188], [187, 181], [190, 179], [193, 169], [195, 170], [198, 160], [201, 158], [204, 147], [207, 146], [211, 135], [217, 126]]);
const SHORE_R = path([[169, 211], [173, 214], [176, 210], [180, 209], [183, 205], [186, 210], [189, 212], [191, 219], [194, 221], [197, 231], [199, 233], [202, 246], [205, 250], [208, 266], [212, 280], [217, 300]]);
const RIVER = (y) => (SHORE_L(y) + SHORE_R(y)) / 2;
const RIVER_W = (y) => (SHORE_R(y) - SHORE_L(y)) / 2;
// Drifted banks: steps, scoops and a cornice, not a ramp.
const NEAR_BANK = spline([[-1, 169], [14, 171], [26, 175], [40, 172.6], [54, 176], [66, 180], [78, 178], [90, 181], [98, 186], [108, 186], [116, 191], [122, 191.6], [128, 198], [136, 200], [142, 206], [149, 208.4], [154, 215], [160, 222]]);
const FAR_BANK = spline([[272, 224], [278, 217], [284, 214.6], [289, 207], [296, 204], [301, 196.6], [310, 194], [317, 186.6], [327, 186], [336, 179], [348, 177.6], [358, 173], [370, 174], [385, 169.6]]);

// A snow-laden pine: stacked ragged tiers, snow on the upper lit edge of each, shade beneath.
function pine(L, r, snow, x, base, h, seed, load = 0.5) {
  const trunk = Math.max(1, Math.round(h * 0.09));
  const top = base - h;
  const n = h < 16 ? 2 + (h > 9 ? 1 : 0) : Math.max(3, Math.round(h / 5.2));
  for (let j = 0; j < h - trunk; j++) {
    const t = j / (h - trunk);
    const tier = Math.floor(t * n);
    const u = frac(t * n);
    const half = h * 0.29 * (0.1 + 0.9 * ((tier + 0.5) / n)) * (0.42 + 0.68 * u) + 0.4;
    for (let i = -Math.ceil(half + 1); i <= half + 1; i++) {
      const droop = Math.abs(i / (half + 0.5)) * 0.5;
      const w = half * (0.86 + 0.34 * hash(i, tier, seed));
      if (Math.abs(i) > w) continue;
      const white = h < 16 ? u < 0.34 && i < half * 0.3 : u + droop < load + 0.3 * (hash(i >> 1, tier, seed + 1) - 0.5) - (i > 0 ? 0.12 : 0);
      const v = 0.56 - (i / (half + 0.5)) * 0.26 - u * 0.22 + (hash(x + i, j, seed + 2) - 0.5) * (h < 16 ? 0.12 : 0.3);
      put(L, x + i, top + j, white ? pick(snow, clamp(v + 0.42 - droop * 0.24, 0, 0.999)) : pick(r, clamp(v, 0, 0.999)));
    }
  }
  box(L, x - (trunk >> 1), base - trunk, Math.max(1, trunk), trunk, r[0]);
}

// A massif under a crest line. A zigzag spine drops from the summit and ribs branch off it like a
// herringbone. Ribs on the lit flank carry bright snow with narrow shade; the far flank reverses that.
// Rock breaks through along the rib edges, lower down.
function massif(L, P, crest, apex, x0, x1, base, light, seed, haze = 0, tint = 0) {
  const spine = (y) => apex[0] - (y - apex[1]) * 0.16 * light + jag(y / 9, seed) * (2 + (y - apex[1]) * 0.07) + jag(y / 3.6, seed + 1) * 1.6;
  for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) {
    const y0 = Math.round(crest(x) + jag(x / 4, seed + 2) * 1.5 + jag(x / 1.9, seed + 3) * 0.6);
    for (let y = y0; y < base; y++) {
      const d = y - y0;
      const off = (x - spine(y)) * light;
      const h = Math.abs(off);
      const rib = frac((y - apex[1] - h * 0.72) / 15 + (noise(x / 19, y / 17, seed + 4) - 0.5) * 1.5 + jag((x + y) / 5, seed + 5) * 0.06);
      const [id] = facet((x + y * 0.5 * light) / 6, (y - x * 0.4 * light) / 8, seed + 6);
      const low = smooth(16, 92, y - apex[1]);
      let v;
      if (off > 0) v = rib < 0.64 ? 0.97 - rib * 0.16 : 0.56 - (rib - 0.64) * 0.3;
      else v = rib < 0.26 ? 0.56 : 0.36 - (rib - 0.26) * 0.12;
      v += (id - 0.5) * 0.12 - low * 0.06;
      if (h < 1.2) v = off > 0 ? 0.99 : 0.2;
      const edge = off > 0 ? Math.abs(rib - 0.7) : Math.abs(rib - 0.32);
      const bare = noise((x - y * 0.6 * light) / 3.2, y / 7, seed + 7) + low * 0.34 - edge * 1.5;
      const c = d > 5 && bare > 0.74 ? pick(P.rock, clamp((off > 0 ? 0.5 : 0.2) + (id - 0.5) * 0.5 + (rib < 0.5 ? 0.14 : 0), 0, 0.999)) : d < 1 ? P.snow[off > 0 ? 7 : 5] : pick(P.snow, clamp(v, 0, 0.999));
      put(L, x, y, mix(c, tint, haze + 0.4 * smooth(base - 40, base, y)));
    }
  }
}

function paintSnow(L, r, x0, x1, topAt, botAt, seed, bright = 0) {
  for (let x = x0; x <= x1; x++) {
    const y0 = Math.round(topAt(x) + jag(x / 9, seed) * 0.8);
    for (let y = y0; y < Math.min(H, botAt(x)); y++) {
      if (x < 0) continue;
      const slope = clamp((topAt(x + 4) - topAt(x - 4)) / 10, -0.4, 0.4);
      let v = 0.78 - slope * 0.3 - (y - y0) * 0.006 + (noise(x / 13, y / 2.6, seed + 1) - 0.5) * 0.42 + (noise(x / 4, y / 1.2, seed + 2) - 0.5) * 0.14 + bright;
      if (y === y0) v += 0.14;
      put(L, x, y, pick(r, clamp(v, 0, 0.999)));
    }
  }
}

// The skier's line down the open slope, v in [0, 1].
const skiLine = (v) => [300 - 78 * v + 7 * Math.sin(v * 19), 121 + 27 * v];

// The whole train, painted once at x = 0 with its nose at the right. Wheels turn per frame.
const BOGIES = [9, 19, 42, 52, 74, 84, 107, 117];
const TENDER_WHEELS = [137, 147, 157];
const DRIVERS = [187, 203, 219];
function paintTrain(P, night) {
  const L = layer();
  // Snow rides on every roof in its own drift: thick in the middle, slumped over one eave, blown bare
  // elsewhere. The bodies below stay machine-straight.
  const drifts = [
    [hand(0, 1, 2, 1.6, 2.6, 3.4, 3, 2, 2.4, 1.2, 1.8, 1, 0), hand(1, 0, 0, 1.4, 0, 0, 1, 2.2, 0.4, 0, -0.6, 1, 0.6)],
    [hand(0, 1.6, 1, 2, 1, -0.6, 0.6, 2, 3, 3.6, 2.4, 2.8, 1.2, 0), hand(0.4, 1.2, 0, 0, -1, -1, 0, 1, 0, 1.8, 2, 0.4, 0, 1)],
  ];
  for (const [k, x] of [[0, 1], [1, 66]]) {
    // Coach: clerestory roof, cream band with curtained windows, lined red panels, truss rods.
    for (let j = 0; j < 7; j++) for (let i = 0; i < 60; i++) { const inset = j < 1 ? 3 : j < 2 ? 1 : 0; if (i >= inset && i < 60 - inset) put(L, x + i, 128 + j, pick(P.roof, clamp(0.9 - j * 0.14 - (i % 10 === 0 ? 0.18 : 0), 0, 0.999))); }
    box(L, x + 6, 125, 48, 3, P.roof[1]); for (let i = 0; i < 11; i++) box(L, x + 9 + i * 4, 126, 2, 1, night ? P.glass[1] : P.glass[2]);
    heaped(L, P, x + 5, x + 54, () => 125, ...drifts[k]);
    for (const [a, b, rise, hang] of k ? [[0, 9, hand(0, 1, 1.4, 0.6), hand(0.6, 2, 1, 0)], [22, 33, hand(-2, -1.6, -2), hand(3, 5, 5.6, 4, 2.6)], [48, 59, hand(0, 0.6, 1, 0), hand(1, 0.4, 2.6, 3.4, 1)]]
      : [[0, 6, hand(0, 1, 0), hand(1, 2.4, 1)], [9, 18, hand(-2.6, -2, -3), hand(4, 5.6, 5, 3)], [36, 46, hand(-3, -2, -2.6), hand(3.4, 4, 5.8, 4.6, 3)], [50, 59, hand(0.4, 1.4, 0.6, 0), hand(0, 1.6, 3, 1.4)]]) heaped(L, P, x + a, x + b, () => 129, rise, hang);
    box(L, x + 1, 135, 58, 18, P.red[3]);
    for (let i = 0; i < 58; i++) { put(L, x + 1 + i, 135, P.cream[1]); for (let j = 136; j < 144; j++) put(L, x + 1 + i, j, P.cream[j === 136 ? 3 : 2]); put(L, x + 1 + i, 144, P.gold[1]); put(L, x + 1 + i, 145, P.red[5]); for (let j = 146; j < 151; j++) put(L, x + 1 + i, j, P.red[i % 12 === 0 ? 1 : j < 148 ? 4 : 3]); put(L, x + 1 + i, 149, i % 12 > 1 && i % 12 < 11 ? P.gold[2] : P.red[3]); put(L, x + 1 + i, 151, P.red[2]); put(L, x + 1 + i, 152, P.red[1]); }
    for (let q = 0; q < 6; q++) {
      const wx = x + 4 + q * 9;
      box(L, wx, 136, 8, 8, P.red[1]);
      box(L, wx + 1, 137, 6, 6, P.glass[1]);
      box(L, wx + 1, 137, 6, 2, P.glass[2]);
      box(L, wx + 1, 137, 1, 5, P.red[4]); box(L, wx + 6, 137, 1, 5, P.red[4]);
      if (hash(q, k, 702) > 0.28) { const h = hash(q, k, 703) > 0.5 ? 1 : 0; box(L, wx + 2 + h, 140, 2, 2, P.dark); box(L, wx + 1 + h, 142, 4, 1, [P.scarf, P.iron[2], P.dark][q % 3]); }
      box(L, wx, 144, 8, 1, P.cream[3]);
    }
    for (const e of [0, 59]) box(L, x + e, 134, 1, 20, P.iron[0]);
    box(L, x - 1, 153, 62, 2, P.iron[1]); box(L, x - 1, 153, 62, 1, P.iron[3]);
    stroke(L, x + 24, 155, x + 28, 158, P.iron[2]); stroke(L, x + 28, 158, x + 34, 158, P.iron[2]); stroke(L, x + 34, 158, x + 38, 155, P.iron[2]);
    box(L, x + 27, 155, 8, 3, P.iron[1]);
    for (const b of [14, 47]) { box(L, x + b - 9, 155, 19, 3, P.iron[1]); box(L, x + b - 9, 155, 19, 1, P.iron[2]); }
    box(L, x + 60, 152, 5, 2, P.iron[1]); box(L, x + 61, 138, 3, 14, P.iron[0]); for (let j = 139; j < 151; j += 2) box(L, x + 61, j, 3, 1, P.iron[2]);
  }
  // Observation rail and tail lamp.
  box(L, 0, 144, 1, 9, P.gold[1]); box(L, 0, 142, 2, 3, 0xff5a48);
  // Tender with a heap of coal.
  for (let i = 0; i < 32; i++) {
    const h = 4 + 3 * Math.sin((i / 31) * Math.PI) + jag(i / 2.4, 705) * 1.2;
    for (let j = 0; j < h; j++) put(L, 132 + i, 141 - j, pick(P.coal, facet(i / 2.2, j / 1.8, 706)[0]));
    if (hash(i, 1, 707) > 0.62) put(L, 132 + i, 141 - Math.round(h) + 1, P.snow[6]);
  }
  for (let j = 0; j < 12; j++) for (let i = 0; i < 35; i++) put(L, 131 + i, 142 + j, j === 0 ? P.red[5] : i === 0 || i === 34 || j === 11 ? P.red[0] : (j === 2 || j === 8) && i > 2 && i < 32 ? P.gold[2] : (i === 3 || i === 31) && j > 2 && j < 8 ? P.gold[2] : P.red[j < 4 ? 4 : j < 8 ? 3 : 2]);
  box(L, 130, 154, 37, 2, P.iron[1]); box(L, 130, 154, 37, 1, P.iron[3]); box(L, 166, 152, 5, 2, P.iron[1]);
  heaped(L, P, 131, 140, () => 142, hand(0, 1.4, 1, 0), hand(0, 0, 1.4, 0)); heaped(L, P, 155, 165, () => 142, hand(0, 0.6, 2, 1, 0), hand(0, 1, 0.4, 0));
  // Cab: curved roof, lined sides, driver at the window.
  for (let j = 0; j < 5; j++) box(L, 168 - (j > 1 ? 2 : 0) + (j < 1 ? 3 : 0), 122 + j, 24 + (j > 1 ? 4 : 0) - (j < 1 ? 6 : 0), 1, P.roof[3 - Math.min(3, j)]);
  heaped(L, P, 170, 191, () => 122, hand(0, 1, 2.4, 3, 2, 2.4, 1, 0), hand(0, 1.4, 0, 0, 1, 2.6, 2, 0.6));
  box(L, 170, 127, 20, 27, P.red[3]); box(L, 170, 127, 1, 27, P.red[5]); box(L, 189, 127, 1, 27, P.red[1]); box(L, 171, 147, 18, 6, P.red[2]);
  for (const [a, b, c, d] of [[172, 142, 16, 1], [172, 151, 16, 1], [172, 142, 1, 10], [187, 142, 1, 10]]) box(L, a, b, c, d, P.gold[2]);
  box(L, 173, 129, 14, 11, P.gold[1]); box(L, 174, 130, 12, 9, night ? P.glass[1] : 0x8fc0cc); box(L, 174, 130, 12, 2, night ? P.glass[2] : 0xd4eaec); box(L, 180, 130, 1, 9, P.gold[1]);
  sprite(L, 181, 132, art(`
    .cccc
    ccccc
    .fff.
    .fff.
    bbbbb
    bbbbb
    bbbbb`), { c: P.iron[1], f: P.cream[3], b: P.iron[3] });
  // Boiler, bands, domes, smokebox, stack and lamp.
  for (let j = 0; j < 19; j++) {
    const v = 0.95 - Math.abs(j - 5) * 0.075;
    for (let i = 0; i < 42; i++) put(L, 190 + i, 131 + j, pick(P.red, clamp(v + (noise(i / 9, j, 708) - 0.5) * 0.08, 0, 0.999)));
    for (const b of [196, 209, 222]) { put(L, b, 131 + j, P.gold[j < 3 ? 2 : j < 8 ? 3 : j < 14 ? 1 : 0]); put(L, b + 1, 131 + j, P.gold[j < 8 ? 1 : 0]); }
    for (let i = 0; i < 17; i++) put(L, 232 + i, 131 + j - (i > 14 ? 0 : 1), pick(P.iron, clamp(v * 0.86 - (i % 8 === 7 ? 0.2 : 0), 0, 0.999)));
  }
  for (let i = 0; i < 4; i++) for (let j = 0; j < 15; j++) put(L, 249 + i, 133 + j, P.iron[i === 3 ? 0 : j < 7 ? 3 : 1]);
  for (let i = 0; i < 40; i += 3) put(L, 191 + i, 133, P.red[5]);
  stroke(L, 191, 137, 246, 137, P.iron[4]); for (let i = 198; i < 246; i += 12) put(L, i, 138, P.iron[1]);
  const dome = (x, w, h, r) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const e = j === 0 ? 1.5 : j === 1 ? 0.5 : 0; if (i >= e && i < w - e) put(L, x + i, 131 - h + j, r[clamp(3 - Math.floor((i / w) * 3.4), 0, 3)]); } };
  dome(200, 8, 7, P.gold); dome(213, 6, 5, P.red.slice(1, 5));
  box(L, 225, 124, 1, 7, P.iron[2]); box(L, 229, 124, 1, 7, P.iron[2]); box(L, 225, 123, 5, 1, P.iron[3]);
  for (let j = 0; j < 12; j++) { const w = j < 2 ? 6 : j < 4 ? 5 : 3; for (let i = -w; i <= w; i++) put(L, 239 + i, 119 + j, j === 3 ? P.gold[2 - (i > 1 ? 1 : 0)] : P.iron[clamp(3 - Math.floor(((i + w) / (2 * w + 1)) * 3.6), 0, 5)]); }
  box(L, 253, 131, 6, 7, P.iron[1]); box(L, 254, 132, 5, 5, P.gold[2]); box(L, 257, 132, 2, 5, P.gold[3]); box(L, 253, 130, 6, 1, P.gold[1]);
  // Running board with settled snow, cylinder, buffer beam and plough.
  box(L, 190, 150, 62, 2, P.iron[1]); box(L, 190, 150, 62, 1, P.red[5]);
  for (let i = 0; i < 56; i++) if (noise(i / 4, 1, 709) > 0.42) put(L, 192 + i, 149, P.snow[noise(i / 4, 1, 709) > 0.6 ? 7 : 5]);
  box(L, 230, 152, 14, 7, P.iron[2]); box(L, 230, 152, 14, 1, P.iron[4]); box(L, 230, 155, 14, 1, P.gold[1]); box(L, 230, 158, 14, 1, P.iron[0]);
  box(L, 246, 150, 7, 5, P.red[3]); box(L, 246, 150, 7, 1, P.red[5]); box(L, 253, 151, 3, 2, P.iron[4]);
  for (let j = 0; j < 9; j++) for (let i = 0; i < 6 + j; i++) put(L, 247 + i, 155 + j, (i + j) % 3 === 0 ? P.red[1] : i > 4 + j ? P.red[5] : P.red[j < 3 ? 4 : 3]);
  return L;
}

function drawWheel(f, x, y, r, a, spokes, P) {
  for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
    const d = Math.hypot(i, j);
    if (d > r + 0.35) continue;
    const s = Math.abs(frac(((Math.atan2(j, i) - a) / TAU) * spokes + 0.5) - 0.5) * (d + 0.6);
    put(f, x + i, y + j, d > r - 0.8 ? P.iron[j < -r * 0.3 ? 5 : 4] : d > r - 1.8 ? P.red[3] : d < 1.3 ? P.gold[2] : s < (r > 5 ? 0.42 : 0.5) ? P.red[4] : P.iron[0]);
  }
}

const FLAKES = [
  [["x"]],
  [[".x.", "xxx", ".x."], ["x.x", ".x.", "x.x"]],
  [art(`
    ..x..
    x.x.x
    .xxx.
    x.x.x
    ..x..`), art(`
    .x.x.
    ..x..
    xxxxx
    ..x..
    .x.x.`)],
  [art(`
    ...x.x...
    x...x...x
    .xx.x.xx.
    ..xxxxx..
    ...xxx...
    ..xxxxx..
    .xx.x.xx.
    x...x...x
    ...x.x...`), art(`
    .x..x..x.
    x.x.x.x.x
    .xx.x.xx.
    ...xxx...
    xxxxxxxxx
    ...xxx...
    .xx.x.xx.
    x.x.x.x.x
    .x..x..x.`)],
];
const DEER = [art(`
  .........k.k
  .........kk.
  .........bb.
  ........bbkb
  .bbbbbbbbbb.
  wbbbbbbbbb..
  wbbbbbbbb...
  .bwwwwwb....
  .b.b..b.b...
  .B.B..B.B...
  .B.B..B.B...`), art(`
  ............
  ............
  ............
  ............
  .bbbbbbbb...
  wbbbbbbbbb..
  wbbbbbbbbbb.
  .bwwwwwb.bbk
  .b.b..b.bbkb
  .B.B..B.B.k.
  .B.B..B.B...`)];
const HARE = [art(`
  ...w.w
  ...www
  .wwwwk
  wwwww.
  swsws.`), art(`
  ....ww
  .wwwwk
  wwwww.
  s...s.
  ......`)];

const alpsCache = {};
function alpsScene(mode) {
  if (alpsCache[mode]) return alpsCache[mode];
  const P = ALPS[mode];
  const night = mode === "dark";
  const sky = paintSky(P.sky, 116, 721, 0.08);
  paintDisc(sky, ...P.sun, P.disc, P.halo, night ? 722 : 0);

  const land = layer();
  const haze = P.sky[7];
  massif(land, { snow: [...P.far, P.far[4], P.far[4], P.far[4]], rock: P.far }, path([[0, 62], [9, 56], [16, 55], [25, 48], [36, 45], [43, 46], [50, 53], [57, 55], [66, 65], [76, 67], [88, 74], [130, 79], [152, 76], [160, 71], [167, 70], [174, 62], [181, 60], [187, 54], [191, 53], [196, 59], [202, 61], [208, 69], [216, 72], [224, 80], [240, 82], [262, 85], [300, 81], [322, 77], [332, 69], [341, 67], [349, 57], [357, 55], [364, 47], [373, 46], [385, 39]]), [190, 54], 0, 384, 140, night ? -1 : 1, 731, 0.24, haze);
  massif(land, P, path([[-1, 117], [10, 108], [18, 107], [26, 94], [34, 91.6], [41, 79], [49, 75], [55, 64], [62, 62.6], [69, 50], [76, 47.6], [82, 37], [88, 34], [95, 25], [99, 32], [105, 35], [109, 45], [117, 48], [122, 57], [130, 59.6], [137, 71], [146, 75], [152, 86], [161, 89.6], [168, 100], [178, 105], [187, 117], [196, 124]]), [95, 26], 0, 200, 150, night ? -1 : 1, 732, 0.03, haze);
  massif(land, P, path([[166, 126], [178, 121], [187, 113], [198, 112], [207, 104], [217, 103], [226, 90], [233, 87], [241, 87.6], [248, 73], [256, 66], [263, 64], [269, 52], [276, 47], [282, 47.6], [288, 35], [295, 30], [300, 21], [306, 17], [311, 24], [315, 31], [323, 34], [329, 46], [339, 50], [345, 63], [353, 66], [359, 80], [368, 84], [376, 97], [385, 104]]), [306, 18], 164, 384, 150, -1, 733, 0, haze);

  // Rolling snowfields with hazy forests, a chapel hamlet and near pines behind the line.
  const hills = [spline([[-1, 112], [50, 116], [110, 130], [180, 142], [240, 138], [310, 122], [385, 108]]), spline([[-1, 128], [60, 136], [130, 148], [200, 152], [270, 146], [330, 136], [385, 128]])];
  paintSnow(land, P.snow, 0, 383, hills[0], () => 170, 741, -0.16);
  for (let i = 0; i < 120; i++) { const x = hash(i, 1, 742) * W; const y = hills[0](x) + 3 + (i / 120) * 9; if (x > 216 && x < 312) continue; const s = 6 + 5 * hash(i, 2, 742) + (i / 120) * 3; pine(land, P.pineFar, P.snow.slice(1, 7), Math.round(x), Math.round(y), Math.round(s), 743 + i, 0.36); }
  paintSnow(land, P.snow, 0, 383, hills[1], () => 172, 744, 0);
  const lit = night ? P.glass[2] : P.glass[1];
  const roofs = { R: P.snow[7], r: P.snow[3], w: P.wood[2], s: P.wood[1], p: lit, k: P.wood[0], g: P.gold[2] };
  const chapel = { ...roofs, R: P.red[4], r: P.red[2], w: P.stone[4], s: P.stone[2], k: P.wood[1] };
  for (const [x, foot, rows, ink] of [[243, 151, CHURCH, chapel], [262, 152, HAMLET[1], roofs], [228, 152, HAMLET[0], roofs], [274, 153, HAMLET[2], roofs]]) {
    rooted(land, P.snow.slice(4), P.shade, x + 1, x + rows[0].length - 2, () => foot, [1, 1, 0, 1, 0, 0, 1, 2, 1]);
    sprite(land, x, foot - rows.length + 1, rows, ink);
  }
  // Snow lies along the nave roof and clings to the windward side of the spire.
  for (let x = 250; x < 260; x++) put(land, x, 143, P.snow[7]);
  for (const [x, y] of [[247, 132], [246, 133], [246, 136], [245, 138], [244, 139], [250, 144], [251, 144], [254, 144], [258, 144]]) put(land, x, y, P.snow[6]);
  for (const [x, y, h] of [[4, 158, 34], [18, 161, 40], [33, 160, 32], [46, 163, 25], [60, 162, 34], [75, 163, 24], [88, 163, 28], [102, 163, 18], [116, 163, 14], [292, 163, 15], [304, 163, 24], [318, 163, 32], [331, 163, 26], [346, 161, 42], [362, 163, 30], [376, 161, 38], [386, 163, 30], [198, 162, 12], [207, 163, 15], [150, 163, 12]]) { for (let i = -h * 0.3; i < h * 0.3; i++) blend(land, x + i + 3, y, P.shade, P.shadeA); pine(land, P.pine, P.snow, x, y, h, 751 + x); }

  // The gorge behind the arches: river, ice shelves, far snow.
  paintSnow(land, P.snow, 0, 383, () => 168, () => H, 760, -0.12);
  const river = new Uint8Array(N);
  for (let y = 169; y < H; y++) for (let x = 84; x < 304; x++) {
    const d = Math.max(SHORE_L(y) - x + jag(y / 2.4, 761) * 1.2, x - SHORE_R(y) - jag(y / 2.4, 762) * 1.2);
    const w = 0;
    if (d < w) { river[y * W + x] = 1; put(land, x, y, P.ice[1]); } else put(land, x, y, pick(P.snow, clamp((d < w + 2 ? 0.95 : 0.5 + (y - 170) * 0.006) + (noise(x / 10, y / 2, 763) - 0.5) * 0.4 - (d >= w + 2 && d < w + 4 ? 0.24 : 0), 0, 0.999)));
  }
  for (const [x, y, h] of [[152, 184, 11], [158, 186, 14], [234, 187, 13], [252, 186, 12], [262, 189, 16], [278, 190, 14]]) pine(land, P.pineFar, P.snow.slice(1, 7), x, y, h, 764 + x, 0.4);

  // Viaduct. Every arch has its own ring of thirteen rough stones: LONG is how far each runs into the
  // wall, PROUD how far it stands into the opening. Pier edges step in and out by course.
  const LONG = [[4, 5, 3, 6, 4, 5, 8, 4, 6, 3, 5, 4, 5], [5, 3, 5, 4, 6, 4, 7, 5, 3, 6, 4, 5, 3], [3, 5, 4, 6, 3, 5, 8, 4, 5, 4, 6, 3, 5]];
  const PROUD = [[0, 1, 0, 0.6, 0, 1, 1.6, 0, 0.8, 0, 1, 0, 0.6], [0.8, 0, 1, 0, 0.6, 0, 1.4, 1, 0, 0.8, 0, 1, 0], [0, 0.8, 0, 1, 0, 0.6, 1.8, 0, 1, 0.4, 0, 0.8, 0]];
  const PIER = [0, 1, 0.4, 1.6, 0, 0.8, 1.4];
  // [distance outside the opening, ring stone index or -1]
  const arch = (n, x, y) => {
    const dx = x + 0.5 - ARCHES[n];
    if (y > 197) return [Math.abs(dx) - 19.5 + PIER[(Math.floor((y - 197) / 3) + n + (dx > 0 ? 3 : 0)) % 7], -1];
    const q = clamp(Math.floor((Math.atan2(197 - y, dx) / Math.PI) * 13), 0, 12);
    return [Math.hypot(dx, 197 - y) - 19.5 + PROUD[n][q], q];
  };
  const inArch = (x, y) => ARCHES.some((_, n) => arch(n, x, y)[0] < 0);
  const COPING = [9, 7, 11, 8, 6, 10, 7, 12, 8, 9, 6];
  const stones = [];
  for (let x = 84, k = 0; x < 303; k++) { const w = COPING[k % 11]; for (let i = 0; i < w; i++) stones[x + i] = [k, i, w]; x += w; }
  const TOOTH = [0, 3, 1, 4, 2, 0, 3, 1];
  for (let y = 168; y < 212; y++) for (let x = 81; x < 306; x++) {
    if (inArch(x, y)) continue;
    const course = Math.floor((y - 174) / 4) + 8;
    if (y > 173 && (x < 84 + TOOTH[course % 8] || x > 302 - TOOTH[(course + 3) % 8])) continue; // toothed ends
    const [k, i, w] = stones[clamp(x, 84, 302)];
    let v;
    if (y <= 173 + [0, 1, 0, 0, 1][k % 5]) { // coping stones, each set a little high, low or chipped
      if (x < 83 || x > 303 || y < 169 + [0, 1, 0, 0, 1, 0][k % 6] || (i === w - 1 && y < 171 - (k % 2))) continue;
      v = 0.8 - (y - 169) * 0.13 + (hash(k, 1, 777) - 0.5) * 0.24 - (i === 0 ? 0.34 : 0) - (y > 171 ? 0.16 : 0);
    } else {
      v = 0.55 + rubble(x - 76, y - 174, [4, 5, 3, 4, 6, 4, 3, 5], [9, 6, 11, 7, 8, 5, 10, 7], 771) - (y - 169) * 0.004;
      if (y < 177 + (k % 2)) v -= 0.24; // shade under the coping
      if (x < 90 || x > 296) v += 0.1;
      for (let n = 0; n < 3; n++) {
        const [d, q] = arch(n, x, y);
        if (q < 0 || d >= LONG[n][q]) continue;
        const a = frac((Math.atan2(197 - y, x + 0.5 - ARCHES[n]) / Math.PI) * 13);
        v = 0.76 + ((q + n) % 2 ? 0.08 : -0.06) + (hash(q, n, 778) - 0.5) * 0.16 - (a < 0.13 ? 0.34 : 0) - (d > LONG[n][q] - 1 ? 0.24 : 0) - (d < 1 ? 0.12 : 0);
      }
    }
    put(land, x, y, pick(P.stone, clamp(v, 0, 0.999)));
    river[y * W + x] = 0;
  }
  // Under each arch the barrel shows a shaded reveal on the left and a lit one on the right, as rough
  // as the ring above it.
  for (let n = 0; n < 3; n++) for (let y = 178; y < 212; y++) {
    const c = ARCHES[n];
    let [a, b] = [c - 1, c];
    while (arch(n, a, y)[0] < 0) a--;
    while (arch(n, b, y)[0] < 0) b++;
    if (b - a < 6) continue;
    const deep = 4 + (Math.floor((y - 170) / 5) % 2);
    for (let k = 1; k <= deep; k++) { put(land, a + k, y, P.stone[k === 1 || (y + n) % 5 === 0 ? 0 : 1]); river[y * W + a + k] = 0; }
    for (let k = 1; k <= 2; k++) { put(land, b - k, y, P.stone[(y + n * 2) % 6 === 0 ? 2 : 4]); river[y * W + b - k] = 0; }
  }
  // Cutwaters: worn boulders at the pier feet under their own caps of snow, collared by broken ice.
  for (const [x, wide, rise] of [[190, [5, 6, 6, 8, 7, 8, 9, 8, 9], hand(0, 1, 2.6, 2, 0.6, 0)], [241, [6, 5, 7, 7, 8, 7, 9, 9, 8], hand(0, 2, 1.4, 2.8, 1, 0)]]) {
    for (let y = 204; y < 213; y++) { const h = wide[y - 204]; for (let i = -h; i <= h - (y % 3 === 0 ? 1 : 0); i++) { put(land, x + i, y, pick(P.stone, clamp(0.58 - i * 0.034 + rubble(i + 20, y - 204, [3, 4, 3], [5, 4, 6, 3], x), 0, 0.999))); river[y * W + x + i] = 0; } }
    heaped(land, P, x - 6, x + 6, () => 204, rise, hand(0, 1, 0, 1.4, 0.4, 0));
    // Broken plates of ice lodge against the pier, each at its own level.
    for (const [a, b, y] of x < 200 ? [[-13, -8, 212], [-6, 1, 213], [3, 5, 212], [8, 13, 213]] : [[-11, -9, 213], [-7, -1, 212], [2, 9, 213], [11, 13, 212]]) for (let i = a; i <= b; i++) {
      put(land, x + i, y, P.snow[i === b ? 4 : 6]); river[y * W + x + i] = 0;
      if (i > a && i < b) { put(land, x + i, y + 1, P.ice[4]); river[(y + 1) * W + x + i] = 0; }
    }
  }
  // Snow on the coping lies in separate drifts; between them the stone is bare.
  for (const [a, b, rise, hang] of [
    [82, 103, hand(0, 1, 1.4, 2, 1, 0.4), hand(1, 3, 1, 0, 1.6, 0)], [109, 131, hand(0, 0.6, 0, 1, 0), hand(0, 1, 2.6, 0.6, 0)], [136, 170, hand(0, 1, 0.4, 1.4, 1, 0), hand(0, 0.6, 1.6, 0, 1, 3.2, 1, 0)],
    [178, 189, hand(0, 0.6, 0), hand(0, 1, 0)], [193, 222, hand(0, 1.2, 0.6, 1.6, 0.4, 0), hand(0, 1.4, 0.4, 2.8, 1.8, 0)], [231, 247, hand(0, 1, 0), hand(0, 0, 1.4, 0)], [252, 284, hand(0, 0.8, 1.4, 0.6, 1.2, 0), hand(0, 2, 3, 0.8, 0, 1.6, 0)], [290, 304, hand(0.4, 1.4, 2, 1), hand(0, 1, 2, 3.4)],
  ]) heaped(land, P, a, b, () => 169, rise, hang);
  for (let x = 84; x < 303; x++) if (hash(x, 1, 776) > 0.8 && !inArch(x, 176)) { const n = 1 + Math.floor(hash(x, 2, 776) * 5); for (let k = 0; k < n; k++) put(land, x, 174 + k, P.ice[k === n - 1 ? 5 : 4]); }

  // Near banks with pines, the cabin and its yard.
  paintSnow(land, P.snow, 0, 158, NEAR_BANK, () => H, 781, 0.02);
  paintSnow(land, P.snow, 274, 383, FAR_BANK, () => H, 782, 0.02);
  for (let y = 169; y < H; y++) for (let x = 0; x < W; x++) if ((x < 158 && y >= NEAR_BANK(x)) || (x > 274 && y >= FAR_BANK(x))) river[y * W + x] = 0;
  for (const [x, y, h] of [[17, 214, 41], [39, 204, 29], [56, 213, 26], [128, 212, 22], [312, 214, 34], [345, 213, 36], [371, 215, 46]]) { for (let k = 0; k < 3; k++) for (let i = -h * 0.26; i < h * 0.42; i++) blend(land, x + i + k * 2, y + k - 1, P.shade, P.shadeA); pine(land, P.pine, P.snow, x, y, h, 783 + x, 0.52); }
  const roof = cottage(land, {
    x: 80, y: 201, w: 18, d: 14, h: 10, rh: 9, roof: P.roof, wall: P.wood.slice(1), stone: P.stone.slice(1), seam: 3, seed: 791,
    ridge: hand(-1, 0.4, 1.6, 2, 0.8, -0.2), eave: hand(0, 1.4, 0.6, 2, 2.4, 1), rake: hand(0, -0.8, 0.8, -0.4), verge: hand(0, 1.4, 0.4, 1.6), side: hand(0, 1, 0, -1), foot: hand(0, 1, 0, 0, 1, 0),
  });
  // Deep snow slides down the roof: a lumpy crest, bays where it has let go and lips over the eave.
  const lie = hand(0.62, 0.84, 0.5, 0.72, 0.94, 1, 0.66, 0.84, 0.58);
  const crest = hand(1, 2.4, 3.2, 2, 2.6, 3.8, 2.4, 1.2, 1);
  for (let a = -0.03; a <= 1.04; a += 0.02) {
    const [x, y] = roof(a, 0);
    for (let k = crest(a); k >= -1; k -= 0.5) put(land, x, y - k, P.snow[k > crest(a) - 1 ? 7 : 6]);
    blend(land, x, y - crest(a) - 1, P.snow[1], 0.75);
    for (let v = 0; v <= lie(a); v += 0.04) { const [i, j] = roof(a, v); put(land, i, j, P.snow[v > lie(a) - 0.12 ? 2 : v > lie(a) - 0.26 ? 4 : v < 0.24 ? 7 : a > 0.86 ? 4 : 6]); }
  }
  for (let v = 0; v < 1.1; v += 0.04) {
    const [x, y] = roof(0, v);
    const l = Math.round(173 - x);
    const n = 1 + Math.round(hand(1.4, 0.6, 1.8, 0.8, 0, 1.2)(v));
    put(land, l, y + 1, P.roof[0]); put(land, l + 1, y + 1, P.roof[1]);
    for (let k = 0; k < n; k++) put(land, l, y - k, P.snow[k === n - 1 ? 7 : 5]);
    blend(land, l - 1, y - n, P.snow[1], 0.6);
    put(land, x, y + 1, P.roof[0]);
  }
  for (const [a, n] of [[0.08, 2], [0.2, 1], [0.32, 3], [0.62, 1], [0.7, 4], [0.8, 2], [0.94, 2]]) { const [x, y] = roof(a, 1); for (let k = 1; k <= n; k++) put(land, x, y + k + 1, P.ice[k === n ? 5 : 4]); }
  chimney(land, 101, 184, 9, P.red, hand(0, 0, 0.6, 1));
  heaped(land, P, 101, 106, () => 175, hand(0, 1.6, 2, 0.4), hand(0, 0, 1, 0));
  timber(land, P.wood, 84, 193, 90, 193, 2, hand(1, 0, 0, 1), flat, 794);
  box(land, 85, 195, 5, 7, P.wood[0]); for (let i = 0; i < 3; i++) for (let j = i === 2 ? 1 : 0; j < 6; j++) put(land, 86 + i, 195 + j, P.red[[4, 3, 2][i]]); put(land, 88, 198, P.gold[2]);
  paneWindow(land, 97, 194, 5, 5, P.cream[3], P.glass, P.wood[1]); paneWindow(land, 105, 194, 5, 5, P.cream[3], P.glass, P.wood[1], 1);
  for (let i = 0; i < 3; i++) put(land, 86 + i, 194, P.pine[2 + (i & 1)]); put(land, 87, 195, P.scarf);
  rooted(land, P.snow.slice(4), P.shade, 79, 112, () => 202, [3, 2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 1, 0, 0, 1, 1, 0, 0, 1, 1, 2, 1, 0, 0, 1, 0, 1, 2, 3, 2, 1]);
  // Woodpile, sledge, snowman and a trodden path.
  sprite(land, 113, 192, art(`
    ...nNNn......
    ..oWonNNn....
    ..woWoWoNn...
    ..Wow.oWoN...
    .oWooWwoWoNn.
    .woWwoowowoN.
    oWo.oWooWo.n.
    woWowoWowoWo.
    .wo.woo.owow.`), { o: P.wood[1], w: P.wood[2], W: P.wood[4], n: P.snow[4], N: P.snow[7] });
  for (let y = 201; y < H; y++) { const x = Math.round(88 + (y - 201) * 0.5 + 3 * Math.sin((y - 201) / 4)); if (y % 3) { put(land, x, y, P.snow[2]); put(land, x + 3, y - 1, P.snow[2]); } else { put(land, x, y, P.snow[4]); } }
  for (const [y, r] of [[208, 4], [202, 3], [197, 2]]) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (i * i + j * j <= r * r + 1) put(land, 72 + i, y + j, P.snow[i < -r * 0.2 ? 7 : i < r * 0.5 ? 6 : 3]);
  box(land, 69, 199, 7, 1, P.scarf); box(land, 74, 200, 1, 3, P.scarf); put(land, 71, 196, P.iron[0]); put(land, 73, 196, P.iron[0]); put(land, 72, 197, 0xf08a3a); box(land, 70, 194, 5, 1, P.iron[0]); box(land, 71, 192, 3, 2, P.iron[0]);
  put(land, 72, 203, P.iron[0]); put(land, 72, 206, P.iron[0]); stroke(land, 68, 202, 65, 199, P.wood[1]); stroke(land, 76, 202, 79, 204, P.wood[1]);
  // Hare tracks cross the right bank.
  for (let i = 0; i < 14; i++) { const x = 300 + i * 5.4; const y = 211 - i * 1.5 + 2 * Math.sin(i); put(land, x, y, P.snow[2]); put(land, x + 1, y - 1, P.snow[3]); }

  // Track: ballast, snowed sleepers, chairs and two bright rails.
  const track = layer();
  for (let x = 0; x < W; x++) {
    const tie = x % 6;
    for (let y = RAIL_Y; y < 169; y++) put(track, x, y, pick(P.stone, clamp(0.5 + (facet(x / 1.7, y / 1.4, 795)[0] - 0.5) * 0.7 - (y - RAIL_Y) * 0.03, 0, 0.999)));
    if (noise(x / 3, 2, 796) > 0.5) put(track, x, 168, P.snow[6]);
    if (tie < 3) { put(track, x, 166, P.wood[tie === 0 ? 3 : 2]); put(track, x, 167, P.wood[1]); put(track, x, 168, P.wood[0]); if (hash(Math.floor(x / 6), 1, 797) > 0.3) put(track, x, 166, P.snow[tie === 2 ? 5 : 7]); }
    put(track, x, RAIL_Y, P.iron[5]); put(track, x, RAIL_Y + 1, P.iron[tie === 1 ? 4 : 1]);
    put(track, x, 167, tie === 1 ? P.iron[4] : P.iron[3]);
    if (x % 48 > 21 && x % 48 < 27) { put(track, x, RAIL_Y + 1, P.iron[3]); if (x % 2) put(track, x, RAIL_Y + 1, P.iron[5]); }
  }
  // The rails stay true. The ballast shoulder below them crumbles, and drifts lie against it.
  const spill = hand(0, 1, 0, 2, 1, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 2, 1, 0, 1, 2, 0, 1);
  for (let x = 0; x < W; x++) { const n = Math.round(spill(x / W)); for (let k = 1; k <= n; k++) if ((x * 7) % 5 > k - 1) put(track, x, 168 + k, P.stone[k === n ? 1 : 2 + ((x >> 1) % 2)]); }
  for (const [a, b, rise, hang] of [
    [0, 17, hand(1, 0, 1, 0), hand(3, 2, 1, 2, 0)], [23, 44, hand(0, 0.6, 1, 0, 0), hand(0, 2, 3.4, 1, 0)], [52, 80, hand(0, 1, 0, 0.6, 0), hand(0, 1, 3, 2, 3, 0)],
    [96, 112, hand(0, 0.6, 0), hand(0, 1, 0)], [140, 156, hand(0, 1, 0), hand(0, 0.6, 0)], [205, 219, hand(0, 0.6, 0.6, 0), hand(0, 1, 0)], [262, 276, hand(0, 1, 0), hand(0, 0.6, 0)],
    [304, 322, hand(0, 1, 0, 0.6, 0), hand(1, 3, 2, 3, 0)], [329, 351, hand(0, 0, 1, 0.4, 0), hand(0, 2, 1, 3, 1, 0)], [358, 383, hand(0, 1, 0.6, 0, 1), hand(0, 3, 2, 3.6, 2)],
  ]) heaped(track, P, a, b, () => 168, rise, hang);
  return (alpsCache[mode] = {
    P, night, sky, land, river, track, train: paintTrain(P, night),
    clouds: billow([[480, 48, 96, 16], [372, 62, 110, 20], [256, 50, 90, 13], [158, 60, 96, 18], [40, 72, 110, 20], [-90, 58, 100, 16]], 801, 34),
  });
}

function drawFlakes(f, P, p, near) {
  // [sprite, count, falls per loop, sway]. Big six-armed crystals turn as they fall.
  for (const [k, count, falls, sway, a] of near ? [[2, 26, 3, 9, 0.95], [3, 11, 3, 13, 1]] : [[0, 90, 1, 5, 0.75], [1, 46, 2, 7, 0.85]]) for (let i = 0; i < count; i++) {
    const s = 810 + k;
    const u = frac(p * (falls + (i % 2)) + hash(i, 1, s));
    const x = ((hash(i, 2, s) * (W + 40) + 34 * u * (falls + (i % 2)) + sway * wave(p, 3 + (i % 3), hash(i, 3, s))) % (W + 40)) - 20;
    const y = lerp(-10, H + 6, u);
    const shape = FLAKES[k][Math.floor(frac(u * 5 + hash(i, 4, s)) * FLAKES[k].length)];
    if (k > 1) sprite(f, x + 1, y + 1, shape, { x: P.flakeEdge }, false, 0.42);
    else if (k === 1) blend(f, x + 1, y + 2, P.flakeEdge, 0.3);
    sprite(f, x, y, shape, { x: P.flake }, false, a);
  }
}

function snowlineExpress(f, p, mode) {
  const S = alpsScene(mode);
  const { P, night } = S;
  over(f, S.sky);
  if (night) {
    drawStars(f, p, 821, 170, 110, 0x8aa4ea, 0xf4f8ff, (x, y) => Math.hypot(x - P.sun[0], y - P.sun[1]) > 15);
    drawMeteor(f, p, 0.36, 196, 12, 58, 22, 0xf4f8ff);
  }
  for (const c of S.clouds(p)) drawCloud(f, c, P.cloud, P.sun[0], night ? 0.5 : 0.8);
  over(f, S.land);
  drift(f, 24, 162, p, 822, (i, m) => { if (S.land[i] >= 0) f[i] = mix(f[i], night ? 0x8fb0e8 : 0xffffff, Math.min(0.2, Math.ceil((m - 0.56) * 22) * 0.05)); });
  // Spindrift smokes off the summits.
  for (const [ax, ay, len, seed] of [[97, 26, 46, 831], [308, 18, 54, 832]]) for (let i = 0; i < len; i++) {
    const t = i / len;
    for (let j = -Math.round(1 + t * 5); j <= 1 + t * 3; j++) {
      const k = (loopNoise(j / 2.2 + 40, i / 8 - p * 48, 8, seed) + 0.42 * (1 - t) - 0.42) * (1 - t);
      if (k > 0.06) blend(f, ax + i, ay + j - t * 6 + 2 * Math.sin(i / 11), P.snow[7], (Math.ceil(Math.min(k, 0.6) * 5) / 5) * (night ? 0.75 : 0.95));
    }
  }
  // A skier carves down the right snowfield, sending up powder.
  const ski = (p * 2 + 0.3) % 1;
  if (ski < 0.8) {
    for (let k = 1; k < 40; k++) { const v = ski / 0.8 - k * 0.011; if (v > 0) { const [x, y] = skiLine(v); blend(f, x, y + 3, P.snow[2], 0.7 * (1 - k / 40)); } }
    const [x, y] = skiLine(ski / 0.8);
    const turn = Math.cos((ski / 0.8) * 19) > 0;
    sprite(f, x - 1, y - 2, art(`
      .c.
      rr.
      .kk
      .b.
      sss`), { c: P.gold[2], r: P.scarf, k: P.iron[3], b: P.iron[1], s: P.iron[0] }, turn);
    for (let k = 0; k < 5; k++) blend(f, x + (turn ? 2 : -2) * (1 + hash(k, 1, 834)), y + 2 - hash(k, 2, 834) * 3, P.snow[7], 0.7);
  }

  // River: slow dark water, sliding glints, ice floes that turn past the piers.
  for (let y = 169; y < H; y++) for (let x = 84; x < 304; x++) {
    const i = y * W + x;
    if (!S.river[i]) continue;
    const s = 1 + (y - 170) / 22;
    const a = loopNoise((x - RIVER(y)) / (4 * s), downstream(y, 170, 22) / 1.2 - p * 72, 8, 841);
    const b = loopNoise((x - RIVER(y)) / (9 * s) + 9, downstream(y, 170, 22) / 2.4 - p * 40, 8, 842);
    let v = 0.3 + (b - 0.5) * 0.5 + (a > 0.72 ? 0.28 : 0) - (y - 190) * 0.003;
    // Arch shadows darken the water, the open sky lights it.
    if (Math.abs(((x - 164 + 25) % 51) - 25) > 15 && y > 200) v -= 0.12;
    f[i] = pick(P.ice, clamp(v, 0, 0.94));
  }
  for (let i = 0; i < 9; i++) {
    const u = frac(p + i / 9 + hash(i, 1, 843) * 0.05);
    const y = 178 + 42 * u * u;
    const x = RIVER(y) + (hash(i, 2, 843) - 0.5) * 1.5 * RIVER_W(y) + 2 * wave(p, 2, i * 0.3);
    const r = 1 + u * 5 * (0.6 + 0.5 * hash(i, 3, 843));
    for (let j = 0; j <= 1 + u; j++) for (let k = -r; k <= r; k++) { const q = at(Math.round(x + k), Math.round(y + j)); if (q >= 0 && S.river[q] && Math.abs(k) < r - j * 0.8 + hash(Math.round(k), i, 844) - 0.4) f[q] = P.snow[j === 0 ? 6 : 3]; }
  }

  // Cabin smoke, and night glow from its windows.
  drawSmoke(f, p, 103, 174, P.steam, { n: 8, cycles: 4, rise: 34, drift: 24, r1: 4.2, a: 0.62, seed: 7 });

  // Exhaust puffs hang where the engine left them, then spread and thin.
  const X = trainX(p);
  const N_PUFFS = 168;
  for (let i = N_PUFFS - 1; i >= 0; i--) {
    const age = frac(p - i / N_PUFFS) * 24;
    if (age > 3.4) continue;
    const t = age / 3.4;
    const bx = trainX(frac(i / N_PUFFS)) + 239;
    if (bx + 6 < -200) continue;
    const x = bx + 10 * t + (hash(i, 1, 851) - 0.5) * 7 * t;
    const y = 117 - 30 * t ** 0.62 + (hash(i, 2, 851) - 0.5) * 6 * t;
    const r = 2.4 + 6.2 * t ** 0.6 + hash(i, 3, 851) * 1.8;
    for (let j = -Math.ceil(r); j <= r; j++) for (let k = -Math.ceil(r); k <= r; k++) {
      const d = (k * k + j * j) / (r * r);
      if (d > 1 - 0.3 * hash(k + i, j, 852)) continue;
      let c = pick(P.steam, clamp(0.52 - (j / r) * 0.4 - (k / r) * 0.16 * (night ? 1 : -0.4) + (hash((k + 40) >> 1, (j + 40) >> 1, 853 + i) - 0.5) * 0.2, 0, 0.999));
      if (night && t < 0.2 && j > 0) c = mix(c, 0xff9a50, 0.45 * (1 - t / 0.2));
      blend(f, x + k, y + j, c, (d > 0.7 ? 0.6 : 0.95) * (1 - smooth(0.4, 1, t)));
    }
  }
  if (night) for (let i = 0; i < 22; i++) { const u = frac(p * 22 + hash(i, 1, 854)); blend(f, X + 239 - 46 * u + 6 * (hash(i, 2, 854) - 0.5), 116 - 24 * u * (0.5 + hash(i, 3, 854)) + 10 * u * u, i % 2 ? 0xffb050 : 0xff7a3c, 1 - u); }

  over(f, S.track);
  const visible = X > -TRAIN_LEN - 6 && X < W + 12;
  if (visible) {
    const x0 = Math.round(X);
    for (let y = 115; y < RAIL_Y + 1; y++) for (let x = Math.max(0, x0); x < Math.min(W, x0 + TRAIN_LEN); x++) { const c = S.train[y * W + x - x0]; if (c >= 0) f[y * W + x] = c; }
    for (const w of BOGIES) drawWheel(f, x0 + w, 160, 4, X / 4, 4, P);
    for (const w of TENDER_WHEELS) drawWheel(f, x0 + w, 160, 4, X / 4, 4, P);
    drawWheel(f, x0 + 236, 160, 4, X / 4, 4, P); drawWheel(f, x0 + 246, 161, 3, X / 3, 4, P);
    const a = X / 7;
    for (const w of DRIVERS) drawWheel(f, x0 + w, 157, 7, a, 8, P);
    // Side rods and main rod follow the crank.
    const [cx, cy] = [Math.cos(a) * 3.6, Math.sin(a) * 3.6];
    for (const o of [0, 1]) { stroke(f, x0 + DRIVERS[0] + cx, 157 + cy + o, x0 + DRIVERS[2] + cx, 157 + cy + o, P.iron[o ? 3 : 5]); }
    stroke(f, x0 + DRIVERS[1] + cx, 156 + cy, x0 + 230, 155, P.iron[5]);
    for (const w of DRIVERS) box(f, x0 + w + cx - 1, 156 + cy, 2, 3, P.gold[2]);
    // Brass bell swings on its frame; the driver leans to look ahead.
    const swing = Math.round(1.4 * wave(p, 36));
    sprite(f, x0 + 226 + swing, 125, [".g.", "ggG", "gGG"], { g: P.gold[2], G: P.gold[1] });
    // Cylinder steam and powder thrown from the rails.
    for (let i = 0; i < 16; i++) { const u = frac(p * 28 + i / 16); const r = 1 + 3 * u; for (let j = -r; j <= r; j++) for (let k = -r; k <= r; k++) if (j * j + k * k <= r * r) blend(f, x0 + 240 - 34 * u + k + 6 * (hash(i, 1, 855) - 0.5), 161 - 5 * u + j, P.steam[j < 0 ? 3 : 2], 0.55 * (1 - u)); }
    for (let i = 0; i < 46; i++) { const u = frac(p * 32 + hash(i, 1, 856)); const w = i < 20 ? 256 : [4, 60, 126, 166][i % 4]; blend(f, x0 + w - 26 * u + 5 * hash(i, 2, 856), 164 - (i < 20 ? 12 : 7) * u * (1 - u) * 3 * hash(i, 3, 856), P.snow[7], 0.9 * (1 - u)); }
  }
  // The passing train shakes snow from a trackside pine.
  for (const [tx, ty, h] of [[60, 134, 30], [318, 136, 28]]) {
    const s = sincePass(p, tx);
    if (s > 0.2 && s < 3) for (let i = 0; i < 26; i++) { const u = (s - 0.2 - hash(i, 1, 857) * 0.9) / 1.4; if (u > 0 && u < 1) { const x = tx - 8 + 16 * hash(i, 2, 857) + 3 * Math.sin(u * 6 + i); const y = ty + 14 * hash(i, 3, 857) + h * u * u; blend(f, x, y, P.snow[7], 1 - u * 0.6); if (i % 3 === 0) blend(f, x + 1, y, P.snow[6], 1 - u); } }
  }

  // Deer graze above the right bank and look up when the train comes; a hare bolts.
  const alert = sincePass(p, 250) < 4 || sincePass(p, 250) > 23.4;
  for (const [i, [x, y, flip]] of [[321, 185, 0], [354, 172, 1]].entries()) {
    const up = alert || wave(p, 3 + i, 0.3 * i) > 0.5;
    for (let q = 0; q < 10; q++) blend(f, x + q + 1, y + 11, P.shade, P.shadeA);
    sprite(f, x, y, DEER[up ? 0 : 1], P.fur, Boolean(flip));
  }
  const bolt = sincePass(p, 180);
  const hx = bolt < 1.8 ? lerp(292, 380, bolt / 1.8) : bolt < 7 ? 400 : bolt < 10.4 ? lerp(400, 292, (bolt - 7) / 3.4) : 292;
  const hop = Math.abs(Math.sin(hx / 5.5));
  if (hx < 396) sprite(f, hx, 206 - (hx - 292) * 0.1 - hop * 3.4 * (hx > 292.5 ? 1 : 0), HARE[hx > 292.5 && hop > 0.4 ? 1 : 0], P.hare, bolt > 7 && bolt < 10.4);

  if (night) {
    const k = 0.62 + 0.04 * wave(p, 9) + 0.03 * wave(p, 21);
    for (const [x, y, r, s] of [[99, 197, 20, 1], [107, 205, 26, 0.34], [87, 204, 14, 0.4], [238, 150, 9, 0.8], [256, 144, 10, 1], [268, 150, 9, 0.8]]) pool(f, x, y, r, 0xffa64c, k * (y > 180 ? 0.8 : 0.6), shine, s);
    const headlamp = X + 259;
    if (visible) {
      // Window light races over the snow, the parapet and the river.
      for (const c of [31, 96]) { pool(f, X + c, 169, 40, 0xffa64c, 0.62, shine, 0.24); pool(f, X + c, 139, 34, 0xffb860, 0.28, shine, 0.3); }
      pool(f, X + 178, 160, 20, 0xffa046, 0.5, shine, 0.6);
      pool(f, X + 180, 134, 13, 0xffb860, 0.35);
      for (let y = 200; y < H; y++) for (const c of [0, 65]) for (let q = 0; q < 6; q++) { const x = Math.round(X + 7 + c + q * 9 + 1.6 * wave(p, 12, y / 7)); const i = at(x, y); if (i >= 0 && S.river[i] && (y + q) % 3) { f[i] = mix(f[i], 0xffb454, 0.6); if (at(x + 1, y) >= 0 && S.river[i + 1]) f[i + 1] = mix(f[i + 1], 0xffb454, 0.4); } }
      pool(f, headlamp, 134, 13, 0xffe2a0, 0.7, screen, 1, 4);
      pool(f, X + 1, 143, 7, 0xff4a3c, 0.6, screen, 1, 3);
    }
    // Headlamp: a soft wedge that lifts snow and track out of the dark. The next train's beam reaches
    // into the frame before its engine does.
    for (const lx of [headlamp, headlamp - PASS]) for (let y = 96; y < 176; y++) for (let x = Math.max(0, Math.ceil(lx)); x < Math.min(W, lx + 150); x++) {
      const d = x - lx;
      const off = Math.abs(y - 134 - d * 0.08) / (2 + d * 0.17);
      if (off >= 1) continue;
      const i = y * W + x;
      const a = (Math.ceil((1 - d / 150) * 6) / 6) * (off < 0.55 ? 1 : 0.55);
      f[i] = screen(shine(f[i], 0xffe0a0, a * 0.34), 0xffe0a0, a * 0.1);
    }
  } else for (let i = 0; i < 26; i++) { // Sun sparkle on fresh snow.
    const x = hash(i, 1, 861) * W;
    const y = x < 150 ? NEAR_BANK(x) + 2 + hash(i, 2, 861) * 34 : x > 280 ? FAR_BANK(x) + 2 + hash(i, 2, 861) * 30 : 154 + hash(i, 2, 861) * 8;
    const k = smooth(0.55, 1, wave(p, 4 + (i % 5), hash(i, 3, 861)));
    if (k > 0 && y < H) { blend(f, x, y, 0xffffff, k); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) blend(f, x + a, y + b, 0xffffff, k * 0.45); }
  }
  drawFlakes(f, P, p, false);
  drawFlakes(f, P, p, true);
}

// ---------------------------------------------------------------- entry

const SCENES = { "amber-orchard": amberOrchard, "sky-harbor": skyHarbor, "windmill-meadow": windmillMeadow, "snowline-express": snowlineExpress };
const frame = new Int32Array(N);

// Repaints one fresh original frame in place. canvas comes from pixel.mjs, mode is "light" or
// "dark" and t is the loop position.
export function enhance(slug, canvas, mode, t) {
  const scene = SCENES[slug];
  if (!scene) return;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) frame[y * W + x] = canvas.get(x, y);
  scene(frame, frac(t), mode);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) canvas.set(x, y, frame[y * W + x]);
}
