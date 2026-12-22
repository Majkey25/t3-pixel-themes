// The static fallback fits inside the CSS. Keep full chroma resolution so
// small objects such as lanterns and flowers retain their colored edges.
export async function still(image, budget) {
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
  return best;
}
