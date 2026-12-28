import { scene } from "./collection.js";
import { snapshot } from "./library.js";
import { compatible, detectors, normalizeMod, repeat, waves } from "./modulation.js";
import { resolveMod } from "./modulationRack.js";
export function modulationPanel({ store, contexts, events, send }) {
  const open = document.createElement("button");
  open.textContent = "MOD";
  open.title = "Modulation overview and calibration";
  document.querySelector(".editor-footer-left").append(open);
  const box = document.createElement("section");
  box.hidden = true;
  box.style.cssText =
    "position:fixed;right:24px;top:12%;width:min(412px,95vw);max-height:80vh;overflow:auto;z-index:1200;background:#191d23;color:#edf3f4;font:12px system-ui;padding:12px;border:1px solid #546064;border-radius:9px;box-shadow:0 12px 42px #0007";
  box.innerHTML = `<style>.mod-controls{display:flex;gap:5px;flex-wrap:wrap;align-items:center;margin:6px 0}.mod-controls :is(button,select,input){font:12px system-ui;background:#303940;color:#eff;border:1px solid #52636a;border-radius:4px;padding:4px}.mod-controls button:hover,.mod-controls button[aria-pressed=true]{background:#245f5b}.mod-controls label{display:grid;gap:2px;flex:1}.mod-controls input{width:86px}</style>
 <div class="mod-controls"><strong></strong><button>Detach</button><button>Close</button><select><option>All</option><option>Active</option><option>Audio</option><option>Tempo</option><option>Free</option></select></div>
 <div class="mod-controls"></div><canvas width="376" height="68" style="width:100%;background:#11161c"></canvas><pre style="white-space:pre-wrap"></pre>
 <div class="mod-controls"><button>Bypass</button><button disabled title="Experimental comparison awaits performance approval">Compare</button><button>Reset to Saved</button><button>Restore Inherited</button></div>
 <div class="mod-controls"></div><div class="mod-controls"><select><option>Instrument</option><option>Scene</option><option>Shared Profile</option><option>Preset</option></select><button>Save</button></div><output></output>`;
  document.body.append(box);
  const [header, targets, actions, fields, footer] = box.querySelectorAll("div");
  const [detach, close] = header.querySelectorAll("button"),
    [bypass, compare, reset, inherit] = actions.querySelectorAll("button");
  const filter = header.querySelector("select"),
    scope = footer.querySelector("select"),
    message = box.querySelector("output"),
    trace = box.querySelector("canvas").getContext("2d");
  let popup,
    selected,
    config,
    run,
    items = [],
    busy = false,
    revision = 0,
    history = [],
    original,
    compareMode = false;
  const report = (e) => {
    message.textContent = e?.message ?? e;
  };
  const command = (op, extra = {}) => send(contexts.get(), { op, id: selected?.id, ...extra });
  function layer(data, create = false) {
    const lane = contexts.get(),
      bank = data.banks[lane.slot.bank],
      slot = scene(bank, lane.slot.slot);
    if (slot.id !== lane.running.metadata.sceneId) throw Error("Recall this scene before editing");
    const key = slot.metadata.biotech.instrument,
      library = bank.metadata.biotech,
      instrument = library.instruments[key];
    if (scope.value === "Scene") {
      if (create) slot.metadata.biotech.overrides ??= {};
      return slot.metadata.biotech.overrides;
    }
    if (scope.value === "Preset") return slot.metadata.presets?.find((p) => p.id === lane.presetId);
    if (scope.value === "Shared Profile") {
      if (create) {
        library.profiles ??= {};
        instrument.profile ??= "shared";
        library.profiles[instrument.profile] ??= {};
      }
      return library.profiles?.[instrument.profile];
    }
    return instrument;
  }
  function save(remove) {
    try {
      const data = structuredClone(store.data),
        target = layer(data, true);
      if (!target) throw Error("Choose an authored preset first");
      if (remove) {
        if (target.modulation) Reflect.deleteProperty(target.modulation, selected.id);
      } else {
        target.modulation ??= {};
        target.modulation[selected.id] = structuredClone(config);
      }
      const lane = contexts.get(),
        meta = snapshot(data, lane.slot, lane.id);
      meta.preset = meta.scene.presets?.find((p) => p.id === lane.presetId);
      const effective = resolveMod(meta, selected);
      const count = Object.values(meta.bank.biotech.instruments).filter(
        (i) => i.profile && meta.bank.biotech.profiles?.[i.profile] === target,
      ).length;
      if (count && !confirm("Save shared profile for " + count + " instrument(s)?")) return;
      store.save(data, false);
      lane.running.metadata = meta;
      contexts.save(lane);
      selected.saved = effective;
      report(
        !remove && effective !== target.modulation[selected.id]
          ? "Saved · shadowed by a higher layer"
          : "Saved " + scope.value + (count ? " · " + count + " instruments" : ""),
      );
      if (remove || effective !== target.modulation?.[selected.id]) reset.click();
    } catch (e) {
      report(e);
    }
  }
  footer.querySelector("button").onclick = () => save(false);
  inherit.onclick = () => save(true);
  const options = {
    source: ["Audio", "Tempo", "Free"],
    alignment: ["Auto", "Global", "Local"],
    returnMode: ["Jump", "Back and forth", "Smooth return"],
    polarity: ["Positive", "Negative", "Bipolar"],
    direction: ["Upper", "Lower", "Adaptive", "Offset"],
    policy: ["Clamp", "Relative", "Headroom"],
    dynamics: ["Direct", "Follower", "Spring"],
    frequencyUnit: ["Hz", "cycles/beat"],
    excitation: ["Target", "Impulse"],
    order: ["Curve first", "Legacy"],
  };
  function edit(key, value) {
    try {
      const next = { ...config, [key]: value };
      if (key === "source" && value !== config.source) {
        next.wave = value === "Audio" ? "Energy" : "Sine";
        for (const k of [
          "period",
          "band",
          "threshold",
          "sensitivity",
          "phase",
          "steps",
          "alignment",
          "gap",
          "returnMode",
        ])
          Reflect.deleteProperty(next, k);
      }
      config = normalizeMod(next, selected);
      selected.config = config;
      command("configure", { config }).catch(report);
      renderFields();
      list();
    } catch (e) {
      report(e);
    }
  }
  function renderFields() {
    const c = config,
      audio = c.source === "Audio";
    options.wave = audio ? detectors : waves.filter((w) => compatible(w, c.source, selected.kind));
    const keys = [
      "source",
      "wave",
      "amount",
      "bipolar",
      "polarity",
      "direction",
      "policy",
      ...(c.policy === "Headroom" ? ["headroom"] : []),
      ...(c.direction === "Offset" ? ["offset"] : []),
      ...(audio
        ? ["band", "sensitivity", "threshold", "gap"]
        : ["period", "phase", "alignment", "returnMode", "steps"]),
      "curve",
      "smoothing",
      "dynamics",
      "order",
      ...(c.dynamics === "Follower"
        ? ["attack", "release"]
        : c.dynamics === "Spring"
          ? ["frequency", "frequencyUnit", "damping", "excitation"]
          : []),
    ];
    fields.replaceChildren();
    for (const k of keys) {
      const label = document.createElement("label"),
        el = document.createElement(options[k] ? "select" : "input");
      const unit = ["gap", "smoothing", "attack", "release"].includes(k)
        ? " s"
        : k === "period"
          ? c.source === "Tempo"
            ? " beats"
            : " s"
          : "";
      label.textContent = k + unit;
      label.title =
        k === "phase"
          ? "Normalized cycle 0–1"
          : k === "bipolar"
            ? "MOD CC 62–65 is neutral"
            : k === "band"
              ? "FFT band, zero based"
              : k + unit + " · " + selected.name;
      if (options[k]) for (const v of options[k]) el.add(new Option(v, v));
      else {
        el.type = k === "bipolar" ? "checkbox" : "number";
        el.step = ["steps", "band"].includes(k) ? 1 : 0.01;
      }
      if (k === "bipolar") el.checked = !!c[k];
      else el.value = c[k] ?? options[k]?.[0];
      el.onchange = () =>
        edit(k, k === "bipolar" ? el.checked : options[k] ? el.value : el.valueAsNumber);
      label.append(el);
      fields.append(label);
    }
    if (!audio) fields.append("Repeat " + repeat(c) + (c.source === "Tempo" ? " beats" : " s"));
    bypass.setAttribute("aria-pressed", String(!!selected.bypass));
  }
  function select(item) {
    selected = item;
    history = [];
    config = normalizeMod(item.config ?? {}, item);
    original = structuredClone(config);
    compareMode = false;
    compare.setAttribute("aria-pressed", "false");
    list();
    renderFields();
  }
  function list() {
    targets.replaceChildren();
    for (const item of items) {
      if (
        (filter.value === "Active" && (item.bypass || !item.config)) ||
        (!["All", "Active"].includes(filter.value) && item.config?.source !== filter.value)
      )
        continue;
      const b = document.createElement("button");
      b.textContent =
        (item.bypass ? "○ " : "● ") + item.name + " · " + (item.config?.source ?? "Off");
      b.setAttribute("aria-pressed", String(item === selected));
      b.onclick = () => select(item);
      targets.append(b);
    }
  }
  filter.onchange = list;
  reset.onclick = () => {
    if (selected) {
      selected.config = selected.saved;
      select(selected);
      command("configure", { config: selected.config }).catch(report);
    }
  };
  bypass.onclick = () => {
    if (selected) {
      selected.bypass = !selected.bypass;
      command("bypass", { bypass: selected.bypass }).catch(report);
      renderFields();
      list();
    }
  };
  compare.onclick = () => {
    compareMode = !compareMode;
    compare.setAttribute("aria-pressed", String(compareMode));
    command("configure", { config: compareMode ? original : config }).catch(report);
  };
  async function refresh() {
    if (box.hidden) return;
    const seq = ++revision;
    const lane = contexts.get();
    run = lane.running?.parameterRun;
    header.firstChild.textContent = "MOD · " + lane.id.toUpperCase();
    items = [];
    selected = null;
    fields.replaceChildren();
    targets.replaceChildren();
    report("");
    try {
      const result = await command("list");
      if (seq !== revision) return;
      items = result ?? [];
      if (!items.length) {
        report("No modulation descriptors in this sketch");
        return;
      }
      for (const item of items) item.saved = item.config;
      select(items[0]);
    } catch (e) {
      report(e);
    }
  }
  async function monitor() {
    if (
      box.hidden ||
      box.ownerDocument.hidden ||
      !selected ||
      busy ||
      contexts.get().running?.parameterRun !== run
    )
      return;
    busy = true;
    const item = selected;
    try {
      const data = await command("read");
      if (selected !== item || !data || data.manual === undefined) return;
      const fmt = (x) => x.toFixed(3);
      const pickup = contexts.get().parameters.pickup?.(item.name) ?? "";
      box.querySelector("pre").textContent =
        "Manual " +
        fmt(data.manual) +
        " → " +
        fmt(data.effective) +
        " " +
        (item.unit ?? "") +
        " · Δ " +
        fmt(data.delta) +
        "\nSignal " +
        fmt(data.signal) +
        " · Response " +
        fmt(data.response) +
        "\nRequested " +
        fmt(data.requested) +
        " · Audio Δ " +
        fmt(data.audioDelta) +
        "\n" +
        data.status +
        " " +
        Math.round(data.bpm) +
        " BPM · " +
        data.processors +
        " active · " +
        pickup +
        " " +
        (data.reason || (data.saturated ? "Limited" : ""));
      history.push(data);
      if (history.length > 150) history.shift();
      trace.clearRect(0, 0, 376, 68);
      for (const [key, color] of [
        ["signal", "#fbb567"],
        ["response", "#45edd0"],
      ]) {
        trace.strokeStyle = color;
        trace.beginPath();
        history.forEach((s, i) => trace.lineTo(i * 2.5, 34 - 29 * s[key]));
        trace.stroke();
      }
    } catch (e) {
      report(e);
    } finally {
      busy = false;
    }
  }
  setInterval(monitor, 40);
  open.onclick = () => {
    box.hidden = !box.hidden;
    if (!box.hidden) refresh();
  };
  close.onclick = () => {
    box.hidden = true;
    popup?.close();
  };
  detach.onclick = () => {
    if (popup && !popup.closed) {
      popup.close();
      return;
    }
    popup = window.open("", "Modulation", "width=460,height=700");
    if (!popup) return report("Popup blocked");
    popup.document.title = "HYDRACTRL · MOD";
    popup.document.body.style.background = "#191d23";
    popup.document.body.append(box);
    box.style.top = "8px";
    detach.textContent = "Dock";
    popup.addEventListener("beforeunload", () => {
      document.body.append(box);
      box.style.top = "12%";
      detach.textContent = "Detach";
      popup = null;
    });
  };
  for (const event of ["sketch:run", "performance:focus", "preset:change"])
    events.on(event, refresh);
  box.addEventListener("keydown", (e) => e.stopPropagation());
}
