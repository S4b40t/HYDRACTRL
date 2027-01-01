import { expect, test } from "bun:test";
import Factory from "../../../node_modules/hydra-synth/src/generator-factory.js";
import { beginRun, retireRenderer, serialize } from "./lifecycle.js";
import { capture, resolvePreset } from "./presets.js";
import { checkedFrame, validateDraft } from "./rebuild.js";
import { executed, failed, setupStatus } from "./setupExecution.js";

for (const type of ["src", "color"])
  test(type + " dedup, conflict, isolation and replacement", () => {
    const create = () => ({ synth: new Factory({}) });
    const register = (h, n) =>
      beginRun(h).setFunction({
        type,
        name: "testCold",
        inputs: [],
        glsl: "return vec4(" + n + ".);",
      });
    const method = (h) =>
      (type === "src" ? h.synth.generators : h.synth.sourceClass.prototype).testCold;
    const b = create();
    register(b, 1);
    const other = method(b);
    for (let i = 0; i < 20; i++) {
      const a = create();
      register(a, i);
      const original = method(a);
      expect(typeof original).toBe("function");
      register(a, i);
      expect(method(a)).toBe(original);
      expect(() => register(a, i + 1)).toThrow("Conflicting GLSL");
      expect(method(b)).toBe(other);
      const scope = beginRun(create());
      const def = { name: "bad", type, inputs: [], glsl: "return vec4(0.);" };
      scope.setFunction({ ...def });
      expect(() => scope.setFunction({ ...def, glsl: "different" })).toThrow("Conflicting GLSL");
    }
  });
test("independent execution snapshots and live parameter restoration", () => {
  const a = {},
    b = {};
  executed(a, "left");
  executed(b, "right");
  expect(setupStatus(a, "left!")).toBe("Modified since execution");
  expect(setupStatus(b, "right")).toBe("Current");
  const state = {
    values: [
      ["Old", 0.7],
      ["Missing", 2],
      ["Changed", 3],
    ],
    customHues: [0.1, 0.2, 0.3],
  };
  const def = {
    name: "Old",
    id: "stable",
    kind: "continuous",
    unit: "%",
    default: 0,
    min: 0,
    max: 1,
  };
  const live = capture(
    [def, { ...def, name: "Missing", id: "missing" }, { ...def, name: "Changed", id: "changed" }],
    state,
  );
  const result = resolvePreset(
    [
      { ...def, name: "New" },
      { ...def, name: "Changed", id: "changed", unit: "Hz" },
    ],
    live,
  );
  expect(result.values).toEqual([
    ["New", 0.7],
    ["Changed", 0],
  ]);
  expect(result.customHues).toEqual(state.customHues);
  expect(result.warnings).toEqual(["changed incompatible", "missing unresolved"]);
});
test("setup status is independent of shared text, failure, focus and newer edits", () => {
  const a = {},
    b = {};
  expect(setupStatus(a, "")).toBe("Not executed");
  for (const lane of [a, b]) executed(lane, "one");
  for (const lane of [a, b]) expect(setupStatus(lane, "two")).toBe("Modified since execution");
  a.rebuilding = true;
  expect(setupStatus(a, "two")).toBe("Rebuilding");
  executed(a, "two");
  a.rebuilding = false;
  expect(setupStatus(a, "three")).toBe("Modified since execution");
  expect(setupStatus(a, "two")).toBe("Current");
  expect(setupStatus(b, "one")).toBe("Current");
  failed(b, "three");
  expect(setupStatus(b, "three")).toBe("Failed");
  expect(setupStatus(b, "one")).toBe("Current");
  failed(a, "three", true);
  expect(setupStatus(a, "two")).toContain("Rebuild failed");
  executed(a, "three");
  expect(setupStatus(a, "three")).toBe("Current");
});
test("preflight validates target and syntax without evaluating unused GLSL", () => {
  const draft = {
    outputId: "a",
    live: { values: {} },
    audio: {},
    sketch: {
      metadata: { outputId: "a" },
      parameterRun: "x",
      setup: "setFunction({glsl:'invalid'})",
      main: "osc().out()",
    },
  };
  expect(validateDraft(draft, "a")).toBe(true);
  expect(validateDraft(draft, "b")).not.toBe(true);
  draft.sketch.main = "(";
  expect(validateDraft(draft, "a")).not.toBe(true);
});
test("caught compilation and deferred draw errors fail, unused code does not", async () => {
  const o = {
    render() {
      throw Error("compile");
    },
    tick() {},
  };
  const h = { o: [o] };
  const ok = () => ({ success: true });
  await expect(
    checkedFrame(
      h,
      () => {
        try {
          o.render();
        } catch {}
        return ok();
      },
      () => o.tick(),
    ),
  ).rejects.toThrow("compile");
  await expect(checkedFrame(h, ok, () => {})).rejects.toThrow("No new");
  expect(await checkedFrame(h, ok, () => o.tick())).toEqual(ok());
  o.tick = () => {
    throw Error("deferred");
  };
  await expect(checkedFrame(h, ok, () => o.tick())).rejects.toThrow("deferred");
});
test("retirement cancels queued work and releases owned resources once", async () => {
  let disposed = 0,
    tracks = 0;
  const h = {
    s: [
      {
        src: {
          srcObject: {
            getTracks: () => [
              {
                stop() {
                  tracks++;
                },
              },
            ],
          },
        },
      },
    ],
  };
  beginRun(h).runtime.onDispose(() => disposed++);
  const next = serialize(h, () => disposed++);
  retireRenderer(h);
  retireRenderer(h);
  await expect(next).rejects.toThrow("retired");
  expect([disposed, tracks]).toEqual([1, 1]);
});
