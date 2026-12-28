import { expect, test } from "bun:test";
import { capture, choices, dirty, resolvePreset } from "./presets.js";
const defs = [
  { name: "Zoom", id: "z", aliases: ["old"], min: 1, max: 2, default: 1, precision: 2 },
  { name: "Pulse", kind: "momentary" },
  { name: "Palette", min: 0, max: 127, default: 0 },
];
test("E1 capture excludes gestures, articulation and effective reaction", () => {
  const state = {
    values: [
      ["Zoom", 1.5, {}],
      ["Pulse", 1],
      ["Palette", 12],
    ],
    effective: 2.22,
  };
  const p = capture(defs, state);
  expect(p.values).toEqual({ z: 1.5, Palette: 12 });
  expect(dirty(defs, state, p)).toBe(false);
  state.values[0][1] = 1.504;
  expect(dirty(defs, state, p)).toBe(false);
  state.values[0][1] = 1.51;
  expect(dirty(defs, state, p)).toBe(true);
});
test("E4 color priority", () => {
  const p = { values: { Palette: 22 }, customHues: [1] },
    carry = { values: { Palette: 42 }, customHues: [2] };
  expect(resolvePreset(defs, p).customHues).toEqual([1]);
  expect(resolvePreset(defs, p, carry).customHues).toEqual([2]);
  expect(resolvePreset(defs, p, carry, 55)).toMatchObject({
    customHues: null,
    values: [
      ["Zoom", 1],
      ["Palette", 55],
    ],
  });
});
test("E5 migration retains orphans and protects Initial", () => {
  const p = { values: { old: 3, gone: 4 } };
  expect(resolvePreset(defs, p)).toEqual({
    values: [
      ["Zoom", 2],
      ["Palette", 0],
    ],
    customHues: null,
    warnings: ["z clamped", "gone unresolved"],
  });
  expect(capture(defs, { values: [] }, p).values.gone).toBe(4);
  expect(choices({ presets: [{ ...p, id: "initial", name: "Bad" }] })).toHaveLength(1);
});
