import { advanceSpring, angularFrequency } from "./spring.js";

const ticks = new WeakMap();
export function tickHydra(h, dt) {
  ticks.get(h)?.();
  return h.tick(dt);
}

function number(value, min = -Number.MAX_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isFinite(value) || value < min || value > max)
    throw RangeError("Invalid spring value");
  return value;
}
function tune(current, changes) {
  const { frequency, frequencyUnit, damping } = { ...current, ...changes };
  if (!["Hz", "cycles/beat"].includes(frequencyUnit)) throw RangeError("Invalid frequency unit");
  return {
    frequency: number(frequency, 0.01, 40),
    frequencyUnit,
    damping: number(damping, 0.01, 5),
  };
}

export function createDynamics(h, runtime, clock) {
  let index = 0,
    token;
  const disposers = new Set();
  ticks.set(h, () => {
    index++;
    token = undefined;
  });
  runtime.onDispose(() => {
    ticks.delete(h);
    token = undefined;
    for (const dispose of disposers) dispose();
  });
  function active() {
    if (!runtime.isActive()) throw Error("Disposed execution");
  }
  function frame() {
    active();
    token ??= Object.freeze({ ...clock.read(), index });
    return token;
  }
  function createSpring({
    initial = 0,
    excitation = "Target",
    frequency = 2,
    frequencyUnit = "Hz",
    damping = 0.65,
  } = {}) {
    active();
    if (!["Target", "Impulse"].includes(excitation)) throw RangeError("Invalid excitation");
    let config = tune({}, { frequency, frequencyUnit, damping });
    const state = { x: number(initial), v: 0 };
    let previous,
      target = 0,
      w = 0,
      ratio = 0,
      queued = 0,
      highest = -1;
    function dispose() {
      disposers.delete(dispose);
      previous = undefined;
      queued = 0;
    }
    disposers.add(dispose);
    function live() {
      active();
      if (!disposers.has(dispose)) throw Error("Disposed spring");
    }
    return Object.freeze({
      get position() {
        return state.x;
      },
      get velocity() {
        return state.v;
      },
      dispose,
      configure(changes) {
        live();
        if (
          !changes ||
          typeof changes !== "object" ||
          Object.keys(changes).some((k) => !["frequency", "frequencyUnit", "damping"].includes(k))
        )
          throw TypeError("Expected spring tuning");
        config = tune(config, changes);
      },
      reset(position = initial, velocity = 0) {
        live();
        number(position);
        number(velocity);
        state.x = position;
        state.v = velocity;
        previous = undefined;
        queued = 0;
        highest = -1;
      },
      kick(id, amplitude = 1) {
        live();
        if (excitation !== "Impulse") throw Error("Impulse mode required");
        if (!Number.isSafeInteger(id) || id < 0)
          throw RangeError("Expected nonnegative event sequence");
        if (id <= highest) return false;
        queued = number(queued + number(amplitude));
        highest = id;
        return true;
      },
      sample(current, value) {
        live();
        if (!token || current !== token) throw Error("Expected current execution frame");
        if (previous === current) return state.x;
        if (excitation === "Impulse" && value !== undefined)
          throw TypeError("Use kick for Impulse");
        const next = excitation === "Target" ? number(value) : 0;
        if (previous)
          advanceSpring(
            state,
            target,
            w,
            ratio,
            Math.min(0.1, Math.max(0, current.elapsed - previous.elapsed)),
          );
        w = angularFrequency(config, current.bpm);
        ratio = config.damping;
        target = next;
        state.v += w * queued;
        queued = 0;
        previous = current;
        return state.x;
      },
    });
  }
  return Object.freeze({ version: 1, frame, createSpring });
}
