import { expect, test } from "bun:test";
import { shared } from "./audioProfile.js";
import { createCalibration, defaults, validateSettings } from "./calibration.js";
import { createNavigationControls, readMidiControl } from "./client/core/midiControls.js";
import { createBandMeter } from "./client/core/spectralBands.js";

function fixture() {
  const c = createCalibration({ auto: true, config: defaults });
  let t = 0;
  function feed(db, n = 1, dt = 0.05) {
    for (let i = 0; i < n; i++) {
      t += dt;
      c.observe(t, [0, 0, 0, 10 ** (db / 20)]);
    }
    return c.snapshot();
  }
  return { c, feed };
}
test("active window rejects an isolated spike, freezes on silence and ages out", () => {
  const { feed } = fixture();
  expect(feed(-60, 60).correctionDb).toBe(0);
  expect(feed(-5).p95).toBeNull();
  expect(feed(-54, 60).correctionDb).toBe(0);
  const ref = feed(-32, 50);
  expect(ref.p95).toBeCloseTo(-32);
  expect(feed(-1).p95).toBeCloseTo(-32);
  const before = feed(-32);
  const silent = feed(-90, 50);
  expect(silent.p95).toBeNull();
  expect(silent.correctionDb).toBe(before.correctionDb);
  expect(feed(-20, 19).correctionDb).toBe(before.correctionDb);
});
test("breakdown, quiet passage, loud return and limits", () => {
  const { feed } = fixture();
  expect(feed(-22.5, 50).correctionDb).toBeCloseTo(0);
  expect(feed(-45, 30).correctionDb).toBeCloseTo(0);
  expect(feed(-45, 400).correctionDb).toBeCloseTo(12);
  expect(feed(-5, 5).correctionDb).toBeCloseTo(11.4);
  expect(feed(-5, 150).correctionDb).toBeCloseTo(-12);
});
test("slew uses audio time, skips gaps and resumes from Hold", () => {
  const { c, feed } = fixture();
  const start = feed(-40, 30).correctionDb;
  feed(-40, 1, 0.03);
  expect(feed(-40, 1, 0.07).correctionDb).toBeCloseTo(start + 0.075);
  const held = c.snapshot().correctionDb;
  c.toggle();
  expect(feed(-10, 60).p95).toBeCloseTo(-10);
  expect(c.snapshot().correctionDb).toBe(held);
  c.toggle();
  expect(feed(-10, 2).correctionDb).toBeCloseTo(held - 0.2);
  expect(feed(-10, 1, 20).correctionDb).toBeCloseTo(held - 0.2);
  c.observe(null, null);
  expect(c.snapshot().state).toBe("missing");
  expect(feed(-30, 19).correctionDb).toBeCloseTo(held - 0.2);
});
test("validated settings, Manual bypass and new Auto session", () => {
  for (const change of [{ gate: -10 }, { minimum: 3 }, { limit: 25 }, { up: Number.NaN }])
    expect(() => validateSettings({ ...defaults, ...change })).toThrow();
  const { c, feed } = fixture();
  feed(-40, 80);
  c.configure(false, defaults);
  c.toggle();
  expect(feed(-40, 60)).toMatchObject({ mode: "Manual", correctionDb: 0 });
  c.configure(true, defaults);
  expect(c.snapshot()).toMatchObject({ mode: "Auto", correctionDb: 0, p95: null });
});
for (const rate of [44100, 48000])
  test("3 kHz only contributes to Total at " + rate, () => {
    const meter = createBandMeter(shared, rate);
    meter.decibels.fill(Number.NEGATIVE_INFINITY);
    meter.decibels[Math.round((3000 * 4096) / rate)] = -30;
    meter.measure();
    expect(Array.from(meter.rms.slice(0, 3))).toEqual([0, 0, 0]);
    expect(meter.rms[3]).toBeGreaterThan(0);
  });
test("global Hold ignores repeated presses, CC release, note off and zero velocity", () => {
  let count = 0;
  const nav = createNavigationControls({}, null, () => count++);
  for (const [status, value] of [
    [176, 127],
    [176, 127],
    [176, 0],
    [176, 127],
    [176, 0],
    [144, 40],
    [144, 80],
    [128, 80],
    [144, 90],
    [144, 0],
  ])
    nav.dispatch("audioGainHold", { mode: "toggle" }, readMidiControl([status, 8, value]));
  expect(count).toBe(4);
});
