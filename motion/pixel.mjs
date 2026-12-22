// Artist tools for a single RGB24 frame. Colors are packed 0xRRGGBB.
export const phase = (t, cycles = 1, offset = 0) => {
  const x = t * cycles + offset;
  return x - Math.floor(x);
};
export const sine = (t, cycles = 1, offset = 0) => Math.sin(2 * Math.PI * phase(t, cycles, offset));
export function rng(seed) {
  let state = seed | 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) | 0;
    return (state >>> 0) / 4294967296;
  };
}
export function mix(a, b, amount) {
  const channel = (n) => Math.round(((a >> n) & 255) * (1 - amount) + ((b >> n) & 255) * amount);
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

export function canvas(rgb, width, height) {
  function get(x, y) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= width || y >= height) return -1;
    const i = 3 * (y * width + x);
    return (rgb[i] << 16) | (rgb[i + 1] << 8) | rgb[i + 2];
  }
  function set(x, y, color, alpha = 1) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= width || y >= height || alpha <= 0) return;
    if (alpha < 1) color = mix(get(x, y), color, alpha);
    const i = 3 * (y * width + x);
    rgb[i] = color >> 16;
    rgb[i + 1] = color >> 8;
    rgb[i + 2] = color;
  }
  function line(x1, y1, x2, y2, color, alpha) {
    const n = Math.ceil(Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)));
    for (let i = 0; i <= n; i++) {
      const t = i / (n || 1);
      set(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, color, alpha);
    }
  }
  function rect(x, y, w, h, color, alpha) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) set(x + i, y + j, color, alpha);
  }
  function disk(x, y, radius, color, alpha) {
    const r = Math.floor(radius);
    for (let j = -r; j <= r; j++)
      for (let i = -r; i <= r; i++) if (i * i + j * j <= radius * radius) set(x + i, y + j, color, alpha);
  }
  function sprite(x, y, rows, ink, flip = false, alpha = 1) {
    for (let j = 0; j < rows.length; j++)
      for (let i = 0; i < rows[j].length; i++) {
        const color = ink[rows[j][i]];
        if (color != null) set(x + (flip ? rows[j].length - 1 - i : i), y + j, color, alpha);
      }
  }
  return { get, set, line, rect, disk, sprite, width, height };
}
