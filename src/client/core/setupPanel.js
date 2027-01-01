import { notify, notifyError } from "./notify.js";
import { setupStatus } from "./setupExecution.js";
import { comparison, exportSetup, label, readSetup } from "./setupFiles.js";

export function setupPanel({ store, dual, contexts, editor, tabs, events, mount, rebuild }) {
  const focus = contexts.focused;
  const panel = document.createElement("div");
  panel.className = "setup-tools";
  panel.innerHTML =
    '<strong></strong><button class="mode"></button><button>Import Setup</button><button>Export Setup</button>';
  mount.before(panel);
  const [mode, load, save] = panel.querySelectorAll("button");
  const indicators = ["a", "b"].map((id) => {
    const span = document.createElement("span");
    span.className = "setup-execution";
    panel.append(span);
    return { span, id };
  });
  const action = document.createElement("button");
  if (rebuild) {
    action.textContent = "Rebuild & Run";
    action.onclick = () => rebuild(focus());
    const prepare = document.createElement("button");
    prepare.textContent = "Load Without Running";
    prepare.onclick = () => window.slotsPanel?.prepareScene();
    panel.append(prepare, action);
  }
  const badge = document.querySelector('[data-tab="setup"].editor-tab');
  const target = () =>
    store.shared ? "Shared · A + B" : "Independent · Output " + focus().toUpperCase();
  const normalize = (s) => s.replace(/\r\n?/g, "\n");
  function refresh() {
    panel.hidden = tabs.current() !== "setup";
    panel.firstChild.textContent = label(store.read(focus()));
    for (const { span, id } of indicators) {
      span.hidden = id === "b" && !dual();
      if (span.hidden) continue;
      const status = setupStatus(contexts.get(id), store.read(id));
      const lane = contexts.get(id);
      span.textContent =
        id.toUpperCase() +
        " · " +
        (status === "Current"
          ? "Running"
          : status === "Modified since execution"
            ? "Setup changed"
            : status) +
        (lane.candidate ? " · Sketch prepared" : "");
      span.title =
        "Output " +
        id.toUpperCase() +
        " Setup execution. " +
        status +
        ". Separate from saving. Unused GLSL is unverified.";
      if (lane.lastDiagnostic) span.title += " Last failure: " + lane.lastDiagnostic;
    }
    action.disabled = !!contexts.get(focus()).rebuilding;
    action.title = "Replace Output " + focus().toUpperCase() + " and clear feedback history";
    mode.textContent = target();
    mode.title = store.shared ? "Switch to Independent" : "Switch to Shared";
    const pending = (dual() ? ["a", "b"] : ["a"]).filter((id) => {
      const lane = contexts.get(id);
      return (
        lane.needsRebuild ||
        lane.lostRenderer ||
        (lane.executedSetup !== undefined && lane.executedSetup !== store.read(id))
      );
    });
    badge.textContent = pending.length
      ? "Setup · " +
        (pending.some((id) => contexts.get(id).needsRebuild || contexts.get(id).lostRenderer)
          ? "check "
          : "rerun ") +
        pending.join("+").toUpperCase()
      : "Setup";
  }
  function sync() {
    if (tabs.current() !== "setup") return;
    const code = editor.getCode();
    if (normalize(store.read(focus())) === code) return;
    try {
      store.write(focus(), code);
      refresh();
    } catch (error) {
      notifyError("Setup not saved: " + error.message);
    }
  }
  editor.onUpdate(sync);
  for (const event of [
    "setup:execution",
    "performance:focus",
    "sketch:run",
    "performance:connect",
    "performance:disconnect",
  ])
    events.on(event, refresh);
  const replace = () => {
    if (tabs.current() === "setup") editor.setCode(store.read(focus()));
    refresh();
  };
  mode.onclick = () => {
    try {
      if (store.shared) store.split();
      else {
        const a = store.read("a"),
          b = store.read("b");
        if (a === b) store.merge();
        else {
          const dialog = document.createElement("dialog");
          dialog.className = "setup-tools";
          const title = document.createElement("strong");
          title.textContent = "Choose Shared Setup. Both originals will be backed up.";
          dialog.append(title);
          for (const id of ["a", "b", null]) {
            const button = document.createElement("button");
            button.textContent = id
              ? "Use " + id.toUpperCase() + " · " + label(store.read(id))
              : "Cancel";
            button.onclick = () => {
              dialog.close();
              if (!id) return;
              try {
                if (store.read("a") !== a || store.read("b") !== b)
                  throw Error("Setup changed. Try again.");
                store.merge(id);
                replace();
              } catch (error) {
                notifyError(error.message);
              }
            };
            dialog.append(button);
          }
          document.body.append(dialog);
          dialog.onclose = () => dialog.remove();
          dialog.showModal();
          dialog.lastChild.focus();
          return;
        }
      }
      replace();
    } catch (error) {
      notifyError(error.message);
    }
  };
  load.onclick = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".js";
    const initial = target();
    input.onchange = async () => {
      if (!input.files.length) return;
      try {
        const source = await readSetup(input.files[0]);
        if (initial !== target()) throw Error("Output changed. Try again.");
        const old = store.read(focus());
        const message = [
          "Import Setup — " + target(),
          "Current: " + label(old),
          "Incoming: " + label(source),
          comparison(old, source),
          "Use only trusted JavaScript. Import changes the editor only. Existing renderers keep their Setup. The Sketch may need replacement. Load Without Running lets you prepare one before Rebuild & Run executes the current editor contents.",
        ].join("\n");
        if (!confirm(message)) return;
        store.write(focus(), source);
        replace();
        if (source !== old)
          notify(
            "Setup changed in editor only. Check the Sketch or choose Load Without Running before Rebuild & Run.",
            { duration: 10000 },
          );
      } catch (error) {
        notifyError("Setup import: " + error.message);
      }
    };
    input.click();
  };
  save.onclick = async () => {
    try {
      const result = await exportSetup(store.read(focus()));
      if (result !== "cancelled") notify(result === "saved" ? "Setup saved" : "Download requested");
    } catch (error) {
      notifyError(error.message, { duration: 12000 });
    }
  };
  refresh();
  if (store.divergent)
    notify("Different Setups preserved. In Setup, click Independent to choose a Shared source.", {
      duration: 9000,
    });
  return refresh;
}
