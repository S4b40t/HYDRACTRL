import { names } from "../../audioProfile.js";
import { hitDrive } from "./hitDrive.js";
import { coordinate, tempo } from "./musicalClock.js";
import { advanceSpring, angularFrequency } from "./spring.js";
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const fract = (x) => x - Math.floor(x);
const random = (n) => fract(Math.sin(n * 71.43 + 5.7) * 43758.54);
export const waves = [
  "Hit",
  "Ramp",
  "Triangle",
  "Sine",
  "Square",
  "Soft Square",
  "Stairs",
  "Random Steps",
  "Smooth Random",
  "Continuous Turn",
  "Turn in Steps",
  "Drift",
];
export const detectors = ["Energy", "Accent", "Deviation", "Hit", "Playing"];
export const compatible = (wave, source, kind) =>
  source === "Audio"
    ? detectors.includes(wave)
    : waves.includes(wave) &&
      (wave !== "Drift" || source === "Free") &&
      (!wave.includes("Turn") || kind === "circular");
export const repeat = (c) => c.period * (c.returnMode === "Jump" ? 1 : 2);
export function intensity(cc, bipolar = false) {
  if (!bipolar) return clamp(cc / 127);
  return cc < 62 ? (cc - 62) / 62 : cc > 65 ? (cc - 65) / 62 : 0;
}
export function normalizeMod(input, d) {
  const c = {
    enabled: true,
    source: "Tempo",
    wave: "Sine",
    period: 4,
    alignment: "Auto",
    phase: 0,
    steps: 8,
    returnMode: "Jump",
    direction: "Upper",
    policy: "Clamp",
    polarity: "Positive",
    sensitivity: 1,
    threshold: 0.05,
    gap: 0.12,
    presenceTime: 0.8,
    curve: 1,
    attack: 0.02,
    release: 0.18,
    dynamics: "Direct",
    frequency: 2,
    frequencyUnit: "Hz",
    damping: 0.65,
    excitation: "Target",
    smoothing: 0,
    amount: 1,
    band: 0,
    headroom: 0,
    offset: 0.5,
    ...input,
  };
  if (
    typeof c.enabled !== "boolean" ||
    !["Tempo", "Audio", "Free"].includes(c.source) ||
    !compatible(c.wave, c.source, d.kind) ||
    !["Direct", "Follower", "Spring"].includes(c.dynamics)
  )
    throw Error("Incompatible modulation source or response");
  for (const [k, min, max] of [
    ["period", 0.01, 1024],
    ["steps", 2, 128],
    ["phase", 0, 1],
    ["attack", 0, 60],
    ["release", 0, 60],
    ["smoothing", 0, 60],
    ["damping", 0.01, 5],
    ["frequency", 0.01, 40],
    ["gap", 0, 60],
    ["presenceTime", 0, 10],
    ["curve", 0.1, 10],
    ["threshold", 0, 1],
    ["sensitivity", 0, 100],
    ["headroom", 0, 4],
    ["amount", -1, 1],
    ["offset", -2, 2],
    ["band", 0, 255],
  ]) {
    if (k === "band" && names.includes(c[k])) continue;
    if (!Number.isFinite(c[k]) || c[k] < min || c[k] > max)
      throw Error(k + " outside " + min + "…" + max);
  }
  return c;
}
function waveform(c, t) {
  const cycle = t / c.period + c.phase,
    step = Math.floor(cycle * c.steps);
  let p = fract(cycle);
  if (c.returnMode !== "Jump" && Math.floor(cycle) % 2 !== 0)
    p = c.returnMode === "Smooth return" ? (1 + Math.cos(Math.PI * p)) / 2 : 1 - p;
  switch (c.wave) {
    case "Hit":
      return +(p < 0.1);
    case "Triangle":
      return 1 - Math.abs(2 * p - 1);
    case "Sine":
      return (1 - Math.cos(2 * Math.PI * p)) / 2;
    case "Square":
      return +(p < 0.5);
    case "Soft Square":
      return (1 + Math.tanh(4 * Math.sin(2 * Math.PI * p))) / 2;
    case "Stairs":
    case "Turn in Steps":
      return Math.floor(p * c.steps) / c.steps;
    case "Random Steps":
      return random(step);
    case "Smooth Random": {
      const u = fract(cycle * c.steps);
      return random(step) + (random(step + 1) - random(step)) * u * u * (3 - 2 * u);
    }
    case "Drift":
      return 0.5 + 0.25 * (Math.sin(cycle) + Math.sin(cycle * 1.617));
    default:
      return p;
  }
}
export function processor(d, input) {
  const c = normalizeMod(input, d),
    span = d.max - d.min;
  let mean = 0,
    prior = 0,
    present = false,
    lastPresent = Number.NEGATIVE_INFINITY,
    lastAudioSignal = 0,
    last = Number.NEGATIVE_INFINITY,
    hit = Number.NEGATIVE_INFINITY,
    smooth = 0,
    x = 0,
    drive = 0,
    omega = 0,
    side = 1,
    on = false;
  const impulse = c.dynamics === "Spring" && c.excitation === "Impulse";
  const audioHit = c.source === "Audio" && c.wave === "Hit";
  const pulse = audioHit && !impulse && c.dynamics !== "Direct" ? hitDrive(c) : null;
  const spring = { x: 0, v: 0 };
  return (manual, clock, bands, mod = 1, react = 1, bypass = false) => {
    const t = coordinate(clock?.elapsed, Number.isFinite(last) ? last : 0),
      bpm = tempo(clock?.bpm),
      dt = clamp(t - last, 0, 0.1);
    const audio = c.source === "Audio";
    const strength = clamp(mod, -1, 1) * c.amount * (audio ? clamp(react) : 1);
    const reason = bypass
      ? "Bypassed"
      : !strength
        ? audio && !react
          ? "REACT zero"
          : "MOD zero"
        : "";
    let signal = 0;
    if (audio && t === last) signal = lastAudioSignal;
    else if (audio) {
      const input = typeof bands === "function" ? bands(c.band) : bands?.[c.band];
      const level = clamp((input || 0) * c.sensitivity);
      const energy = clamp((level - c.threshold) / Math.max(0.001, 1 - c.threshold));
      const accent = Math.max(0, energy - prior);
      const trigger = energy > 0 && prior === 0 && t - hit >= c.gap;
      if (trigger) hit = t;
      if (c.wave === "Playing") {
        // A brief gap bridges notes. Only actual above-gate samples renew it.
        // The lower release threshold applies during a note, never during a gap.
        if (t < last || t - last > Math.max(0.25, c.presenceTime)) {
          present = false;
          lastPresent = Number.NEGATIVE_INFINITY;
        }
        const gate = present ? c.threshold * 0.75 : c.threshold;
        present = Number.isFinite(input) && level > gate;
        if (present) lastPresent = t;
        signal = Number(present || t - lastPresent < c.presenceTime);
      } else {
        signal =
          c.wave === "Energy"
            ? energy
            : c.wave === "Accent"
              ? accent
              : c.wave === "Hit"
                ? +trigger
                : energy - mean;
      }
      mean += (energy - mean) * (1 - Math.exp(-dt / 0.3));
      prior = energy;
      lastAudioSignal = signal;
    } else {
      const global = c.alignment === "Global" || (c.alignment === "Auto" && c.source === "Tempo");
      const time =
        c.source === "Tempo"
          ? global
            ? coordinate(clock?.grid, coordinate(clock?.beat))
            : coordinate(clock?.localBeat)
          : global
            ? coordinate(clock?.atUs, t * 1e6) / 1e6
            : t;
      signal = waveform(c, time);
    }
    const event = audioHit && signal === 1 && t !== last;
    if (c.polarity === "Bipolar" && c.wave !== "Deviation") signal = 2 * signal - 1;
    if (c.polarity === "Negative") signal = -signal;
    const curve = (y) => Math.sign(y) * Math.abs(y) ** c.curve;
    const target = c.order === "Legacy" ? signal : curve(signal);
    if (!impulse && !pulse)
      smooth += c.smoothing
        ? (target - smooth) * (1 - Math.exp(-dt / c.smoothing))
        : target - smooth;
    const onset = audioHit ? event : Math.abs(signal) > 0.001;
    if (onset && !on) side = manual < (d.max + d.min) / 2 ? 1 : -1;
    if (pulse) x = pulse(t, bpm, event, reason);
    else if (reason) {
      x = 0;
      spring.x = spring.v = drive = omega = 0;
      smooth = 0;
    } else if (c.dynamics === "Spring") {
      const w = angularFrequency(c, bpm);

      // Advance the previous sample first. A new onset changes velocity now,
      // never during the preceding frame (or a synthetic startup interval).
      if (omega) advanceSpring(spring, drive, omega, c.damping, dt);
      omega = w;
      drive = impulse ? 0 : smooth;
      if (impulse && onset && !on) spring.v += w * target;
      x = spring.x;
    } else if (c.dynamics === "Follower") {
      const tau = smooth > x ? c.attack : c.release;
      x += tau ? (smooth - x) * (1 - Math.exp(-dt / tau)) : smooth - x;
    } else x = smooth;
    on = onset;
    last = t;
    const response = c.order === "Legacy" ? curve(x) : x;
    const sign = c.direction === "Lower" ? -1 : c.direction === "Adaptive" ? side : 1;
    const factor = sign * response * strength;
    const extent =
      c.direction === "Offset"
        ? span * c.offset
        : c.policy === "Relative"
          ? factor < 0
            ? manual - d.min
            : d.max - manual
          : span;
    const requested = bypass ? 0 : factor * extent,
      raw = manual + requested,
      pad = c.policy === "Headroom" ? span * c.headroom : 0;
    let effective = reason
      ? manual
      : c.wave.includes("Turn")
        ? d.min + fract((raw - d.min) / span) * span
        : clamp(raw, d.min - pad, d.max + pad);
    if (d.kind === "discrete" && !reason) effective = Math.round(effective);
    const delta = effective - manual;
    return {
      signal,
      response,
      manual,
      effective,
      requested,
      delta,
      audioDelta: audio ? delta : 0,
      saturated: !c.wave.includes("Turn") && Math.abs(requested - delta) > 1e-8,
      reason,
      status: clock?.status ?? "local",
      bpm,
    };
  };
}
