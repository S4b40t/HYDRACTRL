import { createDynamics } from "./dynamics.js";
import { rack } from "./modulationRack.js";
const hosts = new WeakMap();
function immutable(value) {
  if (value && typeof value === "object") {
    for (const v of Object.values(value)) immutable(v);
    Object.freeze(value);
  }
  return value;
}
export function createInstrument(h, scope, clock, register, runId, metadata, registry) {
  metadata ??= {};
  let hooks = {},
    current = immutable(structuredClone(metadata));
  const descriptors = new Map();
  const runtime = Object.freeze({ ...scope.runtime, outputId: current.outputId ?? "a", runId });
  const read = (fn) => runtime.guard((...args) => structuredClone(hooks[fn]?.(...args)));
  const dynamics = createDynamics(h, runtime, clock);
  const processors = rack(clock, h.synth?.a, current, dynamics.frame);
  const api = Object.freeze({
    version: 1,
    audio: Object.freeze({
      raw: runtime.guard((key) => h.synth?.a?.readBand?.(key, true) ?? 0),
      level: runtime.guard((key) => h.synth?.a?.readBand?.(key) ?? 0),
    }),
    dynamics,
    runtime,
    clock,
    metadata: Object.freeze({
      snapshot: () => current,
      resolve: read("resolve"),
      validate: read("validate"),
    }),
    parameters: {
      read: runtime.guard(processors.read),
      define(d) {
        if (!d.id || descriptors.has(d.id)) throw Error("Duplicate or missing parameter ID");
        const get = register(d.name, d);
        descriptors.set(d.id, immutable(structuredClone(d)));
        return runtime.guard(processors.define(d, get));
      },
      describe: () => [...descriptors.values()],
      compatible: (a, b) =>
        a.id === b.id &&
        a.unit === b.unit &&
        a.kind === b.kind &&
        a.min === b.min &&
        a.max === b.max,
    },
    modulation: { monitor: read("monitor") },
    presets: {
      capture: read("capture"),
      recall: runtime.guard((v) => {
        const values = hooks.recall?.(structuredClone(v));
        if (!values) return false;
        registry.apply(
          [...descriptors.values()]
            .filter((d) => d.eligible && Number.isFinite(values[d.id]))
            .map((d) => [d.name, values[d.id]]),
          true,
        );
        processors.invalidate();
        return true;
      }),
    },
    connect: runtime.guard((service) => {
      hooks = service;
    }),
  });
  hosts.set(h, {
    api,
    control(c) {
      if (c.op !== "preset") return processors.control(c);
      const next = immutable({
        ...current,
        bank: c.bank ?? current.bank,
        scene: c.scene ?? current.scene,
        preset: structuredClone(c.preset),
      });
      processors.load(next);
      current = next;
      registry.apply(c.values, true);
      return { applied: true };
    },
    preview(next) {
      if (
        !runtime.isActive() ||
        !hooks.preview ||
        next.sceneId !== current.sceneId ||
        next.bankId !== current.bankId ||
        next.outputId !== runtime.outputId ||
        next.instrument !== current.instrument
      )
        throw Error("Incompatible scene or output. Reload explicitly.");
      const candidate = immutable(structuredClone(next));
      hooks.validate?.(candidate);
      if (hooks.preview(candidate) !== true) throw Error("Change requires explicit reload");
      processors.load(candidate);
      current = candidate;
    },
  });
  runtime.onDispose(() => {
    processors.invalidate();
    hosts.delete(h);
    hooks = {};
  });
  return api;
}
export function instrumentFor(h) {
  return hosts.get(h)?.api;
}
export function previewInstrument(h, runId, metadata) {
  try {
    const host = hosts.get(h);
    if (!runId || host?.api.runtime.runId !== runId) throw Error("Stale run");
    if (metadata?.control) {
      if (host.api.runtime.outputId !== metadata.outputId) throw Error("Wrong output");
      return { success: true, telemetry: host.control(metadata.control) };
    }
    host.preview(metadata);
    return { success: true };
  } catch (error) {
    return { success: false, message: error.message };
  }
}
