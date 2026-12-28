import { expect, test } from "bun:test";
import { createNavigationControls } from "./midiControls.js";
import { createSceneConfirmation, variationIndex } from "./sceneConfirmation.js";
test("E2 shared button edges stage once and commit with palette", async () => {
  const calls = [],
    list = [{ id: "initial" }, { id: "solar" }],
    target = { bank: 0, slot: 1 };
  const s = createSceneConfirmation({
    getActive: () => ({ bank: 0, slot: 0 }),
    getShared: () => true,
    getPresets: () => list,
    onChange() {},
    recall: (...args) => calls.push(args),
  });
  const nav = createNavigationControls({ sharedKnob: () => true, confirmPendingSlot: s.confirm });
  const press = (value) =>
    nav.dispatch("confirm", { mode: "toggle" }, { type: "cc", channel: 1, number: 9, value });
  s.browse(80);
  s.select(target);
  s.setPalette(44);
  press(127);
  press(127);
  press(0);
  expect(calls.length).toBe(0);
  s.browse(81);
  expect(s.variation()).toBe(list[0]);
  s.browse(120);
  press(127);
  await Promise.resolve();
  expect(calls).toEqual([[target, 44, list[1]]]);
});
test("E3 all CC values, idle and cancellation", async () => {
  for (let i = 0; i < 128; i++) expect(variationIndex(i, 40)).toBe(Math.floor(i / 4));
  const calls = [];
  const list = [{ id: "initial" }];
  const s = createSceneConfirmation({
    getActive: () => ({ bank: 0, slot: 0 }),
    getShared: () => true,
    getPresets: () => list,
    onChange() {},
    recall: (t) => calls.push(t),
  });
  await s.confirm();
  expect(s.variation()).toBeNull();
  s.select({ bank: 0, slot: 1 });
  await s.confirm();
  expect(calls.length).toBe(1);
  list.push({ id: "two" });
  await s.confirm();
  expect(s.variation()).toBe(list[0]);
  s.clear();
  expect(s.variation()).toBeNull();
});
