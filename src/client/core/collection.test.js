import { expect, test } from "bun:test";
import {
  collectionKey,
  decode,
  normalizeCollection,
  openCollection,
  strictJSON,
  transfer,
} from "./collection.js";
import { createParameterMappings } from "./parameterMappings.js";
const code = btoa(encodeURIComponent("// 🌊 á"));
const binding = { type: "cc", channel: 0, number: 7 };
const fixture = () =>
  normalizeCollection({
    version: 1,
    metadata: { x: { a: [1] } },
    banks: [
      { bankIndex: 0, metadata: { name: "empty" }, slots: [] },
      {
        bankIndex: 3,
        metadata: { biotech: { version: 1, instruments: { a: { n: 1 } } } },
        slots: [
          {
            slotIndex: 15,
            code,
            thumbnail: "data:image/png;base64,AA==",
            metadata: { biotech: { instrument: "a" }, presets: [{}] },
            midi: [["AR", binding]],
          },
        ],
      },
    ],
  });
test("A1 A2 atomic restart and alias", () => {
  const map = new Map(),
    store = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
  const c = openCollection(store);
  c.save(fixture());
  const before = structuredClone(c.data);
  for (let i = 0; i < 2; i++) c.save(strictJSON(map.get(collectionKey)));
  expect(openCollection(store).data).toEqual(before);
  c.clearSlots("thumbnails");
  Reflect.deleteProperty(before.banks[3].slots[0], "thumbnail");
  expect(c.data).toEqual(before);
  expect(decode(code)).toBe("// 🌊 á");
  const m = createParameterMappings({ read: () => new Map(c.data.banks[3].slots[0].midi) });
  m.activate("r", {}, [{ name: "MOD", min: 0, max: 1, default: 0 }]);
  expect(m.rows()[0].binding).toEqual(binding);
  const midi = createParameterMappings({ read: () => new Map([["AR", binding]]), onChange() {} });
  midi.activate("r", {}, [{ name: "MOD", min: 0, max: 1, default: 0, takeover: false }]);
  midi.dispatch({ ...binding, value: 127 });
  expect(midi.getValue("MOD")).toBe(1);
});
test("A3 identities and conflicts", () => {
  const a = fixture(),
    s = a.banks[3].slots[0];
  const b = transfer(a, a, 3, 0, [[15, 1]]);
  expect(b.banks[0].slots[0].metadata.presets[0].id).not.toBe(s.metadata.presets[0].id);
  expect(transfer(a, a, 3, 0, [[15, 1]], "move").banks[0].slots[0].id).toBe(s.id);
  b.banks[0].metadata.biotech.instruments.a.n = 3;
  expect(() => transfer(b, a, 3, 0, [[15, 2]])).toThrow("conflict");
  expect(transfer(b, fixture(), 3, 0, [], "replace").banks[3]).toEqual(a.banks[3]);
});
test("A4 preflight, stale and failed commit", () => {
  let raw = JSON.stringify(fixture());
  const store = {
    getItem: () => raw,
    setItem: () => {
      throw Error("quota");
    },
  };
  const c = openCollection(store);
  for (const mutate of [
    (d) => d.version++,
    (d) => {
      d.banks[3].slots[0].code = "!";
    },
    (d) => {
      d.banks[1].id = d.banks[0].id;
    },
  ]) {
    const d = fixture();
    mutate(d);
    expect(() => c.save(d)).toThrow();
  }
  expect(() => c.save(fixture())).toThrow("quota");
  expect(openCollection(store).data).toEqual(c.data);
  raw = JSON.stringify(fixture());
  expect(() => c.save(fixture())).toThrow("changed");
});
test("A3 transitive local dependencies and reference remap", () => {
  const c = fixture(),
    src = c.banks[3],
    s = src.slots[0];
  src.metadata.biotech.instruments.a.dependencies = ["b"];
  expect(() => normalizeCollection(c)).toThrow("dependency");
  src.metadata.biotech.instruments.b = { x: 3 };
  s.metadata.presets[0].sceneId = s.id;
  const copied = transfer(c, c, 3, 0, [[15, 2]]).banks[0];
  expect(copied.slots[0].metadata.presets[0].sceneId).toBe(copied.slots[0].id);
  expect(copied.metadata.biotech.instruments.b.x).toBe(3);
});
test("stable ID priority, unique alias and fallback MIDI mapping", () => {
  const d = {
    name: "Level MOD",
    aliases: ["Amount"],
    id: "gain",
    defaultMapping: binding,
    min: 0,
    max: 1,
    default: 0,
  };
  const cc = (n) => ({ ...binding, number: n });
  for (const [saved, number] of [
    [
      [
        ["gain", cc(8)],
        ["Amount", cc(9)],
        ["Level MOD", cc(10)],
      ],
      8,
    ],
    [[["Amount", cc(9)]], 9],
    [[], 7],
  ]) {
    const m = createParameterMappings({ read: () => new Map(saved) });
    m.activate("r", {}, [d]);
    expect(m.rows()[0].binding.number).toBe(number);
  }
});
