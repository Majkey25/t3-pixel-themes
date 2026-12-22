// The gallery owns the controls. The theme document runs no scripts or network clients.
export function createSimulator(doc) {
  const app = doc.body;
  const pane = doc.querySelector("main");
  const paths = {
    sidebar: "M3 4H21V20H3ZM9 4V20",
    thread: "M4 20L5 15 16 4 20 8 9 19ZM14 6 18 10",
    terminal: "M3 4H21V20H3ZM7 9 10 12 7 15M13 15H17",
    details: "M3 4H21V20H3ZM15 4V20",
    device: "M3 4H21V16H3ZM8 20H16M12 16V20",
    branch: "M6 4V17M6 14Q18 14 18 7M3 18A3 3 0 1 0 9 18A3 3 0 1 0 3 18M15 5A3 3 0 1 0 21 5A3 3 0 1 0 15 5",
    send: "M12 20V4M5 11 12 4 19 11",
  };
  const icon = (key) =>
    `<svg aria-hidden="true" class="lucide" viewBox="0 0 24 24"><path d="${paths[key]}"/></svg>`;
  const control = (key, name) =>
    `<button data-slot="button" id="${key}" aria-label="${name}" title="${name}">${icon(key)}</button>`;
  const threads = [
    [
      "Light and dark scenes",
      "Can we follow the system appearance?",
      "Yes. Each theme has a light palette and a dark palette.",
      'const mode = prefersDark ? "dark" : "light";',
    ],
    [
      "Animation timing",
      "How do we keep the loop smooth?",
      "The last frame leads straight into the first. The clock keeps running when the scene repeats.",
      "const phase = (seconds % 36) / 36;",
    ],
    [
      "A quieter workspace",
      "Can I turn motion off?",
      "Enable reduced motion in your system settings. The still artwork keeps the same framing.",
    ],
  ];
  const by = (s) => doc.querySelector(s);
  const side = doc.createElement("aside");
  side.dataset.slot = "sidebar-inner";
  side.innerHTML = `<header><strong>T3 Code</strong>${control("thread", "New demo thread")}</header>
    <nav aria-label="Sample threads"></nav><small>${icon("device")} Demo workspace</small>`;
  const editor = doc.createElement("section");
  editor.innerHTML = `<header data-chat-header>
      ${control("sidebar", "Toggle sidebar")}<span class="project">pixel-horizons &nbsp; /</span>
      <strong id="topic"></strong>${control("terminal", "Toggle terminal")}${control("details", "Thread details")}
    </header>
    <div id="body">
      <div id="column">
        <div class="messages-timeline-scroll" tabindex="0" role="log" aria-label="Preview messages"></div>
        <div data-chat-composer-overlay><div data-slot="composer-host"><div data-chat-composer-main-surface>
          <div data-chat-composer-surface>
            <textarea class="composer-tiptap" rows="2" maxlength="1600" placeholder="Ask anything. @ files, $ skills, / commands" aria-label="Try a message in this demo"></textarea>
            <footer>${icon("branch")} main <span>Demo only</span>${control("send", "Preview message")}</footer>
          </div>
        </div></div></div>
      </div>
      <div data-thread-details-card hidden><strong>${icon("device")} Demo workspace</strong>
        <p>pixel-horizons</p><p>${icon("branch")} main</p><p>Sample data only. No account or model is connected.</p>
      </div>
    </div>
    <div data-thread-terminal-drawer hidden><code>$ python3 build.py<br>Built 32 themes and 70 verified downloads.<br>$ ▋</code></div>`;
  app.prepend(side);
  pane.append(editor);
  const timeline = by("[role=log]");
  const input = by("textarea");
  const narrow = doc.defaultView.matchMedia("(max-width: 680px)");
  function panel(key, el, open) {
    el.hidden = !open;
    by("#" + key).setAttribute("aria-pressed", open);
  }
  function message(role, text, sample) {
    const row = doc.createElement("div");
    row.dataset.timelineRowKind = "message";
    row.dataset.messageRole = role;
    const bubble = doc.createElement("div");
    if (role === "user") bubble.dataset.userMessageBubble = "";
    else bubble.className = "chat-markdown";
    bubble.textContent = text;
    if (sample) {
      const code = doc.createElement("pre");
      code.className = "chat-markdown-codeblock";
      code.textContent = sample;
      bubble.append(code);
    }
    row.append(bubble);
    timeline.append(row);
  }
  function openThread(index) {
    timeline.replaceChildren();
    input.value = "";
    by("#send").disabled = true;
    by("#topic").textContent = threads[index]?.[0] ?? "New thread";
    for (const [i, row] of [...side.querySelectorAll("nav button")].entries()) {
      if (i === index) row.setAttribute("aria-current", "page");
      else row.removeAttribute("aria-current");
    }
    if (index >= 0) {
      const [, question, answer, sample] = threads[index];
      message("user", question);
      message("assistant", answer, sample);
      if (index === 0) {
        message("user", "Does it work offline?");
        message("assistant", "Yes. If the theme includes a WebP, keep it next to the JSON file.");
      }
    }
    if (narrow.matches) panel("sidebar", side, false);
  }
  for (const [i, [name]] of threads.entries()) {
    const item = doc.createElement("button");
    item.dataset.sidebarRow = "";
    item.dataset.threadItem = "";
    item.innerHTML = `<small>pixel-horizons</small><strong>${name}</strong><small>${icon("device")} Computer</small>`;
    item.onclick = () => openThread(i);
    side.querySelector("nav").append(item);
  }
  for (const [key, element] of [
    ["sidebar", side],
    ["terminal", by("[data-thread-terminal-drawer]")],
    ["details", by("[data-thread-details-card]")],
  ]) {
    panel(key, element, key === "sidebar" && !narrow.matches);
    by("#" + key).onclick = () => panel(key, element, element.hidden);
  }
  narrow.onchange = () => {
    if (editor.isConnected) panel("sidebar", side, !narrow.matches);
  };
  by("#thread").onclick = () => {
    openThread(-1);
    input.focus();
  };
  input.oninput = () => {
    by("#send").disabled = !input.value.trim();
  };
  const send = () => {
    if (!input.value.trim()) return;
    if (timeline.childElementCount >= 20) timeline.firstElementChild.remove();
    message("user", input.value.trim());
    timeline.scrollTop = timeline.scrollHeight;
    input.value = "";
    by("#send").disabled = true;
    input.focus();
  };
  by("#send").onclick = send;
  input.onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send();
    }
  };
  openThread(0);
  return (visible) => {
    app.classList.toggle("sim", visible);
    if (visible && !editor.isConnected) {
      app.prepend(side);
      pane.append(editor);
      panel("sidebar", side, !narrow.matches);
    } else if (visible) return;
    else {
      side.remove();
      editor.remove();
    }
  };
}
