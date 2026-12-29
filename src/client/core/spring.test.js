import { expect, test } from "bun:test";
import { processor } from "./modulation.js";
import { advanceSpring } from "./spring.js";

const make = (options) =>
  processor(
    { min: 0, max: 1 },
    { source: "Audio", wave: "Energy", dynamics: "Spring", ...options },
  );
function trace(options, subdivisions, transient) {
  const p = make(options);
  const samples = [];
  for (let i = 0; i <= 30; i++) {
    const t = i / 30,
      level = +(i >= 3 && (!transient || i < 9 || (i >= 15 && i < 18)));
    const bpm = i < 12 ? 120 : 90;
    const read = (elapsed) => p(0, { elapsed, bpm }, [level]).response;
    const x = read(t);
    expect(read(t)).toBe(x);
    samples.push(x);
    for (const fraction of subdivisions) read(t + fraction / 30);
  }
  return samples;
}
test("matched trajectories at 30, 60, 120 FPS and irregular intervals", () => {
  for (const excitation of ["Target", "Impulse"])
    for (const damping of [0.01, 0.65, 1 - 1e-10, 1, 1 + 1e-10, 2, 5])
      for (const frequencyUnit of ["Hz", "cycles/beat"])
        for (const transient of [false, true]) {
          const options = { excitation, damping, frequencyUnit };
          const reference = trace(options, [], transient);
          expect(reference[3]).toBe(0);
          expect(reference[4]).toBeGreaterThan(0);
          for (const parts of [[0.5], [0.25, 0.5, 0.75], [0.03, 0.42, 0.93]]) {
            const values = trace(options, parts, transient);
            values.forEach((x, i) => expect(Math.abs(x - reference[i])).toBeLessThan(1e-11));
          }
        }
});
test("unit step and impulse agree with independent response formula at shared timestamps", () => {
  for (const fps of [30, 60, 120])
    for (const excitation of ["Target", "Impulse"]) {
      const p = make({ excitation });
      p(0, { elapsed: -1 / fps }, [0]);
      for (let i = 0; i <= fps; i++) {
        const t = i / fps,
          z = 0.65,
          b = Math.sqrt(1 - z * z),
          u = 4 * Math.PI * t;
        const impulse = (Math.exp(-z * u) * Math.sin(b * u)) / b;
        const target = 1 - Math.exp(-z * u) * Math.cos(b * u) - z * impulse;
        expect(p(0, { elapsed: t }, [1]).response).toBeCloseTo(
          excitation === "Impulse" ? impulse : target,
          11,
        );
      }
    }
});
test("spring holds previous tempo, respects frequency and interruption caps and clears tails", () => {
  const p = make({ frequency: 40, frequencyUnit: "cycles/beat" });
  const q = make({ frequency: 30 });
  p(0, { elapsed: 0, bpm: 45 }, [1]);
  q(0, { elapsed: 0 }, [1]);
  expect(p(0, { elapsed: 30, bpm: 240 }, [1]).response).toBeCloseTo(
    q(0, { elapsed: 0.1 }, [1]).response,
    12,
  );
  const fast = make({ frequency: 40, frequencyUnit: "cycles/beat" });
  fast(0, { elapsed: 0, bpm: 999 }, [1]);
  const state = { x: 0, v: 0 };
  advanceSpring(state, 1, 120 * Math.PI, 0.65, 0.005);
  expect(fast(0, { elapsed: 0.005, bpm: 999 }, [1]).response).toBeCloseTo(state.x, 12);
  expect(p(0, { elapsed: 31 }, [1], 1, 0).response).toBe(0);
  expect(p(0, { elapsed: 32 }, [0]).response).toBe(0);
});
test("legacy Follower uses time constants on both edges", () => {
  const p = make({ dynamics: "Follower", attack: 0.05, release: 0.05 });
  p(0, { elapsed: 0 }, [0]);
  const high = p(0, { elapsed: 0.05 }, [1]).response;
  expect(high).toBeCloseTo(1 - Math.exp(-1), 12);
  expect(p(0, { elapsed: 0.1 }, [0]).response).toBeCloseTo(high * Math.exp(-1), 12);
});
test("a repeated audio read cannot consume another impulse", () => {
  const p = make({ excitation: "Impulse" }),
    q = make({ excitation: "Impulse" });
  for (const t of [0, 0.02, 0.04, 0.06]) {
    const x = p(0, { elapsed: t }, [1]).response;
    expect(x).toBe(q(0, { elapsed: t }, [1]).response);
    expect(p(0, { elapsed: t }, [0]).response).toBe(x);
  }
});
