import { expect, test } from "bun:test";
import { createDynamics, tickHydra } from "./dynamics.js";
import { instrumentFor } from "./instrument.js";
import { beginRun } from "./lifecycle.js";
import { processor } from "./modulation.js";
import { executeSketch } from "./sketchRunner.js";

function fixture() {
  const h = { tick() {} },
    { runtime } = beginRun(h);
  let sample = { elapsed: 0, bpm: 120 };
  const d = createDynamics(h, runtime, { read: () => sample });
  return {
    d,
    runtime,
    next(elapsed, changes = {}) {
      sample = { ...sample, elapsed, ...changes };
      tickHydra(h, 0);
      return d.frame();
    },
  };
}
test("frame identity, idempotent samples, separate instances and disposal", () => {
  const { d, next, runtime } = fixture(),
    other = fixture();
  const a = d.createSpring(),
    b = d.createSpring({ initial: 3 });
  const first = d.frame();
  expect(Object.isFrozen(first)).toBe(true);
  expect(first.index).toBe(0);
  a.sample(first, 1);
  b.sample(first, 3);
  expect(a.sample(d.frame(), 9)).toBe(0);
  expect(() => a.sample(other.d.frame(), 1)).toThrow();
  const f = next(0.02);
  expect(() => a.sample(first, 1)).toThrow();
  expect(a.position).toBe(0);
  expect(a.velocity).toBe(0);
  const x = a.sample(f, 1),
    v = a.velocity;
  expect(x).toBeGreaterThan(0);
  expect(a.sample(d.frame(), -1)).toBe(x);
  expect(a.velocity).toBe(v);
  expect(b.sample(f, 3)).toBe(3);
  a.dispose();
  a.dispose();
  expect(() => a.sample(f, 0)).toThrow();
  expect(a.position).toBe(x);
  b.reset(5, 2);
  expect(b.velocity).toBe(2);
  b.reset();
  expect(b.position).toBe(3);
  runtime.dispose();
  expect(() => b.reset()).toThrow();
  expect(() => d.createSpring()).toThrow();
  expect(() => d.frame()).toThrow();
});
test("discrete impulses are deduplicated and deferred after a sample", () => {
  const { d, next } = fixture(),
    s = d.createSpring({ excitation: "Impulse" });
  expect(() => s.sample(d.frame(), 1)).toThrow();
  expect(() => d.createSpring().kick(1)).toThrow();
  expect(s.kick(1, 2)).toBe(true);
  expect(s.kick(1, 2)).toBe(false);
  s.kick(2, -1);
  s.sample(d.frame());
  expect(s.velocity).toBeCloseTo(4 * Math.PI, 12);
  s.kick(3);
  s.sample(d.frame());
  expect(s.velocity).toBeCloseTo(4 * Math.PI, 12);
  s.sample(next(0));
  expect(s.velocity).toBeCloseTo(8 * Math.PI, 12);
  s.kick(4);
  s.reset();
  expect(s.sample(next(1))).toBe(0);
  expect(s.velocity).toBe(0);
  expect(s.kick(1)).toBe(true);
});
test("tuning is continuous and new clock epochs do not inject motion", () => {
  const { d, next } = fixture(),
    s = d.createSpring(),
    control = d.createSpring();
  s.sample(d.frame(), 1);
  control.sample(d.frame(), 1);
  const f = next(0.02);
  s.sample(f, 1);
  control.sample(f, 1);
  const before = [s.position, s.velocity];
  expect(() => s.configure({ frequency: Number.NaN })).toThrow();
  s.configure({ frequency: 1, frequencyUnit: "cycles/beat", damping: 1 });
  expect([s.position, s.velocity]).toEqual(before);
  const g = next(0.04, { bpm: 60, grid: -300, clockEpoch: 2 });
  expect(s.sample(g, 1)).toBe(control.sample(g, 1));
  const x = s.position - 1,
    v = s.velocity,
    w = 2 * Math.PI;
  expect(s.sample(next(100), 1)).toBeCloseTo(1 + (x + (v + w * x) * 0.1) * Math.exp(-w * 0.1), 12);
});
test("public springs match MOD and shared timestamps across damping regimes", () => {
  for (const excitation of ["Target", "Impulse"])
    for (const damping of [0.01, 0.65, 1, 1.00000001, 5]) {
      const options = { excitation, damping, frequencyUnit: "cycles/beat", frequency: 1 };
      const baseline = [];
      for (const fps of [30, 60, 120]) {
        const { d, next } = fixture(),
          s = d.createSpring(options);
        const p = processor(
          { min: 0, max: 1 },
          { ...options, dynamics: "Spring", source: "Audio", wave: "Energy" },
        );
        if (excitation === "Impulse") s.kick(0);
        for (let i = 0; i <= fps; i++) {
          const f = next(i / fps, { bpm: i < fps / 2 ? 120 : 180 });
          const x = s.sample(f, excitation === "Target" ? 1 : undefined);
          expect(x).toBe(p(0, f, [1]).response);
          expect(Number.isFinite(s.velocity)).toBe(true);
          if (fps === 30) baseline.push(x);
          else if (i % (fps / 30) === 0) expect(x).toBeCloseTo(baseline[(i * 30) / fps], 10);
        }
      }
    }
});
test("sketch replacement invalidates only the owning output", async () => {
  const a = { hush() {}, tick() {} },
    b = { ...a };
  const run = (h, outputId) =>
    executeSketch(h, {
      metadata: { outputId },
      main: "const d=hydractrl.dynamics;const s=d.createSpring();hydractrl.connect({monitor:()=>s.sample(d.frame(),1)})",
    });
  for (const [h, id] of [
    [a, "a"],
    [b, "b"],
  ])
    expect((await run(h, id)).success).toBe(true);
  const old = instrumentFor(a).dynamics.createSpring();
  const api = instrumentFor(b);
  expect(api.modulation.monitor()).toBe(0);
  tickHydra(b, 10);
  expect(api.dynamics.frame().index).toBe(1);
  expect(instrumentFor(a).dynamics.frame().index).toBe(0);
  await run(a, "a");
  expect(() => old.reset()).toThrow();
  expect(api.runtime.isActive()).toBe(true);
  api.runtime.dispose();
  instrumentFor(a).runtime.dispose();
});
