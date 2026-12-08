import { expect, test } from "bun:test";
import { describeSceneBank, readSceneHeader } from "./sceneMetadata.js";

test.each(["\n", "\r\n", "\r"])("reads two nonblank header comments with %j", (lineBreak) => {
  const code = [
    "\ufeff  ",
    "",
    "  // CLAROSCURO  ",
    " ",
    "\t//Phantom Grid",
    "",
    "// TONALITY",
    "throw Error('must stay text')",
  ].join(lineBreak);
  expect(readSceneHeader(code)).toEqual({ bank: "CLAROSCURO", scene: "Phantom Grid" });
});

test.each([
  ["", null, null],
  ["\n// A bank", "A bank", null],
  ["// A bank\n// \n// Ignored", "A bank", null],
  ["// A bank\nsolid().out()\n// Ignored", "A bank", null],
  ["/* A bank */\n// Ignored", null, null],
  ["solid().out()\n// Also ignored\n// Still ignored", null, null],
])("uses a fallback for invalid or missing headers in %j", (code, bank, scene) => {
  expect(readSceneHeader(code)).toEqual({ bank, scene });
});

test("bank names use the most frequent header, then slot order, with previews for populated slots", () => {
  const slots = [
    { code: "// FIRST\n// Opening", thumbnail: "existing-thumbnail" },
    { code: "// SECOND\n// Middle" },
    { code: "// SECOND\nsolid().out()" },
    { code: "", thumbnail: "stale-thumbnail" },
  ];
  const read = () => describeSceneBank(1, (i) => slots[i] ?? {});
  const result = read();
  expect(result.name).toBe("SECOND");
  expect(result.scenes).toHaveLength(16);
  expect(result.scenes[0]).toEqual({ name: "Opening", thumbnail: "existing-thumbnail" });
  expect(result.scenes[2].name).toBe("Scene 3");
  expect(result.scenes[3]).toEqual({ name: "Scene 4", thumbnail: null });
  slots.pop();
  slots.pop();
  expect(read().name).toBe("FIRST");
  slots.length = 0;
  expect(read().name).toBe("Bank 2");
});
