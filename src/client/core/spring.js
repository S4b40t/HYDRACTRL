export function angularFrequency(config, bpm) {
  return (
    2 * Math.PI * Math.min(60, config.frequency * (config.frequencyUnit === "Hz" ? 1 : bpm / 60))
  );
}
// Exact transition for x'' + 2ζω x' + ω²(x - target) = 0.
// Hold the sampled drive until the next timestamp. No substep loop.
export function advanceSpring(state, target, w, damping, dt) {
  if (!dt) return;
  const a = damping * w;
  const b = w * Math.sqrt(Math.abs(1 - damping * damping));
  const decay = Math.exp(-a * dt);
  let c, s;
  if (damping < 1) {
    c = decay * Math.cos(b * dt);
    s = (decay * Math.sin(b * dt)) / b;
  } else if (damping === 1) {
    c = decay;
    s = decay * dt;
  } else {
    // Both exponents are nonpositive. expm1 avoids subtracting near-equal roots.
    const slow = Math.exp(-((w * w) / (a + b)) * dt);
    const difference = -slow * Math.expm1(-2 * b * dt);
    c = slow - difference / 2;
    s = difference / (2 * b);
  }
  const y = state.x - target;
  state.x = target + (c + a * s) * y + s * state.v;
  state.v = (c - a * s) * state.v - w * w * s * y;
}
