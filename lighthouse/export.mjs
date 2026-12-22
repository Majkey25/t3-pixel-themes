// Render the four Lighthouse Cove colorways with Node and FFmpeg.
import { encode } from "../encode.mjs";
import { W, H, renderRGB } from "./lighthouse.mjs";

// Map shadows, midtones and highlights separately. Preserve the lamp's warm core
// and the contrast between the bright foam and the dark water beneath it.
const grades = {
  "sea-glass": null,
  "sun-gold": {
    day: ["10152f", "343963", "997152", "ffc254", "fff5c3"],
    night: ["070c23", "1a3760", "92623c", "ffad37", "fff7d4"],
  },
  coral: {
    day: ["150f34", "5f346d", "f15978", "ffa183", "fff1da"],
    night: ["0f062b", "62225c", "dc3969", "ff715e", "ffe3b6"],
  },
  violet: {
    day: ["0c1643", "343487", "9163db", "dfa0fc", "fff4fc"],
    night: ["090623", "381875", "9543ca", "c18eff", "fff0ff"],
  },
};

function makePalette(grade) {
  if (!grade) return (rgb) => rgb;
  const stops = grade.map((hex) => Buffer.from(hex, "hex"));
  const colors = new Map();
  return (rgb) => {
    const out = Buffer.allocUnsafe(rgb.length);
    for (let i = 0; i < rgb.length; i += 3) {
      const r = rgb[i],
        g = rgb[i + 1],
        b = rgb[i + 2];
      const key = (r << 16) | (g << 8) | b;
      let c = colors.get(key);
      if (c === undefined) {
        const y = (0.22 * r + 0.68 * g + 0.1 * b) / 64;
        const j = Math.floor(y);
        const t = y - j;
        const amount = (r > b && r > g ? 0.4 : 0.53) * (1 - 0.44 * Math.min(1, Math.max(0, (g - r) / 85)));
        const channel = (x, k) =>
          Math.round(x * (1 - amount) + (stops[j][k] * (1 - t) + stops[j + 1][k] * t) * amount);
        c = (channel(r, 0) << 16) | (channel(g, 1) << 8) | channel(b, 2);
        colors.set(key, c);
      }
      out[i] = c >> 16;
      out[i + 1] = c >> 8;
      out[i + 2] = c;
    }
    return out;
  };
}

const hue = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
if (hue && !Object.hasOwn(grades, hue)) throw Error("Unknown color " + hue);
for (const name of hue ? [hue] : Object.keys(grades)) {
  const grade = grades[name];
  const day = makePalette(grade?.day);
  const night = makePalette(grade?.night);
  await encode({
    id: "pixel-horizons-lighthouse-cove-" + name,
    width: W,
    height: H,
    fps: 24,
    still: new URL("./stills/" + name, import.meta.url),
    lossless: true,
    render: (mode, t) => (mode === "light" ? day(renderRGB("day", t)) : night(renderRGB("night", t))),
  });
}
