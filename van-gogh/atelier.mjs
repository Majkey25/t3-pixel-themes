// Four Van Gogh paintings that move in their own brushwork.
//
//   painting(slug) -> { width, height, fps, render(mode, t) }
//
// mode is "light" or "dark". t is the phase of a seamless 24-second loop. render returns packed
// RGB24. Importing this module does no work: the painting loads when painting(slug) is called.

import cafeTerrace from "./cafe-terrace.mjs";
import starryNight from "./starry-night.mjs";
import sunflowers from "./sunflowers.mjs";
import wheatField from "./wheat-field.mjs";

const scenes = {
  "starry-night": starryNight,
  "cafe-terrace": cafeTerrace,
  sunflowers,
  "wheat-field": wheatField,
};

export function painting(slug) {
  if (!Object.hasOwn(scenes, slug)) throw Error("Unknown painting " + slug);
  return scenes[slug]();
}
