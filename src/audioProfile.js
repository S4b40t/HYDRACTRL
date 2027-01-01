import { copyBandRanges } from "./spectralRanges.ts";
export const names = ["Low", "Mid", "High", "Total"];
export const shared = [
  [30, 150],
  [250, 2000],
  [4000, 12000],
  [30, 16000],
];
export const profiles = ["Hydra Classic", "Shared Spectrum", "Custom"];
export function profileConfig(value) {
  if (value === null) return null;
  if (!profiles.includes(value?.profile)) throw RangeError("Unknown analyzer profile");
  return value.profile === "Custom"
    ? { profile: value.profile, ranges: copyBandRanges(value.ranges) }
    : { profile: value.profile };
}
export function compatibility(config, expected) {
  if (expected == null) return "";
  if (!profiles.includes(expected)) return "Unsupported Collection profile";
  return expected === (config?.profile ?? profiles[0]) ? "" : "Profile mismatch";
}
