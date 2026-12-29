import { expect, test } from "bun:test";
import { anchorLink, createLinkTimeline } from "../../../desktop/src/shared/linkClock.js";
import { instrumentFor } from "./instrument.js";
import { createLinkReader } from "./linkClient.js";
import { processor } from "./modulation.js";
import { rack } from "./modulationRack.js";
import { executionClock } from "./musicalClock.js";
import { executeSketch } from "./sketchRunner.js";
function probe(clock, alignment = "Local", source = "Tempo") {
  const host = rack(clock, {}, {}),
    config = { source, alignment, wave: "Ramp", period: 32 };
  const read = host.define({ id: "p", min: 0, max: 1, modulation: config }, () => 0);
  return () => read() * 32;
}
test("tempo step gives five local beats for both dense and sparse rack reads", () => {
  let time = { elapsed: 0, beat: 10, grid: 10, bpm: 120 };
  const clock = { read: () => time },
    a = probe(clock),
    b = probe(clock);
  expect([a(), b()]).toEqual([0, 0]);
  time = { elapsed: 1, beat: 12, grid: 12, bpm: 120 };
  expect(a()).toBe(2);
  time = { elapsed: 2, beat: 15, grid: 15, bpm: 180 };
  expect([a(), b(), b()]).toEqual([5, 5, 5]);
});
const runtime = { guard: (f) => f };
test("execution origin precedes first evaluation, regrid and suspension", () => {
  let ms = 1000,
    view = { beat: 10, grid: 10, bpm: 120 };
  const host = { read: () => view };
  const a = executionClock(runtime, host, () => ms);
  ms = 2000;
  view = { beat: 12, grid: 12, bpm: 180 };
  const local = probe(a),
    global = probe(a, "Global"),
    auto = probe(a, "Auto"),
    free = probe(a, "Auto", "Free"),
    freeGlobal = probe(a, "Global", "Free");
  const b = executionClock(runtime, host, () => ms);
  ms = 3000;
  view = { beat: 15, grid: 4, bpm: 180, epoch: 1 };
  expect([local(), global(), auto(), free(), freeGlobal()]).toEqual([5, 4, 4, 2, 3]);
  expect(b.read().localBeat).toBe(3);
  const trigger = a.createBeatTrigger();
  expect(trigger()).toBeNull();
  ms = 8000;
  view = { beat: 30, grid: 16, bpm: 180, epoch: 2 };
  expect(local()).toBe(20);
  expect(global()).toBe(16);
  expect(trigger()).toEqual({ index: 30, downbeat: true });
  expect(trigger()).toBeNull();
  view = { beat: 29, grid: 2, bpm: 180 };
  expect(local()).toBe(20);
  expect(global()).toBe(2);
});
test("local startup, peers, stale hold, suspend, reconnection and epoch invalidation", () => {
  let us = 0,
    wall = 0,
    clockEpoch = 0,
    anchor = createLinkTimeline();
  const reader = createLinkReader({ now: () => us, wall: () => wall });
  const packet = (state = "synced") => ({
    version: 1,
    mainUs: us,
    anchor,
    clockEpoch,
    state,
    enabled: true,
    peers: state === "synced" ? 1 : 0,
  });
  const update = (state) => expect(reader.update(packet(state), us, us)).toBe(true);
  expect(reader.read()).toMatchObject({ beat: 0, grid: 0, bpm: 120, synced: false });
  update("local");
  const clock = executionClock(runtime, reader, () => us / 1000);
  const local = probe(clock),
    global = probe(clock, "Global");
  us = 500000;
  anchor = anchorLink(anchor, us, { bpm: 180, phase: 3, quantum: 4, reset: true });
  update();
  expect(local()).toBe(1);
  // The nearest grid realignment is -1 (phase 3), wrapped by the 32-beat ramp.
  expect(global()).toBe(31);
  const old = packet();
  us += 500000;
  anchor = anchorLink(anchor, us, { bpm: 180, phase: 0.4, quantum: 4 });
  update();
  us += 500000;
  expect(local()).toBeCloseTo(3.9);
  expect(global()).toBeCloseTo(1.9);
  wall = 800;
  expect(clock.read()).toMatchObject({ status: "stale", peers: 0, synced: false });
  us += 2000000;
  const before = local();
  expect(before).toBeCloseTo(9.9);
  clockEpoch++;
  anchor = anchorLink(anchor, us, { bpm: 120, quantum: 4, reset: true });
  update("local");
  expect(clock.read().synced).toBe(false);
  us += 500000;
  clockEpoch++;
  anchor = anchorLink(anchor, us, { bpm: 140, quantum: 4, phase: 2, reset: true });
  update();
  expect(clock.read()).toMatchObject({ clockEpoch: 2, synced: true });
  expect(local()).toBeCloseTo(before + 1);
  expect(global() % 4).toBeCloseTo(2);
  expect(reader.update(old, us, us)).toBe(false);
});
test("reject malformed and delayed IPC; invalid clock cannot poison a processor", () => {
  let us = 0;
  const reader = createLinkReader({ now: () => us });
  const base = { version: 1, mainUs: 0, clockEpoch: 0, anchor: createLinkTimeline() };
  expect(reader.update(base, 0, 0)).toBe(true);
  for (const key of Object.keys(base.anchor))
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, undefined])
      expect(reader.update({ ...base, anchor: { ...base.anchor, [key]: value } }, 0, 0)).toBe(
        false,
      );
  expect(reader.update(base, 0, 700000)).toBe(false);
  expect(reader.update({ ...base, mainUs: Number.NaN }, 0, 0)).toBe(false);
  us = 500000;
  expect(reader.read().beat).toBe(1);
  for (const source of ["Tempo", "Free", "Audio"])
    for (const alignment of ["Local", "Global", "Auto"]) {
      const p = processor(
        { min: 0, max: 1 },
        {
          source,
          alignment,
          wave: source === "Audio" ? "Energy" : "Sine",
          dynamics: "Spring",
          frequencyUnit: "cycles/beat",
        },
      );
      for (const clock of [
        null,
        {},
        {
          elapsed: Number.POSITIVE_INFINITY,
          atUs: Number.NaN,
          localBeat: Number.POSITIVE_INFINITY,
          grid: Number.NaN,
          bpm: Number.POSITIVE_INFINITY,
        },
        { elapsed: 1, beat: 3, bpm: 120, grid: 2 },
      ]) {
        const result = p(0.1, clock, [0.4]);
        expect(
          Object.values(result)
            .filter((v) => typeof v === "number")
            .every(Number.isFinite),
        ).toBe(true);
      }
    }
});
test("same timestamp preserves audio onset and equivalent metadata retains history", () => {
  let t = 0;
  const clock = { read: () => ({ elapsed: t, beat: t * 2, grid: t * 2, bpm: 120 }) };
  const config = { source: "Audio", wave: "Hit", gap: 0.1 };
  const r = rack(clock, { fft: [1] }, {}),
    read = r.define({ id: "z", min: 0, max: 1, modulation: config }, () => 0);
  expect([read(), read()]).toEqual([1, 1]);
  r.load({
    preset: {
      modulation: {
        z: { wave: "Hit", gap: 0.1, source: "Audio", enabled: true, order: "Curve first" },
      },
    },
  });
  t = 0.5;
  expect(read()).toBe(0);
  r.load({ preset: { modulation: { z: { source: "Audio", wave: "Energy" } } } });
  expect(read()).toBe(1);
});
test("real sketch clocks are independent; same-scene recall retains origin and a new execution resets it", async () => {
  const previous = globalThis.hydractrlLink;
  let beat = 10;
  globalThis.hydractrlLink = { read: () => ({ beat, grid: beat + 1, bpm: 120 }) };
  const a = { hush() {} },
    b = { hush() {} };
  const run = (h, id) =>
    executeSketch(h, {
      main: "hydractrl.connect({monitor:()=>hydractrl.clock.read()})",
      parameterRun: id,
      metadata: { outputId: id },
    });
  try {
    expect((await run(a, "a")).success).toBe(true);
    const trigger = instrumentFor(a).clock.createBeatTrigger();
    beat = 12;
    expect((await run(b, "b")).success).toBe(true);
    beat = 15;
    expect(
      (
        await executeSketch(a, {
          preview: true,
          parameterRun: "a",
          metadata: { outputId: "a", control: { op: "preset", values: [], preset: {} } },
        })
      ).success,
    ).toBe(true);
    expect(instrumentFor(a).modulation.monitor().localBeat).toBe(5);
    expect(instrumentFor(b).modulation.monitor().localBeat).toBe(3);
    await run(a, "a");
    expect(trigger()).toBeUndefined();
    expect(instrumentFor(a).clock.read().localBeat).toBe(0);
    expect(instrumentFor(b).clock.read().localBeat).toBe(3);
  } finally {
    if (previous === undefined) Reflect.deleteProperty(globalThis, "hydractrlLink");
    else globalThis.hydractrlLink = previous;
  }
});

test("resume uses the new anchor after an unseen slowdown and holds already published beats", () => {
  let us = 0;
  const reader = createLinkReader({ now: () => us });
  const send = (anchor, clockEpoch) =>
    reader.update(
      { version: 1, clockEpoch, mainUs: us, anchor, state: "local", enabled: true, peers: 0 },
      us,
      us,
    );
  const fast = { ...createLinkTimeline(), bpm: 180 };
  expect(send(fast, 0)).toBe(true);
  const local = probe(reader);
  us = 1000000;
  expect(local()).toBeCloseTo(3);
  const slow = anchorLink(fast, us, { bpm: 60, quantum: 4 });
  us = 11000000;
  expect(send(slow, 2)).toBe(true);
  expect(local()).toBeCloseTo(13);
  us += 1000000;
  expect(local()).toBeCloseTo(14);
  const published = reader.read().beat;
  expect(send({ ...slow, atUs: us, beat: 13.9, grid: 5 }, 3)).toBe(true);
  expect(reader.read().beat).toBe(published);
  us += 200000;
  expect(local()).toBeCloseTo(14.1);
});
test("browser fallback and missing host readings expose finite seconds and never regress", () => {
  let ms = 3000;
  const local = executionClock(runtime, null, () => ms);
  ms = 3500;
  expect(local.read()).toMatchObject({
    beat: 7,
    localBeat: 1,
    elapsed: 0.5,
    atUs: 3500000,
    bpm: 120,
    status: "local",
  });
  const view = { beat: 10, grid: 2, bpm: 100 };
  const clock = executionClock(runtime, { read: () => view }, () => ms);
  ms = 4000;
  view.beat = Number.NaN;
  expect(clock.read()).toMatchObject({ beat: 10, localBeat: 0, status: "stale", elapsed: 0.5 });
  view.beat = 12;
  view.bpm = Number.POSITIVE_INFINITY;
  view.grid = Number.NaN;
  expect(clock.read()).toMatchObject({ beat: 12, grid: 12, localBeat: 2, bpm: 120 });
});
