import { expect, test } from "bun:test";
import { normalizeCollection } from "./collection.js";
import { configuration, resolveLayers, searchMetadata } from "./configuration.js";
test("C1 C2 nested transaction, escaped duplicate recovery, stale revision", () => {
  const store = {
    data: normalizeCollection({ version: 1, banks: [], metadata: { x: { a: 1 }, z: true } }),
    save(d) {
      this.data = d;
    },
  };
  const map = new Map(),
    storage = {
      getItem: (k) => map.get(k),
      setItem: (k, v) => map.set(k, v),
      removeItem: (k) => map.delete(k),
    };
  const open = () => configuration(store, storage).open("collection", ["x"]);
  const d = open();
  d.edit('{"a":1,"\\u0061":2}');
  expect(() => open().validate()).toThrow("Duplicate");
  d.edit('{"a":2}');
  const other = open();
  d.validate();
  expect(store.data.metadata.x.a).toBe(1);
  d.save();
  expect(store.data.metadata).toEqual({ x: { a: 2 }, z: true });
  expect(() => other.save()).toThrow("Stale");
  expect(searchMetadata(store.data, "2", "", "x").length).toBe(1);
});
test("C3 inheritance", () => {
  const resolve = (over) =>
    resolveLayers(["template", { zoom: 1.5 }], ["instrument", { zoom: 1.8 }], ["scene", over]);
  expect(resolve({ zoom: 2.4 }).value.zoom).toBe(2.4);
  expect(resolve({}).origins['["zoom"]']).toBe("instrument");
  expect(resolve({}).value.zoom).toBe(1.8);
});
