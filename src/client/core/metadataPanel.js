import { isolateHistory, undo } from "@codemirror/commands";
import { javascript } from "@codemirror/lang-javascript";
import { openSearchPanel } from "@codemirror/search";
import { EditorState } from "@codemirror/state";
import { oneDark } from "@codemirror/theme-one-dark";
import { EditorView, basicSetup } from "codemirror";
import { strictJSON } from "./collection.js";
import { associated, configuration, inspect, roots, searchMetadata } from "./configuration.js";
import { inheritedDraft, localPath } from "./profileAdapter.js";
import { renderResolved } from "./resolvedView.js";
export function metadataPanel({ store, slots, events, contexts, library, preview }) {
  const find = (id) => document.getElementById(id);
  const mount = find("editor-content"),
    panel = document.createElement("section");
  const button = document.createElement("button");
  button.className = "editor-tab";
  button.textContent = "Metadata";
  find("editor-tabs").append(button);
  panel.className = "metadata-panel";
  panel.innerHTML = `<div><select title="Document"></select><label><input type="checkbox" checked>Follow Scene</label><button>Search</button><button>Format</button></div>
 <div hidden><input placeholder="Keys, paths, values"><input placeholder="Namespace"><select><option>All</option><option>Bank</option><option>Document</option></select><select title="Matches"></select></div>
 <nav></nav><div><button>Source</button><button>Resolved</button><button>Changes</button><button>Apply</button><button>Save & Apply</button><button>Discard draft</button></div>
 <article></article><pre hidden></pre><output></output>`;
  mount.after(panel);
  const [root, scope, hits] = panel.querySelectorAll("select");
  const [follow, query, ns] = panel.querySelectorAll("input");
  const [search, format, source, resolved, changes, apply, both, discard] =
    panel.querySelectorAll("button");
  const bar = panel.querySelector("nav"),
    article = panel.querySelector("article"),
    pre = panel.querySelector("pre"),
    status = panel.querySelector("output");
  const tools = find("auto-run-checkbox").closest("label"),
    run = find("run-btn"),
    save = find("save-btn");
  const tempo = document.createElement("button");
  if (window.hydractrlLinkTiming?.tempo) {
    tempo.textContent = "Tap";
    tempo.title = "Tap twice for local tempo while Link is unsynced";
    const bpm = document.createElement("input");
    bpm.type = "number";
    bpm.min = 20;
    bpm.max = 400;
    bpm.placeholder = "BPM";
    bpm.style.width = "55px";
    bpm.title = "Set local BPM (20–400)";
    bpm.onchange = async () =>
      report(
        (await window.hydractrlLink.tempo(bpm.valueAsNumber))
          ? "Local tempo set"
          : "Invalid BPM or Link synced",
      );
    tempo.onclick = async () => {
      const ok = await window.hydractrlLink.tap();
      report(
        ok === undefined ? "Tap again" : ok ? "Local tempo set" : "Invalid tempo or Link synced",
      );
    };
    panel.firstChild.append(tempo, bpm);
  }
  const originals = [run, save].map((b) => ({ label: b.firstChild.textContent, title: b.title }));
  let selectedView = source;
  function selectView(next) {
    selectedView = next;
    for (const tab of [source, resolved, changes])
      tab.setAttribute("aria-pressed", String(tab === next));
    article.hidden = next !== source;
    pre.hidden = next === source;
    format.disabled = next !== source;
  }
  const service = configuration(store, localStorage, library);
  const histories = new Map();
  let doc,
    view,
    active = false;
  function report(message) {
    status.textContent = message;
  }
  function attempt(fn) {
    return async () => {
      const origin = doc;
      try {
        await fn();
      } catch (error) {
        if (origin === doc || origin?.key === doc?.key) report(error.message);
      }
    };
  }
  const current = () =>
    slots.getEditorSlot() ?? { bank: slots.getBank(), slot: slots.getActiveSlotIndex() };
  function showSource() {
    selectView(source);
    view?.focus();
  }
  function navigate(id, path = []) {
    if (view) {
      histories.set(doc.key, view.state);
      view.destroy();
    }
    doc = service.open(id, path);
    root.replaceChildren(...roots(store.data).map((r) => new Option(r.label, r.id)));
    root.value = id;
    const { value } = inspect(store.data, id, path);
    bar.replaceChildren();
    function crumb(label, p) {
      const b = document.createElement("button");
      b.textContent = label;
      b.onclick = () => {
        follow.checked = false;
        navigate(id, p);
      };
      bar.append(b);
    }
    crumb("Metadata", []);
    path.forEach((k, i) => crumb("› " + k, path.slice(0, i + 1)));
    for (const [k, v] of Object.entries(value ?? {}))
      if (v && typeof v === "object") crumb("↓ " + k, [...path, k]);
    const prior = histories.get(doc.key);
    const state =
      prior?.doc.toString() === doc.text
        ? prior
        : EditorState.create({
            doc: doc.text,
            extensions: [
              basicSetup,
              javascript(),
              oneDark,
              EditorView.updateListener.of((update) => {
                if (!update.docChanged) return;
                try {
                  doc.edit(update.state.doc.toString());
                  strictJSON(doc.text);
                  report("Draft · local only");
                } catch (error) {
                  report(error.message);
                }
              }),
            ],
          });
    view = new EditorView({ state, parent: article });
    report(
      (localStorage.getItem(doc.key) ? "Recovered draft" : "Saved source") +
        " · Output " +
        contexts.focused().toUpperCase(),
    );
    restoreView();
  }
  function restoreView() {
    if (selectedView === source) showSource();
    else {
      pre.textContent = "";
      selectedView.click();
    }
  }
  function refresh() {
    if (!active) return;
    if (follow.checked) navigate(...associated(store.data, current()));
    else restoreView();
  }
  function toggle(open) {
    active = open;
    panel.hidden = !open;
    mount.hidden = open;
    tools.hidden = open;
    button.classList.toggle("active", open);
    for (const tab of find("editor-tabs").querySelectorAll("[data-tab]"))
      if (open) tab.classList.remove("active");
    if (open) {
      run.firstChild.textContent = "Validate ";
      run.title = "Validate metadata (Ctrl+Enter or Cmd+Enter)";
      save.firstChild.textContent = "Save local ";
      save.title = "Save metadata locally (Ctrl+S or Cmd+S)";
      if (!doc || follow.checked) refresh();
      else restoreView();
    } else {
      [run, save].forEach((b, i) => {
        b.firstChild.textContent = originals[i].label;
        b.title = originals[i].title;
      });
    }
  }
  toggle(false);
  button.onclick = () => toggle(true);
  for (const tab of find("editor-tabs").querySelectorAll("[data-tab]"))
    tab.addEventListener(
      "click",
      () => {
        toggle(false);
        tab.classList.add("active");
      },
      true,
    );
  root.onchange = () => {
    follow.checked = false;
    navigate(root.value);
  };
  follow.onchange = refresh;
  for (const event of ["performance:focus", "sketch:run", "slots:changed", "preset:change"])
    events.on(event, refresh);
  function findAll() {
    const { bank } = inspect(store.data, doc.id, doc.path);
    const matches = searchMetadata(
      store.data,
      query.value,
      scope.selectedIndex === 1 ? bank?.id : scope.selectedIndex === 2 ? doc.id : null,
      ns.value,
    );
    hits.replaceChildren(
      new Option(matches.length + " matches", ""),
      ...matches.map(([id, path, text]) => new Option(text, JSON.stringify([id, path]))),
    );
  }
  query.oninput = ns.oninput = scope.onchange = findAll;
  hits.onchange = () => {
    if (hits.value) {
      follow.checked = false;
      navigate(...JSON.parse(hits.value));
    }
  };
  search.onclick = () => {
    query.parentElement.hidden = !query.parentElement.hidden;
    query.focus();
    findAll();
  };
  format.onclick = attempt(() =>
    view.dispatch({
      changes: {
        from: 0,
        to: view.state.doc.length,
        insert: JSON.stringify(strictJSON(doc.text), null, 2),
      },
    }),
  );
  source.onclick = showSource;
  function redraw() {
    const { next } = doc.validate();
    const info = library?.resolve?.(next, doc, current(), contexts.get());
    if (!info)
      throw Error(
        "Library resolver unavailable for this document. Source and Changes remain available.",
      );
    renderResolved(
      pre,
      info,
      reset,
      attempt(() => {
        if (undo(view)) {
          selectView(source);
          redraw();
          pre.querySelector("button")?.focus({ preventScroll: true });
        } else report("No previous edit");
      }),
    );
    selectView(resolved);
  }
  function reset(owner) {
    if (!localPath(doc, owner)) return;
    return attempt(() => {
      const insert = inheritedDraft(doc, owner);
      doc.validate(insert);
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert },
        annotations: isolateHistory.of("full"),
      });
      try {
        redraw();
      } catch (error) {
        undo(view);
        redraw();
        throw error;
      }
      pre.querySelector("button")?.focus({ preventScroll: true });
    });
  }
  for (const [b, mode] of [
    [resolved, "resolved"],
    [changes, "changes"],
  ])
    b.onclick = attempt(() => {
      if (selectedView === b) selectView(source);
      if (mode === "resolved") return redraw();
      const { next } = doc.validate();
      const info = library?.resolve?.(next, doc, current(), contexts.get());
      pre.textContent = JSON.stringify(
        { saved: JSON.parse(doc.base), draft: strictJSON(doc.text), origins: info?.origins },
        null,
        2,
      );
      selectView(b);
    });
  discard.onclick = () => {
    if (confirm("Discard local draft and load saved source?")) {
      localStorage.removeItem(doc.key);
      navigate(doc.id, doc.path);
    }
  };
  const action = (persist, live) =>
    attempt(async () => {
      const { next, warnings } = persist ? doc.save() : doc.validate();
      if (persist) {
        events.emit("slots:metadata");
        navigate(doc.id, doc.path);
      }
      report(
        (persist ? "Saved" : "Valid") + " · " + (warnings.join(" · ") || "Host checks passed"),
      );
      if (live) {
        if (!preview) throw Error("Preview unavailable. No restart performed.");
        const lane = contexts.get();
        await preview(next, doc, lane);
        report("Applied to " + lane.id.toUpperCase());
      }
    });
  apply.onclick = action(false, true);
  both.onclick = action(true, true);
  for (const [b, persist] of [
    [run, false],
    [save, true],
  ])
    b.addEventListener(
      "click",
      (e) => {
        if (active) {
          e.stopImmediatePropagation();
          action(persist, false)();
        }
      },
      true,
    );
  window.addEventListener(
    "keydown",
    (e) => {
      if (!active || !(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (!["enter", "s", "f"].includes(k) || (e.key === "Enter" && e.isComposing)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (k === "f") {
        if (e.shiftKey) {
          query.parentElement.hidden = false;
          query.focus();
          findAll();
        } else {
          showSource();
          openSearchPanel(view);
        }
      } else action(k === "s", false)();
    },
    true,
  );
  panel.addEventListener("keydown", (e) => e.stopPropagation());
}
