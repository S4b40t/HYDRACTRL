import { expect, test } from "bun:test";
import { resolveLayers } from "./configuration.js";
import { fitFrame } from "./modWindow.js";
import { normalizeMod } from "./modulation.js";
import { motionName, motions } from "./motionChoices.js";
import { resolvedRows } from "./resolvedView.js";
test("MOD keeps resized dimensions and clamps placement", () => {
  expect(fitFrame({ width: 540, height: 620, left: 800, top: -40 }, 1000, 700)).toEqual({
    width: 540,
    height: 620,
    left: 460,
    top: 0,
  });
  expect(fitFrame({ width: 540, height: 620, left: 800, top: 300 }, 310, 215)).toEqual({
    width: 310,
    height: 215,
    left: 0,
    top: 0,
  });
});
test("resolved rows pair nested and overridden values with their source", () => {
  const info = resolveLayers(
    ["template", { a: { b: 1 }, c: 2, d: 3 }],
    ["instrument", { c: [4], d: 5 }],
    ["scene", { d: 0 }],
  );
  expect(resolvedRows(info)).toEqual([
    { path: ["a", "b"], value: "1", origin: "template" },
    { path: ["c"], value: "[4]", origin: "instrument" },
    { path: ["d"], value: "0", origin: "scene" },
  ]);
});

test("motion choices retain source, intensity, and stored curve order", () => {
  for (const [name, , params] of motions) {
    const next = normalizeMod(
      { source: "Audio", wave: "Hit", amount: 0.4, order: "Legacy", ...params },
      {},
    );
    expect(motionName(next)).toBe(name);
    expect(next).toMatchObject({ source: "Audio", wave: "Hit", amount: 0.4, order: "Legacy" });
  }
});
