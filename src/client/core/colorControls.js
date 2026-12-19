import { customColors, paletteIndex, wheelPoint } from "./chromaticControl.js";
import styles from "./colorControls.css" with { type: "text" };

const key = "hydractrl-color-control";
const preferences = [
  [
    "picker",
    "Interactive Color Picker",
    [
      ["off", "Disabled"],
      ["on", "Enabled"],
    ],
  ],
  [
    "gesture",
    "Selection Gesture",
    [
      ["click", "Sequential Click"],
      ["drag", "Click and Drag"],
    ],
  ],
  [
    "radial",
    "Radial Chroma Control",
    [
      ["on", "Enabled"],
      ["off", "Disabled"],
    ],
  ],
  [
    "size",
    "Picker Size",
    [
      ["390", "Medium"],
      ["360", "Small"],
      ["420", "Large"],
    ],
  ],
  [
    "glass",
    "Magnifying Glass",
    [
      ["on", "Enabled"],
      ["off", "Disabled"],
    ],
  ],
  [
    "preview",
    "MIDI Palette Preview",
    [
      ["automatic", "Automatic"],
      ["persistent", "Persistent"],
      ["off", "Disabled"],
    ],
  ],
  [
    "application",
    "Palette Application",
    [
      ["immediate", "Immediate"],
      ["confirm", "Preview and Confirm"],
    ],
  ],
];

function element(tag, cls, parent, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  parent?.append(node);
  return node;
}

function button(parent, text, action) {
  const node = element("button", "", parent, text);
  node.type = "button";
  node.onclick = action;
  return node;
}

const rgb = (color) => `rgb(${color.map((channel) => Math.round(channel * 255)).join(" ")})`;
const gradient = (colors) => `linear-gradient(90deg, ${colors.join(", ")})`;
const cssClamp = (value, limit) => Math.max(0, Math.min(value, limit));

export function createColorControls({ storage, events, slots, focus, getLane, isSketch }) {
  const settings = element("div", "editor-preferences");
  const saved = storage.getJSON(key) ?? {};
  const prefs = {};
  let persistentClosed = false;
  const activity = new Map();
  let timeout;

  const style = element("style", "", document.head);
  style.textContent = styles;
  const grid = element("aside", "color-preview", document.body);
  grid.setAttribute("aria-label", "MIDI Palette Preview");
  const header = element("header", "", grid);
  const gridLabel = element("strong", "", header);
  const closeGrid = button(header, "Close", () => {
    persistentClosed = true;
    refresh();
  });
  const cells = element("div", "color-preview-cells", grid);
  const custom = element("div", "color-custom-swatch", grid, "Custom active");
  const customColor = element("span", "", custom);
  let shownCatalog;

  const backdrop = element("div", "color-picker-backdrop", document.body);
  backdrop.hidden = true;
  const panel = element("section", "color-picker", backdrop);
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Interactive Color Picker");
  const instructions = element("strong", "", panel);
  const wheel = element("div", "color-wheel", panel);
  wheel.setAttribute("aria-label", "Hue and Chroma spectrum");
  element("span", "color-ring", wheel);
  const marker = element("span", "color-marker", wheel);
  const controls = element("footer", "", panel);
  const mono = button(controls, "Use one hue", () => commit(pick.first, pick.first));
  button(controls, "Cancel", cancel);
  const notice = element("small", "", panel);
  const glass = element("div", "color-glass", backdrop);
  glass.hidden = true;
  const glassA = element("span", "", glass);
  const glassB = element("span", "", glass);
  let pick;

  function cancel() {
    const pointer = pick?.pointer;
    pick = null;
    backdrop.hidden = true;
    glass.hidden = true;
    if (pointer != null && wheel.hasPointerCapture(pointer)) wheel.releasePointerCapture(pointer);
  }

  function current() {
    const lane = getLane();
    if (pick && (lane.id !== pick.output || lane.running !== pick.run || lane.colorRun)) cancel();
    return lane;
  }

  function refresh() {
    clearTimeout(timeout);
    const lane = current();
    const params = lane.parameters;
    const catalog = params.getCatalog();
    const pending = slots.getPendingPalette(lane.id);
    const remaining = (activity.get(lane.id) ?? 0) - performance.now();
    const automatic = prefs.preview === "automatic";
    grid.hidden =
      !catalog ||
      prefs.preview === "off" ||
      (automatic ? pending === undefined && remaining <= 0 : persistentClosed);
    if (grid.hidden) return;
    if (automatic && pending === undefined) timeout = setTimeout(refresh, remaining);
    gridLabel.textContent = `Output ${lane.id.toUpperCase()} · ${catalog.kind === "phosphor" ? "Phosphor" : "Prismatic"} palettes`;
    closeGrid.hidden = automatic;
    if (shownCatalog !== catalog) {
      shownCatalog = catalog;
      cells.replaceChildren();
      catalog.entries.forEach(([name, colors, procedural], i) => {
        const cell = element("div", "color-preview-cell", cells);
        cell.title = `${i + 1} · ${name}${procedural || !colors ? " (procedural sample)" : ""}`;
        element("span", "", cell).style.background = colors
          ? gradient(colors)
          : "linear-gradient(90deg, black, #581010, #168052, #7237c0, #fff6e5)";
        element("small", "", cell, `${i + 1} ${name}`);
      });
    }
    const hues = params.snapshot()?.customHues;
    const active = hues ? -1 : paletteIndex(params.getValue("Palette"));
    const waiting = pending === undefined ? -1 : paletteIndex(pending);
    Array.from(cells.children).forEach((cell, index) => {
      cell.classList.toggle("active", index === active);
      cell.classList.toggle("pending", index === waiting);
      cell.setAttribute(
        "aria-label",
        [cell.title, index === active && "Active", index === waiting && "Pending"]
          .filter(Boolean)
          .join(", "),
      );
    });
    custom.hidden = !hues;
    if (hues) customColor.style.background = gradient(customColors(hues, catalog.kind).map(rgb));
  }

  for (const [name, title, choices] of preferences) {
    const label = element("label", "", settings, title);
    const select = element("select", "", label);
    for (const [value, label] of choices) select.add(new Option(label, value));
    prefs[name] = choices.some(([value]) => saved[name] === value) ? saved[name] : choices[0][0];
    select.value = prefs[name];
    select.onchange = () => {
      const next = { ...prefs, [name]: select.value };
      if (!storage.setJSON(key, next)) {
        select.value = prefs[name];
        return;
      }
      prefs[name] = select.value;
      if (name === "preview") persistentClosed = false;
      if (name === "application" && select.value === "immediate") {
        for (const id of ["a", "b"]) slots.setPendingPalette(id, undefined);
      }
      cancel();
      refresh();
    };
  }
  button(settings, "Reopen persistent preview", () => {
    persistentClosed = false;
    refresh();
  });

  function commit(first, second) {
    const lane = current();
    if (!pick) return;
    const chroma = pick.radial ? second.chroma : undefined;
    cancel();
    if (lane.parameters.setCustom([first.hue, second.hue], chroma)) {
      slots.setPendingPalette(lane.id, undefined);
      refresh();
    }
  }

  function showFirst(first) {
    marker.hidden = !first;
    if (first) {
      marker.style.left = `${first.x}px`;
      marker.style.top = `${first.y}px`;
    }
  }

  function open(event) {
    const lane = current();
    const catalog = lane.parameters.getCatalog();
    if (!catalog || lane.colorRun || event.button !== 0) return;
    const radial =
      prefs.radial === "on" &&
      catalog.kind === "phosphor" &&
      lane.parameters.getValue("Chroma") !== undefined;
    pick = {
      output: lane.id,
      run: lane.running,
      radial,
      first: null,
      drag: prefs.gesture === "drag",
      kind: catalog.kind,
    };
    instructions.textContent = pick.drag
      ? "Click for one hue or drag for two"
      : "Choose the first hue";
    mono.hidden = true;
    showFirst(null);
    notice.hidden = lane.parameters.getValue("Tint") !== 0;
    notice.textContent = "Tint is 0";
    wheel.classList.toggle("radial", radial);
    const size = Math.max(1, Math.min(Number(prefs.size), innerWidth - 32, innerHeight - 105));
    wheel.style.width = `${size}px`;
    backdrop.hidden = false;
    const { width, height } = panel.getBoundingClientRect();
    panel.style.left = `${cssClamp(event.clientX - width / 2, innerWidth - width)}px`;
    panel.style.top = `${cssClamp(event.clientY - height / 2, innerHeight - height)}px`;
  }

  function sample(event) {
    const point = wheelPoint(event.clientX, event.clientY, wheel.getBoundingClientRect());
    if (point?.chroma === 0 && pick.first) point.hue = pick.first.hue;
    return point;
  }

  function preview(event, point) {
    glass.hidden = !point || prefs.glass !== "on";
    if (glass.hidden) return;
    const first = pick.first;
    const chroma =
      pick.kind === "phosphor"
        ? pick.radial
          ? point.chroma
          : (getLane().parameters.getValue("Chroma") ?? 1)
        : 1;
    const [dark, bright] = customColors([first?.hue ?? point.hue, point.hue], "phosphor");
    const tintStrength = Math.min(chroma, 1);
    const show = (channels, neutral, light) =>
      rgb(
        channels.map(
          (channel) =>
            neutral + (light + (channel - light) * Math.max(1, chroma) - neutral) * tintStrength,
        ),
      );
    glassA.style.background = first ? show(dark, 0, 0.18) : show(bright, 1, 0.78);
    glassB.hidden = !first;
    glassB.style.background = show(bright, 1, 0.78);
    const { width, height } = glass.getBoundingClientRect();
    const x =
      event.clientX + 26 + width <= innerWidth ? event.clientX + 26 : event.clientX - 26 - width;
    glass.style.left = `${cssClamp(x, innerWidth - width)}px`;
    glass.style.top = `${cssClamp(event.clientY - height - 16, innerHeight - height)}px`;
  }

  wheel.addEventListener("pointermove", (event) => {
    current();
    if (!pick || (pick.pointer != null && pick.pointer !== event.pointerId)) return;
    if (pick.down && Math.hypot(event.clientX - pick.down.x, event.clientY - pick.down.y) >= 8) {
      pick.first = pick.down.point;
      showFirst(pick.first);
    }
    preview(event, sample(event));
  });
  wheel.addEventListener("pointerleave", () => {
    glass.hidden = true;
  });
  wheel.addEventListener("click", (event) => {
    event.stopPropagation();
    if (!pick) return;
    const point = sample(event);
    if (!point) return cancel();
    if (pick.drag) return;
    if (pick.first) return commit(pick.first, point);
    pick.first = point;
    instructions.textContent = "Choose the second hue";
    mono.hidden = false;
    showFirst(point);
    preview(event, point);
  });
  wheel.addEventListener("pointerdown", (event) => {
    if (!pick?.drag || event.button !== 0 || pick.pointer != null) return;
    const point = sample(event);
    if (!point) return;
    pick.pointer = event.pointerId;
    pick.down = { x: event.clientX, y: event.clientY, point };
    wheel.setPointerCapture(event.pointerId);
  });
  wheel.addEventListener("pointerup", (event) => {
    if (!pick || pick.pointer !== event.pointerId) return;
    const point = sample(event);
    if (!point) return cancel();
    const { x, y, point: first } = pick.down;
    const dual = pick.first || Math.hypot(event.clientX - x, event.clientY - y) >= 8;
    commit(first, dual ? point : first);
  });
  wheel.addEventListener("lostpointercapture", (event) => {
    if (pick?.pointer === event.pointerId) cancel();
  });
  backdrop.addEventListener("pointercancel", cancel);
  backdrop.addEventListener("click", (event) => {
    event.stopPropagation();
    if (event.target === backdrop) cancel();
  });

  document.addEventListener("click", (event) => {
    if (!pick && prefs.picker === "on" && isSketch(event.target)) open(event);
  });
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || event.repeat || event.isComposing || event.defaultPrevented)
        return;
      if (pick) {
        cancel();
      } else {
        if (
          event.target?.closest?.("input, textarea, select, [contenteditable]") ||
          !slots.hasPending()
        )
          return;
        slots.clearPending();
      }
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true,
  );
  window.addEventListener("blur", cancel);
  window.addEventListener("resize", cancel);
  events.on("performance:before-focus", cancel);
  events.on("performance:focus", refresh);
  events.on("performance:primary", ({ ready }) => {
    if (!ready && pick?.output === "b") cancel();
  });
  events.on("mirror:changed", () => {
    if (pick?.output === "a") cancel();
  });
  events.on("sketch:starting", refresh);
  events.on("sketch:run", refresh);
  events.on("sketch:parameters", refresh);
  refresh();

  return {
    settings,
    refresh,
    midi(id, value) {
      if (prefs.application === "confirm") slots.setPendingPalette(id, value);
      activity.set(id, performance.now() + 3000);
      refresh();
      return prefs.application === "confirm";
    },
  };
}
