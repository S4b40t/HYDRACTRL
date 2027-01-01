const active = new WeakMap(),
  shaders = new WeakMap(),
  queues = new WeakMap();
const retired = new WeakSet();
export function retireRenderer(h) {
  if (!h || retired.has(h)) return;
  retired.add(h);
  active.get(h)?.dispose();
  for (const source of h.s ?? []) {
    source.src?.srcObject?.getTracks?.().forEach((track) => track.stop());
    source.src?.pause?.();
    source.clear?.();
  }
}
export function serialize(h, task) {
  const next = (queues.get(h) ?? Promise.resolve()).then(() => {
    if (retired.has(h)) throw Error("Renderer retired");
    return task();
  });
  queues.set(
    h,
    next.catch(() => {}),
  );
  return next;
}
// hydra-synth 1.3.29 Output.fbos, including the half not currently sampled.
// HydraSource replaces tex during clear() and asynchronous media loads.
// Keep the original source object used by Hydra's sandbox and invalidate late writes.
const wrapped = new WeakSet();
function ownSource(source) {
  if (wrapped.has(source) || !source.tex?.destroy) return;
  wrapped.add(source);
  let texture = source.tex;
  Object.defineProperty(source, "tex", {
    configurable: true,
    enumerable: true,
    get: () => texture,
    set(next) {
      const prior = texture;
      texture = next;
      if (prior !== next) prior.destroy();
    },
  });
  let generation = 0;
  for (const key of [
    "clear",
    "init",
    "initCam",
    "initScreen",
    "initImage",
    "initVideo",
    "initStream",
  ]) {
    const original = source[key];
    if (typeof original !== "function") continue;
    source[key] = (...args) => {
      const token = ++generation;
      const dropped = {};
      return original.apply(
        new Proxy(source, {
          get(target, k) {
            return token !== generation && Object.hasOwn(dropped, k) ? dropped[k] : target[k];
          },
          set(target, k, v) {
            if (token === generation) target[k] = v;
            else {
              dropped[k] = v;
              if (k === "tex") v.destroy();
              if (k === "src" && v !== target.src) {
                v?.srcObject?.getTracks?.().forEach((track) => track.stop());
                queueMicrotask(() => v?.pause?.());
              }
            }
            return true;
          },
        }),
        args,
      );
    };
  }
}
export function resetOutputs(h) {
  for (const source of h.s ?? []) ownSource(source);
  h.hush();
  for (const output of h.o ?? [])
    for (const framebuffer of output.fbos) {
      output.regl.clear({ framebuffer, color: [0, 0, 0, 0] });
    }
}
export function beginRun(h) {
  if (retired.has(h)) throw Error("Renderer retired");
  active.get(h)?.dispose();
  const cleanups = new Set();
  let live = true;
  function onDispose(fn) {
    if (typeof fn !== "function") throw TypeError("Expected disposal callback");
    if (!live) {
      fn();
      return;
    }
    cleanups.add(fn);
  }
  const guard =
    (fn) =>
    (...args) =>
      live ? fn(...args) : undefined;
  function dispose() {
    if (!live) return;
    live = false;
    for (const fn of [...cleanups].reverse())
      try {
        fn();
      } catch (error) {
        console.warn("Dispose:", error);
      }
    cleanups.clear();
  }
  function schedule(start, stop, repeating = false) {
    return (fn, ...args) => {
      if (!live) return;
      const id = start(
        guard((...values) => {
          if (!repeating) cleanups.delete(cancel);
          fn(...values);
        }),
        ...args,
      );
      function cancel() {
        stop(id);
      }
      onDispose(cancel);
      return id;
    };
  }
  const runtime = {
    onDispose,
    guard,
    dispose,
    isActive: () => live,
    subscribe(target, event, fn, options) {
      const listener = guard(fn);
      target.addEventListener(event, listener, options);
      onDispose(() => target.removeEventListener(event, listener, options));
    },
  };
  active.set(h, runtime);
  if (!shaders.has(h)) shaders.set(h, new Map());
  const definitions = shaders.get(h);
  return {
    runtime,
    setTimeout: schedule(setTimeout, clearTimeout),
    setInterval: schedule(setInterval, clearInterval, true),
    requestAnimationFrame: schedule(
      globalThis.requestAnimationFrame?.bind(globalThis),
      globalThis.cancelAnimationFrame?.bind(globalThis),
    ),
    setFunction: guard((def) => {
      const signature = JSON.stringify(def);
      if (definitions.has(def.name)) {
        if (definitions.get(def.name) !== signature)
          throw Error("Conflicting GLSL function " + def.name);
        return;
      }
      h.synth.setFunction(def);
      definitions.set(def.name, signature);
    }),
  };
}
