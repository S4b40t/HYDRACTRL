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
import { openCollection } from "./collection.js";
import { modLayer, saveDefinition } from "./modSave.js";
import { rack } from "./modulationRack.js";
import { capture, resolvePreset } from "./presets.js";
for (const scope of ["Instrument", "Scene", "Shared Profile", "Preset"])
  test(scope + " saves the full definition independently of performance state", () => {
    const current = fixture(),
      slot = current.banks[0].slots[0];
    const lane = {
      slot: { bank: 0, slot: 0 },
      running: { metadata: { sceneId: slot.id } },
      presetId: "p1",
    };
    slot.metadata.presets = [{ id: "p1", name: "One", values: { amount: 0.9 } }];
    const config = {
      enabled: false,
      source: "Audio",
      wave: "Energy",
      band: "Total",
      amount: -0.4,
      dynamics: "Spring",
      sensitivity: 2,
      threshold: 0.2,
      attack: 0.1,
      release: 0.2,
      direction: "Lower",
      policy: "Clamp",
      curve: 2,
    };
    const target = { id: "radius", config };
    const { data } = saveDefinition(current, lane, scope, target, config);
    const db = new Map(),
      storage = { getItem: (k) => db.get(k) ?? null, setItem: (k, v) => db.set(k, v) };
    openCollection(storage).save(data);
    const next = normalizeCollection(JSON.parse(JSON.stringify(openCollection(storage).data)));
    expect(modLayer(next, lane, scope).modulation.radius).toEqual(config);
    expect(next.banks[0].slots[0].metadata.presets[0].values).toEqual({ amount: 0.9 });
    expect(
      modLayer(saveDefinition(next, lane, scope, target, config, true).data, lane, scope).modulation
        .radius,
    ).toBeUndefined();
    expect(modLayer(current, lane, scope)?.modulation).toBeUndefined();
  });
test("dedicated live values use one signed depth and ordinary presets", () => {
  const d = { id: "level", name: "MOD", min: 0, max: 1, default: 0.8, eligible: true };
  const p = createParameterMappings({ read: () => new Map(), onChange: () => {} });
  p.activate("run", {}, [d]);
  const host = rack({ read: () => ({ elapsed: 1, bpm: 120 }) }, { fft: [1] }, {});
  host.define(d, () => p.getValue("MOD"));
  host.define({ ...d, id: "react", name: "REACT" }, () => 0);
  const config = { source: "Free", wave: "Square", period: 4, amount: -0.4, modId: "level" };
  const get = host.define(
    { ...d, id: "radius", name: "Radius", modId: "other", modulation: config },
    () => 0.8,
  );
  expect(host.control({ op: "list" })[0].amountControl).toBe("MOD");
  const saved = capture([d], p.snapshot());
  for (let i = 1; i <= 50; i++) {
    p.setValue("MOD", i / 100);
    expect(get()).toBeCloseTo(0.8 - (0.4 * i) / 100);
  }
  p.recall(resolvePreset([d], saved));
  expect(get()).toBeCloseTo(0.48);
  expect(host.control({ op: "read", id: "radius" }).processors).toBe(1);
});
