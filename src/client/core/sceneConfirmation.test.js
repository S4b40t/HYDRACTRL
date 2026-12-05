import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import { createSceneConfirmation } from "./sceneConfirmation.js";

function fixture(delay = 2, beforeRecall = () => {}) {
  let active = { bank: 0, slot: 0 };
  const recalled = [];
  const selection = createSceneConfirmation({
    getActive: () => active,
    getDelay: () => delay,
    async recall(target) {
      await beforeRecall();
      active = target;
      recalled.push(target);
    },
    onChange() {},
  });
  return { selection, recalled };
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
});
