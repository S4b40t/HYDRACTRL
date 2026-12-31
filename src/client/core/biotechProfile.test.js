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
