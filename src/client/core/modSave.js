import { scene } from "./collection.js";
export function modLayer(data, lane, scope, create = false) {
  const bank = data.banks[lane.slot.bank],
    slot = scene(bank, lane.slot.slot);
  if (slot.id !== lane.running.metadata.sceneId) throw Error("Recall this scene before editing");
  const key = slot.metadata.biotech.instrument,
    library = bank.metadata.biotech,
    instrument = library.instruments[key];
  if (scope === "Scene") {
    if (create) slot.metadata.biotech.overrides ??= {};
    return slot.metadata.biotech.overrides;
  }
  if (scope === "Preset") return slot.metadata.presets?.find((p) => p.id === lane.presetId);
  if (scope === "Shared Profile") {
    if (create) {
      library.profiles ??= {};
      instrument.profile ??= "shared";
      library.profiles[instrument.profile] ??= {};
    }
    return library.profiles?.[instrument.profile];
  }
  return instrument;
}

export function saveDefinition(current, lane, scope, selected, config, remove = false) {
  const data = structuredClone(current),
    target = modLayer(data, lane, scope, !remove);
  if (!selected || (!remove && !selected.config)) throw Error("Create modulation first");
  if (!target && remove) throw Error("No override at this scope");
  if (!target) throw Error("Choose an authored preset first");
  if (remove) {
    if (target.modulation) Reflect.deleteProperty(target.modulation, selected.id);
  } else {
    target.modulation ??= {};
    target.modulation[selected.id] = structuredClone(config);
  }
  return { data, target };
}
