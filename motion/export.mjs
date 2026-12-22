// These scenes build on the original animations in the last published collection.
import { execFileSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, writeFileSync, writeSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { FPS, FRAMES, SECONDS, encode } from "../encode.mjs";
import { canvas } from "./pixel.mjs";
import { millPets } from "./mill-pets.mjs";
import { still } from "../still.mjs";
import { tween } from "./tween.mjs";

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

// Most scenes only take their first drawing from the original film. These keep
// a few original actors, so they need new frames between the old ones.
const filmed = new Set([
  "aurora-watch", "bookshop-rain", "christmas-village", "cloudwake", "dragon-pass",
  "jelly-nook", "pearl-abyss", "port-aster", "tempest-run",
]);

// frame(i) returns one drawing with the day and night views side by side.
async function loadFilm(slug) {
  const film = source("themes/pixel-horizons-" + slug + ".webp");
  const { width, pageHeight: height, pages } = await sharp(film, { animated: true }).metadata();
  const size = width * height * 3;
  const cache = base + ".cache/" + slug + ".rgb";
  if (!filmed.has(slug) || !existsSync(cache)) {
    const single = !filmed.has(slug) && slug !== "windmill-meadow";
    const drawings = await sharp(film, { animated: !single }).removeAlpha().raw().toBuffer();
    if (!filmed.has(slug)) {
      return { frame: (i) => drawings.subarray(i * size, (i + 1) * size), width, height, pages: single ? 1 : pages };
    }
    mkdirSync(base + ".cache", { recursive: true });
    const out = openSync(cache + ".part", "w");
    await tween(drawings, { width, height, pages, count: FRAMES }, (frame, i) => writeSync(out, frame, 0, size, i * size));
    closeSync(out);
    renameSync(cache + ".part", cache);
  }
  const fd = openSync(cache);
  const drawing = Buffer.allocUnsafe(size);
  let held = -1;
  const frame = (i) => {
    if (i !== held) readSync(fd, drawing, 0, size, i * size);
    held = i;
    return drawing;
  };
  return { frame, width, height, pages: FRAMES };
}

// render(mode, t) draws one finished view. t is the position in the loop.
export async function scene(slug) {
  const [group] = Object.entries(scenes).find(([, names]) => names.includes(slug));
  const { enhance } = await import("./" + group + ".mjs");
  const { frame: drawing, width, height: h, pages } = await loadFilm(slug);
  const w = width / 2;
  function render(mode, t) {
    // Let the distant dragon take the long way home. Borrow time as it
    // disappears behind the cliffs, without changing the cranes or ferry.
    let flight = t;
    if (slug === "dragon-pass") {
      const progress = Math.max(0, Math.min(1, (t - 0.32) / 0.46));
      flight = t * 1.15 - 0.15 * progress * progress * (3 - 2 * progress);
    }
    const both = drawing(Math.round(flight * pages) % pages);
    const frame = Buffer.allocUnsafe(w * h * 3);
    const start = mode === "dark" ? w * 3 : 0;
    for (let y = 0; y < h; y++) {
      const row = start + y * width * 3;
      both.copy(frame, y * w * 3, row, row + w * 3);
    }
    enhance(slug, canvas(frame, w, h), mode, t);
    return frame;
  }
  return { width: w, height: h, fps: FPS, seconds: SECONDS, render };
}

async function make(slug) {
  const id = "pixel-horizons-" + slug;
  const json = "themes/" + id + ".json";
  const { width: w, height: h, fps, render } = await scene(slug);
  const raw = { width: w, height: h, channels: 3 };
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
    embedded.push((await still(sharp(frame, { raw }), budget)).toString("base64"));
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
  await encode({ id, width: w, height: h, fps, render });
  writeFileSync(base + json, JSON.stringify(theme, null, 2) + "\n");
}

const selected = !import.meta.main ? null : process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
for (const name of selected ?? [])
  if (!Object.hasOwn(scenes, name) && !Object.values(scenes).flat().includes(name))
    throw Error("Unknown scene " + name);
for (const [group, names] of Object.entries(selected ? scenes : {}))
  for (const slug of names)
    if (!selected.length || selected.includes(group) || selected.includes(slug)) await make(slug);
