const active = new WeakMap(),
  shaders = new WeakMap(),
  queues = new WeakMap();
export function serialize(h, task) {
  const next = (queues.get(h) ?? Promise.resolve()).then(task);
  queues.set(
    h,
    next.catch(() => {}),
  );
  return next;
}
// hydra-synth 1.3.29 Output.fbos, including the half not currently sampled.
export function resetOutputs(h) {
  h.hush();
  for (const output of h.o ?? [])
    for (const framebuffer of output.fbos) {
      output.regl.clear({ framebuffer, color: [0, 0, 0, 0] });
    }
}
export function beginRun(h) {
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
