import { expect, test } from "bun:test";
import { normalizeCollection, transfer } from "./collection.js";
import { indicator } from "./modPerformance.js";
import { intensity } from "./modulation.js";
import { createParameterMappings } from "./parameterMappings.js";
const cc = { type: "cc", channel: 0, number: 42 };
const empty = () => normalizeCollection({ version: 1, banks: [] });
function fixture() {
  const src = empty();
  src.metadata.biotech = { controls: { amount: cc, unused: cc } };
  const bank = src.banks[0];
  bank.metadata.biotech = {
    library: "biotech-profile-v1",
    profiles: { p: { parameters: {} } },
    modules: { body: [{ slot: "radius", modSlot: "amount", modulated: true }], unused: [] },
    controls: { radius: { ...cc, number: 12 } },
    instruments: {
      a: { modules: ["body"], profile: "p", dependencies: ["b"] },
      b: { modules: ["body"] },
    },
  };
  bank.slots = ["a", "b"].map((instrument, slotIndex) => ({
    id: crypto.randomUUID(),
    slotIndex,
    metadata: { biotech: { instrument } },
    code: btoa("osc()"),
  }));
  return src;
}
test("shared closure, inherited controller, compatible reuse and round trip", () => {
  const src = fixture();
  const result = transfer(empty(), src, 0, 0, [
    [0, 0],
    [1, 1],
  ]);
  const bio = result.banks[0].metadata.biotech;
  expect(Object.keys(bio.modules)).toEqual(["body"]);
  expect(bio.controls.amount).toEqual(cc);
  expect(bio.controls.unused).toBeUndefined();
  expect(transfer(result, src, 0, 0, [[0, 2]]).banks[0].metadata.biotech).toEqual(bio);
  expect(normalizeCollection(JSON.parse(JSON.stringify(result)))).toEqual(result);
  expect(
    transfer(empty(), src, 0, 1, [], "replace").banks[1].metadata.biotech.controls.amount,
  ).toEqual(cc);
});
for (const [section, key] of [
  ["controls", "amount"],
  ["modules", "body"],
  ["profiles", "p"],
])
  test("atomic conflict " + section, () => {
    const src = fixture(),
      dest = empty();
    dest.banks[0].metadata.biotech = { [section]: { [key]: { other: true } } };
    const before = structuredClone(dest);
    expect(() => transfer(dest, src, 0, 0, [[0, 0]])).toThrow(section);
    expect(dest).toEqual(before);
  });
test("live dedicated values, crossing, recall, assignment and direct takeover", () => {
  const p = createParameterMappings({
    read: () => new Map(),
    write: () => true,
    onChange: () => {},
  });
  const name = "Radius MOD";
  p.activate(
    "run",
    {},
    [name, "Palette Shift MOD", "Direct"].map((n) => ({
      name: n,
      min: 0,
      max: 1,
      default: 0.8,
      takeover: n !== "Direct",
    })),
  );
  p.setValue("Palette Shift MOD", 0.4);
  expect(p.snapshot().values[1][1]).toBe(0.4);
  expect(p.pickup(name)).toBe("Unmapped");
  p.assign(name, cc);
  expect(p.assign("Direct", cc)).toContain("Already assigned");
  const move = (value) => p.dispatch({ ...cc, value });
  move(102);
  move(103);
  expect(p.pickup(name)).toBe("Picked up");
  p.setValue(name, 0.2);
  move(90);
  move(30);
  expect(p.getValue(name)).toBe(0.2);
  move(22);
  move(10);
  expect(p.getValue(name)).toBeLessThan(0.2);
  p.recall({ values: [[name, 0.7]] });
  expect(p.pickup(name)).toBe("Waiting for pickup");
  move(89);
  p.assign(name, { ...cc, number: 43 });
  expect(p.pickup(name)).toBe("Waiting for pickup");
  p.assign("Direct", cc);
  expect(p.pickup("Direct")).toBe("Picked up");
  for (let i = 62; i <= 65; i++) expect(intensity(i, true)).toBe(0);
  expect(new Set(["Unmapped", "Picked up", "Waiting for pickup"].map(indicator)).size).toBe(3);
});
