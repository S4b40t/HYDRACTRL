export const PALETTE_COUNT = 32;
export const paletteIndex = (value) =>
  Math.floor(Math.max(0, Math.min(127, Math.round(value))) / 4);

export function normalizeHues(hues) {
  return Array.isArray(hues) &&
    hues.length === 2 &&
    hues.every((hue) => Number.isFinite(hue) && hue >= 0 && hue < 360)
    ? [...hues]
    : null;
}

export function normalizeCatalog(catalog) {
  const { kind, entries } = catalog ?? {};
  if (
    !["phosphor", "prismatic"].includes(kind) ||
    entries?.length !== PALETTE_COUNT ||
    !Array.isArray(entries)
  )
    return null;
  const size = kind === "phosphor" ? 2 : 5;
  const normalized = [];
  for (const entry of entries) {
    if (!Array.isArray(entry)) return null;
    const [name, colors, procedural] = entry;
    if (typeof name !== "string" || name.length > 80) return null;
    if (
      !(colors === null && kind === "prismatic") &&
      (!Array.isArray(colors) ||
        colors.length !== size ||
        !colors.every((color) => typeof color === "string" && /^#[\da-f]{6}$/i.test(color)))
    )
      return null;
    normalized.push([name, colors && [...colors], procedural === true]);
  }
  return { kind, entries: normalized };
}

const weights = [0.2126, 0.7152, 0.0722];

export function endpoint(hue, light, strength = 2 / 3) {
  const pure = [5, 3, 1].map((offset) => {
    const sector = (offset + hue / 60) % 6;
    return 1 - Math.max(0, Math.min(sector, 4 - sector, 1));
  });
  const luma = pure.reduce((sum, channel, index) => sum + channel * weights[index], 0);
  const span = Math.min(
    luma > 0 ? light / luma : Infinity,
    luma < 1 ? (1 - light) / (1 - luma) : Infinity,
  );
  return pure.map((channel) => light + (channel - luma) * span * strength);
}

export function customColors(hues, kind) {
  const dark = endpoint(hues[0], 0.18);
  const bright = endpoint(hues[1], 0.78);
  if (kind === "phosphor") return [dark, bright];
  return [0, 0.25, 0.5, 0.75, 1].map((t) =>
    dark.map((channel, i) => channel + (bright[i] - channel) * t),
  );
}

export function wheelPoint(x, y, rect) {
  const radius = rect.width / 2;
  const dx = x - rect.left - radius;
  const dy = y - rect.top - radius;
  const distance = Math.hypot(dx, dy);
  if (!radius || distance > radius) return null;
  return {
    hue: ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360,
    chroma: (distance / radius) * 1.5,
    x: dx + radius,
    y: dy + radius,
  };
}
