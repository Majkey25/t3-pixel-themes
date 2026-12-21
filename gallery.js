import { createSimulator } from "./simulator.js";

const scenes = [
  [
    "cloudwake",
    "Cloudwake",
    "A humpback glides through a sea of clouds. On a floating island, the lighthouse keeper watches its glowing fins pass the falls.",
  ],
  [
    "bookshop-rain",
    "Bookshop Rain",
    "A cat dozes over the books while the coffee steams. Through rain on the windows, a tram rolls past the shop.",
  ],
  [
    "dragon-pass",
    "Dragon Pass",
    "A long dragon threads the mist around a mountain shrine. Follow its mane along the ridgeline as the lanterns come on.",
  ],
  [
    "port-aster",
    "Port Aster",
    "A courier skims the launch towers of a coastal spaceport. Across the water, the rings of a giant planet catch the sunset.",
  ],
  [
    "pearl-abyss",
    "Pearl Abyss",
    "Below the sunlit shallows, great jellyfish drift through a city of glass domes. At night, their bells light the deep.",
  ],
  [
    "tempest-run",
    "Tempest Run",
    "A red rally car takes the coastal road through a storm. Watch the tires kick spray into the light above the bay.",
  ],
  [
    "jelly-nook",
    "Jelly Nook",
    "Seven jellyfish bob in a sunlit cove. One wears a little blossom, another naps, and two tiny hearts float up between them.",
  ],
  [
    "christmas-village",
    "Christmas Village",
    "Ducks paddle under the stone bridge by day. At night, two skaters trace silver arcs on the ice below a tree strung with lights.",
  ],
  [
    "windmill-meadow",
    "Windmill Meadow",
    "A cat keeps watch on the mill step. Every so often, a silver Weimaraner races in from the right and the chase is on.",
  ],
  [
    "snowline-express",
    "Snowline Express",
    "Follow a steam train across a snowy viaduct. After sunset, its headlamp sweeps over the falling snow.",
  ],
  [
    "sky-harbor",
    "Sky Harbor",
    "A brass airship sails between floating islands. The last light catches the turbines as the lamps come on.",
  ],
  [
    "amber-orchard",
    "Amber Orchard",
    "Leaves drift across the path through the orchard. A harvest moon rises over the rows of trees.",
  ],
  [
    "glass-reef",
    "Glass Reef",
    "A manta ray banks above coral gardens. Watch for glints of turquoise among the anemones after dark.",
  ],
  [
    "aurora-watch",
    "Aurora Watch",
    "Ribbons of rose and mint move across the sky and ripple in the fjord below a tiny watch hut.",
  ],
  [
    "signal-city",
    "Signal City",
    "A tram crosses the canal between copper circuits and glass towers. At night, the tracks glow teal.",
  ],
  [
    "prism-rift",
    "Prism Rift",
    "A spiral gate turns in a cavern of faceted crystals. Splinters of light streak out across the terraces.",
  ],
  [
    "lunar-relay",
    "Lunar Relay",
    "A relay satellite rolls past a cratered moon. Twin meteors skim the horizon above a parked rover.",
  ],
  [
    "ember-foundry",
    "Ember Foundry",
    "A stream of molten rock drives a copper wheel. Sparks climb past the pressure gauges and walkways.",
  ],
  [
    "pixel-quest-enhanced",
    "Pixel Quest Enhanced",
    "Lanterns float over a crystal valley as a sigil turns above the castle. An enhanced edition of Jonathon Sherrouse’s Pixel Quest.",
  ],
  [
    "matrix-afterimage",
    "Matrix Afterimage",
    "Columns of changing glyphs fall over a terminal in green phosphor or mint. Based on Neo’s Terminal 1999 by rgolbs.",
  ],
  [
    "fallout-terminal-green",
    "Fallout Terminal Green",
    "Green phosphor on bottle glass. In light mode the type turns forest green on pale mint.",
    "#69ff8b",
  ],
  [
    "fallout-terminal-amber",
    "Fallout Terminal Amber",
    "An amber glow on smoked glass, with an instrument dial below the thread list. Light mode uses sepia ink on cream.",
    "#ffbc48",
  ],
  [
    "fallout-terminal-blue",
    "Fallout Terminal Blue",
    "Ice blue type lights a midnight console. Light mode pairs a pale blue screen with dark teal ink.",
    "#66ddff",
  ],
  [
    "fallout-terminal-white",
    "Fallout Terminal White",
    "Warm white phosphor on graphite with a faint green cast. Switch to light mode for charcoal type on ivory.",
    "#f8f6df",
  ],
].map(([slug, name, description, phosphor]) => ({
  id: phosphor || ["matrix-afterimage", "pixel-quest-enhanced"].includes(slug) ? slug : "pixel-horizons-" + slug,
  slug,
  name,
  description,
  phosphor,
}));
const terminals = scenes.filter((scene) => scene.phosphor).map((scene) => scene.slug);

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
  const main = demo.querySelector("main");
  const needsFilm = active.id.startsWith("pixel-horizons-");
  if (playing && needsFilm && !current.film && !current.pending) loadFilm(current);
  if (active.phosphor) {
    // The poster is a real workspace capture. Never paint it behind the simulated UI.
    main.style.removeProperty("background");
    root.style.removeProperty("--theme-background-image");
    demo.adoptedStyleSheets = [current.still];
  } else if (playing && (!needsFilm || current.film)) {
    main.style.removeProperty("background");
    if (needsFilm) root.style.setProperty("--theme-background-image", "url(" + current.film + ")");
    demo.adoptedStyleSheets = [sheet];
  } else {
    // Drop the animation sheet altogether when paused, including its SVG timelines.
    root.style.removeProperty("--theme-background-image");
    demo.adoptedStyleSheets = [current.still];
    main.style.setProperty(
      "background",
      "url(" + new URL(poster(active), document.baseURI).href + ") center / cover no-repeat",
      "important",
    );
  }
  frame.hidden = !!active.phosphor && !simulation;
}

function themeSheet(css, moving) {
  const style = new demo.defaultView.CSSStyleSheet();
  if (moving) {
    // Explicit Play also works for users who opt out of automatic motion.
    style.replaceSync(
      css.replace(/@media\s*\(prefers-reduced-motion:\s*(reduce|no-preference)\)/g, (_, state) =>
        state === "reduce" ? "@media not all" : "@media all",
      ),
    );
  } else {
    style.replaceSync(css);
    for (let i = style.cssRules.length - 1; i >= 0; i--) {
      const rule = style.cssRules[i];
      if (rule.media?.mediaText.includes("prefers-reduced-motion")) style.deleteRule(i);
    }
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
    $("#error").textContent = "The live preview could not load. Showing a still instead.";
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
  $("#poster").src = poster(active);
  $("#poster").alt = active.name + ", " + mode + (active.phosphor ? " T3 Code preview" : " wallpaper");
  $(".feature").classList.toggle("terminal", !!active.phosphor);
  $("#motion").hidden = !!active.phosphor;
  $("#phosphors").hidden = $("#family").hidden = !active.phosphor;
  for (const swatch of $("#phosphors").children) {
    swatch.setAttribute("aria-pressed", swatch.dataset.slug === active.slug);
  }
  $("#name").textContent = active.name;
  $("#description").textContent = active.description;
  $("#counter").textContent = String(selected + 1).padStart(2, "0") + " / " + scenes.length;
  $("#single").href = "downloads/" + active.id + ".zip";
  document
    .querySelectorAll("[data-mode]")
    .forEach((b) => b.setAttribute("aria-pressed", b.dataset.mode === mode));
  scenes.forEach((s, i) => {
    const tile = gallery.children[i];
    tile.setAttribute("aria-pressed", i === selected);
    tile.firstChild.src = poster(s);
  });
  // Both appearances share one definition. The pending load renders the latest mode.
  if (old === active && request) return;
  if (!current || old !== active || current.id !== active.id) load(active);
  else render();
}

for (const [index, scene] of scenes.entries()) {
  const button = document.createElement("button");
  button.className = "tile";
  if (scene.phosphor) {
    button.classList.add("terminal");
    const swatch = document.createElement("button");
    swatch.dataset.slug = scene.slug;
    swatch.style.setProperty("--swatch", scene.phosphor);
    swatch.textContent = scene.name.replace("Fallout Terminal ", "");
    swatch.onclick = () => show(index, mode);
    $("#phosphors").append(swatch);
  }
  const image = new Image(384, 216);
  image.alt = "";
  image.loading = "lazy";
  const caption = document.createElement("span");
  caption.textContent = scene.name;
  button.append(image, caption);
  button.onclick = () => {
    show(index, mode);
    $(".feature").scrollIntoView({ block: "start" });
    $("#previous").focus({ preventScroll: true });
  };
  gallery.append(button);
}

const moods = {
  "Cozy": ["jelly-nook", "bookshop-rain", "christmas-village", "windmill-meadow", "amber-orchard", "snowline-express"],
  "Calm": ["cloudwake", "jelly-nook", "bookshop-rain", "pearl-abyss", "windmill-meadow", "aurora-watch", "glass-reef", "amber-orchard"],
  "Epic": ["cloudwake", "dragon-pass", "port-aster", "sky-harbor", "prism-rift"],
  "Fantasy": ["dragon-pass", "pearl-abyss", "pixel-quest-enhanced", "prism-rift", "sky-harbor"],
  "Terminal": terminals,
  "Sci-fi": ["port-aster", "lunar-relay", "matrix-afterimage", "signal-city", ...terminals],
  "Thrill": ["tempest-run", "ember-foundry", "signal-city", "matrix-afterimage", "dragon-pass"],
};
for (const mood of ["All", ...Object.keys(moods)]) {
  const button = document.createElement("button");
  button.textContent = mood;
  button.setAttribute("aria-pressed", mood === "All");
  button.onclick = () => {
    for (const other of $("#moods").children) other.setAttribute("aria-pressed", other === button);
    scenes.forEach(({ slug }, index) => {
      gallery.children[index].hidden = mood !== "All" && !moods[mood].includes(slug);
    });
    $("#matches").textContent = gallery.querySelectorAll(":not([hidden]).tile").length + " themes";
  };
  $("#moods").append(button);
}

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
  render();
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
  let index = selected;
  do {
    index = (index + direction + scenes.length) % scenes.length;
  } while (gallery.children[index].hidden && index !== selected);
  show(index, mode);
}
$("#previous").onclick = () => step(-1);
$("#forward").onclick = () => step(1);
document.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => show(selected, b.dataset.mode)));
$("#motion").onclick = () => play(!playing);
$("#overlay").onclick = () => {
  view(!simulation);
  if (scenes[selected].phosphor) render();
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
  if (event.key === "ArrowLeft") step(-1);
  if (event.key === "ArrowRight") step(1);
});
motion.addEventListener("change", () => play(!motion.matches));
window.addEventListener("hashchange", restore);
play(playing);
restore();
