// The README uses the night half of the same film as the installed theme.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { millPets } from "./mill-pets.mjs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const sharp = createRequire(resolve("package.json"))("sharp");
sharp.concurrency(1);
const base = fileURLToPath(new URL("../", import.meta.url));
const fontfile = base + "assets/Jersey10-Regular.ttf";
const film = sharp(base + "themes/pixel-horizons-windmill-meadow.webp", { animated: true });
const { width, pageHeight, pages } = await film.metadata();
const pets = await millPets(
  JSON.parse(readFileSync(base + "themes/pixel-horizons-windmill-meadow.json", "utf8")).css,
);
const w = width / 2,
  h = 190,
  center = 146;
const artwork = await film.removeAlpha().raw().toBuffer();
const title = new Map();

// Rasterize the type once on the same pixel grid as the landscape.
async function lettering(text, size, top, radius, colors) {
  const { data, info } = await sharp({ text: { text, font: "Jersey 10 " + size, fontfile, rgba: true } })
    .extractChannel("alpha")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const start = center - Math.floor(info.width / 2);
  for (const layer of ["shadow", "outline", "face"]) {
    const reach = layer === "face" ? 0 : radius;
    const dy = layer === "shadow" ? 2 : 0;
    for (let i = 0; i < data.length; i++) {
      if (data[i] < 128) continue;
      const x = start + (i % info.width),
        y = Math.floor(i / info.width);
      const ink =
        layer === "face"
          ? colors[Math.floor((colors.length * y) / info.height)]
          : layer === "outline"
            ? 0x19112b
            : 0x08091d;
      for (let v = -reach; v <= reach; v++)
        for (let u = -reach; u <= reach; u++) {
          if (u * u + v * v <= reach * reach + 1) title.set(((top + y + v + dy) * w + x + u) * 3, ink);
        }
    }
  }
}

await lettering("Pixel Horizons", 44, 44, 2, [0xfffeed, 0xfff6da, 0xffecb6, 0xffc48a]);
await lettering("Themes for T3 Code", 20, 75, 1, [0xfff0bc, 0xffcc80]);

const frames = [];
for (let i = 0; i < pages; i += 3) {
  const night = Buffer.allocUnsafe(w * pageHeight * 3);
  for (let y = 0; y < pageHeight; y++) {
    const j = ((i * pageHeight + y) * width + w) * 3;
    artwork.copy(night, y * w * 3, j, j + w * 3);
  }
  pets.draw(night, (i * 24000) / pages);
  const frame = night.subarray(8 * w * 3, (8 + h) * w * 3);
  for (const [offset, color] of title) frame.writeUIntBE(color, offset, 3);
  const raw = { width: w, height: h, channels: 3 };
  frames.push(
    await sharp(frame, { raw })
      .resize(2 * w, 2 * h, { kernel: "nearest" })
      .raw()
      .toBuffer(),
  );
}

const raw = { width: 2 * w, height: 2 * h * frames.length, channels: 3, pageHeight: 2 * h };
const delay = frames.map((_, i) => (i % 2 ? 130 : 120));
await sharp(Buffer.concat(frames), { raw })
  .gif({
    colours: 192,
    loop: 0,
    effort: 5,
    dither: 0,
    interFrameMaxError: 4,
    interPaletteMaxError: 10,
    delay,
  })
  .toFile(base + "assets/horizons.gif");
