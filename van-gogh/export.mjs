// Regenerate the artwork. Use --stills to refresh only the two reduced-motion views.
import { encode } from "../encode.mjs";
import { painting } from "./atelier.mjs";

const names = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
for (const slug of names.length ? names : ["starry-night", "cafe-terrace", "sunflowers", "wheat-field"]) {
  const scene = painting(slug);
  for (const mode of ["light", "dark"]) {
    if (!scene.render(mode, 0).equals(scene.render(mode, 1)))
      throw Error("Open loop for " + slug + " " + mode);
  }
  await encode({
    ...scene,
    id: "van-gogh-" + slug,
    still: new URL("./stills/" + slug, import.meta.url),
  });
}
