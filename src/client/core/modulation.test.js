import { expect, test } from "bun:test";
import { compatible, intensity, processor, repeat, waves } from "./modulation.js";
const d = { min: 0, max: 1 },
  clock = (elapsed) => ({ elapsed, grid: elapsed * 2, bpm: 120 });
test("D1 detector history, spacing and spring excitations", () => {
  const run = (wave) => {
    const p = processor(d, { source: "Audio", wave, gap: 0.3 });
    return [1, 1, 0, 1, 0, 1].map((x, i) => p(0, clock(i * 0.05), [x]).signal);
  };
  expect(run("Energy")[1]).toBe(1);
  expect(run("Accent")[1]).toBe(0);
  expect(run("Deviation")[2]).toBeLessThan(0);
  expect(run("Hit")).toEqual([1, 0, 0, 0, 0, 0]);
  for (const excitation of ["Target", "Impulse"]) {
    const p = processor(d, {
      source: "Audio",
      wave: "Energy",
      dynamics: "Spring",
      excitation,
      frequency: 40,
      damping: 5,
    });
    for (let i = 0; i < 200; i++)
      expect(Number.isFinite(p(0, clock(i / 30), [i % 2]).response)).toBe(true);
  }
});
test("D2 zero amounts reset tails and CC neutral", () => {
  const p = processor(d, { source: "Audio", wave: "Energy", dynamics: "Follower" });
  expect(p(0.3, clock(1), [1]).delta).toBeGreaterThan(0);
  expect(p(0.3, clock(2), [1], 1, 0).effective).toBe(0.3);
  for (const source of ["Tempo", "Free"]) {
    const f = processor(d, { source, wave: "Ramp" });
    expect(f(0.3, clock(1), [], 1, 0).delta).toBeGreaterThan(0);
    expect(f(0.3, clock(1), [], 0, 1).delta).toBe(0);
  }
  expect([61, 62, 63, 64, 65, 66].map((x) => Math.sign(intensity(x, true)))).toEqual([
    -1, 0, 0, 0, 0, 1,
  ]);
});
test("D3 waves, compatibility, limits and cost", () => {
  const start = performance.now();
  for (const wave of waves) {
    const f = processor({ ...d, kind: "circular" }, { source: "Free", wave });
    for (let i = 0; i < 1000; i++) {
      const s = f(0.4, clock(i / 60), []);
      if (s.delta !== s.effective - 0.4) throw Error("delta");
    }
  }
  console.log("D3 ms for 12000 sequential samples", performance.now() - start);
  expect(compatible("Drift", "Tempo")).toBe(false);
  expect(compatible("Continuous Turn", "Tempo", "continuous")).toBe(false);
  expect(repeat({ period: 2, returnMode: "Smooth return" })).toBe(4);
  for (const [policy, expected] of [
    ["Clamp", 1],
    ["Relative", 0.9],
    ["Headroom", 1.3],
  ]) {
    const p = processor(d, { policy, headroom: 1, wave: "Ramp", period: 4 });
    expect(p(0.8, clock(1), []).effective).toBeCloseTo(expected);
  }
});
