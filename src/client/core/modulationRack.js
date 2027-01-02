import { intensity, normalizeMod, processor } from "./modulation.js";
import { coordinate } from "./musicalClock.js";
export function sameMod(a, b, d) {
  if (!a || !b) return !a && !b;
  const normalized = (c) => normalizeMod({ order: "Curve first", bipolar: false, ...c }, d);
  const left = normalized(a),
    right = normalized(b);
  return Object.keys({ ...left, ...right }).every((k) => left[k] === right[k]);
}
export function restoredMod(saved) {
  return saved == null ? undefined : { ...saved, enabled: saved.enabled ?? true };
}
export function modulationEligible(d) {
  if (d.modulationEligible !== undefined) return d.modulationEligible === true;
  return Boolean(d.modId || d.modulation);
}
export function resolveMod(meta, d) {
  if (!modulationEligible(d)) return undefined;
  const bank = meta.bank?.biotech;
  const instrument = bank?.instruments?.[meta.instrument];
  const scene = meta.scene?.biotech?.overrides;
  const profile = instrument?.profile;
  return (
    meta.preset?.modulation?.[d.id] ??
    scene?.modulation?.[d.id] ??
    instrument?.modulation?.[d.id] ??
    bank?.profiles?.[profile]?.modulation?.[d.id] ??
    d.modulation
  );
}
export function rack(clock, audio, metadata, frame) {
  const entries = new Map();
  const start = clock?.read?.();
  let origin = coordinate(start?.beat, null);
  let position = 0;
  function configure(item, c) {
    if (sameMod(item.config, c, item.d)) return;
    const process = c && c.enabled !== false ? processor(item.d, c) : null;
    Object.assign(item, { process, config: c, reading: null });
  }
  let update = 0;
  function invalidate() {
    for (const item of entries.values()) item.reading = null;
  }
  function define(d, get) {
    const item = { d, get };
    entries.set(d.id, item);
    configure(item, resolveMod(metadata, d));
    invalidate();
    return () => read(d.id).effective;
  }
  function read(id) {
    const item = entries.get(id);
    if (!item) return undefined;
    const time = frame?.() ?? clock?.read?.();
    if (frame && item.reading && item.time === time) return item.reading;
    const manual = item.get(),
      { d } = item,
      bypass = !!item.bypass;
    const active = !!item.process && !bypass;
    const identity = { frame: time?.index, update: ++update, active, inactive: !active, bypass };
    item.time = time;
    if (!item.process) {
      item.reading = Object.freeze({
        ...identity,
        manual,
        effective: manual,
        requested: 0,
        delta: 0,
        audioDelta: 0,
        saturated: false,
        reason: item.config ? "Disabled" : "Not configured",
      });
      return item.reading;
    }
    const beat = coordinate(time?.beat, null);
    if (beat !== null) origin ??= beat;
    // Sketch clocks include the pre-setup origin. Standalone racks start at construction.
    position = Math.max(
      position,
      coordinate(time?.localBeat, beat === null ? position : beat - origin),
    );
    const c = item.config;
    const dedicated = entries.get(c.modId ?? d.modId);
    const amount = dedicated?.get() ?? 1;
    const react = c.source === "Audio" ? (entries.get(c.reactId ?? "react")?.get() ?? 1) : 1;
    const result = item.process(
      manual,
      { ...time, localBeat: position },
      typeof c.band === "string" ? audio?.readBand : audio?.fft,
      dedicated && c.bipolar ? intensity(Math.round(amount * 127), true) : amount,
      react,
      item.bypass,
    );
    item.reading = Object.freeze({ ...result, ...identity });
    return item.reading;
  }
  function load(next) {
    const pairs = [...entries.values()].map((item) => [item, resolveMod(next, item.d)]);
    for (const [item, c] of pairs) if (c) normalizeMod(c, item.d);
    for (const [item, c] of pairs) configure(item, c);
    invalidate();
    metadata = next;
  }
  function control({ id, op, config, bypass }) {
    const item = entries.get(id);
    if (op === "list")
      return [...entries.values()]
        .filter((e) => modulationEligible(e.d))
        .map((e) => ({
          id: e.d.id,
          name: e.d.name,
          modulationEligible: true,
          modId: e.d.modId,
          amountControl: entries.get(e.config?.modId ?? e.d.modId)?.d.name,
          reactControl: entries.get(e.config?.reactId ?? "react")?.d.name,
          unit: e.d.unit,
          kind: e.d.kind,
          modulation: e.d.modulation,
          config: e.config,
          bypass: e.bypass,
        }));
    if (!item || !modulationEligible(item.d)) throw Error("Unknown modulation target");
    if (op === "configure") {
      if (config) normalizeMod(config, item.d);
      configure(
        item,
        config && config.enabled === undefined && (!item.config || item.config.enabled === false)
          ? { ...config, enabled: false }
          : config,
      );
    } else if (op === "bypass") {
      if (!!item.bypass !== !!bypass) {
        item.bypass = !!bypass;
        item.reading = null;
      }
    } else if (op !== "read") throw Error("Unknown modulation request");
    return {
      ...(!item.process || item.bypass || op === "bypass" ? read(id) : item.reading),
      bypass: !!item.bypass,
      processors: [...entries.values()].filter((e) => e.process).length,
    };
  }
  return { define, load, control, read, invalidate };
}
