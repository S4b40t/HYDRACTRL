import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import source from "../../../vendor/biotech/source.json";
import { profile } from "./biotechProfile.js";

test("vendored Biotech profile matches the source pin without an upstream checkout", () => {
  const bytes = readFileSync(
    new URL("../../../vendor/biotech/biotech-profile-v1.mjs", import.meta.url),
  );
  expect(source.commit).toMatch(/^[a-f0-9]{40}$/);
  expect(createHash("sha256").update(bytes).digest("hex")).toBe(source.sha256);
});

test("profile v1 exposes host behavior, acquisition, sampling and explicit provenance", () => {
  const { plan, origin, spec } = profile({
    defaults: { template: "normalized", default: 0 },
    module: { range: [0, 4], power: 2 },
    instrument: { reverse: true },
    scene: { reverse: false },
    preset: { initial: 1 },
  });
  expect(origin).toEqual({
    template: "defaults",
    range: "module",
    power: "module",
    reverse: "scene",
    initial: "preset",
  });
  expect(spec).not.toHaveProperty("default");
  expect(plan.acquisition.default).toBe(0.5);
  expect(plan.sample(0.5)()).toBe(1);
  const implicit = profile({ defaults: { template: "bipolar" } });
  expect(implicit.plan.behavior).toMatchObject({
    range: [-1, 1],
    deadband: 4,
    power: 1,
    reverse: false,
  });
  expect(implicit.origin).toEqual({ template: "defaults" });
  expect(Object.isFrozen(implicit.plan.behavior.range)).toBe(true);
  expect(() =>
    profile({ module: { template: "choice" }, instrument: { template: "normalized" } }),
  ).toThrow();
});

test("named palette defaults preserve authored metadata and physical addresses", () => {
  const names = [
    "Venom",
    "Bioluminescence",
    "Copper",
    "Amber",
    "Abyss",
    "Glacier",
    "Ember",
    "Nocturne",
    "CGA 01",
    "CGA 02",
    "CGA 03",
    "DOS Shell",
    "EGA",
    "VGA",
    "Cybernetic",
    "Ultraviolet",
    "Commodore 64",
    "ZX Spectrum",
    "Apple II",
    "Amstrad CPC",
    "Workbench",
    "Mycelium",
    "Desert",
    "Iridescence",
    "Acid",
    "Solaris",
    "Aurora",
    "Spectrum",
    "Raster",
    "Copperlist",
    "Plasma",
    "Vector",
  ];
  const palette = (initial) => profile({ module: { range: [0, 127], initial } });
  expect(names).toHaveLength(32);
  names.forEach((name, index) => {
    const { plan, spec } = palette(name);
    expect(spec.initial).toBe(name);
    expect(plan.acquisition.default * 127).toBe(index * 4);
  });
  const { plan } = palette("Solaris");
  expect(plan.acquisition.default * 127).toBe(100);
  for (let cc = 0; cc < 128; cc++) {
    expect(plan.sample(cc / 127)()).toBe(cc);
    expect(palette(cc).spec.initial).toBe(cc);
  }
  for (const invalid of ["solariss", "solaris", "100", ""]) {
    expect(() => palette(invalid)).toThrow();
  }
});
