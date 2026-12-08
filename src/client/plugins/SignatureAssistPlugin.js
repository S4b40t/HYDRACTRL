import { syntaxTree } from "@codemirror/language";
import { StateEffect, StateField } from "@codemirror/state";
import { EditorView, showTooltip } from "@codemirror/view";
import { hydraCompletionScope } from "../../utils/hydraCompletions.js";
import { createCustomSignatureResolver } from "./customSignatures.js";
import { hydraCallAtCursor, parameterLabel } from "./hydraSignature.js";

const dismiss = StateEffect.define();
const STORAGE_KEY = "hydractrl-signature-assist";

// CodeMirror mounts style modules once per document and keeps them mounted.
const signatureTheme = EditorView.baseTheme({
  ".cm-signature-assist": {
    padding: "4px 8px",
    pointerEvents: "none",
    maxWidth: "min(64ch, 90vw)",
    overflowWrap: "anywhere",
    whiteSpace: "pre-wrap",
  },
  "&:not(.cm-focused) .cm-signature-assist": { visibility: "hidden" },
  ".cm-signature-doc": {
    marginTop: "4px",
    fontFamily: "system-ui, sans-serif",
    whiteSpace: "normal",
    display: "-webkit-box",
    WebkitBoxOrient: "vertical",
    WebkitLineClamp: "3",
    overflow: "hidden",
  },
  ".cm-signature-assist strong": { textDecoration: "underline" },
});

export function signatureExtension(
  editor,
  getTransforms = () => undefined,
  getCapabilities = () => undefined,
) {
  const resolve = createCustomSignatureResolver(editor);
  const getTransform = (name) => {
    const transforms = getTransforms();
    return transforms && Object.hasOwn(transforms, name) ? transforms[name] : undefined;
  };
  const signature = StateField.define({
    create: () => null,
    update(previous, transaction) {
      // A background parse update must not reopen a dismissed hint.
      if (transaction.effects.some((effect) => effect.is(dismiss))) return false;
      if (!transaction.docChanged && !transaction.selection) {
        if (
          previous === false ||
          syntaxTree(transaction.startState) === syntaxTree(transaction.state)
        ) {
          return previous;
        }
      }
      let lookup;
      const call = hydraCallAtCursor(
        transaction.state,
        (name, position) => {
          if (lookup === undefined) lookup = resolve(transaction.state);
          return lookup ? lookup(name, position) : null;
        },
        getTransform,
        getCapabilities(),
      );
      if (!call) return null;
      if (
        call.pos === previous?.pos &&
        call.active === previous.active &&
        call.name === previous.name &&
        call.description === previous.description &&
        call.params.length === previous.params.length &&
        call.params.every(
          (parameter, index) =>
            parameterLabel(parameter) === parameterLabel(previous.params[index]) &&
            parameter.documentation === previous.params[index].documentation,
        )
      )
        return previous;

      return {
        ...call,
        above: true,
        create() {
          const dom = document.createElement("div");
          dom.className = "cm-signature-assist";
          const label = document.createElement("div");
          label.className = "cm-signature-label";
          label.append(`${call.name}(`);
          call.params.forEach((parameter, index) => {
            if (index) label.append(", ");
            const param = document.createElement(index === call.active ? "strong" : "span");
            param.textContent = parameterLabel(parameter);
            label.append(param);
          });
          label.append(")");
          dom.append(label);
          for (const [kind, text] of [
            ["summary", call.description],
            ["parameter", call.params[call.active]?.documentation],
          ]) {
            if (!text) continue;
            const doc = document.createElement("div");
            doc.className = `cm-signature-doc cm-signature-${kind}`;
            doc.textContent = text;
            dom.append(doc);
          }
          return { dom };
        },
      };
    },
    provide: (field) => showTooltip.from(field, (value) => value || null),
  });

  return [
    signature,
    hydraCompletionScope.of({ resolve, getTransforms, getCapabilities }),
    EditorView.focusChangeEffect.of((_state, focused) => (focused ? null : dismiss.of(null))),
    EditorView.domEventObservers({
      keydown(event, view) {
        if (event.key === "Escape" && view.state.field(signature)) {
          view.dispatch({ effects: dismiss.of(null) });
        }
      },
    }),
    signatureTheme,
  ];
}

export function createSignatureAssistPlugin({ link, getPrimaryTransforms } = {}) {
  return {
    id: "signature-assist",
    name: "Signature Assist",
    setup({ editor, hydra, isMobile, storage, getPanels }) {
      if (isMobile) return;
      const extension = signatureExtension(
        editor,
        () => getPrimaryTransforms?.() ?? hydra?.generator?.glslTransforms,
        () => ({ midi: true, audio: hydra?.synth?.a, link }),
      );
      const label = document.createElement("label");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = storage?.get(STORAGE_KEY) !== "false";
      label.append(checkbox, "Signature Assist");
      getPanels?.().editorPreferences?.append(label);
      let removeExtension = checkbox.checked ? editor.addExtension(extension) : null;
      const update = () => {
        if (storage && !storage.set(STORAGE_KEY, checkbox.checked)) {
          checkbox.checked = Boolean(removeExtension);
          return;
        }
        removeExtension?.();
        removeExtension = checkbox.checked ? editor.addExtension(extension) : null;
      };
      checkbox.addEventListener("change", update);
      return () => {
        checkbox.removeEventListener("change", update);
        label.remove();
        removeExtension?.();
      };
    },
  };
}
