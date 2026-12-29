// bun scripts/spring-benchmark.js
import { advanceSpring } from "../src/client/core/spring.js";
// Independent RK4 reference, maximum 1 ms or 0.05 scaled time per step.
function rk4(s, target, w, z, dt) {
  const n = Math.ceil(dt * Math.max(1000, 20 * w * Math.max(1, 2 * z)));
  const h = dt / n;
  const acc = (x, v) => w * w * (target - x) - 2 * z * w * v;
  for (let i = 0; i < n; i++) {
    const { x, v } = s;
    const a = acc(x, v),
      v2 = v + (h * a) / 2,
      b = acc(x + (h * v) / 2, v2),
      v3 = v + (h * b) / 2,
      c = acc(x + (h * v2) / 2, v3),
      v4 = v + h * c,
      d = acc(x + h * v3, v4);
    s.x += (h * (v + 2 * v2 + 2 * v3 + v4)) / 6;
    s.v += (h * (a + 2 * b + 2 * c + d)) / 6;
  }
}
const w = 4 * Math.PI;
for (const fps of [30, 60, 120]) {
  let error = 0;
  for (const damping of [0.65, 1, 2])
    for (const target of [0, 1]) {
      const s = { x: 0, v: target ? 0 : w },
        r = { ...s };
      let peak = 0;
      for (let i = 1; i <= fps; i++) {
        advanceSpring(s, target, w, damping, 1 / fps);
        rk4(r, target, w, damping, 1 / fps);
        peak = Math.max(peak, s.x);
        error = Math.max(error, Math.abs(s.x - r.x));
      }
      if (!target && damping === 0.65) console.log(fps, "Impulse peak", peak);
    }
  console.log(fps, "max absolute error", error);
  for (const step of [advanceSpring, rk4]) {
    const times = [],
      s = { x: 0, v: 0 };
    for (let j = 0; j < 7; j++) {
      const start = performance.now();
      for (let i = 0; i < 100000; i++) step(s, (i >> 5) & 1, w, 0.65, 1 / fps);
      times.push((performance.now() - start) * 10);
    }
    console.log(
      step.name,
      "median ns/update",
      times.sort((a, b) => a - b)[3].toFixed(1),
      "final x",
      s.x,
    );
  }
}
