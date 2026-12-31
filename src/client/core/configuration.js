import { normalizeCollection, scene, strictJSON } from "./collection.js";
const object = (v) => v && typeof v === "object" && !Array.isArray(v);
export function resolveLayers(...layers) {
  const origins = Object.create(null);
  function merge(a, b, path, origin) {
    if (!object(b)) {
      origins[JSON.stringify(path)] = origin;
      return structuredClone(b);
    }
    const result = object(a) ? { ...a } : {};
    for (const [key, value] of Object.entries(b)) {
      Object.defineProperty(result, key, {
        value: merge(
          Object.hasOwn(result, key) ? result[key] : undefined,
          value,
          [...path, key],
          origin,
        ),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return result;
  }
  let value = {};
  for (const [origin, layer] of layers) value = merge(value, layer ?? {}, [], origin);
  return { value, origins };
}
export function roots(data) {
  const list = [{ id: "collection", label: "Collection", owner: data }];
  for (const bank of data.banks) {
    const name = bank.metadata.name || "Bank " + (bank.bankIndex + 1);
    list.push({ id: bank.id, label: name, owner: bank, bank });
    for (const slot of bank.slots)
      list.push({
        id: slot.id,
        label: name + " / " + (slot.metadata.name || "Scene " + (slot.slotIndex + 1)),
        owner: slot,
        bank,
        slot,
      });
  }
  return list;
}
export function inspect(data, id, path) {
  const root = roots(data).find((r) => r.id === id);
  if (!root) throw Error("Document removed");
  let value = root.owner.metadata;
  for (const k of path) {
    if (!Object.hasOwn(value, k)) throw Error("Path removed");
    value = value[k];
  }
  return { ...root, value };
}
export function configuration(store, storage, library) {
  function open(id, path = []) {
    const key = "metadata-draft:" + JSON.stringify([id, path]);
    const base = JSON.stringify(inspect(store.data, id, path).value);
    const saved = JSON.parse(storage.getItem(key) || "null");
    const doc = { id, path, key, base, text: JSON.stringify(JSON.parse(base), null, 2), ...saved };
    doc.edit = (text) => {
      doc.text = text;
      storage.setItem(key, JSON.stringify({ base: doc.base, text }));
    };
    doc.validate = (text = doc.text) => {
      const next = structuredClone(store.data);
      const { owner, value } = inspect(next, id, path);
      if (JSON.stringify(value) !== doc.base)
        throw Error("Stale draft. Copy edits before reloading.");
      const parsed = strictJSON(text);
      if (path.length)
        path.slice(0, -1).reduce((v, k) => v[k], owner.metadata)[path.at(-1)] = parsed;
      else owner.metadata = parsed;
      const valid = normalizeCollection(next, false);
      const warnings = library?.validate?.(valid) ?? [];
      return { next: valid, warnings };
    };
    doc.save = () => {
      const result = doc.validate();
      store.save(result.next, false);
      doc.base = JSON.stringify(inspect(store.data, id, path).value);
      storage.removeItem(key);
      return result;
    };
    return doc;
  }
  return { open };
}
export function associated(data, location) {
  const bank = data.banks[location?.bank ?? 0];
  const slot = scene(bank, location?.slot);
  const key = slot?.metadata.biotech?.instrument;
  return key ? [bank.id, ["biotech", "instruments", key]] : [slot?.id ?? bank.id, []];
}
export function searchMetadata(data, query, scope, namespace) {
  const hits = [];
  function visit(root, v, path) {
    const text = [root.label, ...path, typeof v === "object" ? "" : String(v)].join(" / ");
    if ((!namespace || path[0] === namespace) && text.toLowerCase().includes(query.toLowerCase()))
      hits.push([root.id, typeof v === "object" && v !== null ? path : path.slice(0, -1), text]);
    if (v && typeof v === "object")
      for (const [k, child] of Object.entries(v)) visit(root, child, [...path, k]);
  }
  for (const r of roots(data))
    if (!scope || r.id === scope || r.bank?.id === scope) visit(r, r.owner.metadata, []);
  return hits;
}
