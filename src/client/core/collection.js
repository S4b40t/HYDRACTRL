import { normalizeParameterMappings } from "./parameterMappings.js";
import { copyEntry, transferProfile } from "./profileTransfer.js";
import { checkSketchSyntax } from "./sketchRunner.js";
export const collectionKey = "hydractrl-collection-v2";
const uuid = () => crypto.randomUUID();
const record = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
function requireValid(ok, msg) {
  if (!ok) throw Error(msg);
}
export function strictJSON(text) {
  const stack = [];
  for (const token of text.matchAll(/"(?:\\.|[^"\\])*"\s*:?|[{}]/g)) {
    const t = token[0];
    if (t === "{") stack.push(new Set());
    else if (t === "}") stack.pop();
    else if (t.endsWith(":")) {
      const key = JSON.parse(t.slice(0, -1));
      requireValid(!stack.at(-1)?.has(key), "Duplicate key " + key + " at " + token.index);
      stack.at(-1)?.add(key);
    }
  }
  return JSON.parse(text, (_, v) => {
    requireValid(typeof v !== "number" || Number.isFinite(v), "Nonfinite value");
    return v;
  });
}
const encode = (s) => btoa(encodeURIComponent(s));
export const decode = (s) => decodeURIComponent(atob(s));
export function normalizeCollection(input, syntax = true) {
  const c = structuredClone(input);
  requireValid(
    [1, 2].includes(c.version) && Array.isArray(c.banks),
    "Invalid collection or unsupported version",
  );
  const ids = new Set();
  function identify(item) {
    if (c.version === 1) item.id ??= uuid();
    requireValid(
      typeof item.id === "string" &&
        item.id.length <= 64 &&
        item.id.trim() &&
        item.id !== "collection" &&
        !ids.has(item.id),
      "Missing or duplicate ID " + item.id,
    );
    ids.add(item.id);
  }
  function indexed(items, key, n) {
    requireValid(Array.isArray(items), "Missing " + key);
    const seen = new Set();
    for (const item of items) {
      const i = item[key];
      requireValid(
        Number.isInteger(i) && i >= 0 && i < n && !seen.has(i),
        "Invalid or duplicate " + key,
      );
      seen.add(i);
      identify(item);
    }
  }
  function metadata(item) {
    if (item.metadata === undefined) item.metadata = {};
    const m = item.metadata;
    requireValid(
      record(m) &&
        (m.name === undefined || typeof m.name === "string") &&
        (m.biotech === undefined || record(m.biotech)),
      "Invalid metadata",
    );
    return m;
  }
  metadata(c);
  indexed(c.banks, "bankIndex", 4);
  for (const bank of c.banks) {
    const bio = metadata(bank).biotech;
    const defs = bio?.instruments === undefined ? {} : bio.instruments;
    requireValid(record(defs) && Object.values(defs).every(record), "Invalid instruments");
    for (const def of Object.values(defs)) {
      if (def.dependencies !== undefined)
        requireValid(
          Array.isArray(def.dependencies) &&
            def.dependencies.every((k) => typeof k === "string" && Object.hasOwn(defs, k)),
          "Missing local instrument dependency",
        );
    }
    indexed(bank.slots, "slotIndex", 16);
    for (const slot of bank.slots) {
      const m = metadata(slot);
      if (m.biotech?.overrides !== undefined)
        requireValid(record(m.biotech.overrides), "Invalid scene overrides");
      const key = m.biotech?.instrument;
      if (key !== undefined)
        requireValid(
          typeof key === "string" && Object.hasOwn(defs, key),
          "Missing local instrument " + key,
        );
      if (m.presets !== undefined) {
        requireValid(Array.isArray(m.presets), "Invalid presets");
        for (const p of m.presets) identify(p);
      }
      requireValid(typeof slot.code === "string" && decode(slot.code).trim(), "Missing sketch");
      if (syntax) {
        const error = checkSketchSyntax({ main: decode(slot.code) });
        requireValid(!error, "Sketch " + slot.slotIndex + ": " + error);
      }
      if (slot.thumbnail !== undefined)
        requireValid(
          typeof slot.thumbnail === "string" &&
            /^data:image\/(png|jpeg|webp);base64,[\w+/=]+$/.test(slot.thumbnail),
          "Invalid thumbnail",
        );
      if (slot.midi !== undefined)
        requireValid(
          Array.isArray(slot.midi) &&
            slot.midi.every((x) => Array.isArray(x) && x.length === 2) &&
            normalizeParameterMappings(slot.midi).size === slot.midi.length,
          "Invalid or ambiguous MIDI",
        );
    }
  }
  c.banks = Array.from(
    { length: 4 },
    (_, bankIndex) =>
      c.banks.find((b) => b.bankIndex === bankIndex) ?? {
        bankIndex,
        id: uuid(),
        metadata: {},
        slots: [],
      },
  );
  c.version = 2;
  return c;
}
export function scene(bank, i) {
  return bank.slots.find((s) => s.slotIndex === i);
}
export function transfer(current, source, from, to, indices, mode = "duplicate") {
  const next = structuredClone(current),
    dest = next.banks[to],
    src = source.banks[from];
  const bio = src.metadata.biotech;
  const inherit = (library, definition) =>
    transferProfile(
      bio,
      library,
      definition,
      source.metadata?.biotech?.controls,
      mode === "replace" ? undefined : next.metadata?.biotech?.controls,
    );
  if (mode === "replace") {
    const replacement = { ...structuredClone(src), bankIndex: to };
    next.banks[to] = replacement;
    for (const definition of Object.values(bio?.instruments ?? {}))
      inherit(replacement.metadata.biotech, definition);
    return normalizeCollection(next);
  }
  const selected = indices.map(([i, j]) => ({ ...structuredClone(scene(src, i)), slotIndex: j }));
  const remap = new Map(),
    copied = new Set();
  for (const s of selected) {
    requireValid(!scene(dest, s.slotIndex), "Destination occupied " + s.slotIndex);
    if (mode === "duplicate")
      for (const item of [s, ...(s.metadata.presets ?? [])]) remap.set(item.id, uuid());
    const key = s.metadata.biotech?.instrument;
    if (key) copyDefinition(key);
  }
  function copyDefinition(key) {
    if (copied.has(key)) return;
    copied.add(key);
    dest.metadata.biotech ??= { version: src.metadata.biotech.version };
    const library = dest.metadata.biotech;
    for (const field of ["version", "library"]) {
      const expected = src.metadata.biotech[field];
      if (expected !== undefined) {
        requireValid(
          library[field] === undefined || library[field] === expected,
          "Library conflict: " + field,
        );
        library[field] = expected;
      }
    }
    library.instruments ??= {};
    const defs = library.instruments;
    const definition = src.metadata.biotech.instruments[key];
    inherit(library, definition);
    copyEntry(defs, key, definition, "Instrument");

    for (const dependency of definition.dependencies ?? []) copyDefinition(dependency);
  }
  if (mode === "move")
    next.banks[from].slots = next.banks[from].slots.filter(
      (s) => !indices.some(([i]) => s.slotIndex === i),
    );
  for (const slot of selected) {
    slot.id = remap.get(slot.id) ?? slot.id;
    slot.metadata = JSON.parse(JSON.stringify(slot.metadata), (k, v) =>
      k === "instrument" || k === "name" ? v : (remap.get(v) ?? v),
    );
    dest.slots.push(slot);
  }
  return normalizeCollection(next);
}
const pattern =
  /^hydractrl-slot-bank-([0-3])-slot-(1[0-5]|[0-9])(?:-(midi|thumbnail|thumbnail-timestamp))?$/;
export function openCollection(storage) {
  let raw = storage.getItem(collectionKey);
  const legacy = { version: 1, banks: [] };
  if (!raw)
    for (let bankIndex = 0; bankIndex < 4; bankIndex++) {
      const slots = [];
      for (let slotIndex = 0; slotIndex < 16; slotIndex++) {
        const key = "hydractrl-slot-bank-" + bankIndex + "-slot-" + slotIndex;
        const code = storage.getItem(key);
        if (code)
          slots.push({
            slotIndex,
            code: encode(code),
            thumbnail: storage.getItem(key + "-thumbnail") || undefined,
            midi: JSON.parse(storage.getItem(key + "-midi") || "[]"),
          });
      }
      legacy.banks.push({ bankIndex, slots });
    }
  let data = normalizeCollection(raw ? JSON.parse(raw) : legacy, false);
  const listeners = new Set();
  // One atomic Web Storage replacement. Never change the active view before setItem succeeds.
  function save(candidate, syntax = true) {
    const next = normalizeCollection(candidate, syntax);
    const value = JSON.stringify(next);
    requireValid(
      storage.getItem(collectionKey) === raw,
      "Collection changed. Reopen before saving.",
    );
    storage.setItem(collectionKey, value);
    raw = value;
    data = next;
    for (const fn of listeners) fn();
  }
  if (!raw && data.banks.some((b) => b.slots.length)) {
    try {
      save(data, false);
    } catch (error) {
      console.warn("Using legacy slots in memory", error);
    }
  }
  function write(k, value) {
    const match = pattern.exec(k);
    if (!match) return value === null ? storage.removeItem(k) : storage.setItem(k, value);
    const [, b, i, field = "code"] = match;
    const next = structuredClone(data),
      bank = next.banks[b];
    let s = scene(bank, +i);
    if (!s) {
      if (field !== "code" || value === null) return;
      s = { slotIndex: +i, id: uuid(), metadata: {} };
      bank.slots.push(s);
    }
    if (value === null) {
      if (field === "code") bank.slots.splice(bank.slots.indexOf(s), 1);
      else Reflect.deleteProperty(s, field);
    } else
      s[field] =
        field === "code" ? encode(value) : field === "midi" ? JSON.parse(value) : String(value);
    save(next, false);
  }
  return {
    get data() {
      return data;
    },
    save,
    subscribe: (fn) => listeners.add(fn),
    getItem(k) {
      const match = pattern.exec(k);
      if (!match) return storage.getItem(k);
      const [, b, i, field = "code"] = match;
      const v = scene(data.banks[b], +i)?.[field];
      return v === undefined
        ? null
        : field === "code"
          ? decode(v)
          : field === "midi"
            ? JSON.stringify(v)
            : v;
    },
    setItem: write,
    removeItem: (k) => write(k, null),
    clearSlots(what, index) {
      const next = structuredClone(data);
      let count = 0;
      for (const bank of next.banks) {
        if (what === "thumbnails")
          for (const s of bank.slots) {
            if (s.thumbnail) count++;
            Reflect.deleteProperty(s, "thumbnail");
            Reflect.deleteProperty(s, "thumbnail-timestamp");
          }
        else if (what === "all" || bank.bankIndex === index) {
          count += bank.slots.length;
          bank.slots = [];
        }
      }
      save(next, false);
      return count;
    },
  };
}
let instance;
export const collection = () => {
  instance ??= openCollection(localStorage);
  return instance;
};
