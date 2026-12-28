import { expect, test } from "bun:test";
import { rack } from "./modulationRack.js";
function fixture() {
  const host = rack(
    { read: () => ({ elapsed: 1, grid: 1, bpm: 120, status: "local" }) },
    { fft: [1] },
    {},
  );
  const define = (id, extra = {}, get = () => 0.2) =>
    host.define({ id, name: id, min: 0, max: 1, ...extra }, get);
  return { host, define };
}
const wave = { source: "Free", wave: "Square", period: 4, amount: 0.4 };
test("eligibility is separate from preset eligibility, role and MIDI assignment", () => {
  const { host, define } = fixture();
  for (const id of ["react", "zoom-mod", "navigation", "pulse", "plain"])
    define(id, {
      eligible: true,
      kind: id === "pulse" ? "momentary" : "continuous",
      defaultMapping: { type: "cc", channel: 0, number: 1 },
    });
  define("off", { modulationEligible: false, modId: "zoom-mod", modulation: wave });
  define("depth", { modulationEligible: true, eligible: false });
  define("zoom", { modId: "zoom-mod" });
  define("light", { modulation: wave });
  expect(
    host
      .control({ op: "list" })
      .map((i) => i.id)
      .sort(),
  ).toEqual(["depth", "light", "zoom"]);
  expect(() => host.control({ op: "configure", id: "react", config: wave })).toThrow();
});
test("knob-free target stays manual through creation, becomes live on enable and can be disabled", () => {
  const { host, define } = fixture();
  const get = define("memory", { modulationEligible: true });
  const send = (config) => host.control({ op: "configure", id: "memory", config });
  expect(get()).toBe(0.2);
  expect(send(wave).processors).toBe(0);
  expect(send({ ...wave, amount: 0.2 }).processors).toBe(0);
  expect(get()).toBe(0.2);
  expect(send({ ...wave, enabled: true }).processors).toBe(1);
  expect(get()).toBeCloseTo(0.6);
  send({ ...wave, enabled: false });
  expect(get()).toBe(0.2);
  host.load({
    scene: { biotech: { overrides: { modulation: { memory: { ...wave, enabled: true } } } } },
  });
  expect(get()).toBeCloseTo(0.6);
  host.load({});
  expect(get()).toBe(0.2);
});
test("dedicated multiply, zero and unity fallback with REACT confined to audio", () => {
  const { define } = fixture();
  let amount = 0.5,
    react = 0;
  const get = define("position", { modId: "position-mod", modulation: wave });
  define("position-mod", {}, () => amount);
  define("react", {}, () => react);
  const tempo = define("tempo", { modulation: { ...wave, source: "Tempo" } });
  const audio = define("audio", { modulation: { ...wave, source: "Audio", wave: "Energy" } });
  const missing = define("fallback", { modId: "missing", modulation: wave });
  expect(get()).toBeCloseTo(0.4);
  amount = 0;
  expect(get()).toBe(0.2);
  expect(tempo()).toBeCloseTo(0.6);
  expect(missing()).toBeCloseTo(0.6);
  expect(audio()).toBe(0.2);
  react = 0.5;
  expect(audio()).toBeCloseTo(0.4);
});
