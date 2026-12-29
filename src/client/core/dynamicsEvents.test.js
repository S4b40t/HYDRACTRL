import { expect, test } from "bun:test";
import { followerDuration } from "./followerDuration.js";
import { processor } from "./modulation.js";
const make = (options) =>
  processor({ min: 0, max: 1 }, { source: "Audio", wave: "Hit", dynamics: "Spring", ...options });
function trace(options, parts) {
  const p = make(options),
    samples = [];
  p(0, { elapsed: -(1 - parts.at(-1)) / 30 }, [0]);
  for (let i = 0; i < 30; i++)
    for (const part of parts) {
      const t = (i + part) / 30;
      const x = p(0, { elapsed: t }, [1]).response;
      expect(p(0, { elapsed: t }, [0]).response).toBe(x);
      if (part === 0) samples.push(x);
    }
  return samples;
}
const rates = [[0], [0, 0.5], [0, 0.25, 0.5, 0.75], [0, 0.07, 0.36, 0.59, 0.98]];
test("impulse strength is independent of smoothing and onset frame length", () => {
  for (const wave of ["Energy", "Hit"]) {
    const reference = trace({ wave, excitation: "Impulse" }, rates[0]);
    expect(Math.max(...reference)).toBeCloseTo(0.47460403455, 10);
    for (const smoothing of [0, 0.05, 0.4])
      for (const parts of rates) {
        trace({ wave, smoothing, excitation: "Impulse" }, parts).forEach((x, i) =>
          expect(x).toBeCloseTo(reference[i], 11),
        );
      }
  }
});
test("Hit drives a 50 ms pulse even between observations", () => {
  for (const dynamics of ["Follower", "Spring"])
    for (const smoothing of [0, 0.05]) {
      const options = { dynamics, smoothing };
      const reference = trace(options, rates[0]);
      expect(reference[2]).toBeGreaterThan(0);
      for (const parts of rates.slice(1))
        trace(options, parts).forEach((x, i) => expect(x).toBeCloseTo(reference[i], 10));
    }
  const p = make({ dynamics: "Follower", attack: 0.02, release: 0.18 });
  expect(p(0, { elapsed: 0 }, [1]).response).toBe(0);
  expect(p(0, { elapsed: 0.08 }, [1]).response).toBeCloseTo(
    (1 - Math.exp(-0.05 / 0.02)) * Math.exp(-0.03 / 0.18),
    12,
  );
});
test("Hit retriggers extend the pulse, zero times are immediate, bypass clears the drive", () => {
  const p = make({ dynamics: "Follower", gap: 0.01, attack: 0, release: 0 });
  const read = (elapsed, level) => p(0, { elapsed }, [level]).response;
  expect(read(0, 1)).toBe(1);
  read(0.02, 0);
  read(0.04, 1);
  expect(read(0.06, 1)).toBe(1);
  expect(read(0.09, 1)).toBe(0);
  read(0.11, 0);
  read(0.12, 1);
  expect(p(0, { elapsed: 0.13 }, [1], 1, 0).response).toBe(0);
  expect(read(0.14, 1)).toBe(0);
});
test("Impulse keeps signed, shaped onset strength", () => {
  const p = make({
    wave: "Energy",
    threshold: 0,
    curve: 2,
    polarity: "Negative",
    excitation: "Impulse",
    smoothing: 0.05,
  });
  p(0, { elapsed: 0 }, [0.5]);
  expect(p(0, { elapsed: 1 / 15 }, [1]).response).toBeCloseTo(
    -0.25 * trace({ excitation: "Impulse" }, rates[0])[2],
    12,
  );
});
test("duration display does not write legacy values on inspection", () => {
  for (const seconds of [0, 0.01234567890123, 0.18, 60]) {
    const input = {
      get valueAsNumber() {
        return Number(this.value);
      },
    };
    const writes = [];
    followerDuration(input, seconds, (x) => writes.push(x));
    expect(input.valueAsNumber).toBeCloseTo(seconds * 1000 * Math.log(20), 3);
    input.onchange();
    expect(writes).toEqual([]);
    input.value = "250";
    input.onchange();
    expect(Math.exp(-0.25 / writes[0])).toBeCloseTo(0.05, 12);
  }
});
