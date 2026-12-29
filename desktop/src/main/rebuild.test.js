import { expect, test } from "bun:test";
import { bounded, rebuildRenderer } from "./rebuild.js";
const draft = {
  outputId: "a",
  sketch: { setup: "", main: "", metadata: { outputId: "a" }, parameterRun: "abc" },
};
function fixture(block = "", stale = false) {
  let stopped = false,
    generation;
  const gate = Promise.withResolvers();
  const reached = Promise.withResolvers();
  const counts = { stop: 0, start: 0, run: 0, cancel: 0 };
  async function wait(stage) {
    if (block === stage) {
      reached.resolve();
      await gate.promise;
    }
  }
  const old = {
    isDestroyed: () => stopped,
    async executeJavaScript(code) {
      if (code.includes(".shutdown(")) await wait("shutdown");
      return true;
    },
  };
  const next = {
    async executeJavaScript(code) {
      if (code.includes(".rebuild(")) {
        counts.run++;
        await wait("compile");
        return { success: true, generation: stale ? "stale" : generation };
      }
      await wait("handshake");
      return true;
    },
  };
  const manager = {
    getPrimaryContents: () => (stopped ? next : old),
    getStatus: () => ({ state: "running" }),
    stop() {
      counts.stop++;
      stopped = true;
    },
    start(id) {
      counts.start++;
      generation = id;
      return true;
    },
    cancelRebuild() {
      counts.cancel++;
    },
  };
  return { manager, gate, reached, counts, run: () => rebuildRenderer(manager, draft, () => true) };
}
for (const stage of ["shutdown", "handshake", "compile"])
  test("one cold run during " + stage, async () => {
    const f = fixture(stage);
    const first = f.run();
    await f.reached.promise;
    await expect(f.run()).rejects.toThrow("Already");
    f.gate.resolve();
    expect((await first).success).toBe(true);
    expect(f.counts).toEqual({ stop: 1, start: 1, run: 1, cancel: 0 });
    expect(f.manager.rebuilding).toBe(false);
  });
test("cancel and unavailable primary preserve original", async () => {
  const f = fixture();
  await expect(rebuildRenderer(null, draft, () => true)).rejects.toThrow("Start");
  expect(await rebuildRenderer(f.manager, draft, () => false)).toEqual({ cancelled: true });
  expect(f.counts.stop).toBe(0);
});
test("stale result quarantines without retry", async () => {
  const f = fixture("", true);
  await expect(f.run()).rejects.toThrow("stale");
  expect(f.counts).toEqual({ stop: 1, start: 1, run: 1, cancel: 1 });
});
for (const stage of ["Startup", "Shutdown"])
  test(stage + " timeout", async () => {
    await expect(bounded(stage, () => new Promise(() => {}), 5)).rejects.toThrow(
      stage + ": timed out",
    );
  });
