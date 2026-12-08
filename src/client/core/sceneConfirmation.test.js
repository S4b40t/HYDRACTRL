import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import {
  CONFIRM_DELAY_KEY,
  CONFIRM_MODE_KEY,
  createSceneConfirmation,
  readConfirmationPreferences,
} from "./sceneConfirmation.js";

function fixture(delay = 2, beforeRecall = () => {}) {
  let active = { bank: 0, slot: 0 };
  let mode = "automatic";
  const recalled = [];
  const selection = createSceneConfirmation({
    getActive: () => active,
    getDelay: () => delay,
    getMode: () => mode,
    async recall(target) {
      await beforeRecall();
      active = target;
      recalled.push(target);
    },
    onChange() {},
  });
  return {
    selection,
    recalled,
    setMode(next) {
      mode = next;
      selection.cancelTimer();
    },
  };
}

async function tick(ms) {
  jest.advanceTimersByTime(ms);
  await Promise.resolve();
  await Promise.resolve();
}

describe("Bank/Scene confirmation", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test.each([1, 2, 3])("recalls at the configured %s second delay", async (delay) => {
    const { selection, recalled } = fixture(delay);
    selection.select({ bank: 1, slot: 3 });
    await tick(delay * 1000 - 1);
    expect(recalled).toEqual([]);
    await tick(1);
    expect(recalled).toEqual([{ bank: 1, slot: 3 }]);
    expect(selection.getPending()).toBeNull();
  });

  test("changes restart the timer and equal destinations leave it running", async () => {
    const { selection, recalled } = fixture();
    selection.select({ bank: 1, slot: 0 });
    await tick(1500);
    const final = { bank: 1, slot: 4 };
    selection.select(final);
    await tick(1500);
    selection.select({ ...final });
    await tick(499);
    expect(recalled).toEqual([]);
    await tick(1);
    expect(recalled).toEqual([final]);
  });

  test("returning to active cancels and manual confirm consumes the timer", async () => {
    const { selection, recalled } = fixture();
    const target = { bank: 2, slot: 1 };
    selection.select(target);
    selection.select({ bank: 0, slot: 0 });
    await tick(2000);
    expect(recalled).toEqual([]);
    selection.select(target);
    await selection.confirm();
    await selection.confirm();
    await tick(4000);
    expect(recalled).toEqual([target]);
  });

  test("a selection that settles during a recall waits and only recalls once", async () => {
    let endFirstRecall;
    const gate = new Promise((resolve) => {
      endFirstRecall = resolve;
    });
    const { selection, recalled } = fixture(1, () => gate);
    const first = { bank: 0, slot: 1 };
    const second = { bank: 2, slot: 5 };
    selection.select(first);
    await tick(1000);
    selection.select(second);
    await tick(1000);
    expect(recalled).toEqual([]);
    endFirstRecall();
    await tick(0);
    await tick(0);
    expect(recalled).toEqual([first, second]);
  });

  test("manual browsing across banks has no timeout and only recalls the final destination", async () => {
    const { selection, recalled, setMode } = fixture();
    setMode("manual");
    selection.select({ bank: 1, slot: 0 });
    selection.select({ bank: 1, slot: 15 });
    const target = { bank: 3, slot: 8 };
    selection.select(target);
    await tick(60_000);
    expect(selection.getPending()).toEqual(target);
    expect(recalled).toEqual([]);
    await Promise.all([selection.confirm(), selection.confirm(), selection.confirm()]);
    expect(recalled).toEqual([target]);
  });

  test("mode switches cancel timers and keep the pending target without rearming it", async () => {
    const { selection, recalled, setMode } = fixture(1);
    const target = { bank: 2, slot: 6 };
    selection.select(target);
    await tick(999);
    setMode("manual");
    await tick(2000);
    setMode("automatic");
    selection.reschedule();
    selection.select({ ...target });
    await tick(2000);
    expect(selection.getPending()).toEqual(target);
    expect(recalled).toEqual([]);
    selection.select({ bank: 2, slot: 7 });
    await tick(1000);
    expect(recalled).toEqual([{ bank: 2, slot: 7 }]);
  });

  test("changing modes drops an obsolete confirmation queued behind a running recall", async () => {
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const { selection, recalled, setMode } = fixture(1, () => gate);
    const first = { bank: 0, slot: 1 };
    const second = { bank: 1, slot: 2 };
    selection.select(first);
    await tick(1000);
    selection.select(second);
    await tick(1000);
    setMode("manual");
    release();
    await tick(0);
    expect(recalled).toEqual([first]);
    expect(selection.getPending()).toEqual(second);
    await selection.confirm();
    expect(recalled).toEqual([first, second]);
  });
});

test("reads legacy delays and persists an opt-in mode alongside them", () => {
  const storage = new Map([[CONFIRM_DELAY_KEY, "3"]]);
  expect(readConfirmationPreferences(storage)).toEqual({ delay: 3, mode: "automatic" });
  storage.set(CONFIRM_MODE_KEY, "manual");
  expect(readConfirmationPreferences(new Map(storage))).toEqual({ delay: 3, mode: "manual" });
  storage.set(CONFIRM_DELAY_KEY, "17");
  storage.set(CONFIRM_MODE_KEY, "invalid");
  expect(readConfirmationPreferences(storage)).toEqual({ delay: 2, mode: "automatic" });
});
