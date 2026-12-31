import { registerLibrary } from "./adapters.js";
import { profile } from "./biotechProfile.js";
import { strictJSON } from "./collection.js";

function record(value) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Expected profile map");
  return value;
}
export function resolveProfiles(meta) {
  const bank = meta.bank.biotech;
  const instrument = record(bank.instruments[meta.instrument]);
  const key = instrument.profile;
  if (key !== undefined && typeof key !== "string") throw Error("Invalid module reference");
  const module =
    key === undefined ? {} : record(Object.hasOwn(bank.profiles ?? {}, key) && bank.profiles[key]);
  const layers = [
    ["defaults", bank.defaults, meta.bankId, ["biotech", "defaults"]],
    ["module", module, meta.bankId, ["biotech", "profiles", key]],
    ["instrument", instrument, meta.bankId, ["biotech", "instruments", meta.instrument]],
    ["scene", meta.scene?.biotech?.overrides, meta.sceneId, ["biotech", "overrides"]],
    [
      "preset",
      meta.preset,
      meta.sceneId,
      ["presets", String(meta.scene?.presets?.indexOf(meta.preset))],
    ],
  ];
  const definitions = [];
  function own(field, owner) {
    definitions.push({ field, owner });
    owners[JSON.stringify(field)] = owner;
  }
  const value = Object.create(null),
    origins = Object.create(null),
    owners = Object.create(null);
  for (const section of ["parameters", "modulation"]) {
    const fragments = new Map();
    for (const [layer, source, id, path] of layers) {
      if (section === "modulation" && layer === "defaults") continue;
      if (source === undefined || record(source)[section] === undefined) continue;
      for (const [name, patch] of Object.entries(record(source[section]))) {
        if (!fragments.has(name)) fragments.set(name, {});
        fragments.get(name)[layer] = record(patch);
        const base = [...path, section, name];
        if (section === "modulation") own([section, name], { id, path: base, layer });
        else
          for (const field of Object.keys(patch))
            own([section, name, field], { id, path: [...base, field], layer });
      }
    }
    if (!fragments.size) continue;
    value[section] = Object.create(null);
    for (const [name, chain] of fragments) {
      if (section === "modulation") {
        const layer = Object.keys(chain).at(-1);
        origins[JSON.stringify([section, name])] = layer;
        value[section][name] = chain[layer];
        continue;
      }
      const { spec, plan, origin } = profile(chain);
      const fields = { ...plan.behavior, ...spec };
      if (!("initial" in spec || "default" in spec)) fields.default = plan.acquisition.default;
      value[section][name] = fields;
      for (const field of Object.keys(fields))
        origins[JSON.stringify([section, name, field])] = origin[field] ?? "implicit";
    }
  }
  const masked = definitions.filter(
    ({ field, owner }) => origins[JSON.stringify(field)] !== owner.layer,
  );
  return { value, origins, owners, masked };
}
registerLibrary("biotech-profile-v1", {
  version: 1,
  resolve: resolveProfiles,
  validate(meta) {
    if (!meta.instrument) return;
    resolveProfiles(meta);
    for (const preset of meta.scene?.presets ?? []) resolveProfiles({ ...meta, preset });
  },
});
export function localPath(doc, owner) {
  if (
    !owner ||
    owner.id !== doc.id ||
    owner.path.length <= doc.path.length ||
    !doc.path.every((k, i) => String(k) === owner.path[i])
  )
    return;
  return owner.path.slice(doc.path.length);
}
export function inheritedDraft(doc, owner) {
  const path = localPath(doc, owner);
  if (!path) throw Error("Property outside draft");
  const value = strictJSON(doc.text);
  let parent = value;
  for (const k of path.slice(0, -1)) {
    if (!Object.hasOwn(parent, k)) throw Error("Missing parent");
    parent = parent[k];
  }
  if (Array.isArray(parent) || !Object.hasOwn(parent, path.at(-1))) throw Error("Missing override");
  delete parent[path.at(-1)];
  return JSON.stringify(value, null, 2);
}
