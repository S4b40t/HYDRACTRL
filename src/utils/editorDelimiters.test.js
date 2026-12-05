import { expect, test } from "bun:test";
import { insertBracket } from "@codemirror/autocomplete";
import { javascript } from "@codemirror/lang-javascript";
import { EditorState } from "@codemirror/state";
import { editorDelimiters } from "./editorDelimiters.js";

function state(code) {
  const at = code.indexOf("|");
  return EditorState.create({
    doc: code.replace("|", ""),
    selection: { anchor: at },
    extensions: [javascript(), editorDelimiters],
  });
}

test.each([
  ["osc|", "(", "osc()"],
  ["const bins = |", "[", "const bins = []"],
  ["if (time) |", "{", "if (time) {}"],
  ["const v = `${osc|}`", "(", "const v = `${osc()}`"],
])("pairs a typed %s delimiter (%s)", (doc, opener, expected) => {
  const start = state(doc);
  const result = insertBracket(start, opener);
  expect(result?.state.doc.toString()).toBe(expected);
  expect(result?.state.selection.main.head).toBe(start.selection.main.head + 1);
});

test.each(["// comment|", "/* comment| */", "'text|'", "/x|/", "`text|`"])(
  "leaves literal input alone in %s",
  (doc) => {
    expect(insertBracket(state(doc), "(")).toBeNull();
  },
);

test("overtype applies only to paired closers", () => {
  const paired = insertBracket(state("osc|"), "(").state;
  const overtyped = insertBracket(paired, ")");
  expect(overtyped?.state.doc.toString()).toBe("osc()");
  expect(overtyped?.state.selection.main.head).toBe(5);
  expect(insertBracket(state("osc(|)"), ")")).toBeNull();
});
