import { expect, test } from "bun:test";
import { controlKey, createMomentaryTargets } from "./midiControls.js";
import { buildOutputSocketUrl, outputSocketPath } from "./outputProtocol.js";
import { createPerformanceContexts } from "./performanceContexts.js";

function fixture() {
  const data = new Map();
  const updates = [];
  const control = { type: "cc", channel: 0, number: 21 };
  const storage = {
    getJSON: (key) => data.get(key),
    setJSON: (key, value) => data.set(key, structuredClone(value)),
  };
  const config = {
    storage,
    mappings: { read: () => new Map([["Depth", control]]), write: () => true },
    onParameters: (id, value) => updates.push({ id, value }),
  };
  return { config, updates, control };
}

test("same slot has independent values and pickup seeds from the physical fader", () => {
  const { config, updates, control } = fixture();
  const performance = createPerformanceContexts(config);
  const def = { name: "Depth", min: 0, max: 1, default: 0.5 };
  const a = performance.get("a");
  const b = performance.get("b");
  a.parameters.activate("run-a", { bank: 1, slot: 3 }, [def]);
  b.parameters.activate("run-b", { bank: 1, slot: 3 }, [def]);
  performance.parameters.dispatch({ ...control, value: 64 });
  performance.parameters.dispatch({ ...control, value: 100 });

  performance.physical.set(controlKey(control), 100);
  performance.focus("b");
  performance.parameters.dispatch(
    { ...control, value: 10 },
    performance.physical.get(controlKey(control)),
  );
  expect(b.parameters.snapshot().values[0][1]).toBe(0.5);
  performance.parameters.dispatch({ ...control, value: 4 });
  expect(b.parameters.snapshot().values[0][1]).toBeLessThan(0.5);
  expect(a.parameters.snapshot().values[0][1]).toBeCloseTo(100 / 127);
  expect(updates.map((update) => update.id)).toEqual(["a", "b"]);
});

test("recalling a scene seeds pickup from the last CC instead of the focus-time CC", () => {
  const { config, control } = fixture();
  const performance = createPerformanceContexts(config);
  const key = controlKey(control);
  const lane = performance.get("b");
  const def = { name: "Depth", min: 0, max: 1, default: 0.65 };
  const send = (value) => {
    const previous = performance.physical.get(key);
    performance.physical.set(key, value);
    performance.parameters.dispatch({ ...control, value }, previous);
  };
  performance.physical.set(key, 110);
  performance.focus("b");
  lane.parameters.activate("first", { bank: 0, slot: 1 }, [{ ...def, default: 0.15 }]);
  send(20);
  send(24);
  lane.parameters.activate("second", { bank: 0, slot: 2 }, [def]);
  send(34);
  send(45);
  expect(lane.parameters.snapshot().values[0][1]).toBe(def.default);
  send(83);
  send(100);
  expect(lane.parameters.snapshot().values[0][1]).toBeCloseTo(100 / 127);
});

test("a context restores its own running sketch, selection and values", () => {
  const { config, control } = fixture();
  const performance = createPerformanceContexts(config);
  const b = performance.get("b");
  b.running = { setup: "", main: "osc().out()", parameterRun: "saved-b" };
  b.slot = { bank: 1, slot: 2 };
  b.definitions = [{ name: "Depth", min: 0, max: 1, default: 0.5 }];
  b.editor = { main: "draft", setup: "setup", selection: { anchor: 0, head: 3 } };
  b.parameters.activate("saved-b", b.slot, b.definitions);
  b.parameters.dispatch({ ...control, value: 64 });
  b.parameters.dispatch({ ...control, value: 93 });
  performance.save(b);
  const reopened = createPerformanceContexts(config);
  expect(reopened.get("b").editor).toEqual(b.editor);
  expect(reopened.get("b").running).toEqual(b.running);
  expect(reopened.get("b").parameters.snapshot()).toEqual(b.parameters.snapshot());
  expect(reopened.get("a").running).toBeNull();
});

test("a momentary release is addressed to the context that got the press", () => {
  let id = "a";
  const targets = createMomentaryTargets(() => id);
  expect(targets.press("xy")).toBe("a");
  id = "b";
  expect(targets.press("xy")).toBe("a");
  expect(targets.release("xy")).toBe("a");
  expect(targets.release("xy")).toBeUndefined();
  expect(targets.press("xy")).toBe("b");
});

test("A keeps the legacy WebSocket address while B uses the addressed endpoint", () => {
  const host = { protocol: "http:", host: "127.0.0.1:43129" };
  expect(buildOutputSocketUrl(host, outputSocketPath("a"))).toBe("ws://127.0.0.1:43129/ws/output");
  expect(buildOutputSocketUrl(host, outputSocketPath("b"))).toBe(
    "ws://127.0.0.1:43129/ws/output/b",
  );
});

test("E4 latest manual values and custom hues restart per output without gestures", () => {
  const { config } = fixture(),
    contexts = createPerformanceContexts(config);
  for (const id of ["a", "b"]) {
    const l = contexts.get(id);
    l.running = { parameterRun: id };
    l.slot = { bank: 0, slot: 0 };
    l.presetId = id + "-saved";
    l.definitions = [
      { name: "Depth", min: 0, max: 1, default: 0.2 },
      { name: "Pulse", kind: "momentary", min: 0, max: 1, default: 0 },
    ];
    l.parameters.activate(id, l.slot, l.definitions, [], { kind: "phosphor" });
    l.parameters.recall({
      values: [
        ["Depth", id === "a" ? 0.8 : 0.4],
        ["Pulse", 1],
      ],
      customHues: [1, 2, 3],
    });
    contexts.save(l);
  }
  const restored = createPerformanceContexts(config);
  for (const id of ["a", "b"]) {
    const lane = restored.get(id);
    expect(lane.presetId).toBe(id + "-saved");
    expect(lane.parameters.snapshot()).toMatchObject({
      customHues: [1, 2, 3],
      values: [
        ["Depth", id === "a" ? 0.8 : 0.4],
        ["Pulse", 0],
      ],
    });
    expect(lane.parameters.pickup("Depth")).toBe("Waiting for pickup");
  }
});
