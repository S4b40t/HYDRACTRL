import { intensity, normalizeMod, processor } from "./modulation.js";
export function resolveMod(meta, d) {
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
export function rack(clock, audio, metadata) {
  const entries = new Map();
  let beat = 0,
    at = 0;
  function configure(item, c) {
    const signature = JSON.stringify(c);
    if (signature === item.signature) return;
    const process = c && processor(item.d, c);
    Object.assign(item, { signature, process, config: c, reading: null });
  }
  function define(d, get) {
    const item = { d, get };
    entries.set(d.id, item);
    configure(item, resolveMod(metadata, d));
    return () => {
      const manual = get();
      if (!item.process) return manual;
      const time = clock.read();
      if (time.elapsed > at) {
        beat += ((time.elapsed - at) * time.bpm) / 60;
        at = time.elapsed;
      }
      const c = item.config;
      const amount = entries.get(c.modId ?? d.modId)?.get() ?? 1;
      const react = entries.get(c.reactId ?? "react")?.get() ?? 1;
      item.reading = item.process(
        manual,
        { ...time, localBeat: beat },
        audio?.fft,
        c.bipolar ? intensity(Math.round(amount * 127), true) : amount,
        react,
        item.bypass,
      );
      return item.reading.effective;
    };
  }
  function load(next) {
    const pairs = [...entries.values()].map((item) => [item, resolveMod(next, item.d)]);
    for (const [item, c] of pairs) if (c) normalizeMod(c, item.d);
    for (const [item, c] of pairs) configure(item, c);
    metadata = next;
  }
  function control({ id, op, config, bypass }) {
    const item = entries.get(id);
    if (op === "list")
      return [...entries.values()]
        .filter((e) => e.d.modId || e.d.modulation || e.config)
        .map((e) => ({
          id: e.d.id,
          name: e.d.name,
          amountControl: entries.get(e.config?.modId ?? e.d.modId)?.d.name,
          unit: e.d.unit,
          kind: e.d.kind,
          modulation: e.d.modulation,
          config: e.config,
          bypass: e.bypass,
        }));
    if (!item) throw Error("Unknown modulation target");
    if (op === "configure") configure(item, config);
    else if (op === "bypass") item.bypass = !!bypass;
    else if (op !== "read") throw Error("Unknown modulation request");
    return {
      ...item.reading,
      bypass: item.bypass,
      processors: [...entries.values()].filter((e) => e.process).length,
    };
  }
  return { define, load, control };
}
