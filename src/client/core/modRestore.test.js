import { expect, test } from "bun:test";
import { rack, resolveMod, restoredMod, sameMod } from "./modulationRack.js";

test("reset after disable restores a legacy enabled configuration", () => {
  const saved = { source: "Free", wave: "Square", period: 4, amount: 0.4 };
  const host = rack(
    { read: () => ({ elapsed: 1, grid: 1, bpm: 120, status: "local" }) },
    { fft: [1] },
    {},
  );
  const read = host.define(
    { id: "x", name: "X", kind: "continuous", min: 0, max: 1, modulation: saved },
    () => 0.2,
  );
  const configure = (config) => host.control({ id: "x", op: "configure", config });
  const restore = () => configure(restoredMod(saved));
  expect(read()).toBeCloseTo(0.6);
  configure({ ...saved, enabled: false });
  expect(read()).toBeCloseTo(0.2);
  restore();
  expect(read()).toBeCloseTo(0.6);
});

test("restore inherited profile, explicit off and absent layers", () => {
  const host = rack({ read: () => ({ elapsed: 1, grid: 1, bpm: 120 }) }, {}, {});
  const d = { id: "depth", name: "Depth", min: 0, max: 1, modulationEligible: true };
  const read = host.define(d, () => 0.2);
  const saved = { source: "Free", wave: "Square", period: 4, amount: 0.4 };
  const meta = {
    instrument: "iris",
    bank: {
      biotech: {
        instruments: { iris: { profile: "p" } },
        profiles: { p: { modulation: { depth: saved } } },
      },
    },
    scene: { biotech: { overrides: { modulation: { depth: { ...saved, enabled: false } } } } },
  };
  const restore = () =>
    host.control({ id: "depth", op: "configure", config: restoredMod(resolveMod(meta, d)) });
  expect(restore().processors).toBe(0);
  expect(read()).toBe(0.2);
  meta.scene.biotech.overrides = {};
  expect(restore().processors).toBe(1);
  expect(read()).toBeCloseTo(0.6);
  meta.bank.biotech.profiles = {};
  expect(restore().processors).toBe(0);
  expect(read()).toBe(0.2);
});

test("dirty compares effective defaults, including legacy enabled and curve order", () => {
  const legacy = { source: "Free", wave: "Square" };
  expect(
    sameMod(legacy, { ...legacy, enabled: true, order: "Curve first", bipolar: false }, {}),
  ).toBe(true);
  expect(sameMod(legacy, { ...legacy, enabled: false }, {})).toBe(false);
  expect(sameMod(undefined, { ...legacy, enabled: false }, {})).toBe(false);
});
