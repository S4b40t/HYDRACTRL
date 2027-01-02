function same(a, b) {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every((k) => Object.hasOwn(b, k) && same(a[k], b[k]))
  );
}
export function copyEntry(dest, key, value, section) {
  if (typeof key !== "string" || value === undefined)
    throw Error("Missing " + section + ": " + key);
  if (Object.hasOwn(dest, key)) {
    if (!same(dest[key], value))
      throw Error(
        section +
          " conflict: " +
          key +
          " — choose a different Bank or rename the source definition",
      );
  } else
    Object.defineProperty(dest, key, {
      enumerable: true,
      writable: true,
      configurable: true,
      value: structuredClone(value),
    });
  return value;
}
export function transferProfile(src, dest, def, sourceControls, targetControls) {
  if (src.library !== "biotech-profile-v1") return;
  if (src.defaults !== undefined) {
    if (!dest.defaults && Object.keys(dest.instruments ?? {}).length)
      throw Error("Bank defaults conflict");
    copyEntry(dest, "defaults", src.defaults, "Bank");
  } else if (dest.defaults) throw Error("Bank defaults conflict");
  function copy(section, key) {
    dest[section] ??= {};
    return copyEntry(
      dest[section],
      key,
      Object.hasOwn(src[section] ?? {}, key) ? src[section][key] : undefined,
      section,
    );
  }
  if (def.profile !== undefined) copy("profiles", def.profile);
  for (const name of def.modules ?? []) {
    const members = copy("modules", name);
    if (!Array.isArray(members)) throw Error("Invalid module: " + name);
    for (const member of members)
      for (const field of ["slot", "modSlot"]) {
        const key = member[field];
        if (key === undefined || (field === "modSlot" && !member.modulated)) continue;
        const controls = Object.hasOwn(src.controls ?? {}, key) ? src.controls : sourceControls;
        if (
          !Object.hasOwn(dest.controls ?? {}, key) &&
          Object.hasOwn(targetControls ?? {}, key) &&
          Object.keys(dest.instruments ?? {}).length &&
          !same(targetControls[key], controls?.[key])
        )
          throw Error("Inherited controls conflict: " + key);
        dest.controls ??= {};
        copyEntry(
          dest.controls,
          key,
          Object.hasOwn(controls ?? {}, key) ? controls[key] : undefined,
          "controls",
        );
      }
  }
}
