import { controlKey, normalizeControl } from "./midiControls.js";
import {
  MAX_PARAMETERS,
  MAX_PARAMETER_NAME,
  createParameterPickup,
  normalizeArticulation,
  normalizeParameter,
} from "./sketchParameters.js";

function normalizeBinding(candidate) {
  const control = normalizeControl(candidate, true);
  if (!control) return null;
  const articulation = normalizeArticulation(candidate.articulation);
  return articulation ? { ...control, articulation } : control;
}

export function normalizeParameterMappings(input) {
  const mappings = new Map();
  const controls = new Set();
  if (!Array.isArray(input)) return mappings;
  for (const entry of input.slice(0, MAX_PARAMETERS)) {
    if (!Array.isArray(entry)) continue;
    const [name, candidate] = entry;
    const binding = normalizeBinding(candidate);
    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.length > MAX_PARAMETER_NAME ||
      !binding ||
      mappings.has(name) ||
      controls.has(controlKey(binding))
    )
      continue;
    controls.add(controlKey(binding));
    mappings.set(name, binding);
  }
  return mappings;
}

export function createParameterMappings({ read, write, onChange, onPalette }) {
  let catalog = null;
  let customHues = null;
  let active = null;
  let mappings = new Map();
  const pickups = new Map();
  const picked = new Set();

  const warnings = new Map();
  const defaults = new Set();
  function resolve(saved) {
    warnings.clear();
    defaults.clear();
    const result = new Map(saved);
    const used = new Set();
    const defs = [...active.parameters.values()];
    for (const d of defs) {
      const alias = d.name.replace(/\bMOD\b/, "AR");
      const keys = [d.id, ...(d.aliases ?? []), alias, d.name].filter(Boolean);
      for (const key of keys) {
        if (!saved.has(key)) continue;
        if (
          used.has(key) ||
          defs.some(
            (other) =>
              other !== d &&
              (other.name === key || other.aliases?.includes(key) || other.id === key),
          )
        ) {
          warnings.set(d.name, "Ambiguous MIDI binding: " + key);
          continue;
        }
        used.add(key);
        result.delete(key);
        result.set(d.name, saved.get(key));
        break;
      }
    }
    const occupied = new Set([...result.values()].map(controlKey));
    for (const d of defs) {
      if (!d.defaultMapping || result.has(d.name) || warnings.has(d.name)) continue;
      if (occupied.has(controlKey(d.defaultMapping))) {
        warnings.set(d.name, "Default CC already assigned");
        continue;
      }
      result.set(d.name, d.defaultMapping);
      occupied.add(controlKey(d.defaultMapping));
      defaults.add(d.name);
    }
    return result;
  }
  function persist(next) {
    return write(
      active.slot,
      new Map(
        [...next]
          .filter(
            ([name, v]) => !defaults.has(name) || v !== active.parameters.get(name)?.defaultMapping,
          )
          .map(([name, v]) => [active.parameters.get(name)?.id || name, v]),
      ),
    );
  }
  function activate(run, slot, definitions, savedValues, nextCatalog = null, hues = null) {
    catalog = nextCatalog;
    customHues = catalog ? hues : null;
    const parameters = new Map();
    for (const candidate of definitions ?? []) {
      const definition = normalizeParameter(candidate);
      if (definition) parameters.set(definition.name, definition);
    }
    active = {
      run,
      slot,
      parameters,
      values: new Map([...parameters].map(([name, definition]) => [name, definition.default])),
    };
    for (const [name, value] of savedValues ?? []) {
      const definition = parameters.get(name);
      if (definition && Number.isFinite(value)) {
        active.values.set(name, Math.max(definition.min, Math.min(definition.max, value)));
      }
    }
    mappings = resolve(slot ? read(slot) : new Map());
    pickups.clear();
    picked.clear();
  }

  function assign(name, candidate, protectSaved = false) {
    if (!active?.slot || !active.parameters.has(name))
      return "Save and run this sketch in a slot first.";
    const previous = mappings.get(name);
    const binding =
      candidate && normalizeBinding({ ...candidate, articulation: previous?.articulation });
    if (candidate && !binding) return "Use a MIDI CC for a sketch parameter.";
    const next = new Map(mappings);
    if (binding) {
      for (const [other, assigned] of mappings) {
        if (other === name || controlKey(assigned) !== controlKey(binding)) continue;
        if (protectSaved || active.parameters.has(other))
          return `Already assigned to ${other} in this sketch.`;
        next.delete(other);
      }
      next.set(name, binding);
    } else {
      next.delete(name);
    }
    if (!persist(next)) return "Could not save the sketch mapping.";
    mappings = next;
    pickups.delete(name);
    picked.delete(name);
    if (!binding && previous?.articulation) onChange(snapshot());
    return null;
  }

  function configure(name, articulation) {
    const binding = mappings.get(name);
    if (!binding || !active?.slot || !active.parameters.has(name))
      return "Learn a CC before editing articulation.";
    const next = new Map(mappings);
    next.set(name, normalizeBinding({ ...binding, articulation }));
    if (!persist(next)) return "Could not save articulation.";
    mappings = next;
    onChange(snapshot());
    return null;
  }

  function snapshot() {
    return active?.parameters.size
      ? {
          parameterRun: active.run,
          ...(customHues ? { customHues } : {}),
          values: [...active.values].map(([name, value]) => {
            const articulation = mappings.get(name)?.articulation;
            return articulation ? [name, value, articulation] : [name, value];
          }),
        }
      : null;
  }

  function resetValues(directOnly = false) {
    picked.clear();
    pickups.clear();
    if (!active) return;
    let changed = !directOnly && Boolean(customHues);
    if (!directOnly) customHues = null;
    for (const [name, definition] of active.parameters) {
      if (directOnly && definition.takeover) continue;
      if (active.values.get(name) !== definition.default) {
        active.values.set(name, definition.default);
        changed = true;
      }
    }
    if (changed) onChange(snapshot());
  }

  function dispatch(control, previousPosition) {
    if (control.type !== "cc") return false;
    const key = controlKey(control);
    for (const [name, binding] of mappings) {
      if (controlKey(binding) !== key) continue;
      const definition = active.parameters.get(name);
      if (!definition) continue;
      if (!pickups.has(name)) {
        pickups.set(
          name,
          createParameterPickup(definition, () => active.values.get(name), previousPosition),
        );
      }
      const value = pickups.get(name)(control.value);
      if (pickups.get(name).acquired()) picked.add(name);
      if (value !== undefined && name === "Palette" && catalog) {
        if (!onPalette?.(value)) setPalette(value, false);
      } else if (value !== undefined && value !== active.values.get(name)) {
        active.values.set(name, value);
        onChange(snapshot());
      }
      return true;
    }
    return false;
  }

  function setPalette(value, resetPickup = true) {
    if (!catalog) return false;
    const changed = customHues || active.values.get("Palette") !== value;
    customHues = null;
    active.values.set("Palette", value);
    if (resetPickup) pickups.delete("Palette");
    if (changed) onChange(snapshot());
    return true;
  }

  function setCustom(hues, chroma) {
    if (!catalog) return false;
    customHues = hues;
    pickups.delete("Palette");
    const definition = active.parameters.get("Chroma");
    if (catalog.kind === "phosphor" && definition && Number.isFinite(chroma)) {
      active.values.set("Chroma", Math.max(definition.min, Math.min(definition.max, chroma)));
      pickups.delete("Chroma");
    }
    onChange(snapshot());
    return true;
  }

  return {
    activate,
    recall({ values, customHues: hues }) {
      if (!active) return;
      for (const [name, value] of values) {
        if (!active.parameters.has(name)) continue;
        active.values.set(name, value);
        pickups.delete(name);
        picked.delete(name);
      }
      customHues = catalog ? hues : null;
      onChange(snapshot());
    },
    setPalette,
    setCustom,
    getCatalog: () => catalog,
    binding: (name) => mappings.get(name),
    setValue(name, value) {
      const d = active?.parameters.get(name);
      if (!d || !Number.isFinite(value)) return false;
      const next = Math.min(d.max, Math.max(d.min, value));
      if (next !== active.values.get(name)) {
        active.values.set(name, next);
        pickups.delete(name);
        picked.delete(name);
        onChange(snapshot());
      }
      return true;
    },
    getValue: (name) => active?.values.get(name),
    assign,
    configure,
    dispatch,
    snapshot,
    getSlot: () => active?.slot,
    isMapped: (binding) =>
      [...mappings].some(
        ([name, assigned]) =>
          active?.parameters.has(name) && controlKey(assigned) === controlKey(binding),
      ),
    rows: () =>
      [...(active?.parameters.values() ?? [])].map((definition) => ({
        ...(warnings.has(definition.name) ? { warning: warnings.get(definition.name) } : {}),
        name: definition.name,
        definition,
        binding: mappings.get(definition.name),
      })),
    reloadMappings: () => {
      if (active) mappings = resolve(active.slot ? read(active.slot) : new Map());
    },
    pickup: (name) =>
      !mappings.has(name)
        ? "Unmapped"
        : picked.has(name) || active?.parameters.get(name)?.takeover === false
          ? "Picked up"
          : "Waiting for pickup",
    resetPickup: () => {
      picked.clear();
      pickups.clear();
    },
    resetValues,
  };
}
