import { scene } from "./collection.js";
import { capture, choices, dirty, resolvePreset } from "./presets.js";
export function presetPanel({ contexts, store, events, send }) {
  const open = document.createElement("button"),
    box = document.createElement("section");
  open.textContent = "Presets";
  document.querySelector(".editor-footer-left").append(open);
  box.hidden = true;
  box.style.cssText =
    "position:fixed;right:18px;top:22%;z-index:9999;background:#191d23;color:#def;padding:16px;width:min(340px,90vw);border:1px solid #52636a;border-radius:8px;font:13px system-ui";
  box.innerHTML =
    '<div class="mod-controls"><strong></strong><button>Close</button></div><div class="mod-controls"><select></select><input placeholder="Name" maxlength="64"></div><div class="mod-controls"></div><label><input type="checkbox"> Preserve Colors · Palette, Chroma, Tint and custom hues</label><p role="status"></p>';
  document.body.append(box);
  const select = box.querySelector("select"),
    name = box.querySelector("input"),
    preserve = box.querySelector("[type=checkbox]"),
    status = box.querySelector("p");
  box.querySelector("button").onclick = () => {
    box.hidden = true;
  };
  box.onkeydown = (e) => e.stopPropagation();
  function current(lane, data = store.data) {
    const s = lane.slot && scene(data.banks[lane.slot.bank], lane.slot.slot);
    if (!s || s.id !== lane.running?.metadata?.sceneId) throw Error("Run a saved scene first");
    return s.metadata;
  }
  function refresh() {
    if (box.hidden) return;
    const lane = contexts.get();
    select.replaceChildren();
    name.value = "";
    try {
      for (const p of choices(current(lane))) select.add(new Option(p.name, p.id));
      select.value = lane.presetId;
      if (select.selectedIndex < 0) select.selectedIndex = 0;
      select.onchange();
      title();
    } catch (e) {
      status.textContent = e.message;
    }
  }
  function title() {
    if (box.hidden) return;
    const l = contexts.get(),
      p = choices(l.running?.metadata?.scene).find((p) => p.id === l.presetId);
    box.querySelector("strong").textContent =
      l.id.toUpperCase() +
      " · " +
      (p?.name ?? "Initial") +
      (p && dirty(l.definitions, l.parameters.snapshot(), p) ? " *" : "");
  }
  select.onchange = () => {
    name.value = select.selectedIndex > 0 ? select.selectedOptions[0].text : "";
  };
  open.onclick = () => {
    box.hidden = !box.hidden;
    refresh();
  };
  async function recall(p, queued) {
    const lane = contexts.get(),
      run = lane.running;
    const preset = choices(current(lane)).find((v) => v.id === p?.id);
    if (!preset) throw Error("Preset unavailable");
    const result = resolvePreset(
      lane.definitions,
      preset,
      preserve.checked ? capture(lane.definitions, lane.parameters.snapshot()) : null,
      queued,
    );
    await send(lane, {
      op: "preset",
      preset,
      values: result.values,
      customHues: result.customHues,
      bank: run.metadata.bank,
      scene: run.metadata.scene,
    });
    if (lane.running !== run) return false;
    lane.presetId = preset.id;
    run.metadata = { ...run.metadata, preset, scene: current(lane), carry: undefined };
    run.initialPalette = queued;
    lane.parameters.recall(result);
    contexts.save(lane);
    events.emit("preset:change");
    status.textContent = result.warnings.join(", ");
    if (result.warnings.length) {
      box.hidden = false;
      refresh();
    }
    return true;
  }
  async function act(action) {
    const lane = contexts.get(),
      data = structuredClone(store.data),
      meta = current(lane, data);
    meta.presets ??= [];
    const list = meta.presets,
      i = list.findIndex((p) => p.id === select.value),
      p = list[i];
    if (["Initial", "Revert", "Recall"].includes(action)) {
      const id =
        action === "Initial" ? "initial" : action === "Revert" ? lane.presetId : select.value;
      return recall({ id });
    }
    const label = name.value.trim();
    let id = lane.presetId;
    if (["New", "Save As", "Duplicate"].includes(action)) {
      if (!label) throw Error("Enter a preset name");
      id = crypto.randomUUID();
      const base = action === "New" ? {} : (p ?? {});
      const next =
        action === "Duplicate" && p
          ? structuredClone(p)
          : capture(lane.definitions, lane.parameters.snapshot(), base);
      list.push({ ...next, id, name: action === "Duplicate" ? label + " copy" : label });
      if (action === "Duplicate") id = lane.presetId;
    } else {
      if (!p) throw Error("Initial is protected");
      if (action === "Delete") {
        if (!confirm("Delete " + p.name + "?")) return;
        list.splice(i, 1);
        if (id === p.id) id = "initial";
      } else if (action === "Rename") {
        if (!label) throw Error("Enter a preset name");
        p.name = label;
      } else if (action === "Update") {
        list[i] = capture(lane.definitions, lane.parameters.snapshot(), p);
        id = p.id;
      } else {
        const j = i + (action === "↑" ? -1 : 1);
        if (!list[j]) return;
        [list[i], list[j]] = [list[j], list[i]];
      }
    }
    store.save(data, false);
    lane.presetId = id;
    lane.running.metadata = {
      ...lane.running.metadata,
      scene: meta,
      preset: list.find((p) => p.id === id),
    };
    contexts.save(lane);
    events.emit("preset:change");
    status.textContent = "Saved locally";
  }
  for (const action of [
    "Recall",
    "Revert",
    "Initial",
    "New",
    "Update",
    "Save As",
    "Rename",
    "Duplicate",
    "↑",
    "↓",
    "Delete",
  ]) {
    const b = document.createElement("button");
    b.textContent = action;
    b.onclick = () =>
      act(action).catch((e) => {
        status.textContent = e.message;
      });
    box.querySelectorAll("div")[2].append(b);
  }
  for (const event of ["sketch:run", "performance:focus", "preset:change"])
    events.on(event, refresh);
  const timers = new Map();
  events.on("sketch:parameters", ({ outputId }) => {
    title();
    clearTimeout(timers.get(outputId));
    timers.set(
      outputId,
      setTimeout(() => contexts.save(contexts.get(outputId)), 250),
    );
  });
  window.addEventListener("pagehide", () => {
    for (const id of timers.keys()) contexts.save(contexts.get(id));
  });
  return { recall, preserve: () => preserve.checked };
}
