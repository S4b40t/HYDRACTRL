/**
 * AutoRunPlugin - re-run the sketch shortly after every keystroke.
 *
 * Wires the "Auto Run" checkbox in the editor toolbar, persists the setting,
 * and provides the Ctrl/⌘+Y keyboard toggle. The run itself is debounced so
 * fast typing doesn't hammer the interpreter mid-performance.
 */

const STORAGE_KEY = "hydractrl-auto-run";
const RUN_DELAY_MS = 250;

export function createAutoRunPlugin() {
  return {
    id: "auto-run",
    name: "Auto Run",
    description: "Re-runs the sketch after typing pauses (toggle with Ctrl/⌘+Y)",

    setup(ctx) {
      let enabled = ctx.storage.get(STORAGE_KEY) === "true";
      let runTimer = null;

      const checkbox = document.getElementById("auto-run-checkbox");
      const settings = ctx.getPanels?.().editorPreferences;
      const label = document.createElement("label");
      const preference = document.createElement("input");
      preference.type = "checkbox";
      preference.checked = enabled;
      label.append(preference, "Auto Run after typing stops");
      settings?.append(label);

      function setEnabled(value) {
        enabled = value;
        if (checkbox) checkbox.checked = enabled;
        preference.checked = enabled;
        ctx.storage.set(STORAGE_KEY, enabled);
        ctx.events.emit("autorun:changed", { enabled });
      }

      function toggle() {
        setEnabled(!enabled);
      }

      const onCheckboxChange = (e) => {
        setEnabled(e.target.checked);
      };

      if (checkbox) {
        checkbox.checked = enabled;
        checkbox.addEventListener("change", onCheckboxChange);
      }
      preference.addEventListener("change", onCheckboxChange);

      const onKeyDown = (e) => {
        // Ctrl/⌘+Y toggles auto-run from anywhere
        if ((e.ctrlKey || e.metaKey) && e.key === "y") {
          e.preventDefault();
          toggle();
          ctx.editor.focus();
          return;
        }

        if (enabled) {
          const outputId = ctx.getFocusedOutput?.();
          clearTimeout(runTimer);
          runTimer = setTimeout(() => {
            if (ctx.getFocusedOutput?.() === outputId) ctx.runCode();
          }, RUN_DELAY_MS);
        }
      };
      const offFocus = ctx.events.on("performance:focus", () => clearTimeout(runTimer));
      window.addEventListener("keydown", onKeyDown);

      return {
        api: { toggle, isEnabled: () => enabled },
        dispose() {
          clearTimeout(runTimer);
          offFocus();
          window.removeEventListener("keydown", onKeyDown);
          if (checkbox) checkbox.removeEventListener("change", onCheckboxChange);
          preference.removeEventListener("change", onCheckboxChange);
          label.remove();
        },
      };
    },
  };
}
