// The mill scene loops in 36 s. The two animal chases use a separate, much
// longer clock so the dog doesn't run past every time the sails turn.
import { createRequire } from "node:module";
import { resolve } from "node:path";

const sharp = createRequire(resolve("package.json"))("sharp");
const track = /--mill-pets:url\("data:image\/webp;base64,([A-Za-z0-9+/=]+)"\)/;
const previewFrame = 16;

export async function millPets(css) {
  const match = track.exec(css);
  if (!match) throw Error("Missing the mill animal track");
  const file = Buffer.from(match[1], "base64");
  const source = sharp(file, { animated: true });
  const { width, pageHeight: height, pages, delay } = await source.metadata();
  if (width !== 384 || height !== 216 || pages !== 188) throw Error("Unexpected animal track");
  const rgba = await source.ensureAlpha().raw().toBuffer();
  const stride = width * height * 4;
  const frame = (i) => rgba.subarray(i * stride, (i + 1) * stride);
  const duration = delay.reduce((sum, d) => sum + d, 0);

  // Shorten the first wait at the doorstep and give that time back after
  // the cat returns. Every original running frame and both paths stay intact.
  const opening = [720, 155, 650, 800, 155, 650];
  delay[85] += opening.reduce((sum, d, i) => sum + delay[i] - d, 0);
  delay.splice(0, opening.length, ...opening);
  let index = 0;
  for (let i = 12; i + 8 <= file.length;) {
    const n = file.readUInt32LE(i + 4);
    if (file.toString("ascii", i, i + 4) === "ANMF") file.writeUIntLE(delay[index++], i + 20, 3);
    i += 8 + n + (n % 2);
  }
  if (index !== pages) throw Error("Incomplete animal track");

  const still = await sharp(frame(previewFrame), { raw: { width, height, channels: 4 } })
    .webp({ lossless: true, effort: 6 })
    .toBuffer();
  const image = (bytes) => 'url("data:image/webp;base64,' + bytes.toString("base64") + '")';
  const marker = "/* Mill animals at rest. */";
  function embed(styles) {
    // Use an explicit media query so the animated track never starts for
    // someone with reduced motion. The static pair uses the identical crop.
    const picture = "--mill-pets:" + image(file);
    const hold =
      marker +
      "\n@media(prefers-reduced-motion:reduce){" +
      "[data-workspace-area=conversation]{position:relative;isolation:isolate;overflow-x:clip}" +
      '[data-workspace-area=conversation]::after{content:"";position:absolute;inset:0;' +
      "width:max(100%,var(--ph-span,0px));pointer-events:none;z-index:-1;background:" +
      image(still) +
      " 82% center/cover no-repeat}}\n" +
      // On phones, keep the whole dog in frame as well as the mill door.
      // The movie holds two side-by-side views, each with half the offset.
      "@media(max-aspect-ratio:4/5){" +
      "[data-workspace-area=conversation],[data-workspace-area=conversation]::after{background-position:92% center!important}" +
      "@media(prefers-reduced-motion:no-preference){" +
      "[data-workspace-area=conversation]::before{background-position:46% center}" +
      ".dark [data-workspace-area=conversation]::before{background-position:96% center}}}\n";
    const start = styles.indexOf(marker);
    const end = styles.indexOf("/* Measure before the split.");
    if (end < 0 || start > end) throw Error("Missing mill split-view controls");
    return (styles.slice(0, start < 0 ? end : start) + hold + styles.slice(end)).replace(
      track,
      () => picture,
    );
  }

  // Draw the same transparent sprites in posters and exported GIFs. The app
  // paints the layer itself, so the 36-second background stays animal-free.
  function draw(rgb, timeMs = null) {
    let i = previewFrame;
    if (timeMs != null) {
      let t = timeMs % duration;
      i = 0;
      while (i + 1 < pages && t >= delay[i]) t -= delay[i++];
    }
    const pixels = frame(i);
    for (let j = 0, k = 0; j < stride; j += 4, k += 3) {
      if (!pixels[j + 3]) continue;
      const a = pixels[j + 3] / 255;
      for (let c = 0; c < 3; c++) rgb[k + c] = Math.round(pixels[j + c] * a + rgb[k + c] * (1 - a));
    }
    return rgb;
  }
  return { embed, draw };
}
