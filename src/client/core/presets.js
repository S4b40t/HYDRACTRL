export const initial = Object.freeze({ id: "initial", name: "Initial", values: {} });
export function choices(meta) {
  const seen = new Set(["initial"]);
  return [
    initial,
    ...(Array.isArray(meta?.presets) ? meta.presets : []).filter((p) => {
      if (
        !p ||
        typeof p.id !== "string" ||
        !p.id ||
        seen.has(p.id) ||
        typeof p.name !== "string" ||
        !p.values
      )
        return false;
      seen.add(p.id);
      return true;
    }),
  ];
}
const eligible = (d) =>
  d.eligible !== false && !["gesture", "momentary", "trigger"].includes(d.kind);
const color = (d) => ["Palette", "Chroma", "Tint"].includes(d.name) || d.kind === "color";
export function capture(defs, state, base = {}) {
  const manual = new Map(state?.values);
  const params = defs.filter((d) => eligible(d) && Number.isFinite(manual.get(d.name)));
  return {
    ...base,
    values: {
      ...base.values,
      ...Object.fromEntries(params.map((d) => [d.id || d.name, manual.get(d.name)])),
    },
    types: {
      ...base.types,
      ...Object.fromEntries(params.map((d) => [d.id || d.name, [d.kind, d.unit].join("/")])),
    },
    customHues: state?.customHues ?? null,
  };
}
export function resolvePreset(defs, p = initial, carry = undefined, queued = undefined) {
  const warnings = [],
    values = [],
    used = new Set();
  for (const d of defs.filter(eligible)) {
    const id = d.id || d.name;
    const key = [id, ...(d.aliases ?? []), d.name].find(
      (k) =>
        Object.hasOwn(p.values, k) &&
        (k === id ||
          !defs.some((o) => o !== d && [o.id, o.name, ...(o.aliases ?? [])].includes(k))),
    );
    let value = d.default;
    if (key !== undefined) {
      used.add(key);
      const raw = p.values[key];
      if (!Number.isFinite(raw) || (p.types?.[key] && p.types[key] !== [d.kind, d.unit].join("/")))
        warnings.push(id + " incompatible");
      else value = raw;
    }
    if (color(d) && carry) value = carry.values[id] ?? carry.values[d.name] ?? value;
    if (d.name === "Palette" && queued !== undefined) value = queued;
    const bounded = Math.max(d.min, Math.min(d.max, value));
    if (bounded !== value) warnings.push(id + " clamped");
    values.push([d.name, bounded]);
  }
  for (const key of Object.keys(p.values)) if (!used.has(key)) warnings.push(key + " unresolved");
  return {
    values,
    customHues: queued === undefined ? ((carry ?? p).customHues ?? null) : null,
    warnings,
  };
}
export function dirty(defs, state, p) {
  const current = new Map(state?.values),
    expected = resolvePreset(defs, p);
  return (
    JSON.stringify(expected.customHues) !== JSON.stringify(state?.customHues ?? null) ||
    expected.values.some(
      ([name, v]) =>
        Math.abs(current.get(name) - v) >=
        0.5 * 10 ** -(defs.find((d) => d.name === name).precision ?? 5),
    )
  );
}
