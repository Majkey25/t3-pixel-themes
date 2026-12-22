import { createSimulator } from "./simulator.js";

const scenes = [
  [
    "lighthouse-cove-sea-glass",
    "Lighthouse Cove · Sea Glass",
    "A green tide breaks on the rocks below the keeper’s cottage. At night, the beam sweeps across the bay.",
    "#74e0c6",
  ],
  [
    "lighthouse-cove-sun-gold",
    "Lighthouse Cove · Sun Gold",
    "Gold catches the edges of the cliffs and the crests of the waves. After dark, follow the beam out to sea.",
    "#ffcf6e",
  ],
  [
    "lighthouse-cove-coral",
    "Lighthouse Cove · Coral",
    "A coral sky warms the white tower. After sunset, the windows of the keeper’s cottage light up.",
    "#ff9f8b",
  ],
  [
    "lighthouse-cove-violet",
    "Lighthouse Cove · Violet",
    "The tower looks out over a violet horizon. Stars appear above the lantern room as the sea turns indigo.",
    "#c2adff",
  ],
  [
    "van-gogh-starry-night",
    "The Starry Night",
    "The currents above Saint-Rémy curl around the stars. A tall cypress stands between the sky and the lights of the village.",
    "#ffce59",
    "Stars",
  ],
  [
    "van-gogh-cafe-terrace",
    "Café Terrace at Night",
    "Moths circle the café lamp. Watch a black cat stop on the cobbles and look up. In the morning, swallows cross the square.",
    "#81caff",
    "Café",
  ],
  [
    "van-gogh-sunflowers",
    "Sunflowers",
    "Two bees visit the nodding flowers, trailing pollen. Switch to candlelight to find a moth against a Prussian-blue wall.",
    "#ffb858",
    "Flowers",
  ],
  [
    "van-gogh-wheat-field",
    "Wheat Field with Cypresses",
    "Three gusts bend the wheat as the clouds roll over the Alpilles. Watch for white butterflies by day and fireflies at dusk.",
    "#85d6ae",
    "Wheat",
  ],
  [
    "cloudwake",
    "Cloudwake",
    "A calf leaps beside a humpback in a sea of clouds. Watch the whale breathe out silver stardust above the island lighthouse.",
  ],
  [
    "bookshop-rain",
    "Bookshop Rain",
    "A quill writes beside a sleeping cat. The words turn into paper cranes, and a little boat sails across a cup of tea.",
  ],
  [
    "dragon-pass",
    "Dragon Pass",
    "Koi leap through cloud as a dragon winds past the mountain shrine. Look for the cat riding the ferry under the lanterns.",
  ],
  [
    "port-aster",
    "Port Aster",
    "A starship flies low across the spaceport. At the noodle bar, look for a glowing koi while the next rocket lifts off.",
  ],
  [
    "pearl-abyss",
    "Pearl Abyss",
    "An oarfish weaves behind the glowing jellyfish. A nautilus drifts over the glass city and a pearl shines on the seabed.",
  ],
  [
    "tempest-run",
    "Tempest Run",
    "A blue rival closes in on the red rally car. Spray catches the headlights and a helicopter follows the race along the coast.",
  ],
  [
    "jelly-nook",
    "Jelly Nook",
    "Seahorses dance among seven jellyfish. Watch the garden eels duck when a hermit crab passes the waving octopus.",
  ],
  [
    "christmas-village",
    "Christmas Village",
    "Skaters turn below snow-laden chalets. A toy train slips into a tunnel, carolers sing by the ice, and an elf clears the roof.",
  ],
  [
    "windmill-meadow",
    "Windmill Meadow",
    "A silver Weimaraner in a slim blue collar bounds after the mill cat. Watch the cat return to the step as ducks follow the brook.",
  ],
  [
    "snowline-express",
    "Snowline Express",
    "The pistons drive a steam train across a stone viaduct. Between the snowflakes, look for a skier, a hare and a deer.",
  ],
  [
    "sky-harbor",
    "Sky Harbor",
    "An airship passes an angler and a dockside cat. Stay for the sky whale that surfaces once between the floating islands.",
  ],
  [
    "amber-orchard",
    "Amber Orchard",
    "A fox threads the terraced orchard as the rope swing sways. At dusk, fireflies gather and an owl takes flight.",
  ],
  [
    "glass-reef",
    "Glass Reef",
    "A shoal of silver fish parts around a manta ray. A turtle takes its place while a moray peeks out near the coral arch.",
  ],
  [
    "aurora-watch",
    "Aurora Watch",
    "A cable car crosses the ridge above a red cabin. Follow the aurora into the fjord, where orcas pass a fishing boat.",
  ],
  [
    "signal-city",
    "Signal City",
    "A train crosses the canal above commuters and a cyclist. Follow the ferry wake through reflections of the copper and glass towers.",
  ],
  [
    "prism-rift",
    "Prism Rift",
    "Light splits into a rainbow beside a turning gate. Two eels streak over the mirror pool as a crystal fox watches the camp.",
  ],
  [
    "lunar-relay",
    "Lunar Relay",
    "The dish follows a satellite while a rocket rolls out and launches. Look for a small creature peering over a crater.",
  ],
  [
    "ember-foundry",
    "Ember Foundry",
    "Buckets of lava turn a wheel that drives a steam hammer. Ore carts rattle past the smiths and a sleeping dragon.",
  ],
  [
    "pixel-quest-enhanced",
    "Pixel Quest Enhanced",
    "A dragon circles a mountain castle above a crystal lake. Watch lanterns pass the waterfall and a campfire flicker by the path.",
  ],
  [
    "matrix-afterimage",
    "Matrix Afterimage",
    "Three layers of green glyphs catch the falling light. Switch to light mode for a softer trail on pale paper.",
  ],
  [
    "fallout-terminal-green",
    "Fallout Terminal Green",
    "A searchlight sweeps the ruined skyline in green phosphor. Watch the radar and the needle below the thread list.",
    "#69ff8b",
  ],
  [
    "fallout-terminal-amber",
    "Fallout Terminal Amber",
    "An amber dial swings under the thread list as a searchlight crosses the hills. Switch to light mode for sepia ink on cream.",
    "#ffbc48",
  ],
  [
    "fallout-terminal-blue",
    "Fallout Terminal Blue",
    "Ice blue light picks out the broken viaduct. Follow a radio pulse across the scope. Daylight brings dark teal type on pale blue.",
    "#66ddff",
  ],
  [
    "fallout-terminal-white",
    "Fallout Terminal White",
    "A radio mast glows above the graphite skyline. Watch the white trace on the scope. Light mode uses charcoal type on ivory.",
    "#f8f6df",
  ],
].map(([slug, name, description, swatch, choice]) => {
  const terminal = slug.startsWith("fallout-terminal-");
  const painting = slug.startsWith("van-gogh-");
  const family = terminal ? "fallout-terminal" : painting ? "van-gogh" : swatch ? "lighthouse-cove" : null;
  const standalone = terminal || ["matrix-afterimage", "pixel-quest-enhanced"].includes(slug);
  const id = standalone || painting ? slug : "pixel-horizons-" + slug;
  return { id, slug, name, description, swatch, choice, family, terminal, painting, standalone };
});

const familyNames = {
  "lighthouse-cove": "Lighthouse Cove",
  "van-gogh": "Van Gogh",
  "fallout-terminal": "Fallout Terminal",
};
// A collection has a single place in the grid and remembers the last variant opened.
const library = new Map();
for (const [index, scene] of scenes.entries()) {
  const key = scene.family || scene.slug;
  if (!library.has(key)) library.set(key, { name: familyNames[key] || scene.name, index, variants: [] });
  const card = library.get(key);
  card.variants.push(index);
  scene.card = card;
}
const cards = [...library.values()].sort((a, b) => b.variants.length - a.variants.length);
const paintings = scenes.filter((scene) => scene.painting).map((scene) => scene.slug);
const terminals = scenes.filter((scene) => scene.terminal).map((scene) => scene.slug);
const lighthouses = scenes.filter((scene) => scene.family === "lighthouse-cove").map((scene) => scene.slug);

const $ = (selector) => document.querySelector(selector);
const gallery = $("#grid");
const player = $("#player");
const frame = $("iframe");
const motion = matchMedia("(prefers-reduced-motion: reduce)");
let playing = !motion.matches;
let mode = "light";
let selected = 0;
let expanded = false;
let simulation = false;
let current;
let sheet;
let request;

function poster(scene) {
  return "assets/scenes/" + scene.id + "-" + mode + ".png";
}

function icon(button, name, label) {
  button.title = label;
  button.setAttribute("aria-label", label);
  button.querySelector("use").setAttribute("href", "#" + name);
}

// The theme runs on its own document so its root rules cannot style the gallery.
const demo = frame.contentDocument;
demo.documentElement.lang = "en";
demo.head.innerHTML = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'">
<link rel="stylesheet" href="simulator.css">`;
demo.body.innerHTML = '<main data-workspace-area="conversation"></main>';
const setSimulator = createSimulator(demo);

function view(enabled) {
  simulation = enabled;
  setSimulator(enabled);
  player.classList.toggle("simulation", enabled);
  frame.tabIndex = enabled ? 0 : -1;
  frame.title = enabled ? "T3 Code simulation with local demo messages" : "Animated wallpaper";
  $("#overlay").setAttribute("aria-pressed", enabled);
  $("#hint").hidden = !enabled;
}

function permalink() {
  history.replaceState(null, "", "#" + scenes[selected].slug + "/" + mode + (simulation ? "/t3" : ""));
}

async function loadFilm(theme) {
  const controller = new AbortController();
  theme.pending = controller;
  try {
    const response = await fetch("themes/" + theme.id + ".webp", { signal: controller.signal });
    if (!response.ok) throw Error(response.status);
    const film = await response.blob();
    if (controller.signal.aborted) return;
    theme.film = URL.createObjectURL(film);
    render();
  } catch {
    if (controller.signal.aborted) return;
    play(false);
    $("#error").textContent = "Could not load the animation. Play to retry.";
    $("#error").hidden = false;
  } finally {
    if (theme.pending === controller) theme.pending = null;
  }
}

function render() {
  const active = scenes[selected];
  if (!current || current.id !== active.id) return;
  const root = demo.documentElement;
  root.className = mode;
  root.style.colorScheme = mode;
  const colors = current.appearance === mode ? current.colors : current.variants[mode];
  for (const [role, value] of Object.entries(colors)) {
    const key = role.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
    root.style.setProperty("--app-theme-" + key, value);
  }
  const needsFilm = !active.standalone;
  if (playing && needsFilm && !current.film && !current.pending) loadFilm(current);
  // The simulator uses the theme's own reduced-motion layers. Putting a poster
  // underneath them would paint the mill animals and other foreground art twice.
  const live = playing && (!needsFilm || current.film) && (!active.terminal || simulation);
  if (live && needsFilm) root.style.setProperty("--theme-background-image", "url(" + current.film + ")");
  else root.style.removeProperty("--theme-background-image");
  demo.adoptedStyleSheets = [live ? sheet : current.still];
  frame.hidden = !simulation && !live;
}

function themeSheet(css, moving) {
  const style = new demo.defaultView.CSSStyleSheet();
  // Keep the theme's reduced-motion artwork when paused. Explicit Play can
  // still opt in when the operating system turns automatic motion off.
  const preference = moving ? "no-preference" : "reduce";
  style.replaceSync(
    css.replace(/@media\s*\(prefers-reduced-motion:\s*(reduce|no-preference)\)/g, (_, state) =>
      state === preference ? "@media all" : "@media not all",
    ),
  );
  if (!moving) {
    style.insertRule(
      "*,::before,::after{animation:none!important;transition:none!important}",
      style.cssRules.length,
    );
  }
  return style;
}

async function load(active) {
  request?.abort();
  current?.pending?.abort();
  if (current?.film) URL.revokeObjectURL(current.film);
  const controller = new AbortController();
  request = controller;
  current = null;
  frame.hidden = true;
  demo.adoptedStyleSheets = [];
  demo.documentElement.removeAttribute("style");
  $("#error").hidden = true;
  try {
    const path = "themes/" + active.id;
    const response = await fetch(path + ".json", { signal: controller.signal });
    if (!response.ok) throw Error(response.status);
    const theme = await response.json();
    if (controller.signal.aborted) return;
    if (theme.id !== active.id) throw Error("Wrong theme");
    sheet = themeSheet(theme.css, true);
    current = { ...theme, still: themeSheet(theme.css, false) };
    render();
  } catch {
    if (controller.signal.aborted) return;
    play(false);
    $("#error").textContent = "Could not load the preview. Select the theme again or press Play to retry.";
    $("#error").hidden = false;
  } finally {
    if (request === controller) request = null;
  }
}

function show(index, appearance, write = true) {
  const old = scenes[selected];
  selected = (index + scenes.length) % scenes.length;
  mode = appearance;
  const active = scenes[selected];
  if (write) permalink();
  $("#poster").onload = ({ target }) => {
    if (active.painting && active === scenes[selected]) {
      player.style.setProperty("--painting-aspect", target.naturalWidth / target.naturalHeight);
    }
  };
  $("#poster").src = poster(active);
  $("#poster").alt = active.name + ", " + mode + (active.terminal ? " T3 Code preview" : " wallpaper");
  $(".feature").classList.toggle("terminal", active.terminal);
  $(".feature").classList.toggle("lighthouse", active.family === "lighthouse-cove");
  $(".feature").classList.toggle("painting", active.painting);
  $("#motion").hidden = active.terminal && !simulation;
  $("#colors").setAttribute("aria-label", active.painting ? "Painting" : "Theme color");
  $("#colors").hidden = $("#family").hidden = !active.family;
  if (active.family) {
    $("#family").href = "downloads/" + active.family + ".zip";
    $("#family").textContent = active.painting ? "Download all four paintings" : "Download all four colors";
  }
  for (const swatch of $("#colors").children) {
    swatch.hidden = swatch.dataset.family !== active.family;
    swatch.setAttribute("aria-pressed", swatch.dataset.slug === active.slug);
  }
  active.card.index = selected;
  $("#name").textContent = active.name.split(" · ")[0];
  $("#description").textContent = active.description;
  $("#counter").textContent = String(cards.indexOf(active.card) + 1).padStart(2, "0") + " / " + cards.length;
  $("#single").href = "downloads/" + active.id + ".zip";
  document
    .querySelectorAll("[data-mode]")
    .forEach((b) => b.setAttribute("aria-pressed", b.dataset.mode === mode));
  cards.forEach((card, i) => {
    const tile = gallery.children[i];
    tile.setAttribute("aria-pressed", card === active.card);
    tile.firstChild.src = poster(scenes[card.index]);
    for (const dot of tile.querySelectorAll("i")) {
      dot.classList.toggle("current", Number(dot.dataset.index) === card.index);
    }
  });
  // Both appearances share one definition. The pending load renders the latest mode.
  if (old === active && request) return;
  if (!current || old !== active || current.id !== active.id) load(active);
  else render();
}

for (const card of cards) {
  const button = document.createElement("button");
  button.className = "tile";
  if (scenes[card.index].terminal) button.classList.add("terminal");
  if (scenes[card.index].painting) button.classList.add("painting");
  const image = new Image(384, 216);
  image.alt = "";
  image.loading = "lazy";
  const caption = document.createElement("span");
  caption.textContent = card.name;
  button.append(image, caption);
  if (card.variants.length > 1) {
    const dots = document.createElement("small");
    dots.setAttribute("aria-hidden", "true");
    for (const index of card.variants) {
      const scene = scenes[index];
      const dot = document.createElement("i");
      dot.dataset.index = index;
      dot.style.setProperty("--swatch", scene.swatch);
      dots.append(dot);
      const swatch = document.createElement("button");
      swatch.dataset.slug = scene.slug;
      swatch.dataset.family = scene.family;
      swatch.style.setProperty("--swatch", scene.swatch);
      swatch.textContent = scene.choice || scene.name.replace(/^(Fallout Terminal |Lighthouse Cove · )/, "");
      swatch.title = scene.name;
      swatch.onclick = () => show(index, mode);
      $("#colors").append(swatch);
    }
    dots.append("+" + (card.variants.length - 1));
    caption.append(dots);
    button.setAttribute("aria-label", card.name + ", " + card.variants.length + " variants");
  }
  button.onclick = () => {
    show(card.index, mode);
    $(".feature").scrollIntoView({ block: "start" });
    $("#previous").focus({ preventScroll: true });
  };
  gallery.append(button);
}

const moods = {
  Lighthouse: lighthouses,
  Art: paintings,
  Cozy: [
    "jelly-nook",
    "bookshop-rain",
    "christmas-village",
    "windmill-meadow",
    "amber-orchard",
    "snowline-express",
  ],
  Calm: [
    ...lighthouses,
    "cloudwake",
    "jelly-nook",
    "bookshop-rain",
    "pearl-abyss",
    "windmill-meadow",
    "aurora-watch",
    "glass-reef",
    "amber-orchard",
  ],
  Epic: ["cloudwake", "dragon-pass", "port-aster", "sky-harbor", "prism-rift"],
  Fantasy: ["dragon-pass", "pearl-abyss", "pixel-quest-enhanced", "prism-rift", "sky-harbor"],
  Terminal: terminals,
  "Sci-fi": ["port-aster", "lunar-relay", "matrix-afterimage", "signal-city", ...terminals],
  Thrill: ["tempest-run", "ember-foundry", "signal-city", "matrix-afterimage", "dragon-pass"],
};
for (const mood of ["All", ...Object.keys(moods)]) {
  const button = document.createElement("button");
  button.textContent = mood;
  button.setAttribute("aria-pressed", mood === "All");
  button.onclick = () => {
    for (const other of $("#moods").children) other.setAttribute("aria-pressed", other === button);
    let count = 0;
    cards.forEach((card, index) => {
      const visible = mood === "All" || card.variants.some((i) => moods[mood].includes(scenes[i].slug));
      gallery.children[index].hidden = !visible;
      if (visible) count += card.variants.length;
    });
    $("#matches").textContent = count + " themes";
  };
  $("#moods").append(button);
}
$("#matches").textContent = scenes.length + " themes";

function restore() {
  const [slug, appearance, context] = location.hash.slice(1).split("/");
  view(context === "t3");
  const i = scenes.findIndex((s) => s.slug === slug);
  show(
    Math.max(0, i),
    ["dark", "light"].includes(appearance)
      ? appearance
      : matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light",
    false,
  );
}
function play(value) {
  playing = value;
  if (!playing && current?.pending) {
    current.pending.abort();
    current.pending = null;
  }
  if (playing) $("#error").hidden = true;
  icon($("#motion"), playing ? "pause" : "play", playing ? "Show still image" : "Play animation");
  if (playing && !current && !request) load(scenes[selected]);
  else render();
}
function expand() {
  expanded = !expanded;
  player.classList.toggle("large", expanded);
  icon(
    $("#expand-art"),
    expanded ? "close" : "expand",
    expanded ? "Close expanded preview" : "Expand preview",
  );
  for (const el of document.querySelectorAll("header,.details,.library,footer")) el.inert = expanded;
  $("#expand-art").focus({ preventScroll: true });
}
function step(direction) {
  const start = cards.indexOf(scenes[selected].card);
  let index = start;
  do {
    index = (index + direction + cards.length) % cards.length;
  } while (gallery.children[index].hidden && index !== start);
  const card = cards[index];
  if (index === start && card.variants.length > 1) {
    stepVariant(direction);
    return;
  }
  show(card.index, mode);
}
function stepVariant(direction) {
  const { variants } = scenes[selected].card;
  const index = (variants.indexOf(selected) + direction + variants.length) % variants.length;
  show(variants[index], mode);
}
$("#previous").onclick = () => step(-1);
$("#forward").onclick = () => step(1);
document.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => show(selected, b.dataset.mode)));
$("#motion").onclick = () => play(!playing);
$("#overlay").onclick = () => {
  view(!simulation);
  $("#motion").hidden = scenes[selected].terminal && !simulation;
  render();
  permalink();
};
demo.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && expanded) expand();
});
$("#expand-art").onclick = expand;
$("#install").onclick = () => $("dialog").showModal();
window.addEventListener("keydown", (event) => {
  if ($("dialog").open || event.altKey || event.metaKey || event.ctrlKey) return;
  if (event.key === "Escape" && expanded) expand();
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  const direction = event.key === "ArrowLeft" ? -1 : 1;
  if ($("#colors").contains(document.activeElement)) {
    stepVariant(direction);
    $("#colors button[aria-pressed=true]").focus({ preventScroll: true });
  } else step(direction);
});
motion.addEventListener("change", () => play(!motion.matches));
window.addEventListener("hashchange", restore);
restore();
play(playing);
