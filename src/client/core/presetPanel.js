import { scene } from "./collection.js";
import { modWindow } from "./modWindow.js";
import { capture, choices, dirty, resolvePreset } from "./presets.js";
export function presetPanel({ contexts, store, events, send }) {
  const open = document.createElement("button"),
    box = document.createElement("section");
  open.textContent = "Presets";
  document.querySelector(".editor-footer-left").append(open);
  box.hidden = true;
  box.className = "bt-presets";
  box.innerHTML = `
<style>
.bt-presets{position:fixed;z-index:1201;resize:both;overflow:auto;box-sizing:border-box;min-width:min(320px,100vw);min-height:min(240px,100vh);max-width:100vw;max-height:100vh;border:1px solid #45535f;border-radius:12px;background:#171c22;color:#ecf2f5;font:14px system-ui;box-shadow:0 16px 50px #0006;scrollbar-color:#44535c #171c22}
.bt-presets:not([hidden]){display:flex;flex-direction:column;overflow:hidden}
.bt-presets main{min-height:0;overflow:auto;scrollbar-width:thin}
.bt-presets header,.bt-presets footer{flex:none}
.bt-presets :focus-visible{outline:2px solid #ffe2ac;outline-offset:-2px}
.bt-presets article span{min-width:0}
.bt-presets footer button{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bt-presets footer output{max-height:38px;overflow:auto}
.bt-presets footer output:empty{display:none}
.bt-presets[hidden]{display:none}
.bt-presets.floating{inset:0!important;width:100%!important;height:100%!important;resize:none;border:0;border-radius:0}
.bt-presets header,.bt-presets footer,.bt-presets nav{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:12px;background:#1f262f}
.bt-presets header{position:sticky;top:0;cursor:move;touch-action:none;user-select:none}
.bt-presets b{margin-right:auto;letter-spacing:2px;font-size:12px}
.bt-presets button,.bt-presets input{font:inherit;color:inherit;background:#2b3540;border:1px solid #414e5a;border-radius:6px;padding:7px 10px;cursor:pointer}
.bt-presets button:hover{background:#384653}
.bt-presets button:disabled{opacity:.45;cursor:default}
.bt-presets main{padding:14px}
.bt-presets small,.bt-presets output{color:#abbcca;font-size:12px;overflow-wrap:anywhere}
.bt-presets strong{display:block;margin:5px 0 15px;font-size:19px;overflow-wrap:anywhere}
.bt-presets article button{display:flex;align-items:center;gap:12px;width:100%;text-align:left;margin:4px 0;padding:11px;background:#202831;overflow-wrap:anywhere}
.bt-presets article button[aria-pressed=true]{border-color:#74dec9;background:#203936}
.bt-presets em{font:12px monospace;color:#a3b7c3}
.bt-presets i{margin-left:auto;font:600 10px system-ui;color:#83ebd2;letter-spacing:1px}
.bt-presets details{margin-top:14px}
.bt-presets summary{cursor:pointer;color:#bbcad7;padding:6px 0}
.bt-presets nav{border-radius:8px}
.bt-presets input[type=text]{width:100%;min-width:0;cursor:text}
.bt-presets footer{position:relative}
.bt-presets footer button{background:#77e3c9;color:#112422;font-weight:650;max-width:100%;overflow-wrap:anywhere}
.bt-presets input[type=checkbox]{appearance:auto;accent-color:#77e3c9;vertical-align:middle;width:15px;height:15px;padding:0}
.bt-presets label{font-size:12px;cursor:pointer}
.bt-presets output{display:block;width:100%}
.bt-presets button[data-delete]{color:#ffacaa}
</style>
<header><b>PRESETS</b><button>Detach</button><button>Close</button></header>
<main><small></small><strong></strong><article aria-label="Select preset"></article>
<select hidden></select><details><summary>Manage presets</summary>
<nav><input type="text" aria-label="Preset name" placeholder="Preset name" maxlength="64"></nav></details></main>
<footer><button>Recall</button><label title="Palette, Chroma, Tint and custom hues"><input type="checkbox"> Preserve Colors</label><output role="status"></output></footer>`;
  document.body.append(box);
  const header = box.querySelector("header");
  const dock = modWindow(box, header, header.children[1], true);
  const rows = box.querySelector("article");
  const apply = box.querySelector("footer button");
  const manage = box.querySelector("nav");
  const select = box.querySelector("select"),
    name = box.querySelector("input"),
    preserve = box.querySelector("[type=checkbox]"),
    status = box.querySelector("output");
  header.children[2].onclick = () => {
    dock();
    box.hidden = true;
  };
  box.onkeydown = (e) => e.stopPropagation();
  function current(lane, data = store.data) {
    const s = lane.slot && scene(data.banks[lane.slot.bank], lane.slot.slot);
    if (!s || s.id !== lane.running?.metadata?.sceneId) throw Error("Run a saved scene first");
    return s.metadata;
  }
  let displayed, revision, view;
  function signature(meta) {
    return JSON.stringify([meta.name, meta.presets]);
  }
  function refresh() {
    if (box.hidden) return;
    const lane = contexts.get();
    displayed = null;
    status.textContent = "";
    apply.textContent = "Recall";
    manage.inert = true;
    rows.replaceChildren();
    box.querySelector("strong").textContent = "";
    box.querySelector("small").textContent = "Output " + lane.id.toUpperCase();
    apply.disabled = true;
    select.replaceChildren();
    name.value = "";
    try {
      const meta = current(lane);
      displayed = lane.running;
      revision = signature(meta);
      manage.inert = false;
      view = choices(meta);
      box.querySelector("small").textContent += "  /  " + (meta?.name || "Scene");
      view.forEach((p, index) => {
        select.add(new Option(p.name, p.id));
        const row = box.ownerDocument.createElement("button");
        row.innerHTML = "<em></em><span></span><i></i>";
        row.children[0].textContent = String(index).padStart(2, "0");
        row.children[1].textContent = p.name;
        if (p.id === (lane.presetId ?? "initial")) row.children[2].textContent = "LIVE";
        row.onclick = () => {
          select.value = p.id;
          select.onchange();
        };
        rows.append(row);
      });
      apply.disabled = false;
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
    const l = contexts.get();
    if (!displayed || l.running !== displayed) return;
    const p = view.find((p) => p.id === l.presetId);
    box.querySelector("strong").textContent =
      l.id.toUpperCase() +
      " · " +
      (p?.name ?? "Unsaved values") +
      (p && dirty(l.definitions, l.parameters.snapshot(), p) ? " *" : "");
  }
  select.onchange = () => {
    Array.from(rows.children).forEach((row, i) =>
      row.setAttribute("aria-pressed", String(i === select.selectedIndex)),
    );
    apply.textContent = apply.title = "Recall · " + select.selectedOptions[0].text;
    for (const button of manage.querySelectorAll("button")) {
      const action = button.textContent;
      button.disabled =
        (select.selectedIndex === 0 &&
          ["Update", "Rename", "Duplicate", "↑", "↓", "Delete"].includes(action)) ||
        (action === "Revert" && !view.some((p) => p.id === contexts.get().presetId));
    }
    name.value = select.selectedIndex > 0 ? select.selectedOptions[0].text : "";
  };
  open.onclick = () => {
    if (!box.hidden) dock();
    box.hidden = !box.hidden;
    refresh();
  };
  const recalling = new Set();
  async function recall(p, queued) {
    const lane = contexts.get();
    if (recalling.has(lane)) return false;
    recalling.add(lane);
    try {
      return await performRecall(p, queued);
    } finally {
      recalling.delete(lane);
    }
  }
  async function performRecall(p, queued) {
    const lane = contexts.get(),
      run = lane.running;
    const preset = choices(current(lane)).find((v) => v.id === p?.id);
    if (!preset) throw Error("Preset unavailable");
    const snapshot = JSON.stringify(preset);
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
    if (JSON.stringify(choices(current(lane)).find((v) => v.id === preset.id)) !== snapshot)
      throw Error("Preset changed during recall");
    lane.presetId = preset.id;
    run.metadata = { ...run.metadata, preset, scene: current(lane), carry: undefined };
    run.initialPalette = queued;
    lane.parameters.recall(result);
    contexts.save(lane);
    events.emit("preset:change");
    if (contexts.get() !== lane) return true;
    status.textContent = result.warnings.join(", ");
    if (result.warnings.length) {
      box.hidden = false;
      refresh();
      status.textContent = result.warnings.join(", ");
    }
    return true;
  }
  async function act(action) {
    const lane = contexts.get(),
      data = structuredClone(store.data),
      meta = current(lane, data);
    if (lane.running !== displayed || signature(meta) !== revision || recalling.has(lane))
      throw Error("Selection changed. Select the preset again.");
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
        // Keep the missing ID until an explicit recall. The current values are still live.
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
    const b = action === "Recall" ? apply : document.createElement("button");
    if (action === "Delete") b.dataset.delete = "";
    if (action === "↑" || action === "↓") b.title = action === "↑" ? "Move up" : "Move down";
    b.textContent = action;
    b.onclick = () =>
      act(action).catch((e) => {
        status.textContent = e.message;
      });
    if (b !== apply) manage.append(b);
  }
  for (const event of ["sketch:run", "performance:focus", "preset:change"])
    events.on(event, refresh);
  store.subscribe(() =>
    queueMicrotask(() => {
      if (box.hidden) return;
      try {
        if (revision !== signature(current(contexts.get()))) refresh();
      } catch {
        refresh();
      }
    }),
  );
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
