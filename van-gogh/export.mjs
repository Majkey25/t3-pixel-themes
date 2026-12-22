// Regenerate the paintings. Use --stills to refresh only the two reduced-motion views.
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { encode, poster } from "../encode.mjs";
import { still } from "../still.mjs";

const sharp = createRequire(resolve("package.json"))("sharp");
const all = ["starry-night", "cafe-terrace", "sunflowers", "wheat-field"];
const names = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
mkdirSync(new URL("./stills/", import.meta.url), { recursive: true });
for (const slug of names.length ? names : all) {
  if (!all.includes(slug)) throw Error("Unknown painting " + slug);
  const { default: painting } = await import("./" + slug + ".mjs");
  const { width, height, render } = painting();
  const id = "van-gogh-" + slug;
  for (const mode of ["light", "dark"]) {
    const frame = render(mode, 0);
    if (!frame.equals(render(mode, 1))) throw Error("Open loop for " + slug + " " + mode);
    poster(id, mode, frame, width, height);
    const image = sharp(frame, { raw: { width, height, channels: 3 } });
    writeFileSync(new URL("./stills/" + slug + "-" + mode + ".avif", import.meta.url), await still(image, 23500));
  }
  await encode({ id, width, height, render });
}
