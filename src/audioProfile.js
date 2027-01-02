import { copyBandRanges } from "./spectralRanges.ts";
export const names = ["Low", "Mid", "High", "Total"];
export const shared = [
  [30, 150],
  [250, 2000],
  [4000, 12000],
  [30, 16000],
];
export const profiles = ["Hydra Classic", "Shared Spectrum", "Custom"];
export const defaultDb = Object.freeze({ floorDb: -54, ceilingDb: -12 });
export function validateDb({ floorDb, ceilingDb }) {
  if (
    !Number.isFinite(floorDb) ||
    !Number.isFinite(ceilingDb) ||
    floorDb < -120 ||
    ceilingDb > 12 ||
    floorDb >= ceilingDb
  )
    throw RangeError("Use −120 to +12 dBFS with Floor below Ceiling");
  return { floorDb, ceilingDb };
}
export function profileConfig(value) {
  if (value === null) return null;
  if (!profiles.includes(value?.profile)) throw RangeError("Unknown analyzer profile");
  if (
    value.profile === profiles[1] ||
    (value.profile === profiles[2] && value.normalization === "fixedDb")
  ) {
    const next = { profile: value.profile };
    if (value.profile === profiles[2])
      Object.assign(next, { ranges: copyBandRanges(value.ranges), normalization: "fixedDb" });
    if ("floorDb" in value || "ceilingDb" in value) Object.assign(next, validateDb(value));
    return next;
  }
  return value.profile === "Custom"
    ? { profile: value.profile, ranges: copyBandRanges(value.ranges) }
    : { profile: value.profile };
}
export function compatibility(config, expected) {
  if (expected == null) return "";
  if (!profiles.includes(expected)) return "Unsupported Collection profile";
  return expected === (config?.profile ?? profiles[0]) ? "" : "Profile mismatch";
}
