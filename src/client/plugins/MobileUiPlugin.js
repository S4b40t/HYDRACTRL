/**
 * MobileUiPlugin - the phone experience.
 *
 * On a phone the editor is unusable, so this plugin hides it and adds:
 *  - a read-only code overlay showing the current sketch (updated by the
 *    slots panel through the `window.codeOverlay` global);

 *
 * Does nothing on computers and tablets, which get the full interface.
 */

export function createMobileUiPlugin() {
  return {
    id: "mobile-ui",
    name: "Mobile UI",
    description: "Code overlay for phones",

    setup(ctx) {
      if (!ctx.isMobile) return;

      // --- Read-only code overlay -------------------------------------
      const overlay = document.createElement("div");
      overlay.className = "code-overlay";
      overlay.id = "code-overlay";

      const textarea = document.createElement("textarea");
      textarea.readOnly = true;
      textarea.value = ctx.editor.state.doc.toString();

      overlay.appendChild(textarea);
      document.body.appendChild(overlay);

      const updateOverlay = (code) => {
        textarea.value = code || "";
      };

      const toggleOverlay = (visible) => {
        overlay.classList.toggle("visible", visible);
      };

      // The slots panel pushes loaded scene code through this global
      window.codeOverlay = {
        update: updateOverlay,
        toggle: toggleOverlay,
        element: overlay,
      };

      // --- Hide the desktop editor ------------------------------------
      const editorContainer = document.getElementById("editor-container");
      const previousEditorDisplay = editorContainer ? editorContainer.style.display : "";
      if (editorContainer) {
        editorContainer.style.display = "none";
      }

      return {
        api: { updateOverlay, toggleOverlay },
        dispose() {
          overlay.remove();

          if (editorContainer) {
            editorContainer.style.display = previousEditorDisplay;
          }
          if (window.codeOverlay && window.codeOverlay.element === overlay) {
            window.codeOverlay = undefined;
          }
        },
      };
    },
  };
}
