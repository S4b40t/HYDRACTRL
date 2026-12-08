import { expect, test } from "bun:test";
import { groupParameterMappings, parameterFamily } from "./midiParameterFamilies.js";

test.each([
  ["Luminosity Ceiling", "Photometry"],
  ["inversion", "Photometry"],
  ["palette", "Chromatics"],
  ["Tint", "Chromatics"],
  ["Chroma", "Chromatics"],
  ["Definition", "Optics"],
  [" audioSensitivity ", "Musical Expression"],
  ["Audio-Reactivity", "Musical Expression"],
  ["primary_intervention", "Articulation"],
  ["Secondary Intervention Release", "Articulation"],
  ["Attack Time", "Articulation"],
  ["Detail", "Scene-specific"],
  ["Secondary", "Scene-specific"],
  ["Palette Drift", "Scene-specific"],
])("classifies %s as %s", (name, family) => {
  expect(parameterFamily(name)).toBe(family);
});

test("filters by bindings, keeps declaration order, and omits empty families", () => {
  const binding = { channel: 0, type: "cc", number: 27 };
  const tint = { name: "Tint" };
  const inversion = { name: "Inversion", binding };
  const chroma = { name: "Chroma", binding };
  const blur = { name: "Blur" };
  const rows = [tint, inversion, blur, chroma];
  expect(groupParameterMappings(rows)).toEqual([
    ["Photometry", [inversion]],
    ["Chromatics", [tint, chroma]],
    ["Scene-specific", [blur]],
  ]);
  expect(groupParameterMappings(rows, "mapped")).toEqual([
    ["Photometry", [inversion]],
    ["Chromatics", [chroma]],
  ]);
  expect(groupParameterMappings(rows, "unmapped")).toEqual([
    ["Chromatics", [tint]],
    ["Scene-specific", [blur]],
  ]);
});
