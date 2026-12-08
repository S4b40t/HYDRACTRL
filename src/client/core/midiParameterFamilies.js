const FAMILIES = new Map([
  ["Photometry", ["luminosity ceiling", "inversion"]],
  ["Chromatics", ["palette", "tint", "chroma"]],
  ["Optics", ["definition"]],
  ["Musical Expression", ["audio sensitivity", "audio reactivity"]],
  [
    "Articulation",
    [
      "primary intervention",
      "secondary intervention",
      "attack",
      "release",
      "attack time",
      "release time",
      "primary attack",
      "primary release",
      "secondary attack",
      "secondary release",
      "intervention attack",
      "intervention release",
      "primary intervention attack",
      "primary intervention release",
      "secondary intervention attack",
      "secondary intervention release",
      "primary intervention timing",
      "secondary intervention timing",
    ],
  ],
]);
const SCENE_SPECIFIC = "Scene-specific";

export function parameterFamily(name) {
  const words = name
    .trim()
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[\s_-]+/g, " ")
    .toLowerCase();
  for (const [family, names] of FAMILIES) {
    if (names.includes(words)) return family;
  }
  return SCENE_SPECIFIC;
}

export function groupParameterMappings(rows, filter = "all") {
  const groups = new Map([...FAMILIES.keys(), SCENE_SPECIFIC].map((family) => [family, []]));
  for (const row of rows) {
    if ((filter === "mapped" && !row.binding) || (filter === "unmapped" && row.binding)) continue;
    groups.get(parameterFamily(row.name)).push(row);
  }
  return [...groups].filter(([, members]) => members.length > 0);
}
