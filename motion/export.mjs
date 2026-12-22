// These scenes build on the original animations in the last published collection.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { encode } from "../encode.mjs";
import { canvas } from "./pixel.mjs";
import { millPets } from "./mill-pets.mjs";

const sharp = createRequire(resolve("package.json"))("sharp");
sharp.concurrency(1);
sharp.cache(false);
const base = fileURLToPath(new URL("../", import.meta.url));
const original = "0dc9c27c6e94b7a55d288306fd6f8f6d8adc0bd2";
const scenes = {
  country: ["amber-orchard", "sky-harbor", "windmill-meadow", "snowline-express"],
  machines: ["signal-city", "lunar-relay", "prism-rift", "ember-foundry"],
  wildlife: ["glass-reef", "jelly-nook", "pearl-abyss", "cloudwake", "dragon-pass"],
  worlds: ["aurora-watch", "christmas-village", "bookshop-rain", "port-aster", "tempest-run"],
};

function source(file) {
  return execFileSync("git", ["show", original + ":" + file], {
    cwd: base,
    maxBuffer: 20 * 1024 ** 2,
  });
}

// The static fallback fits inside the CSS. Keep full chroma resolution so
// small objects such as lanterns and flowers retain their colored edges.
async function still(image, budget) {
  let best;
  let lo = 12,
    hi = 65;
  while (lo <= hi) {
    const quality = (lo + hi) >> 1;
    const file = await image.clone().avif({ quality, effort: 5, chromaSubsampling: "4:4:4" }).toBuffer();
    if (file.length <= budget) {
      best = file;
      lo = quality + 1;
    } else {
      hi = quality - 1;
    }
  }
  if (!best) throw Error("Still exceeds its CSS budget of " + budget);
  return best.toString("base64");
}

async function make(slug, enhance) {
  const id = "pixel-horizons-" + slug;
  const json = "themes/" + id + ".json";
  const film = source("themes/" + id + ".webp");
  const decoder = sharp(film, { animated: true });
  const { width, pageHeight: h, pages } = await decoder.metadata();
  const w = width / 2;
  const raw = { width: w, height: h, channels: 3 };
  const sourceFrames = process.argv.includes("--stills") ? sharp(film) : decoder;
  const frames = await sourceFrames.removeAlpha().raw().toBuffer();
  function render(mode, t) {
    const index = Math.round(t * pages) % pages;
    const frame = Buffer.allocUnsafe(w * h * 3);
    const start = index * width * h * 3 + (mode === "dark" ? w * 3 : 0);
    for (let y = 0; y < h; y++) {
      const row = start + y * width * 3;
      frames.copy(frame, y * w * 3, row, row + w * 3);
    }
    enhance(slug, canvas(frame, w, h), mode, t);
    return frame;
  }
  const theme = JSON.parse(readFileSync(base + json, "utf8"));
  const old = JSON.parse(source(json).toString("utf8"));
  const pets = slug === "windmill-meadow" ? await millPets(old.css) : null;
  const data = /data:image\/(?:webp|avif);base64,([A-Za-z0-9+/=]+)/g;
  // Signal City sets its night scene first and overrides it for light mode.
  const nightFirst = slug === "signal-city";
  // Share the profile's 2 MiB limit across the pack. Leave room for the
  // separate character sprites in Windmill Meadow and Christmas Village.
  const encoded = [...old.css.matchAll(data)].slice(0, 2).reduce((n, m) => n + m[1].length, 0);
  const target = slug === "christmas-village" ? 26500 : w > 384 ? 16700 : 14500;
  const budget = Math.min(
    target,
    Math.floor(((99700 - old.css.length + encoded) * 3) / 8),
    pets ? 10100 : Infinity,
  );
  const embedded = [];
  for (const mode of ["light", "dark"]) {
    const frame = render(mode, 0);
    if (!frame.equals(render(mode, 1))) throw Error("Loop does not close for " + slug + " " + mode);
    const poster = "assets/scenes/" + id + "-" + mode + ".png";
    // The ships, car and animal masks depend on the exact source frame.
    // Use the animation itself so artwork and actors cannot drift apart.
    embedded.push(await still(sharp(frame, { raw }), budget));
    if (pets) pets.draw(frame);
    await sharp(frame, { raw })
      .png()
      .toFile(base + poster);
  }
  if (nightFirst) embedded.reverse();
  // The dog in Windmill Meadow is a separate third image with its own clock.
  let index = 0;
  theme.css = theme.css.replace(data, (match) =>
    index < 2 ? "data:image/avif;base64," + embedded[index++] : match,
  );
  if (pets) theme.css = pets.embed(theme.css);
  if (index !== 2 || theme.css.length > 100000) throw Error("Invalid embedded stills " + id);
  const fps = pages / 24;
  await encode({ id, width: w, height: h, fps, render });
  writeFileSync(base + json, JSON.stringify(theme, null, 2) + "\n");
}

const selected = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
for (const name of selected)
  if (!Object.hasOwn(scenes, name) && !Object.values(scenes).flat().includes(name))
    throw Error("Unknown scene " + name);
for (const [group, names] of Object.entries(scenes)) {
  for (const slug of names) {
    if (selected.length && !selected.includes(group) && !selected.includes(slug)) continue;
    const { enhance } = await import("./" + group + ".mjs");
    await make(slug, enhance);
  }
}
