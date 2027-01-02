import { tickHydra } from "./core/dynamics.js";
import { presetPanel } from "./core/presetPanel.js";
import { capture, choices, resolvePreset } from "./core/presets.js";
let presets;
import { createDocPanel } from "../DocPanel.js";
import { createMidiManager } from "../MidiManager.js";
import { createSlotParameterStorage, createSlotsPanel } from "../SlotsPanel.js";
// Import utilities
import { createStatsPanel } from "../StatsPanel.js";
import { VERSION } from "../project.js";
import { SKETCHES, sketchSource } from "../sketches.js";
import { createCodeMirrorEditor } from "../utils/CodeMirrorEditor.js";
import { isPhone, isTablet, isTouchFirst } from "../utils/DeviceDetection.js";
import { makeDraggable, trackPointerDrag } from "../utils/Draggable.js";
import { savePanelPosition } from "../utils/PanelStorage.js";
import { createEventBus } from "./core/EventBus.js";
import { createPluginHost } from "./core/PluginHost.js";
import { createSafeStorage } from "./core/Storage.js";
import { createAudioInputs } from "./core/audioInput.js";
import { collection, collectionKey, normalizeCollection } from "./core/collection.js";
import { createColorControls } from "./core/colorControls.js";
import { createEditorTabs } from "./core/editorTabs.js";
import { library, previewRequest, snapshot } from "./core/library.js";
import { installLinkClient } from "./core/linkClient.js";
import "./core/specimen.js";
import { metadataPanel } from "./core/metadataPanel.js";
import { modulationPanel } from "./core/modulationPanel.js";
import { setupNavigationSettings } from "./core/navigationWindow.js";
import { notify, notifyError } from "./core/notify.js";
import { createPerformanceContexts } from "./core/performanceContexts.js";
import { createPerformancePanel } from "./core/performancePanel.js";
import { isPaletteTransition, runWithRecovery } from "./core/primaryRunner.js";
import { validateDraft } from "./core/rebuild.js";
import { createRenderLoop } from "./core/renderLoop.js";
import { createSettingsWindow } from "./core/settingsWindow.js";
import {
  acceptCandidate,
  blockedRun,
  diagnostic,
  executed,
  failed,
  prepareCandidate,
} from "./core/setupExecution.js";
import { setupPanel } from "./core/setupPanel.js";
import { openSetup } from "./core/setupStore.js";
import { applySketchParameters, executeSketch } from "./core/sketchRunner.js";
import { nextUiAction } from "./core/uiCycle.js";
import { createAbletonLinkPlugin } from "./plugins/AbletonLinkPlugin.js";
import { createAudioInputPlugin } from "./plugins/AudioInputPlugin.js";
import { createAudioWatchdogPlugin } from "./plugins/AudioWatchdogPlugin.js";
import { createAutoRunPlugin } from "./plugins/AutoRunPlugin.js";
import { createBreakoutPlugin } from "./plugins/BreakoutPlugin.js";
import { createCodeOverlayPlugin } from "./plugins/CodeOverlayPlugin.js";
import { createDesktopMediaPlugin } from "./plugins/DesktopMediaPlugin.js";
import { createDesktopMirrorPlugin } from "./plugins/DesktopMirrorPlugin.js";
import { createDesktopOutputPlugin } from "./plugins/DesktopOutputPlugin.js";
import { createFeedbackPlugin } from "./plugins/FeedbackPlugin.js";
import { createInfoPanelPlugin } from "./plugins/InfoPanelPlugin.js";
import { createMidiUiPlugin } from "./plugins/MidiUiPlugin.js";
import { createMobileUiPlugin } from "./plugins/MobileUiPlugin.js";
import { createOutputSyncPlugin } from "./plugins/OutputSyncPlugin.js";
import { createSignatureAssistPlugin } from "./plugins/SignatureAssistPlugin.js";
import { createSlotAdvancePlugin } from "./plugins/SlotAdvancePlugin.js";
import { createUrlSharePlugin, readSketchFromHash } from "./plugins/UrlSharePlugin.js";

// Shared application services: safe storage (never throws on quota errors or
// in private mode) and the event bus that panels and plugins communicate through.
const storage = createSafeStorage({
  onWriteError: () => {
    notifyError("Storage is full — changes may not persist. Export your banks and clear space.");
  },
});
const events = createEventBus();
const runPrefix = Math.random().toString(36).slice(2);
let parameterRunCount = 0;
let setups;
let dualEnabled = false;
let colorControls;
const performanceContexts = createPerformanceContexts({
  storage,
  mappings: createSlotParameterStorage(createSafeStorage({ backend: collection() })),
  onPalette: (id, value) => colorControls?.midi(id, value),
  onParameters: (outputId, state) => {
    if (outputId === "a") {
      if (window.mainHydra) applySketchParameters(window.mainHydra, state);
      if (window.breakoutHydra) applySketchParameters(window.breakoutHydra, state);
    }
    if (state) events.emit("sketch:parameters", { ...state, outputId });
  },
});
events.on("setup:replayed", ({ outputId, success, setup }) => {
  const lane = performanceContexts.get(outputId);
  if (lane.rebuilding || lane.pendingRuns) return;
  if (success) executed(lane, setup);
  else failed(lane, setup);
  events.emit("setup:execution", { outputId });
});
const parameters = performanceContexts.parameters;
const focusedOutput = performanceContexts.focused;
let secondarySync = null;

function nextParameterRun() {
  return `${runPrefix}-${++parameterRunCount}`;
}

// The audio input a.fft listens to, for every hydra instance on this page
// (the breakout window's too); the outputs follow through `audio:input`
const audioInputs = createAudioInputs({
  storage,
  onCalibration: () => events.emit("audio:calibration", {}),
  onChange: (state) => events.emit("audio:input", state),
});

// Helper function to debounce events
function debounce(func, wait) {
  let timeout;
  return function executedFunction(...args) {
    const later = () => {
      clearTimeout(timeout);
      func(...args);
    };
    clearTimeout(timeout);
    timeout = setTimeout(later, wait);
  };
}

// The editor's code until a scene loads: the first starter scene
const DEFAULT_CODE = sketchSource(SKETCHES[0]);

// Runs the main instance's sketches somewhere else when a plugin sets it (the
// desktop app runs them on its Syphon/Spout output and shows that output's
// frames); null runs them on the main instance itself
let mainSketchRunner = null;

// The XY pad's values, for sketches that use them. The pad and MIDI take
// over on computers and tablets; on phones they stay centred instead of undefined.
window.nanoX ??= 0.5;
window.nanoY ??= 0.5;

// Hand focus back to the editor after a button press, as keyboard users
// expect. Not on touch screens, where it would pop up the on-screen keyboard.
function refocusEditor(editor) {
  if (!isTouchFirst()) editor.focus();
}

// Initialize a CodeMirror editor for Hydra
function initEditor() {
  const editorContent = document.getElementById("editor-content");
  const editorContainer = document.getElementById("editor-container");

  // Enable resizing on the editor container
  editorContainer.style.resize = "both";
  editorContainer.style.overflow = "auto";

  setups = openSetup(localStorage, (error) =>
    notifyError("Setup migration pending: " + error.message),
  );

  // Create the hydra editor with CodeMirror
  const editor = createCodeMirrorEditor(editorContent, DEFAULT_CODE);

  // The Sketch and Setup tabs. Setup edits persist on document changes.
  const tabButtons = document.querySelectorAll(".editor-tab");
  const tabs = createEditorTabs(editor, {
    main: DEFAULT_CODE,
    setup: setups.read(focusedOutput()),
    onShow: (tab) => {
      refreshSetup?.();
      tabButtons.forEach((button) => {
        button.classList.toggle("active", !editorContent.hidden && button.dataset.tab === tab);
      });
    },
  });
  tabButtons.forEach((button) => {
    button.addEventListener("click", () => {
      tabs.show(button.dataset.tab);
      refocusEditor(editor);
    });
  });
  const refreshSetup = setupPanel({
    store: setups,
    dual: () => dualEnabled,
    contexts: performanceContexts,
    editor,
    tabs,
    events,
    mount: editorContent,
    rebuild: window.hydractrlDesktop?.rebuildOutput ? (id) => rebuildOutput(id, editor) : null,
  });
  editor.getTabCode = (tab) =>
    tab === "setup" ? setups.read(focusedOutput()) : tabs.getTabCode(tab);
  editor.getCurrentTab = tabs.current;
  // Both tabs' code, whichever is open: setup always runs with the sketch
  editor.getAllCode = () => ({ main: tabs.getMainCode(), setup: setups.read(focusedOutput()) });
  editor.capturePerformance = () => ({
    editor: { ...tabs.snapshot(), setup: undefined },
    history: { ...editor.capturePerformanceHistory(), setupSource: setups.read(focusedOutput()) },
  });
  editor.restorePerformance = (state, history, preserveTab = false) => {
    const selected = tabs.current();
    const setup = setups.read(focusedOutput());
    if (history && history.setupSource !== setup) {
      history.tabs.delete("setup");
      if (state.tab === "setup") history.state = null;
    }
    tabs.restore({ ...state, setup, history });
    if (preserveTab && !editorContent.hidden) tabs.show(selected);
  };

  // Make the editor draggable by the handle with position persistence
  makeDraggable(editorContainer, document.getElementById("editor-handle"), "editor-panel");

  // Touch screens draw no handle for CSS resize, so styles.css shows this
  // grip in the corner instead
  const resizeGrip = document.createElement("div");
  resizeGrip.className = "resize-grip editor-resize-grip";
  editorContainer.appendChild(resizeGrip);
  let resizeFrom = null;
  trackPointerDrag(resizeGrip, {
    start: (e) => {
      e.preventDefault();
      const rect = editorContainer.getBoundingClientRect();
      resizeFrom = { x: e.clientX, y: e.clientY, rect };
    },
    move: (e) => {
      // CSS sets the minimum size; the window the maximum, so the grip stays in reach
      const { x, y, rect } = resizeFrom;
      const width = Math.min(rect.width + e.clientX - x, window.innerWidth - rect.left);
      const height = Math.min(rect.height + e.clientY - y, window.innerHeight - rect.top);
      editorContainer.style.width = `${width}px`;
      editorContainer.style.height = `${height}px`;
    },
  });

  // Add a resize observer to save dimensions when resized
  const resizeObserver = new ResizeObserver(
    debounce(() => {
      // Skip saving if editor is being dragged to avoid conflicts
      if (editorContainer.classList.contains("dragging")) return;

      // Get the position and dimensions
      const position = {
        left: Number.parseInt(editorContainer.style.left || "0"),
        top: Number.parseInt(editorContainer.style.top || "0"),
        width: editorContainer.offsetWidth,
        height: editorContainer.offsetHeight,
      };

      // Save to localStorage
      savePanelPosition("editor-panel", position);
    }, 100),
  );

  // Start observing the editor container
  resizeObserver.observe(editorContainer);

  // Create a simplified API that mimics our previous interface. Its document
  // is the sketch, whichever tab is open: slots, the autosave and shared
  // links read and replace the sketch, never the setup code.
  return {
    // Match our previous API
    state: {
      doc: {
        toString: () => tabs.getMainCode(),
        get length() {
          return tabs.getMainCode().length;
        },
      },
    },
    dispatch: ({ changes }) => {
      if (typeof changes?.insert === "string") {
        // For loadCode functionality: shows the Sketch tab with the new code
        tabs.setMainCode(changes.insert);
      }
    },
    focus: () => editor.focus(),
    addExtension: editor.addExtension,
    getCurrentTab: tabs.current,
    getTabCode: editor.getTabCode,
    // The code lights up to show it ran; the code overlay flashes with it
    flash: (outputId = focusedOutput()) => {
      if (outputId === focusedOutput()) editor.flash();
      events.emit("editor:flash", { outputId });
    },
    // Add the raw editor object for direct access if needed
    _editor: editor,
  };
}

// Polyfill for Node.js 'global' that hydra-synth expects in the browser environment
if (typeof window !== "undefined" && typeof window.global === "undefined") {
  window.global = window;
}

// Check for WebGL support
function isWebGLSupported() {
  try {
    const canvas = document.createElement("canvas");
    return !!(
      window.WebGLRenderingContext &&
      (canvas.getContext("webgl") || canvas.getContext("experimental-webgl"))
    );
  } catch (e) {
    return false;
  }
}

// Initialize Hydra with proper canvas setup
async function initHydra() {
  try {
    // Check WebGL support first
    if (!isWebGLSupported()) {
      throw new Error("WebGL is not supported in your browser");
    }

    // Get or create the canvas element
    const canvasContainer = document.getElementById("hydra-canvas");
    const canvas = document.createElement("canvas");
    canvas.width = canvasContainer.clientWidth || 500;
    canvas.height = canvasContainer.clientHeight || 400;
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvasContainer.innerHTML = "";
    canvasContainer.appendChild(canvas);

    // Ensure we have the buffer ready for WebGL to use
    await new Promise((resolve) => setTimeout(resolve, 100));

    // Dynamically import hydra-synth
    const hydraModule = await import("hydra-synth");
    const HydraSynth = hydraModule.default || hydraModule;

    // Create a new hydra instance with explicit canvas reference
    // Thumbnails are always included in exports (small enough to fit)
    // We now use tiny 32x32 thumbnails with low quality compression

    return audioInputs.attach(
      () =>
        new HydraSynth({
          canvas: canvas,
          // Driven by our own render loop, which can be stopped (see core/renderLoop.js)
          autoLoop: false,
          detectAudio: true, // Enable audio reactivity for a.fft[]
          enableStreamCapture: false,
          numBins: 6, // Set bins for a.fft[0], a.fft[1], etc.
          numSources: 4, // Limit sources for better performance
          precision: "mediump", // Better performance
        }),
    );
  } catch (error) {
    console.error("Error initializing Hydra:", error);
    throw error; // Re-throw to handle in the calling function
  }
}

// Display error message to the user
function showErrorNotification(errorMessage) {
  // Remove any existing error notifications
  const existingErrors = document.querySelectorAll(".error-notification");
  existingErrors.forEach((el) => el.remove());

  // Create error notification element
  const errorNotification = document.createElement("div");
  errorNotification.className = "error-notification";

  // Create title
  const errorTitle = document.createElement("div");
  errorTitle.className = "error-title";
  errorTitle.textContent = "Hydra Error (click to dismiss)";

  // Create message
  const errorMessageEl = document.createElement("div");
  errorMessageEl.className = "error-message";
  errorMessageEl.textContent = errorMessage;

  // Add elements to notification
  errorNotification.appendChild(errorTitle);
  errorNotification.appendChild(errorMessageEl);
  if (errorMessage.includes("Load Without Running")) {
    const open = document.createElement("button");
    open.textContent = "Open Setup";
    open.onclick = () => document.querySelector('[data-tab="setup"].editor-tab')?.click();
    errorNotification.append(open);
  }

  // Add to body
  document.body.appendChild(errorNotification);

  // Allow clicking to dismiss
  errorNotification.addEventListener("click", () => {
    errorNotification.classList.add("fade-out");
    setTimeout(() => {
      if (errorNotification.parentNode) {
        document.body.removeChild(errorNotification);
      }
    }, 500);
  });

  // Auto-dismiss after 10 seconds
  setTimeout(() => {
    if (errorNotification.parentNode) {
      errorNotification.classList.add("fade-out");
      setTimeout(() => {
        if (errorNotification.parentNode) {
          document.body.removeChild(errorNotification);
        }
      }, 500);
    }
  }, 10000);
}

function commitPrepared(lane, slot) {
  if (!acceptCandidate(lane, slot)) return;
  if (lane.id === focusedOutput()) window.slotsPanel.restoreNavigation(lane.navigation);
  else
    events.emit("slots:changed", {
      ...window.slotsPanel.getState(slot.bank, slot.slot),
      outputId: lane.id,
    });
}
async function rebuildOutput(outputId, editor) {
  const lane = performanceContexts.get(outputId);
  if (lane.rebuilding || lane.pendingRuns) return notifyError("Output busy");
  const { main } = editor.getAllCode();
  const setup = editor.getCurrentTab() === "setup" ? editor.getCode() : editor.getAllCode().setup;
  const slot = window.slotsPanel?.getEditorSlot();
  const metadata = snapshot(collection().data, slot, outputId);
  if (
    lane.candidate &&
    (lane.candidate.sceneId !== metadata.sceneId || lane.candidate.bankId !== metadata.bankId)
  )
    return notifyError("Collection changed. Load the Sketch again.");
  const draft = structuredClone({
    outputId,
    slot,
    presetId: lane.candidate ? "initial" : lane.presetId,
    sketch: {
      setup,
      main,
      metadata,
      parameterRun: nextParameterRun(),
    },
    live: lane.candidate ? { values: {} } : capture(lane.definitions, lane.parameters.snapshot()),
    audio: {
      analyzer: audioInputs.getProfile(),
      choice: audioInputs.getChoice(),
      calibration: audioInputs.getCalibration(),
      gainDb: audioInputs.getGain(),
    },
  });
  lane.rebuilding = true;
  events.emit("setup:execution", { outputId, rebuilding: true });
  try {
    const valid = validateDraft(draft, outputId);
    if (valid !== true) throw Error("Preflight: " + valid);
    const result = await window.hydractrlDesktop.rebuildOutput(draft);
    if (result.cancelled) return;
    if (!result.success) {
      failed(lane, setup, result.rendererUnavailable);
      showErrorNotification(diagnostic(lane, "Rebuild", result.message));
      return;
    }
    lane.running = { ...draft.sketch, privateGeneration: result.generation };
    lane.slot = draft.slot;
    lane.presetId = draft.presetId;
    commitPrepared(lane, draft.slot);
    if (result.bandRanges !== undefined) lane.running.bandRanges = result.bandRanges;
    lane.definitions = result.parameters ?? [];
    const { values, customHues, warnings } = result.restored;
    lane.parameters.activate(
      draft.sketch.parameterRun,
      draft.slot,
      lane.definitions,
      values,
      result.catalog,
      customHues,
    );
    executed(lane, setup);
    events.emit("sketch:run", { ...lane.running, outputId });
    if (warnings.length) notifyError(warnings.join(", "));
    else notify("Output " + outputId.toUpperCase() + " rebuilt · frame rendered");
  } catch (error) {
    failed(lane, setup);
    showErrorNotification(diagnostic(lane, "Rebuild", error.message));
  } finally {
    lane.rebuilding = false;
    events.emit("setup:execution", { outputId, rebuilding: false, failed: lane.lostRenderer });
  }
}

// Run hydra code with setup support
async function runCode(
  editor,
  hydra,
  slot = window.slotsPanel?.getEditorSlot(),
  includeBreakout = false,
  initialPalette = undefined,
  startupSetup = undefined,
  preset = undefined,
) {
  try {
    // Get code from editor - check if it has tab support
    let setupCode = "";
    let mainCode;

    if (editor._editor && editor._editor.getAllCode) {
      // Editor has tab support, get both setup and main code
      const allCode = editor._editor.getAllCode();
      setupCode = startupSetup ?? allCode.setup;
      mainCode = allCode.main.trim();
    } else {
      // Fallback for direct editor access
      mainCode = editor.state ? editor.state.doc.toString() : editor.getCode();
    }
    // Remove any existing error notifications
    const existingErrors = document.querySelectorAll(".error-notification");
    existingErrors.forEach((el) => el.remove());

    // Shared with the output page so every render head runs sketches identically
    const isMain = hydra === window.mainHydra;
    const outputId = isMain ? focusedOutput() : "a";
    const lane = performanceContexts.get(outputId);
    if (isMain && blockedRun(lane)) throw Error(blockedRun(lane));
    const runningSketch = lane.running;
    const sameSketch = runningSketch?.setup === setupCode && runningSketch?.main === mainCode;
    const sketch =
      !isMain && sameSketch
        ? runningSketch
        : {
            setup: setupCode,
            main: mainCode,
            parameterRun: nextParameterRun(),
            metadata: snapshot(collection().data, slot, outputId),
          };
    if (isMain && preset) {
      sketch.metadata.preset = preset;
      if (presets?.preserve())
        sketch.metadata.carry = capture(lane.definitions, lane.parameters.snapshot());
    }
    if (initialPalette !== undefined) sketch.initialPalette = initialPalette;
    if (!isMain) {
      const result = await executeSketch(hydra, sketch);
      if (!result.success) throw new Error(result.message);
      applySketchParameters(hydra, lane.parameters.snapshot(), true);
      return true;
    }

    // Capture the code and slot before queuing, since a later recall may edit
    // the editor while this sketch is awaiting media or a desktop response.
    lane.pendingRuns = (lane.pendingRuns ?? 0) + 1;
    const run = lane.runs.then(async () => {
      lane.colorRun = true;
      events.emit("sketch:starting", { outputId });
      try {
        if (blockedRun(lane)) throw Error(blockedRun(lane));
        await runLane();
      } catch (error) {
        if (blockedRun(lane)) throw error;
        failed(lane, sketch.setup);
        const detail = diagnostic(lane, "Execution", error.message);
        events.emit("setup:execution", { outputId });
        throw Error(detail);
      } finally {
        lane.pendingRuns--;
        lane.colorRun = false;
        colorControls?.refresh();
      }
    });
    async function runLane() {
      const result =
        outputId === "b"
          ? ((await secondarySync?.api.runPrimary(sketch)) ?? {
              success: false,
              message: "Start Output B before running its sketch.",
            })
          : mainSketchRunner
            ? await mainSketchRunner(sketch)
            : await runWithRecovery(hydra, sketch, lane.running);
      if (!result.success) throw new Error(result.message);

      executed(lane, sketch.setup);
      lane.running = { ...sketch };
      if (outputId === "a") {
        try {
          setups.ranA(sketch.setup);
        } catch (error) {
          notifyError(error.message);
        }
      }
      if (result.runId) lane.running.runId = result.runId;
      if (result.bandRanges !== undefined) lane.running.bandRanges = result.bandRanges;
      lane.definitions = result.parameters ?? [];
      lane.slot = slot;
      if (slot) commitPrepared(lane, slot);
      lane.presetId = preset?.id ?? "initial";
      const resolved =
        preset && resolvePreset(lane.definitions, preset, sketch.metadata.carry, initialPalette);
      if (resolved?.warnings.length) notifyError(resolved.warnings.join(", "));
      const values =
        resolved?.values ??
        (initialPalette === undefined ? undefined : [["Palette", initialPalette]]);
      lane.parameters.activate(
        sketch.parameterRun,
        slot,
        lane.definitions,
        values,
        result.catalog,
        resolved?.customHues,
      );
      if (dualEnabled) performanceContexts.save(lane);
      events.emit("sketch:run", { ...lane.running, outputId });

      const breakout = window.breakoutHydra;
      if (outputId === "a" && includeBreakout && breakout && !window.breakoutWindow?.closed) {
        const breakoutResult = await executeSketch(breakout, lane.running);
        if (breakoutResult.success)
          applySketchParameters(breakout, lane.parameters.snapshot(), true);
        else showErrorNotification(breakoutResult.message);
      }
    }
    lane.runs = run.catch(() => {});
    await run;
    return true;
  } catch (error) {
    console.error("Error running Hydra code:", error);
    showErrorNotification(error.message || "Failed to execute Hydra code");
    return false;
  }
}

// Whether this page load has told a touch-screen user how to bring back the UI
let hiddenUiHintShown = false;

// A plugin's extra step for Ctrl/⌘+` while the UI is hidden (the code overlay
// plugin shows or hides the code over the visuals), and whether it was taken
// since the UI was last hidden (see core/uiCycle.js)
let hiddenUiStep = null;
let hiddenUiStepTaken = false;

// Show or hide the editor and all panels. Uses the visibility property to
// preserve layout. This is the single source of truth for UI visibility —
// used by the toggle button, the keyboard shortcut and startup restore.
function setUiVisibility(visible) {
  const editorContainer = document.getElementById("editor-container");
  const statsPanelElement = document.querySelector(".stats-panel");
  const slotsPanelElement = document.querySelector(".slots-panel");
  const docPanelElement = document.querySelector(".doc-panel");
  const xyPadPanelElement = document.querySelector(".xy-pad-panel");

  const xyPadVisible = storage.get("hydractrl-xy-pad-visible") === "true";
  const visibility = visible ? "visible" : "hidden";

  if (editorContainer) editorContainer.style.visibility = visibility;
  if (statsPanelElement) statsPanelElement.style.visibility = visibility;
  if (slotsPanelElement) slotsPanelElement.style.visibility = visibility;
  if (docPanelElement) docPanelElement.style.visibility = visibility;
  // Only touch the XY pad if it's supposed to be visible
  if (xyPadPanelElement && xyPadVisible) xyPadPanelElement.style.visibility = visibility;

  document.body.classList.toggle("ui-hidden", !visible);
  storage.set("hydractrl-ui-visible", visible ? "true" : "false");
  hiddenUiStepTaken = false;
  events.emit("ui:visibility", { visible });

  // Without a keyboard there is no Esc to press, so say it once
  if (!visible && isTouchFirst() && !hiddenUiHintShown) {
    hiddenUiHintShown = true;
    notify("Tap anywhere to bring back the interface", { duration: 3000 });
  }

  if (visible) {
    // Focus the editor and trigger resize after showing
    setTimeout(() => {
      if (window._editorProxy) {
        refocusEditor(window._editorProxy);
      }
      // Force a resize event to make sure sizes are updated
      window.dispatchEvent(new Event("resize"));
    }, 50);
  }
}

// Toggle editor and panel visibility
function toggleEditor() {
  const isVisible = storage.get("hydractrl-ui-visible") !== "false";
  setUiVisibility(!isVisible);
}

// Ctrl/⌘+`: hide the UI, take a plugin's step, bring the UI back
function cycleUi() {
  const visible = storage.get("hydractrl-ui-visible") !== "false";
  const action = nextUiAction({
    visible,
    hasStep: hiddenUiStep !== null,
    stepTaken: hiddenUiStepTaken,
  });
  if (action === "step") {
    hiddenUiStepTaken = true;
    hiddenUiStep();
  } else {
    setUiVisibility(action === "show");
  }
}

// Save code to local storage
function saveCode(editor) {
  const code = editor.state.doc.toString();
  if (focusedOutput() === "a") storage.set("hydractrl-code", code);
  if (dualEnabled) {
    const lane = performanceContexts.get();
    lane.editor = editor._editor.capturePerformance().editor;
    performanceContexts.save(lane);
  }
}

// Load code from local storage
function loadCode(editor) {
  const savedCode = localStorage.getItem("hydractrl-code");
  if (savedCode) {
    editor.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: savedCode },
    });

    // Update mobile code overlay if available
    if (window.codeOverlay) {
      window.codeOverlay.update(savedCode);
    }
  }
}

// Check if any scenes are stored in localStorage and import default bank if none
async function importDefaultScenesIfEmpty() {
  if (
    !localStorage.getItem(collectionKey) &&
    !collection().data.banks.some((b) => b.slots.length)
  ) {
    try {
      console.log("No saved scenes found. Importing default extension pack...");

      // Fetch the default extension pack
      const response = await fetch("/assets/banks/hydractrl-init-basic.json");
      if (!response.ok) {
        throw new Error(`Failed to fetch default extension pack: ${response.status}`);
      }

      const scenesData = await response.json();

      collection().save(normalizeCollection(scenesData));
      notify("Default scenes imported successfully!");

      return true;
    } catch (error) {
      console.error("Error importing default scenes:", error);
      return false;
    }
  }

  return true;
}

// Run Hydra code on both main and breakout windows
function runCodeOnAllInstances(editor, mainHydra, slot, palette, preset) {
  return runCode(editor, mainHydra, slot, true, palette, undefined, preset);
}

// Initialize the application
async function init() {
  try {
    // Phones get the mobile UI; tablets such as the iPad get the full interface
    // except MIDI and the breakout window, which don't work there
    const isMobile = isPhone();
    const tablet = isTablet();

    const editor = initEditor(); // No longer async
    const link = installLinkClient(window);
    const hydra = await initHydra();
    const renderLoop = createRenderLoop((dt) => {
      if (isPaletteTransition(hydra)) return;
      if (focusedOutput() === "a") {
        tickHydra(hydra, dt);
        return;
      }
      const x = window.nanoX;
      const y = window.nanoY;
      const primary = performanceContexts.get("a").xy;
      window.nanoX = primary.nanoX;
      window.nanoY = primary.nanoY;
      try {
        tickHydra(hydra, dt);
      } finally {
        window.nanoX = x;
        window.nanoY = y;
      }
    });
    renderLoop.start();
    window.addEventListener("pagehide", (event) => {
      if (event.persisted) return;
      renderLoop.stop();
      audioInputs.dispose();
    });

    // Apply UI visibility state from localStorage right after panels are created.
    // Only applies when explicitly hidden, so first-time users see the UI.
    const applyUiVisibility = () => {
      if (storage.get("hydractrl-ui-visible") === "false") {
        setUiVisibility(false);
      }
    };

    const { P5Wrapper } = await import("./p5-wrapper.ts");

    window.P5 = P5Wrapper; // Expose P5 globally for use in the editor

    // Store references to these globally
    window.mainHydra = hydra;
    window.breakoutHydra = null;
    window.breakoutWindow = null;

    // Set up event listeners
    document.getElementById("run-btn").addEventListener("click", async () => {
      const outputId = focusedOutput();
      const success = await runCodeOnAllInstances(editor, hydra);
      if (success) {
        editor.flash(outputId);
        if (outputId === focusedOutput()) refocusEditor(editor);
      }
    });

    document.getElementById("save-btn").addEventListener("click", () => {
      // First save to regular storage
      saveCode(editor);

      // Then save to active slot if slots panel exists
      if (window.slotsPanel) {
        const savedSlotInfo = window.slotsPanel.saveToActiveSlot();

        // Move to next slot if the option is enabled, passing the slot we just saved to
        if (window.moveToNextSlotOnSave && window.moveToNextSlot) {
          // Add debug to check what's happening
          console.log("Save button: Moving to next slot with info:", savedSlotInfo);
          window.moveToNextSlot(savedSlotInfo);
        }
      } else {
        // Show temporary "Saved!" notification only if not using slots
        notify("Saved!", { duration: 1500 });
      }

      refocusEditor(editor); // Return focus to editor after saving
    });

    // Add keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      // Ctrl+Enter or Cmd+Enter to run code
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        const outputId = focusedOutput();
        runCodeOnAllInstances(editor, hydra).then((success) => {
          if (success) {
            editor.flash(outputId);
            if (outputId === focusedOutput()) editor.focus();
          }
        });
      }

      // Ctrl+S or Cmd+S to save code
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        saveCode(editor);
        // Also save to active slot if slots panel exists
        if (window.slotsPanel) {
          const savedSlotInfo = window.slotsPanel.saveToActiveSlot();

          // Move to next slot if the option is enabled, passing the slot we just saved to
          if (window.moveToNextSlotOnSave && window.moveToNextSlot) {
            // Add debug to check what's happening
            console.log("Moving to next slot with info:", savedSlotInfo);
            window.moveToNextSlot(savedSlotInfo);
          }
        }
      }

      // (Ctrl/⌘+Y auto-run toggle lives in the AutoRunPlugin)

      // Ctrl/Cmd+` (backtick) to hide the UI, then show or hide the code over
      // the visuals, then bring the UI back. Match on the physical key (e.code)
      // so this works on international keyboard layouts where "`" needs a
      // modifier or doesn't exist (issue #7).
      if (e.code === "Backquote" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        cycleUi();
      }

      // Escape always brings the UI back when it is hidden, so there is a
      // layout-independent way to recover from a hidden UI (issue #7).
      if (e.key === "Escape" && document.body.classList.contains("ui-hidden")) {
        e.preventDefault();
        setUiVisibility(true);
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        // Hexadecimal keys 0-F (physical keys) to select slots 0-15
        let slotIndex = -1;
        const keyCode = e.code; // Use e.code for physical key identification

        // Handle Digit0 to Digit9 for slots 0-9
        if (keyCode.startsWith("Digit")) {
          const digit = Number.parseInt(keyCode.substring(5)); // e.g., "Digit0" -> 0
          if (!Number.isNaN(digit) && digit >= 0 && digit <= 9) {
            slotIndex = digit; // Digit0 maps to slot 0, Digit1 to 1, ..., Digit9 to 9
          }
        }
        // Handle KeyA to KeyF for slots 10-15
        else if (keyCode.startsWith("Key")) {
          const keyChar = keyCode.substring(3); // e.g., "KeyA" -> "A"
          if (keyChar.length === 1) {
            // Ensure it's a single character like 'A', not 'F1' etc.
            const charCode = keyChar.charCodeAt(0);
            if (charCode >= "A".charCodeAt(0) && charCode <= "F".charCodeAt(0)) {
              slotIndex = charCode - "A".charCodeAt(0) + 10; // KeyA maps to slot 10
            }
          }
        }

        // Alt/Opt+X to export scene bank. On a Mac, Option turns the key into
        // another character (≈), so the physical key counts too.
        const letter = e.key.toLowerCase();
        if (
          (letter === "x" || keyCode === "KeyX") &&
          window.slotsPanel &&
          window.slotsPanel.exportAllSlots
        ) {
          e.preventDefault();
          window.slotsPanel.exportAllSlots();
        }
        // Alt/Opt+I to import scene bank (Option+I is a dead key on a Mac)
        if (
          (letter === "i" || keyCode === "KeyI") &&
          window.slotsPanel &&
          window.slotsPanel.importSlots
        ) {
          e.preventDefault();
          window.slotsPanel.importSlots();
        }

        if (slotIndex !== -1 && window.slotsPanel) {
          e.preventDefault(); // Prevent default browser/OS action (e.g., typing special chars on Mac)
          window.slotsPanel.setActiveSlot(slotIndex);
        }
      }

      if (
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey &&
        window.slotsPanel &&
        (e.code === "ArrowLeft" || e.code === "ArrowRight")
      ) {
        e.preventDefault();
        window.slotsPanel.cycleBank(e.code === "ArrowLeft" ? -1 : 1);
        window.flashActiveBankDot?.(window.slotsPanel.getBank());
      }
    });

    // Touch screens have no Esc key, so a tap brings back a hidden UI. Cancelling
    // the touch keeps its click from landing on a panel that reappears under
    // the finger.
    document.addEventListener(
      "touchend",
      (e) => {
        if (!document.body.classList.contains("ui-hidden")) return;
        e.preventDefault();
        setUiVisibility(true);
      },
      { passive: false },
    );

    // A sketch shared via URL (#sketch=...) takes precedence over saved code
    // and is deliberately NOT persisted — the user's banks stay untouched
    // unless they explicitly save (issue #5).
    const urlSketch = readSketchFromHash(window.location.hash);
    if (urlSketch !== null) {
      editor.dispatch({ changes: { insert: urlSketch } });
      notify("Loaded sketch from URL (not saved to your banks)");
    } else {
      // Load saved code if available
      loadCode(editor);
    }

    const initialDesktop = await window.hydractrlDesktop?.getState().catch(() => null);
    dualEnabled = Boolean(
      initialDesktop?.dualOutputAvailable && initialDesktop?.settings.outputB?.enabled,
    );
    await link?.ready;
    const initialLane = performanceContexts.get("a");
    const resumeA =
      urlSketch === null &&
      initialLane.running &&
      (dualEnabled ||
        (initialLane.running.metadata?.sceneId &&
          initialLane.running.metadata.sceneId ===
            snapshot(collection().data, initialLane.slot, "a").sceneId &&
          initialLane.running.setup === setups.lastA));
    if (resumeA) {
      const result = await runWithRecovery(hydra, initialLane.running, null);
      if (result.success) {
        executed(initialLane, initialLane.running.setup);
        applySketchParameters(hydra, initialLane.parameters.snapshot(), true);
      } else await runCode(editor, hydra, undefined, true, undefined, setups.lastA);
      if (initialLane.editor || !dualEnabled)
        editor._editor.restorePerformance(initialLane.editor ?? { main: initialLane.running.main });
      window.nanoX = initialLane.xy.nanoX;
      window.nanoY = initialLane.xy.nanoY;
    } else {
      // Never run a pending import on startup.
      await runCode(editor, hydra, undefined, true, undefined, setups.lastA);
    }

    // Focus the editor initially
    if (!isMobile) {
      refocusEditor(editor);
    }

    // Only create certain panels based on device type
    let statsPanel, docPanel, midiManager, outputPanel;

    if (!isMobile) {
      // Create the stats panel using our simple implementation
      statsPanel = createStatsPanel({ midi: !tablet, breakout: !tablet, hydra, link: link?.api });

      // Create the documentation panel (hidden by default)
      docPanel = createDocPanel();

      // Connect the docs button to toggle the documentation panel
      statsPanel.docsButton.addEventListener("click", () => {
        docPanel.toggle();
      });
    }

    // Import default scenes if there are no saved scenes in localStorage
    await importDefaultScenesIfEmpty();

    // Create the slots panel (always shown, but positioned differently on mobile)
    const slotsPanel = createSlotsPanel(editor, hydra, runCodeOnAllInstances, isMobile, {
      // Don't let slot 0 overwrite a sketch that was loaded from the URL
      keepEditorContent: urlSketch !== null || Boolean(resumeA),
      getPresets: isMobile
        ? undefined
        : (target) => choices(snapshot(collection().data, target, focusedOutput()).scene),
      getPresetName: () => {
        const l = performanceContexts.get();
        return (
          choices(snapshot(collection().data, l.slot, l.id).scene).find((p) => p.id === l.presetId)
            ?.name ?? "Unsaved values"
        );
      },
      applyPreset: async (p, value) => {
        try {
          return await presets.recall(p, value);
        } catch (e) {
          notifyError(e.message);
          return false;
        }
      },
      applyPalette: (id, value) => performanceContexts.get(id).parameters.setPalette(value),
      onPendingChange: () => colorControls?.refresh(),
      // For the code overlay's scenes and slots indicator
      getOutputId: focusedOutput,
      recallBlocked: () => {
        const reason = blockedRun(performanceContexts.get());
        if (reason) showErrorNotification(reason);
        return !!reason;
      },
      busy: () => performanceContexts.get().rebuilding || performanceContexts.get().pendingRuns,
      isPrepared: () => !!performanceContexts.get().candidate,
      onPrepared: (outputId, slot) => {
        const lane = performanceContexts.get(outputId);
        prepareCandidate(lane, slot, snapshot(collection().data, slot, outputId));
        events.emit("setup:execution", { outputId });
      },
      getOutputCanvas: (id) => outputPanel?.getCanvas(id),
      onInactiveRecall(id, target) {
        const lane = performanceContexts.get(id);
        lane.navigation = { ...target, editorSlot: target };
        performanceContexts.save(lane);
        events.emit("slots:changed", {
          ...slotsPanel.getState(target.bank, target.slot),
          outputId: id,
        });
      },
      onChange: (state) => events.emit("slots:changed", { ...state, outputId: focusedOutput() }),
      onMetadataChange: () => events.emit("slots:metadata"),
    });
    if (!isMobile)
      metadataPanel({
        store: collection(),
        library,
        async preview(data, doc, lane) {
          const request = previewRequest(data, doc, lane);
          const result = await (lane.id === "b"
            ? secondarySync?.api.runPrimary(request)
            : mainSketchRunner
              ? mainSketchRunner(request)
              : executeSketch(hydra, request));
          if (!result?.success) throw Error(result?.message || "Output unavailable");
        },
        slots: slotsPanel,
        events,
        contexts: performanceContexts,
      });
    async function sendControl(lane, control) {
      const request = {
        setup: "",
        main: "",
        parameterRun: lane.running?.parameterRun,
        metadata: { outputId: lane.id, control },
        preview: true,
      };
      const result = await (lane.id === "b"
        ? secondarySync?.api.runPrimary(request)
        : mainSketchRunner
          ? mainSketchRunner(request)
          : executeSketch(hydra, request));
      if (!result?.success) throw Error(result?.message || "Output unavailable");
      return result.telemetry;
    }
    if (!isMobile)
      modulationPanel({
        midi: () => midiManager,
        store: collection(),
        contexts: performanceContexts,
        events,
        send: sendControl,
      });
    if (!isMobile)
      presets = presetPanel({
        contexts: performanceContexts,
        store: collection(),
        events,
        send: sendControl,
      });
    collection().subscribe(() => queueMicrotask(slotsPanel.updateNavigation));
    events.on("preset:change", slotsPanel.updateNavigation);
    events.on("sketch:run", slotsPanel.updateNavigation);
    colorControls = createColorControls({
      storage,
      events,
      slots: slotsPanel,
      focus: focusedOutput,
      getLane: performanceContexts.get,
      isSketch: (target) =>
        target instanceof HTMLCanvasElement && Boolean(target.closest("#hydra-canvas")),
    });
    if (resumeA && initialLane.navigation) slotsPanel.restoreNavigation(initialLane.navigation);
    else if (resumeA && initialLane.slot)
      slotsPanel.restoreNavigation({ ...initialLane.slot, editorSlot: initialLane.slot });
    if (statsPanel) {
      setupNavigationSettings(statsPanel.slots.section, slotsPanel);
    }

    if (!isMobile) {
      // Initialize MIDI support with the slots panel (desktop only)
      midiManager = createMidiManager(slotsPanel, {
        storage,
        parameters,
        performance: {
          getOutputId: focusedOutput,
          toggleAudioHold: () => audioInputs.toggleHold(),
          isDualEnabled: () => dualEnabled,
          focus: (id) => pluginContext.focusOutput?.(id),
          remember: (key, value) => performanceContexts.physical.set(key, value),
          getPhysical: () => performanceContexts.physical,
          clearPhysical: () => performanceContexts.physical.clear(),
          getXY: (id) =>
            id === focusedOutput()
              ? { nanoX: window.nanoX, nanoY: window.nanoY }
              : performanceContexts.get(id).xy,
          setXY(id, x, y) {
            performanceContexts.get(id).xy = { nanoX: x, nanoY: y };
            if (id === focusedOutput()) {
              window.nanoX = x;
              window.nanoY = y;
            }
          },
        },
      });

      // Create XY pad panel (desktop only)
      import("./../XYPadPanel.js").then((module) => {
        const xyPadPanel = module.createXYPadPanel({
          getFocus: focusedOutput,
          setPosition(id, x, y) {
            performanceContexts.get(id).xy = { nanoX: x, nanoY: y };
            if (id === focusedOutput()) {
              window.nanoX = x;
              window.nanoY = y;
            }
          },
        });
        window.xyPadPanel = xyPadPanel;

        // Set the XY pad panel in the MIDI manager
        midiManager.setXYPadPanel(xyPadPanel);

        // Set initial visibility based on localStorage
        const xyPadVisible = localStorage.getItem("hydractrl-xy-pad-visible") === "true";
        xyPadPanel.togglePanel(xyPadVisible);
      });
    }

    // (Mobile-specific UI — code overlay, dice button, hidden editor — is
    // handled by the MobileUiPlugin; the About panel by the InfoPanelPlugin.)

    // Apply UI visibility state after all panels are created
    applyUiVisibility();

    // Initialize MIDI access (not on phones or tablets)
    let midiSupported = false;
    if (!isMobile && !tablet && midiManager) {
      midiSupported = midiManager.init();
    }

    // Set up the toggle editor button
    const toggleEditorBtn = document.getElementById("toggle-editor-btn");
    if (toggleEditorBtn) {
      toggleEditorBtn.addEventListener("click", toggleEditor);
    }

    // Add to window for debugging and access
    window.statsPanel = statsPanel;
    window.slotsPanel = slotsPanel;
    window.midiManager = midiManager;
    window.docPanel = docPanel; // Expose doc panel for access
    window._editorProxy = editor; // Expose editor proxy for focus etc.
    window.toggleEditor = toggleEditor; // Expose toggle editor function

    // Set up the plugin system. Plugins receive a stable context object and
    // communicate with the rest of the app through the event bus, so they
    // can be added or removed without touching the core (see docs/PLUGINS.md).
    const editorPreferences = document.createElement("div");
    editorPreferences.className = "editor-preferences";
    const pluginContext = {
      previewOutput: (id, frame) => outputPanel?.draw(id, frame),
      clearOutputPreview: (id) => outputPanel?.clear(id),
      hydra,
      editor,
      runCode: () => runCodeOnAllInstances(editor, hydra),
      // Run the current code on one specific hydra instance (e.g. a breakout
      // window's), without touching the main instance
      runCodeOn: (instance) => runCode(editor, instance),
      // The main instance's animation loop: stop() and start()
      renderLoop,
      // Run the main instance's sketches elsewhere: runner(sketch) resolves to
      // { success, message?, runId? }; null runs them on the main instance again
      setSketchRunner: (runner) => {
        mainSketchRunner = typeof runner === "function" ? runner : null;
      },
      // The last sketch that ran on the main instance, { setup, main }, or null
      getFocusedOutput: focusedOutput,
      getOutputEditor: (id) => ({ ...performanceContexts.get(id).editor, setup: setups.read(id) }),
      getRunningSketch: (id = "a") => performanceContexts.get(id).running,
      getSketchParameters: (id = "a") => performanceContexts.get(id).parameters.snapshot(),
      getOutputXY: (id) =>
        id === focusedOutput()
          ? { nanoX: window.nanoX, nanoY: window.nanoY }
          : performanceContexts.get(id).xy,
      // Add a step to Ctrl/⌘+` while the UI is hidden: the first press after
      // hiding calls step() instead of bringing the UI back; null removes it
      setUiCycleStep: (step) => {
        hiddenUiStep = typeof step === "function" ? step : null;
      },
      // The audio input a.fft listens to: list(), choose(input), getState(),
      // and attach(create) for another hydra instance (see core/audioInput.js)
      audioInputs,
      events,
      storage,
      notify,
      isMobile,
      midi: { manager: midiManager, supported: midiSupported },
      getPanels: () => ({
        stats: statsPanel,
        slots: slotsPanel,
        editorPreferences: statsPanel ? editorPreferences : null,
        doc: docPanel,
        xyPad: window.xyPadPanel,
      }),
    };
    const pluginHost = createPluginHost(pluginContext);
    pluginHost.register(createUrlSharePlugin());
    pluginHost.register(createAudioWatchdogPlugin());
    pluginHost.register(createAudioInputPlugin());
    pluginHost.register(createInfoPanelPlugin());
    pluginHost.register(createFeedbackPlugin());
    pluginHost.register(createAutoRunPlugin());
    pluginHost.register(createSlotAdvancePlugin());
    pluginHost.register(createBreakoutPlugin());
    pluginHost.register(createOutputSyncPlugin());
    pluginHost.register(createDesktopOutputPlugin());
    pluginHost.register(createDesktopMirrorPlugin());
    pluginHost.register(createDesktopMediaPlugin());
    if (link) pluginHost.register(createAbletonLinkPlugin(link));
    pluginHost.register(createCodeOverlayPlugin());
    pluginHost.register(createMidiUiPlugin());
    pluginHost.register(createMobileUiPlugin());
    pluginHost.register(
      createSignatureAssistPlugin({
        link: link?.api,
        getPrimaryTransforms: () => pluginHost.getApi("desktop-mirror")?.getTransforms(),
      }),
    );
    pluginHost.init();

    if (initialDesktop?.dualOutputSupported && statsPanel?.performanceActions) {
      const desktop = window.hydractrlDesktop;
      const persistedFocus = storage.get("hydractrl-output-focus");
      let switching = false;

      function checkpoint() {
        const lane = performanceContexts.get();
        const captured = editor._editor.capturePerformance();
        lane.editor = captured.editor;
        lane.history = captured.history;
        lane.navigation = slotsPanel.captureNavigation();
        lane.xy = { nanoX: window.nanoX, nanoY: window.nanoY };
        performanceContexts.save(lane);
      }

      function prepareB() {
        const lane = performanceContexts.get("b");
        lane.editor ??= { main: DEFAULT_CODE };
        lane.running ??= { main: DEFAULT_CODE, setup: "" };
        return lane;
      }

      function focusOutput(id) {
        if (id === focusedOutput() || (id === "b" && !dualEnabled)) return false;
        if (id !== "a" && id !== "b") return false;
        events.emit("performance:before-focus", { outputId: focusedOutput() });
        slotsPanel.suspendPending();
        checkpoint();
        switching = true;
        if (id === "b") prepareB();
        performanceContexts.focus(id);
        const lane = performanceContexts.get();
        editor._editor.restorePerformance(
          lane.editor ?? { main: DEFAULT_CODE, setup: "" },
          lane.history,
          true,
        );
        slotsPanel.restoreNavigation(lane.navigation);
        midiManager?.syncFocusedScene(slotsPanel.getBank());
        window.nanoX = lane.xy.nanoX;
        window.nanoY = lane.xy.nanoY;
        window.xyPadPanel?.showPosition?.(window.nanoX, window.nanoY);
        switching = false;
        storage.set("hydractrl-output-focus", id);
        events.emit("performance:focus", { outputId: id });
        outputPanel?.render();
        return true;
      }

      outputPanel = createPerformancePanel({
        desktop,
        mount: statsPanel.performanceActions,
        onFocus: focusOutput,
        getFocus: focusedOutput,
        getScene: (id) =>
          id === focusedOutput()
            ? slotsPanel.captureNavigation()
            : performanceContexts.get(id).navigation,
        notify,
      });

      events.on("slots:changed", () => {
        if (dualEnabled && !switching) {
          performanceContexts.get().navigation = slotsPanel.captureNavigation();
          outputPanel.render();
        }
      });
      let checkpointTimer;
      editor._editor.onUpdate(() => {
        if (!dualEnabled || switching) return;
        clearTimeout(checkpointTimer);
        checkpointTimer = setTimeout(checkpoint, 350);
      });
      window.addEventListener("pagehide", () => {
        clearTimeout(checkpointTimer);
        if (dualEnabled || performanceContexts.get().running?.metadata?.sceneId) checkpoint();
      });

      function updatePerformance(state) {
        const enabled = Boolean(state.dualOutputAvailable && state.settings?.outputB?.enabled);
        if (enabled && !secondarySync) {
          dualEnabled = true;
          prepareB();
          secondarySync = createOutputSyncPlugin({ outputId: "b" }).setup(pluginContext);
          events.emit("performance:connect", { outputId: "b" });
          const previous = performanceContexts.get("b").navigation;
          if (previous) {
            events.emit("slots:changed", {
              ...slotsPanel.getState(previous.bank, previous.slot),
              outputId: "b",
            });
          }
        } else if (!enabled && secondarySync) {
          if (focusedOutput() === "b") focusOutput("a");
          secondarySync.dispose();
          secondarySync = null;
          dualEnabled = false;
          events.emit("performance:disconnect", { outputId: "b" });
        }
        outputPanel.render(state);
      }
      desktop.onState(updatePerformance);
      updatePerformance(initialDesktop);
      if (dualEnabled && persistedFocus === "b") focusOutput("b");
      pluginContext.focusOutput = focusOutput;
    }

    if (statsPanel) {
      const about = document.createElement("button");
      about.type = "button";
      about.textContent = "Application information and shortcuts";
      about.addEventListener("click", () => {
        about.ownerDocument.defaultView.close();
        statsPanel.infoButton.click();
      });
      const settings = createSettingsWindow(
        {
          general: [statsPanel.theme.section],
          output: statsPanel.display ? [statsPanel.display.section] : [],
          audio: [statsPanel.audioInput.section],
          midi: statsPanel.midi ? [statsPanel.midi.deviceContainer] : [],
          navigation: [statsPanel.slots.section],
          color: [colorControls.settings],
          editor: [editorPreferences, statsPanel.codeOverlay.section],
          diagnostics: [about],
        },
        {
          desktop: window.hydractrlDesktop,
          onShowCategory: (category) => {
            if (category === "audio") pluginHost.getApi("audio-input")?.showMonitor(true);
          },
          onHideCategory: (category) => {
            if (category === "audio") pluginHost.getApi("audio-input")?.showMonitor(false);
            if (category === "midi") pluginHost.getApi("midi-ui")?.cancelLearn();
          },
        },
      );
      statsPanel.settingsButton.addEventListener("click", () => settings.open());
    }

    // Public extension point: external code (console, userscripts, future
    // built-ins) can register plugins via window.hydractrl.
    window.hydractrl = {
      version: VERSION,
      events,
      storage,
      plugins: pluginHost,
      registerPlugin: (plugin) => pluginHost.register(plugin),
      performance: {
        getFocusedOutput: focusedOutput,
        focus: (id) => pluginContext.focusOutput?.(id) ?? false,
      },
    };
  } catch (error) {
    console.error("Error initializing application:", error);
    // Never fail silently into a black screen: tell the user what happened.
    showErrorNotification(
      `HYDRACTRL failed to start: ${error.message || error}. ` +
        "Check the console for details (WebGL support is required).",
    );
  }
}

// Start the app when DOM is loaded
document.addEventListener("DOMContentLoaded", init);
