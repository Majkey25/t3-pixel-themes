const scenes = [
  [
    "windmill-meadow",
    "Windmill Meadow",
    "A mill turns above a winding stream. At night, fireflies gather by the bridge and a cat waits on the doorstep.",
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
].map(([slug, name, description]) => ({
  id: ["matrix-afterimage", "pixel-quest-enhanced"].includes(slug) ? slug : "pixel-horizons-" + slug,
  slug,
  name,
  description,
}));

const $ = (selector) => document.querySelector(selector);
const gallery = $("#grid");
const player = $("#player");
const frame = $("iframe");
const motion = matchMedia("(prefers-reduced-motion: reduce)");
let playing = !motion.matches;
let mode = "light";
let selected = 0;
let expanded = false;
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
demo.head.innerHTML = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data: blob:; style-src 'unsafe-inline'">
<style>
  *{box-sizing:border-box}
  body{margin:0;color:var(--app-theme-text);font:500 clamp(11px,2.1vw,19px)/1.4 system-ui,sans-serif}
  main{height:100vh;overflow:hidden}
  section{position:absolute;inset:0;display:grid;align-content:center;gap:3vh;width:min(64%,720px);margin:auto}
  [data-user-message-bubble]{justify-self:end;padding:.55em .9em;background:var(--app-theme-message-surface);color:var(--app-theme-message-foreground)}
  .chat-markdown{padding:5px 8px}
  [data-slot=composer-host]{margin-top:3vh;padding:1em;border:1px solid var(--app-theme-border);background:var(--app-theme-input);color:var(--app-theme-placeholder)}
  @media(max-width:540px){section{width:80%;bottom:32px} [data-slot=composer-host]{margin-top:0;padding:.6em}}
</style>`;
demo.body.innerHTML = `<main data-workspace-area="conversation">
  <section>
    <div data-timeline-row-kind="message" data-message-role="user" data-user-message-bubble>Did the build pass?</div>
    <div data-timeline-row-kind="message" data-message-role="assistant"><div class="chat-markdown">All 24 tests passed.</div></div>
    <div data-slot="composer-host">Ask anything. @ files, $ skills, / commands</div>
  </section>
</main>`;
const chat = demo.querySelector("section");
chat.remove();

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
  if (playing && (!needsFilm || current.film)) {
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
  frame.hidden = false;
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
  }
}

function show(index, appearance, write = true) {
  const old = scenes[selected];
  selected = (index + scenes.length) % scenes.length;
  mode = appearance;
  const active = scenes[selected];
  if (write) history.replaceState(null, "", "#" + active.slug + "/" + mode);
  $("#poster").src = poster(active);
  $("#poster").alt = active.name + ", " + mode + " wallpaper";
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
  if (!current || old !== active || current.id !== active.id) load(active);
  else render();
}

for (const [index, scene] of scenes.entries()) {
  const button = document.createElement("button");
  button.className = "tile";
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

function restore() {
  const [slug, appearance] = location.hash.slice(1).split("/");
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
$("#previous").onclick = () => show(selected - 1, mode);
$("#forward").onclick = () => show(selected + 1, mode);
document.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => show(selected, b.dataset.mode)));
$("#motion").onclick = () => play(!playing);
$("#overlay").onclick = () => {
  if (chat.isConnected) chat.remove();
  else demo.querySelector("main").append(chat);
  $("#overlay").setAttribute("aria-pressed", chat.isConnected);
};
$("#expand-art").onclick = expand;
$("#install").onclick = () => $("dialog").showModal();
window.addEventListener("keydown", (event) => {
  if ($("dialog").open || event.altKey || event.metaKey || event.ctrlKey) return;
  if (event.key === "Escape" && expanded) expand();
  if (event.key === "ArrowLeft") show(selected - 1, mode);
  if (event.key === "ArrowRight") show(selected + 1, mode);
});
motion.addEventListener("change", () => play(!motion.matches));
window.addEventListener("hashchange", restore);
play(playing);
restore();
