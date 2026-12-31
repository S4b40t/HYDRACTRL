import "./profileAdapter.js";
import { scene } from "./collection.js";
import { inspect, resolveLayers } from "./configuration.js";
export function snapshot(data, location, outputId) {
  const bank = data.banks[location?.bank];
  const slot = bank && scene(bank, location.slot);
  if (!slot) return { outputId };
  const instrument = slot.metadata.biotech?.instrument;
  return {
    outputId,
    bankId: bank.id,
    sceneId: slot.id,
    collection: data.metadata,
    bank: bank.metadata,
    scene: slot.metadata,
    instrument,
  };
}
import { adapterFor } from "./adapters.js";
export const library = {
  validate(data) {
    const warnings = [];
    for (const bank of data.banks) {
      const adapter = adapterFor({ bank: bank.metadata });
      if (adapter?.version === 1) {
        for (const instrument of Object.keys(bank.metadata.biotech.instruments ?? {})) {
          if (!bank.slots.some((slot) => slot.metadata.biotech?.instrument === instrument))
            adapter.validate({ bank: bank.metadata, bankId: bank.id, instrument });
        }
      }
      for (const slot of bank.slots) {
        const meta = snapshot(data, { bank: bank.bankIndex, slot: slot.slotIndex }, "a");
        const adapter = adapterFor(meta);
        if (adapter) adapter.validate(meta);
        else if (meta.instrument) warnings.push("Library unavailable: structural checks only");
      }
    }
    return [...new Set(warnings)];
  },
  resolve(data, doc, location, lane = {}) {
    const root = inspect(data, doc.id, doc.path);
    const bank = root.bank ?? data.banks[location.bank];
    const slot =
      root.slot ?? (bank.bankIndex === location.bank ? scene(bank, location.slot) : null);
    const key =
      doc.path[0] === "biotech" && doc.path[1] === "instruments" && doc.path[2] !== undefined
        ? doc.path[2]
        : slot?.metadata.biotech?.instrument;
    const meta = snapshot(data, { bank: bank.bankIndex, slot: slot?.slotIndex }, lane.id ?? "a");
    const adapter = adapterFor({ bank: bank.metadata });
    if (!adapter || !key) return null;
    if (adapter.version !== undefined && adapter.version !== 1) return null;
    if (adapter.version === 1) {
      if (meta.instrument !== key)
        Object.assign(meta, {
          instrument: key,
          bank: bank.metadata,
          bankId: bank.id,
          scene: undefined,
          sceneId: undefined,
        });
      const selected = doc.path[0] === "presets" ? doc.path[1] : undefined;
      if (selected !== undefined) meta.preset = meta.scene?.presets?.[selected];
      else if (
        meta.sceneId &&
        lane.slot?.bank === bank.bankIndex &&
        lane.slot.slot === slot.slotIndex
      )
        meta.preset = meta.scene?.presets?.find((p) => p.id === lane.presetId);
      return {
        ...adapter.resolve(meta),
        context: [
          meta.outputId.toUpperCase(),
          bank.metadata.name || bank.id,
          key,
          meta.scene?.name ?? meta.sceneId,
          meta.preset?.name ?? meta.preset?.id,
        ]
          .filter(Boolean)
          .join(" / "),
      };
    }
    return resolveLayers(
      ["template", adapter.template],
      ["instrument", bank.metadata.biotech.instruments[key]],
      ["scene", meta.instrument === key ? meta.scene.biotech.overrides : {}],
    );
  },
};
export function previewRequest(data, doc, lane) {
  const meta = snapshot(data, lane.slot, lane.id),
    running = lane.running;
  if (lane.presetId) meta.preset = meta.scene?.presets?.find((p) => p.id === lane.presetId);
  const target = inspect(data, doc.id, doc.path);
  if (
    !meta.sceneId ||
    !running?.parameterRun ||
    (target.bank && target.bank.id !== meta.bankId) ||
    (target.slot && target.slot.id !== meta.sceneId) ||
    (doc.path[1] === "instruments" && doc.path[2] !== meta.instrument)
  )
    throw Error("Select the running instrument on this output");
  return { main: "", setup: "", preview: true, metadata: meta, parameterRun: running.parameterRun };
}
