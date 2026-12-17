import { describe, expect, test } from "bun:test";
import { createMidiManager, findMidiInput, sceneForNote } from "./MidiManager.js";
import {
  createNavigationControls,
  normalizeNavigationProfile,
  readMidiControl,
} from "./client/core/midiControls.js";

// Two notes per scene are enough to show the rule
const MAPPING = [
  [
    { note: 37, slot: 0 },
    { note: 36, slot: 8 },
  ],
  [
    { note: 53, slot: 0 },
    { note: 52, slot: 8 },
  ],
  [{ note: 69, slot: 0 }],
  [{ note: 85, slot: 0 }],
];

describe("sceneForNote", () => {
  test("keeps the current scene when it plays the note", () => {
    expect(sceneForNote(MAPPING, 0, 37)).toBe(0);
    expect(sceneForNote(MAPPING, 1, 52)).toBe(1);
  });

  test("finds the scene a pad belongs to when the scene button's message got lost", () => {
    expect(sceneForNote(MAPPING, 0, 53)).toBe(1);
    expect(sceneForNote(MAPPING, 1, 85)).toBe(3);
    expect(sceneForNote(MAPPING, 3, 36)).toBe(0);
  });

  test("prefers the current scene when a learned note is in two scenes", () => {
    const learned = MAPPING.map((scene) => [...scene]);
    learned[2].push({ note: 37, slot: 5 });
    expect(sceneForNote(learned, 2, 37)).toBe(2);
    expect(sceneForNote(learned, 1, 37)).toBe(0);
  });

  test("is -1 for a note no scene plays", () => {
    expect(sceneForNote(MAPPING, 0, 12)).toBe(-1);
  });
});

describe("configurable navigation", () => {
  test("all 128 values cover 16 equal pending-slot ranges without activation", () => {
    const selections = [];
    const nav = createNavigationControls({
      setPendingSlot: (slot) => selections.push(slot),
      confirmPendingSlot: () => {
        throw new Error("Selector must not activate");
      },
    });
    for (let value = 0; value < 128; value++) {
      nav.dispatch("slot", {}, readMidiControl([0xb3, 15, value]));
    }
    expect(selections).toEqual(Array.from({ length: 128 }, (_, value) => Math.floor(value / 8)));
  });

  test("momentary CC and note buttons activate once per press", () => {
    let confirms = 0;
    const nav = createNavigationControls({
      confirmPendingSlot: () => {
        confirms++;
      },
    });
    for (const data of [
      [0xb0, 1, 127],
      [0xb0, 1, 127],
      [0xb0, 1, 0],
      [0xb0, 1, 0],
      [0xb0, 1, 127],
      [0x92, 60, 100],
      [0x92, 60, 50],
      [0x82, 60, 100],
      [0x92, 60, 1],
      [0x92, 60, 0],
    ]) {
      nav.dispatch("confirm", {}, readMidiControl(data));
    }
    expect(confirms).toBe(4);
  });

  test("bank controls browse in both directions or select an exact pending bank", () => {
    const events = [];
    const nav = createNavigationControls({
      setPendingBank: (bank) => events.push(bank),
      cyclePendingBank: (direction) => events.push(direction),
    });
    nav.dispatch("previous", {}, readMidiControl([0x90, 12, 127]));
    nav.dispatch("next", {}, readMidiControl([0xb0, 13, 127]));
    nav.dispatch("bank", {}, readMidiControl([0xb0, 14, 127]));
    expect(events).toEqual([-1, 1, 3]);
  });

  test("persisted profiles reject invalid and conflicting bindings", () => {
    const binding = { type: "cc", channel: 2, number: 88 };
    expect(
      normalizeNavigationProfile({
        slot: binding,
        confirm: binding,
        next: { type: "cc", channel: 20, number: 12 },
        previous: { type: "note", channel: 2, number: 88 },
      }),
    ).toEqual({ slot: binding, previous: { type: "note", channel: 2, number: 88 } });
  });

  test("output focus uses the current output and handles momentary and toggle CC or notes", () => {
    let focus = "a";
    const changes = [];
    const nav = createNavigationControls({}, () => {
      focus = focus === "a" ? "b" : "a";
      changes.push(focus);
    });
    for (const value of [127, 127, 0, 0]) {
      nav.dispatch("toggleOutputFocus", {}, readMidiControl([0xb0, 5, value]));
    }
    expect(changes).toEqual(["b"]);

    focus = "a"; // Mouse selects A while the MIDI control is idle.
    const binding = normalizeNavigationProfile({
      toggleOutputFocus: { type: "cc", channel: 0, number: 5, mode: "toggle" },
    }).toggleOutputFocus;
    for (const value of [127, 127, 0, 0, 127]) {
      nav.dispatch("toggleOutputFocus", binding, readMidiControl([0xb0, 5, value]));
    }
    expect(changes).toEqual(["b", "b", "a", "b"]);
    for (const data of [
      [0x90, 60, 100],
      [0x90, 60, 50],
      [0x80, 60, 100],
    ]) {
      nav.dispatch("toggleOutputFocus", { mode: "toggle" }, readMidiControl(data));
    }
    expect(changes).toEqual(["b", "b", "a", "b", "a", "b"]);
  });
});

test("generic unmapped XY controls follow focus and only the nanoPAD owns a held contact", async () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const originalMidi = Object.getOwnPropertyDescriptor(navigator, "requestMIDIAccess");
  const values = new Map();
  const physical = new Map();
  const calls = [];
  const generic = { id: "generic", name: "UC-33", state: "connected" };
  const nano = { id: "nano", name: "nanoPAD2", state: "connected" };
  const inputs = new Map([
    ["generic", generic],
    ["nano", nano],
  ]);
  let focus = "a";
  let dual = true;
  try {
    Object.defineProperty(globalThis, "window", { value: {}, configurable: true });
    Object.defineProperty(globalThis, "document", {
      value: { createElement: () => ({ style: {} }), body: { appendChild() {} } },
      configurable: true,
    });
    Object.defineProperty(globalThis, "localStorage", {
      value: { getItem: () => null },
      configurable: true,
    });
    Object.defineProperty(navigator, "requestMIDIAccess", {
      value: async () => ({ inputs }),
      configurable: true,
    });
    const storage = {
      get: () => null,
      getJSON: (key) => values.get(key),
      setJSON: (key, value) => {
        values.set(key, value);
        return true;
      },
    };
    const manager = createMidiManager(
      {},
      {
        storage,
        performance: {
          getOutputId: () => focus,
          focus: (id) => {
            focus = id;
          },
          isDualEnabled: () => dual,
          getPhysical: () => physical,
          remember: (key, value) => physical.set(key, value),
          clearPhysical: () => physical.clear(),
          getXY: () => ({ nanoX: 0.5, nanoY: 0.5 }),
          setXY: (id) => calls.push(id),
        },
      },
    );
    manager.setXYPadPanel({
      updateFromMIDIX() {},
      updateFromMIDIY() {},
      handlePadRelease: (id) => calls.push(`release:${id}`),
    });
    manager.init();
    await Bun.sleep(0);
    const send = (device, cc, value, channel = 0) =>
      device.onmidimessage({ data: [0xb0 + channel, cc, value] });
    send(generic, 1, 40);
    focus = "b";
    send(generic, 1, 80);
    expect(calls).toEqual(["a", "b"]);
    expect(
      manager.assignNavigation("toggleOutputFocus", { type: "cc", number: 30, channel: 0 }),
    ).toBeNull();
    dual = false;
    send(generic, 30, 127);
    expect(focus).toBe("b");
    send(generic, 30, 0);
    dual = true;
    send(generic, 30, 127);
    expect(focus).toBe("a");

    manager.selectDevice("nano");
    send(nano, 16, 127);
    send(nano, 1, 40, 1);
    focus = "b";
    send(nano, 2, 80, 1);
    send(nano, 16, 0);
    expect(calls).toEqual(["a", "b", "a", "a", "release:a"]);
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
    if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument);
    else Reflect.deleteProperty(globalThis, "document");
    if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
    else Reflect.deleteProperty(globalThis, "localStorage");
    if (originalMidi) Object.defineProperty(navigator, "requestMIDIAccess", originalMidi);
    else Reflect.deleteProperty(navigator, "requestMIDIAccess");
  }
});

test("restores a changed ID only when the saved manufacturer and name match uniquely", () => {
  const replacement = { id: "new", name: "UC-33", manufacturer: "Evolution" };
  const duplicate = { ...replacement, id: "duplicate" };
  const exact = { ...replacement, id: "old" };
  const preference = { id: "old", identity: JSON.stringify(["evolution", "uc-33"]) };
  expect(findMidiInput([replacement, exact], preference, true)).toBe(exact);
  expect(findMidiInput([replacement], preference)).toBeUndefined();
  expect(findMidiInput([replacement], preference, true)).toBe(replacement);
  expect(findMidiInput([replacement, duplicate], preference, true)).toBeUndefined();
  expect(findMidiInput([replacement], { id: "old" }, true)).toBeUndefined();
});
