import { javascriptLanguage } from "@codemirror/lang-javascript";
import { buildEditorSnapshot, codeTokens } from "./editorSnapshot.js";

/** Standalone directive comments recognized by the JavaScript parser. */
export function displayRanges(code) {
  const ranges = [];
  let depth = 0;
  let start = -1;
  let nested = false;
  javascriptLanguage.parser.parse(code).iterate({
    enter(node) {
      if (node.name !== "LineComment") return;
      const match = /^\/\/[ \t]*@(display|enddisplay)[ \t]*\r?$/.exec(
        code.slice(node.from, node.to),
      );
      if (!match) return;
      const lineStart = node.from === 0 ? 0 : code.lastIndexOf("\n", node.from - 1) + 1;
      if (code.slice(lineStart, node.from).trim()) return;
      if (match[1] === "display") {
        if (depth === 0) {
          const newline = code.indexOf("\n", node.to);
          start = newline === -1 ? code.length : newline + 1;
          nested = false;
        } else {
          nested = true;
        }
        depth += 1;
      } else if (depth > 0) {
        depth -= 1;
        const end = lineStart - (code[lineStart - 2] === "\r" ? 2 : 1);
        if (depth === 0 && !nested && end > start && code.slice(start, end).trim()) {
          ranges.push({ from: start, to: end });
        }
      }
    },
  });
  return ranges;
}

function lineStarts(code) {
  const starts = [0];
  for (let index = 0; index < code.length; index += 1) {
    if (code[index] === "\n") starts.push(index + 1);
  }
  return starts;
}

function lineAt(starts, offset) {
  let low = 0;
  let high = starts.length;
  while (low + 1 < high) {
    const middle = (low + high) >>> 1;
    if (starts[middle] <= offset) low = middle;
    else high = middle;
  }
  return low;
}

/** Assemble display-only text and project original metadata onto its offsets. */
function project(active, mode, parts) {
  const slices = [];
  const sourceLines = [];
  const tokens = [];
  const changed = [];
  const removed = new Set();
  let anchor = -1;
  let head = -1;
  let outputLength = 0;

  for (const { snapshot, ranges } of parts) {
    if (!ranges.length) continue;
    const starts = lineStarts(snapshot.code);
    const originalTokens = codeTokens(snapshot.code);
    const changedLines = new Set(snapshot.changed);
    const removedLines = new Set(snapshot.removed);
    const selectionFrom = Math.min(snapshot.anchor, snapshot.head);
    const selectionTo = Math.max(snapshot.anchor, snapshot.head);
    let firstSelected = -1;
    let lastSelected = -1;
    let tokenIndex = 0;

    for (const { from, to } of ranges) {
      const offset = outputLength + (slices.length ? 1 : 0);
      const firstLine = lineAt(starts, from);
      const lastLine = lineAt(starts, to);
      const firstProjected = sourceLines.length;
      slices.push(snapshot.code.slice(from, to));
      outputLength = offset + to - from;

      for (let index = firstLine; index <= lastLine; index += 1) {
        const projected = sourceLines.length;
        sourceLines.push([snapshot.tab, index + 1]);
        const emptySelectionTail =
          mode === "selection" &&
          index === lastLine &&
          to === starts[index] &&
          to < snapshot.code.length;
        if (!emptySelectionTail && changedLines.has(index)) changed.push(projected);
        if (!emptySelectionTail && removedLines.has(index)) removed.add(projected);
      }
      // The closing directive itself is omitted, but a removal immediately before it still
      // belongs after the last line of a curated block.
      if ((mode === "curated" || to === snapshot.code.length) && removedLines.has(lastLine + 1)) {
        removed.add(firstProjected + lastLine - firstLine + 1);
      }

      while (tokenIndex < originalTokens.length && originalTokens[tokenIndex].to <= from) {
        tokenIndex += 1;
      }
      for (let index = tokenIndex; index < originalTokens.length; index += 1) {
        const token = originalTokens[index];
        if (token.from >= to) break;
        tokens.push({
          from: offset + Math.max(from, token.from) - from,
          to: offset + Math.min(to, token.to) - from,
          kind: token.kind,
        });
      }

      if (
        selectionFrom >= 0 &&
        selectionFrom === selectionTo &&
        from <= selectionFrom &&
        selectionFrom <= to
      ) {
        anchor = head = offset + selectionFrom - from;
      } else if (selectionFrom >= 0 && selectionFrom < to && selectionTo > from) {
        if (firstSelected < 0) firstSelected = offset + Math.max(from, selectionFrom) - from;
        lastSelected = offset + Math.min(to, selectionTo) - from;
      }
    }
    if (firstSelected >= 0) {
      [anchor, head] =
        snapshot.anchor <= snapshot.head
          ? [firstSelected, lastSelected]
          : [lastSelected, firstSelected];
    }
  }

  return {
    tab: active.tab,
    code: slices.join("\n"),
    anchor,
    head,
    dirty: active.dirty,
    changed,
    removed: Array.from(removed),
    projection: { mode, sourceLines, tokens },
  };
}

/** Build an overlay snapshot without touching the editor or the execution state. */
export function createOverlaySnapshotBuilder() {
  const cachedRanges = new Map();
  return (mode, input) => {
    const active = buildEditorSnapshot(input);
    if (mode === "selection") {
      const from = Math.min(active.anchor, active.head);
      const to = Math.max(active.anchor, active.head);
      const ranges = from >= 0 && from !== to ? [{ from, to }] : [];
      return project(active, mode, [{ snapshot: active, ranges }]);
    }
    if (mode !== "curated") return active;
    const parts = ["setup", "main"].map((tab) => {
      const snapshot =
        tab === active.tab ? active : buildEditorSnapshot({ ...input, tab, selection: null });
      const cached = cachedRanges.get(tab);
      let ranges = cached?.ranges;
      if (cached?.code !== snapshot.code) {
        ranges = displayRanges(snapshot.code);
        cachedRanges.set(tab, { code: snapshot.code, ranges });
      }
      return { snapshot, ranges };
    });
    return project(active, mode, parts);
  };
}
