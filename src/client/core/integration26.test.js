import { expect, test } from "bun:test";
import { normalizeCollection } from "./collection.js";
import { configuration } from "./configuration.js";
import { tickHydra } from "./dynamics.js";
import { createInstrument, previewInstrument } from "./instrument.js";
import { library } from "./library.js";
import { beginRun } from "./lifecycle.js";
import { inheritedDraft, localPath, resolveProfiles } from "./profileAdapter.js";
import { createSketchParameters } from "./sketchParameters.js";
function host(outputId = "a", wave = "Energy", dynamics = "Direct") {
  const h = { synth: { a: { fft: [1] } }, tick() {} },
    registry = createSketchParameters();
  let elapsed = 0,
    calls = 0;
  const api = createInstrument(
    h,
    beginRun(h),
    { read: () => ({ elapsed, bpm: 120 }) },
    (name, d) => {
      const getter = registry.register(name, d);
      return () => {
        calls++;
        return getter();
      };
    },
    "run",
    { outputId },
    registry,
  );
  const get = api.parameters.define({
    id: "x",
    name: "X",
    min: 0,
    max: 1,
    default: 0.85,
    eligible: true,
    modulation: {
      source: "Audio",
      wave,
      dynamics,
      amount: 0.4,
      attack: 0,
      modId: "missing",
      reactId: "missing",
    },
  });
  const control = (op, extra = {}) =>
    previewInstrument(h, "run", { outputId, control: { op, id: "x", ...extra } }).telemetry;
  return {
    api,
    get,
    control,
    read: () => api.parameters.read("x"),
    calls: () => calls,
    dispose: () => beginRun(h),
    next(t) {
      elapsed = t;
      h.synth.a.fft[0] = 0;
      tickHydra(h, 1);
    },
  };
}
test("one sample both orders, unity fallbacks, clipping, immediate bypass, recall and isolation", () => {
  const a = host(),
    b = host("b");
  expect(a.get()).toBe(1);
  const r = a.read();
  expect(a.read()).toBe(r);
  expect(a.calls()).toBe(1);
  expect(r).toMatchObject({
    requested: 0.4,
    effective: 1,
    saturated: true,
    active: true,
    frame: 0,
  });
  expect(r.audioDelta).toBeCloseTo(0.15);
  expect(a.control("bypass", { bypass: true })).toMatchObject({
    manual: 0.85,
    effective: 0.85,
    delta: 0,
    requested: 0,
    audioDelta: 0,
    inactive: true,
    bypass: true,
  });
  expect(a.get()).toBe(0.85);
  expect(b.read().effective).toBe(1);
  a.control("bypass", { bypass: false });
  a.control("configure", {
    config: { source: "Free", wave: "Square", amount: 0.1, enabled: true },
  });
  expect(a.read().effective).toBeCloseTo(0.95);
  a.control("preset", { values: [["X", 0.1]], preset: {} });
  expect(a.read().manual).toBe(0.1);
  a.api.connect({ recall: () => ({ x: 0.3 }) });
  a.api.presets.recall({});
  expect(a.read().manual).toBe(0.3);
  expect(a.api.parameters.read("missing")).toBeUndefined();
  a.dispose();
  expect(a.read()).toBeUndefined();
  expect(a.get()).toBeUndefined();
  expect(b.get()).toBe(1);
});
test("Hit is sampled once, release advances only with ticks", () => {
  for (const dynamics of ["Direct", "Follower"]) {
    const h = host("a", "Hit", dynamics);
    const first = h.read();
    expect(first.delta).toBeGreaterThan(0);
    expect(h.get()).toBe(first.effective);
    expect(h.calls()).toBe(1);
    h.next(0.25);
    const after = h.read();
    expect(after.frame).toBe(1);
    expect(after.update).toBeGreaterThan(first.update);
    if (dynamics === "Direct") expect(after.delta).toBe(0);
    else {
      expect(after.delta).toBeGreaterThan(0);
      h.next(0.35);
      h.get();
      h.next(0.45);
      expect(h.read().delta).toBeLessThan(after.delta);
    }
  }
});
test("33 registered controls, 32 selectable destinations, 64 registry ceiling", () => {
  const h = host();
  const define = (i) =>
    h.api.parameters.define({
      name: "P" + i,
      id: "p" + i,
      min: 0,
      max: 1,
      default: 0,
      modulationEligible: i < 32,
    });
  for (let i = 1; i <= 32; i++) define(i);
  expect(h.api.parameters.describe()).toHaveLength(33);
  const list = h.control("list");
  expect(list).toHaveLength(32);
  for (const { id } of list) expect(h.control("read", { id })).toBeDefined();
  for (let i = 33; i <= 63; i++) define(i);
  expect(() => define(64)).toThrow(/64/);
});
test("selected output, atomic inheritance, owned reset and validation before save", () => {
  const store = {
    save(next) {
      this.data = next;
    },
    data: normalizeCollection(
      {
        version: 2,
        banks: [
          {
            id: "bank",
            bankIndex: 0,
            metadata: {
              biotech: {
                library: "biotech-profile-v1",
                defaults: {
                  parameters: { x: { template: "normalized", default: 0.5, reverse: true } },
                },
                profiles: { m: { parameters: { x: { power: 2, range: [0, 5] } } } },
                instruments: {
                  i: {
                    profile: "m",
                    parameters: { x: { reverse: false, range: [0, 2], initial: 0 } },
                  },
                },
              },
            },
            slots: [
              {
                slotIndex: 0,
                id: "s",
                code: "eA==",
                metadata: {
                  biotech: {
                    instrument: "i",
                    overrides: { parameters: { x: { description: "Scene" } } },
                  },
                  presets: [{ id: "p", parameters: { x: { initial: 1 } } }],
                },
              },
            ],
          },
        ],
      },
      false,
    ),
  };
  const doc = configuration(store, { getItem() {}, setItem() {}, removeItem() {} }, library).open(
    "bank",
    ["biotech", "instruments", "i"],
  );
  const location = { bank: 0, slot: 0 };
  const resolve = (id = "a") =>
    library.resolve(doc.validate().next, doc, location, {
      id,
      slot: location,
      presetId: id === "b" ? "p" : "initial",
    });
  expect(resolve("b").value.parameters.x.initial).toBe(1);
  expect(resolve().value.parameters.x).toEqual({
    template: "normalized",
    power: 2,
    range: [0, 2],
    initial: 0,
    reverse: false,
    description: "Scene",
  });
  const key = JSON.stringify(["parameters", "x", "range"]);
  expect(localPath(doc, resolve("b").owners['["parameters","x","initial"]'])).toBeUndefined();
  const original = doc.text;
  doc.edit(inheritedDraft(doc, resolve().owners[key]));
  expect(resolve().origins[key]).toBe("module");
  expect(resolve().value.parameters.x.range).toEqual([0, 5]);
  expect(store.data.banks[0].metadata.biotech.instruments.i.parameters.x.range).toEqual([0, 2]);
  for (const invalid of [
    "{",
    '{"profile":"gone"}',
    '{"parameters":{"x":{"template":"choice"}}}',
    '{"parameters":{"x":{"initial":0,"default":0}}}',
  ]) {
    doc.edit(invalid);
    expect(() => doc.save()).toThrow();
  }
  doc.edit(original);
  doc.edit(inheritedDraft(doc, resolve().owners[key]));
  doc.save();
  expect(store.data.banks[0].metadata.biotech.instruments.i.parameters.x.range).toBeUndefined();
});

test("masked ownership, implicit behavior and atomic MOD selection", () => {
  const meta = {
    bankId: "b",
    sceneId: "s",
    instrument: "i",
    bank: {
      biotech: {
        instruments: {
          i: {
            parameters: { x: { default: 0 } },
            modulation: { x: { source: "Free", wave: "Square", amount: 0.5 } },
          },
        },
      },
    },
    scene: {
      biotech: {
        overrides: { parameters: { x: { initial: 0 } }, modulation: { x: { enabled: false } } },
      },
    },
  };
  const info = resolveProfiles(meta);
  expect(info.value.modulation.x).toEqual({ enabled: false });
  expect(info.value.parameters.x.default).toBeUndefined();
  expect(info.origins['["parameters","x","power"]']).toBe("implicit");
  expect(info.value.parameters.x.power).toBe(1);
  const owner = info.masked.find((m) => m.field.at(-1) === "default").owner;
  const doc = { id: "b", path: [], text: JSON.stringify(meta.bank) };
  expect(JSON.parse(inheritedDraft(doc, owner)).biotech.instruments.i.parameters.x).toEqual({});
  expect(() => inheritedDraft({ ...doc, id: "s" }, owner)).toThrow();
  expect(() => inheritedDraft({ ...doc, text: "{}" }, owner)).toThrow();
});

test("resolved palette metadata keeps the name until a numeric preset overrides it", () => {
  const palette = { range: [0, 127], initial: "Solaris" };
  const preset = { parameters: { palette: { initial: 103 } } };
  const meta = {
    bankId: "b",
    sceneId: "s",
    instrument: "i",
    bank: { biotech: { instruments: { i: { parameters: { palette } } } } },
    scene: { presets: [preset] },
  };
  expect(resolveProfiles(meta).value.parameters.palette.initial).toBe("Solaris");
  expect(resolveProfiles({ ...meta, preset }).value.parameters.palette.initial).toBe(103);
  expect(palette.initial).toBe("Solaris");
});
