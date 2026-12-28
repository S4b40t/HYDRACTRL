import { expect, test } from "bun:test";
import fixture from "../../../docs/Specimen-01.json";
import { parseIncomingMessage } from "../../server/outputHub.ts";
import { decode, normalizeCollection } from "./collection.js";
import { associated, configuration } from "./configuration.js";
import { instrumentFor } from "./instrument.js";
import { library, previewRequest, snapshot } from "./library.js";
import "./specimen.js";
import { executeSketch } from "./sketchRunner.js";
function renderer() {
  const chain = new Proxy({}, { get: () => () => chain });
  return { hush() {}, osc: () => chain, src: () => chain };
}
test("M4 two scenes, isolated preview over validated wire, persistence and disposal", async () => {
  const original = globalThis.o0;
  globalThis.o0 = {};
  const store = {
    data: normalizeCollection(fixture),
    save(next) {
      this.data = next;
    },
  };
  const a = renderer(),
    b = renderer();
  const run = (h, slot, id) =>
    executeSketch(h, {
      metadata: snapshot(store.data, { bank: 0, slot }, id),
      parameterRun: id,
      main: decode(store.data.banks[0].slots[slot].code),
    });
  try {
    for (const result of [await run(a, 0, "a"), await run(b, 1, "b")])
      expect(result.success).toBe(true);
    const A = instrumentFor(a),
      B = instrumentFor(b);
    expect(B.modulation.monitor().zoom).toBe(2.4);
    const invalid = structuredClone(A.metadata.snapshot());
    invalid.bank.biotech.instruments.iris.damping = -1;
    expect(
      (await executeSketch(a, { metadata: invalid, main: "throw Error('should never execute')" }))
        .success,
    ).toBe(false);
    expect(A.runtime.isActive()).toBe(true);
    expect(Object.isFrozen(A.metadata.snapshot().bank.biotech.instruments)).toBe(true);
    const slot = { bank: 0, slot: 0 };
    const doc = configuration(store, { getItem() {}, setItem() {}, removeItem() {} }, library).open(
      ...associated(store.data, slot),
    );
    doc.edit('{"zoom":1.8,"damping":0.32}');
    const request = previewRequest(doc.validate().next, doc, {
      id: "a",
      slot,
      running: { parameterRun: "a" },
    });
    const msg = parseIncomingMessage({ ...request, type: "run", id: "test" });
    expect(msg.preview).toBe(true);
    expect((await executeSketch(a, msg)).success).toBe(true);
    expect(A.modulation.monitor().damping).toBe(0.32);
    expect((await executeSketch(b, msg)).success).toBe(false);
    expect(
      (await executeSketch(a, { ...msg, metadata: { ...msg.metadata, outputId: "b" } })).success,
    ).toBe(false);
    doc.save();
    expect(B.modulation.monitor().damping).toBe(0.65);
    expect(A.presets.recall(fixture.banks[0].slots[0].metadata.presets[0].values)).toBe(true);
    expect(A.presets.capture().zoom).toBe(1.1);
    const stale = A.runtime.guard(() => true);
    await run(a, 0, "a");
    expect(stale()).toBeUndefined();
    expect(instrumentFor(a).modulation.monitor().damping).toBe(0.32);
    expect(B.runtime.isActive()).toBe(true);
  } finally {
    globalThis.o0 = original;
  }
});
