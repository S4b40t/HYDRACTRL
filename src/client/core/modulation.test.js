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

test("Playing bridges kicks, releases through silence and rearms above threshold", () => {
  const p = processor(d, { source: "Audio", wave: "Playing", threshold: 0.4 });
  const at = (t, v) => p(0, clock(t), [v]).signal;
  expect(at(0, 0.39)).toBe(0);
  expect(at(0.1, 0.5)).toBe(1);
  expect(at(0.2, 0.35)).toBe(1);
  expect(at(0.3, 0)).toBe(1);
  expect(at(0.6, 0.9)).toBe(1);
  expect(at(1.25, 0)).toBe(1);
  expect(at(1.45, 0.35)).toBe(0);
  expect(at(1.5, 0.6)).toBe(1);
  expect(at(0, 0)).toBe(0);
});

test("Playing respects named bands, time, REACT and bypass", () => {
  const config = { source: "Audio", wave: "Playing", band: "Low", presenceTime: 1.2 };
  const p = processor(d, config);
  const low = (name) => Number(name === "Low");
  expect(p(0, clock(0), low, 0.5, 0.5).delta).toBeCloseTo(0.25);
  expect(p(0, clock(0.1), low, 1, 0).delta).toBe(0);
  expect(p(0, clock(0.2), low, 1, 1, true).delta).toBe(0);
  expect(p(0, clock(1.3), []).signal).toBe(1);
  expect(p(0, clock(1.5), []).signal).toBe(0);
  expect(compatible("Playing", "Tempo")).toBe(false);
  expect(compatible("Playing", "Free")).toBe(false);
  expect(() => processor(d, { ...config, presenceTime: -1 })).toThrow("presenceTime");
});

test("Playing handles zero gate, gaps, repeated reads and bypass across dynamics", () => {
  for (const dynamics of ["Direct", "Spring", "Follower"]) {
    const config = { source: "Audio", wave: "Playing", threshold: 0, dynamics, presenceTime: 0 };
    const p = processor(d, config);
    expect(p(0, clock(0), [0]).signal).toBe(0);
    expect(p(0, clock(0.1), [1e-7]).signal).toBe(1);
    expect(p(0, clock(0.1), [0]).signal).toBe(1);
    expect(p(0, clock(0.2), [1], 1, 1, true).delta).toBe(0);
    expect(p(0, clock(0.3), [1]).signal).toBe(1);
    expect(p(0, clock(0.4), null).signal).toBe(0);
    expect(() => processor(d, { ...config, presenceTime: 11 })).toThrow();
  }
  const p = processor(d, { source: "Audio", wave: "Playing", threshold: 0.5 });
  for (let i = 0; i < 100; i++) expect(p(0, clock(i / 60), [i ? 0.45 : 0.6]).signal).toBe(1);
  expect(p(0, clock(30), [0.45]).signal).toBe(0);
});
