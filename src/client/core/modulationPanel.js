import { scene } from "./collection.js";
import { followerDuration } from "./followerDuration.js";
import { snapshot } from "./library.js";
import { performanceStrip } from "./modPerformance.js";
import { modWindow } from "./modWindow.js";
import { compatible, detectors, normalizeMod, repeat, waves } from "./modulation.js";
import { resolveMod, restoredMod, sameMod } from "./modulationRack.js";
import { motionControls, motionName } from "./motionChoices.js";
export function modulationPanel({ store, contexts, events, send, midi }) {
  const open = document.createElement("button");
  open.textContent = "MOD";
  open.title = "Modulation overview and calibration";
  document.querySelector(".editor-footer-left").append(open);
  const box = document.createElement("section");
  box.hidden = true;
  box.className = "mod-panel";
  box.innerHTML = `<style>.mod-controls{display:flex;gap:5px;flex-wrap:wrap;align-items:center;margin:6px 0}.mod-controls :is(button,select,input){font:12px system-ui;background:#303940;color:#eff;border:1px solid #52636a;border-radius:4px;padding:4px}.mod-controls button:hover,.mod-controls button[aria-pressed=true]{background:#245f5b}.mod-controls label{display:grid;gap:2px;flex:1}.mod-controls input{width:86px}
.mod-panel{box-sizing:border-box;position:fixed;resize:both;overflow:auto;z-index:1200;background:#191d23;color:#edf3f4;font:12px system-ui;padding:0 14px 14px;border:1px solid #546064;border-radius:10px;box-shadow:0 12px 42px #0007;min-width:min(320px,100vw);min-height:min(240px,100vh);max-width:100vw;max-height:100vh}
.mod-panel{scrollbar-width:auto;scrollbar-color:auto}
.mod-panel::-webkit-scrollbar{width:12px;height:12px;background:transparent}
.mod-panel::-webkit-scrollbar-track{background:#11161c;border-radius:8px;margin:6px 0}
.mod-panel::-webkit-scrollbar-thumb{background:#52676c;border:2px solid transparent;background-clip:padding-box;border-radius:8px}
.mod-panel::-webkit-scrollbar-thumb:hover{background-color:#71cebf}
.mod-panel::-webkit-scrollbar-corner{background:#191d23}
.mod-panel .fields label.inline-toggle{display:flex;flex-direction:row;align-items:center;gap:7px;align-self:end;min-height:26px;cursor:pointer}
.mod-panel .inline-toggle input[type=checkbox]{appearance:auto;width:15px;height:15px;margin:0;padding:0;accent-color:#71edce;flex:none}
.mod-panel .motion-choices{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:5px}
.mod-panel .motion-choices button{flex:1;padding:6px 8px}
.mod-panel .motion-choices button[aria-pressed=true]{border-color:#71edce}
.mod-panel .fields small{grid-column:1/-1;flex-basis:100%;line-height:1.45}
.mod-panel.floating{inset:0!important;width:100%!important;height:100%!important;resize:none;border:0;border-radius:0}
.mod-panel header{position:sticky;top:0;background:#191d23;z-index:1;padding:6px 0 10px;border-bottom:1px solid #42515b}
.mod-panel:not(.floating) header>div{cursor:move;touch-action:none;user-select:none}
.mod-panel strong{flex:1;color:#b7c7cf}
.mod-panel h2{margin:8px 0 2px;font:600 19px system-ui;color:#71edce}
.mod-panel small{font:12px system-ui;color:#becdd6}
.mod-panel .targets button[aria-pressed=true]{border-color:#71edce;box-shadow:inset 0 -2px #71edce}
.mod-panel .targets button[aria-pressed=false]:hover{background:#45515c}
.mod-panel .fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(114px,1fr));gap:8px}
.mod-panel .fields b{grid-column:1/-1;padding:10px 0 4px;border-top:1px solid #37434a;color:#87dacf}
.mod-panel label{min-width:0;color:#c4d1da}
.mod-panel label :is(select,input:not([type=checkbox])){width:100%;box-sizing:border-box;min-width:0}
.mod-panel pre{font:12px/1.55 monospace;background:#10161b;padding:9px;white-space:pre-wrap;overflow-wrap:anywhere}
.mod-panel button{cursor:pointer}.mod-panel button:disabled{opacity:.5;cursor:default}
.mod-panel .readings{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;margin:8px 0}
.mod-panel .readings span{background:#252d35;padding:7px;color:#bbcbd5;border-radius:4px}
.mod-panel .readings b{display:block;color:#fff;font:600 15px monospace;margin-top:4px}
.mod-panel .readings span:last-child b{color:#71edce}
</style>
 <header><div class="mod-controls"><strong></strong><button>Detach</button><button>Close</button><select><option>All</option><option>Active</option><option>Audio</option><option>Tempo</option><option>Free</option></select></div><h2></h2><small></small></header>
 <div class="mod-controls targets"></div><section class="readings"><span>Manual<b>—</b></span><span>Change<b>—</b></span><span>Effective<b>—</b></span></section>
 <p><span style="color:#fbb567">━ Signal</span>　<span style="color:#45edd0">━ Response</span></p><canvas width="376" height="68" style="width:100%;background:#11161c"></canvas><pre style="white-space:pre-wrap"></pre>
 <div class="mod-controls"><button>Bypass</button><button disabled title="Experimental comparison awaits performance approval">Compare</button><button>Reset to Saved</button><button>Restore Inherited</button><button class="mod-enable"></button></div>
 <div class="mod-controls fields"></div><div class="mod-controls">Save to <select><option>Instrument</option><option>Scene</option><option>Shared Profile</option><option>Preset</option></select><button>Save</button></div><output></output>`;
  document.body.append(box);
  const [header, targets, actions, fields, footer] = box.querySelectorAll("div");
  const [detach, close] = header.querySelectorAll("button"),
    [bypass, compare, reset, inherit, enable] = actions.querySelectorAll("button");
  const filter = header.querySelector("select"),
    scope = footer.querySelector("select"),
    message = box.querySelector("output"),
    trace = box.querySelector("canvas").getContext("2d");
  const dock = modWindow(box, header, detach);
  const title = box.querySelector("h2"),
    route = box.querySelector("small"),
    readings = box.querySelectorAll(".readings b");
  function clearReadings() {
    history = [];
    trace.clearRect(0, 0, 376, 68);
    box.querySelector("pre").textContent = "";
    for (const node of readings) node.textContent = "—";
  }
  let selected,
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
  const live = performanceStrip({ actions, contexts, midi, report });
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
  const drafts = new Map();
  const marker = document.createElement("small");
  marker.style.cssText = "display:block;color:#ffcb82;font-weight:600";
  header.parentNode.append(marker);
  function laneDrafts() {
    const lane = contexts.get();
    if (drafts.get(lane.id)?.run !== lane.running?.parameterRun)
      drafts.set(lane.id, { run: lane.running?.parameterRun, items: new Map() });
    return drafts.get(lane.id).items;
  }
  function paintDrafts() {
    const records = laneDrafts();
    marker.textContent =
      selected && records.has(selected.id)
        ? "Unsaved · Output " +
          contexts.get().id.toUpperCase() +
          " · " +
          selected.name +
          " → " +
          records.get(selected.id).scope
        : "";
    open.textContent = records.size ? "MOD *" : "MOD";
  }
  function track() {
    if (!selected) return;
    const records = laneDrafts();
    let baseline;
    try {
      baseline = layer(store.data)?.modulation?.[selected.id];
    } catch {}
    if (sameMod(selected.config, baseline ?? selected.saved, selected)) records.delete(selected.id);
    else records.set(selected.id, { scope: scope.value, config: selected.config });
    paintDrafts();
    list();
  }
  scope.onchange = () => {
    if (selected && laneDrafts().has(selected.id)) track();
  };
  function save(remove) {
    try {
      const data = structuredClone(store.data),
        target = layer(data, true);
      if (!selected || (!remove && !selected.config)) throw Error("Create modulation first");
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
      laneDrafts().delete(selected.id);
      paintDrafts();
      list();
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
    band: ["Low", "Mid", "High", "Total", ...Array.from({ length: 256 }, (_, i) => String(i))],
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
      const next = key === "motion" ? { ...config, ...value } : { ...config, [key]: value };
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
      track();
      command("configure", { config }).catch(report);
      renderFields();
      list();
    } catch (e) {
      report(e);
    }
  }
  enable.onclick = () => {
    if (!selected) return;
    if (!selected.config) {
      edit("enabled", false);
      return;
    }
    edit("enabled", !config.enabled);
  };
  function renderFields() {
    const empty = !selected.config;
    enable.disabled = false;
    enable.textContent = empty ? "Create modulation" : config.enabled ? "Disable" : "Enable";
    enable.setAttribute("aria-pressed", String(!empty && config.enabled));
    footer.querySelector("button").disabled = empty;
    bypass.disabled = empty || !config.enabled;
    bypass.setAttribute("aria-pressed", String(!!selected.bypass));
    if (empty || !config.enabled) clearReadings();
    if (empty) {
      title.textContent = selected.name + " · Off";
      route.textContent = "Create modulation to edit this parameter. Enable it when ready.";
      fields.replaceChildren();
      return;
    }
    const c = config,
      audio = c.source === "Audio";
    title.textContent =
      (!c.enabled ? "Disabled · " : selected.bypass ? "Bypassed · " : "Editing · ") +
      selected.name +
      (selected.unit ? " (" + selected.unit + ")" : "");
    route.textContent =
      [
        c.source,
        c.wave,
        motionName(c) === "Custom" ? c.dynamics : motionName(c),
        selected.name,
      ].join(" → ") +
      (selected.amountControl ? "  ·  " + selected.amountControl : "  ·  Depth only");
    options.wave = audio ? detectors : waves.filter((w) => compatible(w, c.source, selected.kind));
    const keys = [
      "source",
      "wave",
      "amount",
      ...(selected.amountControl ? ["bipolar"] : []),
      "polarity",
      "direction",
      "policy",
      ...(c.policy === "Headroom" ? ["headroom"] : []),
      ...(c.direction === "Offset" ? ["offset"] : []),
      ...(audio
        ? ["band", "sensitivity", "threshold", "gap"]
        : ["period", "phase", "alignment", "returnMode", "steps"]),
      "dynamics",
      "smoothing",
      ...(c.dynamics === "Follower"
        ? ["attack", "release"]
        : c.dynamics === "Spring"
          ? ["frequency", "frequencyUnit", "damping", "excitation"]
          : []),
      "curve",
      "order",
    ];
    fields.replaceChildren();
    const groups = {
      source: "Source",
      amount: "Intensity & range",
      band: "Audio detector",
      period: "Timing",
      curve: "Curve shaping",
      dynamics: "Dynamics",
    };
    for (const k of keys) {
      if (groups[k]) {
        const h = document.createElement("b");
        h.textContent = groups[k];
        fields.append(h);
        if (k === "dynamics") fields.append(motionControls(c, edit));
      }
      const label = document.createElement("label"),
        el = document.createElement(options[k] ? "select" : "input");
      const duration = k === "attack" || k === "release";
      const unit = duration
        ? " (ms to 95%)"
        : ["gap", "smoothing"].includes(k)
          ? " s"
          : k === "period"
            ? c.source === "Tempo"
              ? " beats"
              : " s"
            : "";
      label.textContent =
        k[0].toUpperCase() + k.slice(1).replace(/[A-Z]/g, (m) => " " + m.toLowerCase()) + unit;
      if (k === "amount") label.textContent = "Depth";
      if (k === "bipolar") label.className = "inline-toggle";
      if (k === "dynamics") label.textContent = "Response model";
      if (k === "order") label.textContent = "Apply curve";
      if (k === "excitation") label.textContent = "Spring drive";
      if (k === "frequencyUnit") label.textContent = "Frequency unit";
      label.title =
        k === "phase"
          ? "Normalized cycle 0–1"
          : k === "bipolar"
            ? "MOD CC 62–65 is neutral"
            : k === "band"
              ? "Shared Spectrum name or zero-based FFT index"
              : (k === "amount" ? "Depth" : k) + unit + " · " + selected.name;
      if (options[k])
        for (const v of options[k])
          el.add(
            new Option(
              k === "order"
                ? v === "Legacy"
                  ? "After dynamics"
                  : "Before dynamics"
                : k === "excitation"
                  ? v === "Target"
                    ? "Follow target"
                    : "Impulse on onset"
                  : v,
              v,
            ),
          );
      else {
        el.type = k === "bipolar" ? "checkbox" : "number";
        el.step = ["steps", "band"].includes(k) ? 1 : 0.01;
      }
      if (k === "bipolar") el.checked = !!c[k];
      else el.value = c[k] ?? options[k]?.[0];
      el.onchange = () =>
        edit(
          k,
          k === "bipolar"
            ? el.checked
            : k === "band" && /^\d+$/.test(el.value)
              ? Number(el.value)
              : options[k]
                ? el.value
                : el.valueAsNumber,
        );
      if (duration) followerDuration(el, c[k], (value) => edit(k, value));
      if (k === "smoothing" && c.dynamics === "Spring" && c.excitation === "Impulse") {
        el.disabled = true;
        label.title =
          "Impulse uses onset strength directly. Smoothing applies to continuous motion.";
      }
      label.append(el);
      fields.append(label);
      if (k === "order") {
        const note = document.createElement("small");
        note.textContent =
          (c.order === "Legacy"
            ? "Shape the result after the motion settles or bounces."
            : "Shape the input before smoothing and motion.") +
          " A curve of 1 is linear. Below 1 lifts soft signals. Above 1 emphasizes peaks.";
        fields.append(note);
      }
    }
    if (!audio) fields.append("Repeat " + repeat(c) + (c.source === "Tempo" ? " beats" : " s"));
    bypass.setAttribute("aria-pressed", String(!!selected.bypass));
  }
  function select(item) {
    selected = item;
    scope.value = laneDrafts().get(item.id)?.scope ?? scope.value;
    paintDrafts();
    clearReadings();
    config = normalizeMod(item.config ?? { enabled: false, amount: 0.1 }, item);
    live.select(item, config);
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
        (filter.value === "Active" &&
          (item.bypass || !item.config || item.config.enabled === false)) ||
        (!["All", "Active"].includes(filter.value) && item.config?.source !== filter.value)
      )
        continue;
      const b = document.createElement("button");
      b.textContent =
        (item.bypass || !item.config || item.config.enabled === false ? "○ " : "● ") +
        item.name +
        " · " +
        (item.config?.enabled === false ? "Disabled" : (item.config?.source ?? "Off"));
      const pending = laneDrafts().get(item.id);
      if (pending) b.textContent += " * → " + pending.scope;
      b.setAttribute("aria-pressed", String(item === selected));
      b.onclick = () => select(item);
      targets.append(b);
    }
  }
  filter.onchange = list;
  reset.onclick = () => {
    if (selected) {
      laneDrafts().delete(selected.id);
      selected.config = restoredMod(selected.saved);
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
    live.select(null);
    const seq = ++revision;
    paintDrafts();
    if (box.hidden) return;
    const lane = contexts.get();
    const previous = run === lane.running?.parameterRun ? selected?.id : null;
    run = lane.running?.parameterRun;
    clearReadings();
    title.textContent = "Select a target";
    route.textContent = "";
    header.firstChild.textContent =
      "MOD · " + lane.id.toUpperCase() + " · " + (lane.running?.metadata?.scene?.name ?? "Scene");
    items = [];
    selected = null;
    paintDrafts();
    enable.disabled = true;
    footer.querySelector("button").disabled = true;
    bypass.disabled = true;
    fields.replaceChildren();
    targets.replaceChildren();
    report("");
    try {
      const result = await command("list");
      if (seq !== revision) return;
      items = (result ?? []).sort((a, b) => Number(Boolean(b.config)) - Number(Boolean(a.config)));
      if (!items.length) {
        report("No modulation descriptors in this sketch");
        return;
      }
      const records = laneDrafts();
      for (const item of items) {
        item.saved = resolveMod(lane.running.metadata ?? {}, item);
        const pending = records.get(item.id);
        if (pending && !sameMod(pending.config, item.config, item)) records.delete(item.id);
      }
      select(items.find((i) => i.id === previous) ?? items[0]);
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
    live.update(compareMode ? original : config);
    busy = true;
    const item = selected;
    try {
      const data = await command("read");
      if (selected !== item || !data || data.manual === undefined) return;
      const fmt = (x) => x.toFixed(3);
      readings[0].textContent = fmt(data.manual);
      readings[1].textContent = data.inactive ? "0.000" : fmt(data.delta);
      readings[2].textContent = fmt(data.inactive ? data.manual : data.effective);
      if (data.inactive) {
        box.querySelector("pre").textContent = data.reason;
        return;
      }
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
        "\nClock " +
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
    live.cancel();
    if (!box.hidden) dock();
    box.hidden = !box.hidden;
    if (!box.hidden) refresh();
  };
  detach.addEventListener("click", live.cancel);
  close.onclick = () => {
    live.cancel();
    box.hidden = true;
    dock();
  };
  for (const event of ["sketch:run", "performance:focus", "preset:change"])
    events.on(event, refresh);
  box.addEventListener("keydown", (e) => e.stopPropagation());
}
