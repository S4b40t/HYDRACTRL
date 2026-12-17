import { expect, test } from "bun:test";
import { normalizeEditorSnapshot } from "./editorSnapshot.js";
import { createOverlaySnapshotBuilder, displayRanges } from "./overlayProjection.js";

test("directives are standalone JavaScript line comments", () => {
  const code = [
    "const template = `text",
    "// @display",
    "hidden by template syntax",
    "// @enddisplay",
    "`;",
    "const literal = '// @display';",
    "/*",
    "// @display",
    "hidden by block comment",
    "// @enddisplay",
    "*/",
    "const x = 1; // @display",
    "  // @display",
    "\tconst visible = 'yes';",
    "  // @enddisplay",
    "// @display",
    "osc(3).out()",
    "// @enddisplay",
  ].join("\n");
  expect(displayRanges(code).map(({ from, to }) => code.slice(from, to))).toEqual([
    "\tconst visible = 'yes';",
    "osc(3).out()",
  ]);
});

test("skips malformed, empty, nested and incomplete ranges", () => {
  const code = [
    "// @enddisplay",
    "// @display",
    "// @display",
    "nested",
    "// @enddisplay",
    "still nested",
    "// @enddisplay",
    "// @display",
    "",
    "// @enddisplay",
    "// @display",
    "valid",
    "// @enddisplay",
    "// @display",
    "unfinished",
  ].join("\n");
  expect(displayRanges(code).map(({ from, to }) => code.slice(from, to))).toEqual(["valid"]);
});

test("curates Setup before Main, translating offsets, changes and original lines", () => {
  const build = createOverlaySnapshotBuilder();
  const setup = "const hidden = 2;\n// @display\n  const base = 4;\n// @enddisplay";
  const main = "// @display\nosc(base)\n  .out()\n// @enddisplay\nconst hidden = 1;";
  const sketch = Object.freeze({ setup, main });
  const input = {
    tab: "main",
    sketch,
    running: {
      setup,
      main: main.replace("osc(base)", "osc(1)").replace("  .out()", "  .kaleid()\n  .out()"),
    },
    selection: { anchor: main.indexOf("  .out") + 2, head: main.indexOf("osc") },
  };
  const result = build("curated", input);
  expect(result.code).toBe("  const base = 4;\nosc(base)\n  .out()");
  expect(result.projection.sourceLines).toEqual([
    ["setup", 3],
    ["main", 2],
    ["main", 3],
  ]);
  expect(result.changed).toEqual([1]);
  expect(result.dirty).toBe(true);
  expect(result.head).toBe(result.code.indexOf("osc"));
  expect(result.anchor).toBe(result.code.indexOf(".out"));
  expect(normalizeEditorSnapshot(result)).toEqual(result);
  expect(build("full", input).code).toBe(main);
  expect(sketch).toEqual({ setup, main });
});

test("preserves a removal immediately before a block's closing directive", () => {
  const build = createOverlaySnapshotBuilder();
  const main = "// @display\nosc(7).out()\n// @enddisplay\nconst hidden = 1;";
  const marker = "// @enddisplay";
  const running = { main: main.replace(marker, "removedLine();\n" + marker) };
  const result = build("curated", { sketch: { main }, running });
  expect(result.removed).toEqual([1]);
});

test("selection mode displays its exact range and preserves enclosing highlighting", () => {
  const build = createOverlaySnapshotBuilder();
  const setup = "const label = `first\n  lights\n  music\n`;";
  const from = setup.indexOf("lights") + 2;
  const to = setup.indexOf("music") + 3;
  const input = { tab: "setup", sketch: { setup }, selection: { anchor: to, head: from } };
  const result = build("selection", input);
  expect(result.code).toBe("ghts\n  mus");
  expect(result.projection.sourceLines).toEqual([
    ["setup", 2],
    ["setup", 3],
  ]);
  expect(result.projection.tokens).toEqual([{ from: 0, to: result.code.length, kind: "string" }]);
  expect(result.anchor).toBe(result.code.length);
  expect(result.head).toBe(0);
  expect(build("selection", { ...input, selection: { anchor: from, head: from } }).code).toBe("");
  expect(build("curated", input).code).toBe("");
});
