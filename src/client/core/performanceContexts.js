import { createParameterMappings } from "./parameterMappings.js";

export function createPerformanceContexts({ storage, mappings, onParameters, onPalette }) {
  const contexts = new Map();
  const physical = new Map();
  let focused = "a";

  function get(id = focused) {
    if (!contexts.has(id)) {
      const saved = storage.getJSON(`hydractrl-performance-${id}`) ?? {};
      const lane = {
        id,
        editor: saved.editor ?? null,
        navigation: saved.navigation ?? null,
        xy: saved.xy ?? { nanoX: 0.5, nanoY: 0.5 },
        presetId: saved.presetId ?? "initial",
        running: saved.running ?? null,
        definitions: saved.definitions ?? [],
        slot: saved.slot,
        runs: Promise.resolve(),
        parameters: createParameterMappings({
          ...mappings,
          onChange: (state) => onParameters(id, state),
          onPalette: (value) => onPalette?.(id, value),
        }),
      };
      if (lane.running?.parameterRun) {
        lane.parameters.activate(
          lane.running.parameterRun,
          lane.slot,
          lane.definitions,
          saved.values,
          saved.catalog,
          saved.customHues,
        );
      }
      contexts.set(id, lane);
    }
    return contexts.get(id);
  }

  function save(lane) {
    const { id, editor, navigation, xy, running, definitions, slot } = lane;
    // A private cold run is session-only. Preserve the last persisted runtime
    // if a later focus change saves navigation or editor state.
    const previous = running?.privateGeneration
      ? (storage.getJSON(`hydractrl-performance-${id}`) ?? {})
      : null;
    storage.setJSON(`hydractrl-performance-${id}`, {
      editor,
      navigation,
      xy,
      running,
      definitions,
      slot,
      customHues: lane.parameters.snapshot()?.customHues,
      presetId: lane.presetId,
      values: lane.parameters
        .snapshot()
        ?.values.filter(
          ([name]) =>
            !definitions.some(
              (d) => d.name === name && ["momentary", "gesture", "trigger"].includes(d.kind),
            ),
        ),
      catalog: lane.parameters.getCatalog(),
      ...(previous
        ? Object.fromEntries(
            ["running", "definitions", "slot", "customHues", "values", "catalog"].map((key) => [
              key,
              previous[key],
            ]),
          )
        : {}),
    });
  }

  function focus(id) {
    if (id !== "a" && id !== "b") return false;
    focused = id;
    get().parameters.reloadMappings();
    get().parameters.resetPickup();
    return true;
  }

  const parameters = {};
  for (const method of [
    "getSlot",
    "rows",
    "isMapped",
    "assign",
    "configure",
    "resetPickup",
    "resetValues",
  ]) {
    parameters[method] = (...args) => get().parameters[method](...args);
  }
  parameters.dispatch = (control, previousPosition) =>
    get().parameters.dispatch(control, previousPosition);
  return { get, save, focus, parameters, physical, focused: () => focused };
}
