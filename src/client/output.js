/**
 * HYDRACTRL output page (/output): a chrome-less render head.
 *
 * Runs one full-window hydra instance and mirrors whatever the HYDRACTRL UI
 * plays, received over the server's output socket: the sketch on every run,
 * the XY-pad values, the audio input chosen for a.fft, and the code overlay,
 * which draws the editor's code over the visuals as it is being typed, with
 * the scenes and slots, when the interface turns it on.
 * Meant to be captured by the companion output app (Syphon/Spout/NDI), an
 * OBS browser source, a TouchDesigner Web Render TOP, or simply opened on a
 * second screen.
 *
 * A `#sketch=` fragment (the Alt/Opt+U share-link format) runs immediately on
 * load, so the page also works standalone or on a static host.
 *
 * Loaded with `?primary`, it is the desktop app's own output, which the
 * interface shows instead of rendering every sketch a second time: it runs
 * the interface's sketches itself and answers with the result, and keeps the
 * last sketch that worked on screen when one fails (see core/primaryRunner.js).
 */
import { createReconnectingSocket } from "./core/ReconnectingSocket.js";
import { createSafeStorage } from "./core/Storage.js";
import { createAudioInputs } from "./core/audioInput.js";
import { createCodeOverlayView, normalizeCodeOverlay } from "./core/codeOverlay.js";
import { tickHydra } from "./core/dynamics.js";
import {
  normalizeEditorSnapshot,
  normalizeSlotsState,
  runningSnapshot,
} from "./core/editorSnapshot.js";
import { retireRenderer } from "./core/lifecycle.js";
import { executeCold, validateDraft } from "./core/rebuild.js";
import "./core/specimen.js";
import { instrumentFor } from "./core/instrument.js";
import { installLinkClient } from "./core/linkClient.js";
import {
  buildOutputSocketUrl,
  detectOutputServer,
  outputSocketPath,
} from "./core/outputProtocol.js";
import { createPrimaryRunner, isPaletteTransition } from "./core/primaryRunner.js";
import { createRenderLoop } from "./core/renderLoop.js";
import { applySketchParameters, executeSketch, readSketchParameters } from "./core/sketchRunner.js";
import { copyTransformMetadata } from "./core/transformMetadata.js";
import { readSketchFromHash } from "./plugins/UrlSharePlugin.js";

// hydra-synth expects a Node-style global
if (typeof window.global === "undefined") {
  window.global = window;
}

// XY-pad values, mirrored from the UI (same globals sketches read there)
window.nanoX = 0.5;
window.nanoY = 0.5;

// Same instance options as the main page, so sketches behave identically
const HYDRA_OPTIONS = {
  autoLoop: false,
  detectAudio: true,
  enableStreamCapture: false,
  numBins: 6,
  numSources: 4,
  precision: "mediump",
};

// a.fft listens to the input the interface chose. The last one is kept, so
// the page starts on it before the interface says so again.
const audioInputs = createAudioInputs({ storage: createSafeStorage() });

const statusElement = () => document.getElementById("output-status");

function setStatus(text) {
  document.title = text ? `HYDRACTRL Output · ${text}` : "HYDRACTRL Output";
  const element = statusElement();
  if (element) element.textContent = `HYDRACTRL output · ${text}`;
}

/** The overlay is only for the black screen before the first sketch; gone for good after. */
function clearStatus() {
  document.title = "HYDRACTRL Output";
  statusElement()?.remove();
}

async function initHydra(signal, probe) {
  const container = document.getElementById("hydra-canvas");
  const canvas = document.createElement("canvas");
  canvas.width = window.innerWidth || 1280;
  canvas.height = window.innerHeight || 720;
  container.innerHTML = "";
  container.appendChild(canvas);

  const hydraModule = await import("hydra-synth");
  if (signal.aborted) return null;
  const HydraSynth = hydraModule.default || hydraModule;
  const hydra = probe
    ? new HydraSynth({ canvas, ...HYDRA_OPTIONS, detectAudio: false })
    : audioInputs.attach(() => new HydraSynth({ canvas, ...HYDRA_OPTIONS }));

  window.addEventListener(
    "resize",
    () => hydra.setResolution(window.innerWidth, window.innerHeight),
    { signal },
  );
  return hydra;
}

async function init() {
  const events = new AbortController();
  let renderLoop;
  let socket;
  let codeOverlay;
  let hydra;
  function dispose() {
    if (events.signal.aborted) return;
    events.abort();
    renderLoop?.stop();
    retireRenderer(hydra);
    socket?.dispose();
    codeOverlay?.dispose();
    audioInputs.dispose();
    hydra?.regl.destroy();
  }

  window.addEventListener(
    "pagehide",
    (event) => {
      if (!event.persisted) dispose();
    },
    { signal: events.signal },
  );
  try {
    const options = new URLSearchParams(window.location.search);
    const probe = options.has("dual-probe");
    const probeMetrics = probe || options.has("probe-metrics");
    let renderTicks = 0;
    hydra = await initHydra(events.signal, probe);
    if (!hydra || events.signal.aborted) return;
    window.mainHydra = hydra;
    renderLoop = createRenderLoop(
      probeMetrics
        ? (dt) => {
            if (!isPaletteTransition(hydra)) tickHydra(hydra, dt);
            renderTicks += 1;
          }
        : (dt) => {
            if (!isPaletteTransition(hydra)) tickHydra(hydra, dt);
          },
    );
    renderLoop.start();

    const { P5Wrapper } = await import("./p5-wrapper.ts");
    if (events.signal.aborted) return;
    window.P5 = P5Wrapper;

    // Regular browsers keep an AudioContext suspended until a user gesture;
    // the companion app allows autoplay, so this only matters for plain tabs.
    const resumeAudio = () => {
      const context = window.a?.context;
      if (context && context.state === "suspended") context.resume().catch(() => {});
    };
    document.addEventListener("pointerdown", resumeAudio, { signal: events.signal });
    document.addEventListener("keydown", resumeAudio, { signal: events.signal });

    let hasRunSketch = false;
    const primary = options.has("primary") && !probe;
    const outputId = options.get("outputId") === "b" ? "b" : "a";
    if ((primary || probe) && options.has("alpha")) {
      document.documentElement.classList.add("output-alpha");
    }
    // The feasibility probe has an independent render loop and no controller socket.
    if (probe) {
      const result = await executeSketch(hydra, {
        main: `
        solid(0, 0.8, 0, 1).out(o2)
        src(o2).blend(src(o3), 0.5).out(o3)
        solid(0, 0, 0, 0)
          .layer(src(o3).mask(shape(3, 0.35, 0.008).rotate(() => time * 0.8)))
          .out(o0)
      `,
      });
      if (!result.success) throw new Error(result.message);
      clearStatus();
      window.hydractrlOutput = {
        hydra,
        renderTicks: () => renderTicks,
      };
      return;
    }
    if (primary) await installLinkClient(window)?.ready;
    const runner = createPrimaryRunner({ hydra });
    const primaryRunner = primary ? runner : null;

    // Part of the page, so the frames the desktop app shares carry it
    codeOverlay = createCodeOverlayView(document.getElementById("hydra-canvas"));
    let overlaySettings = normalizeCodeOverlay(null);
    // Until the interface sends the editor, the overlay shows the code that runs here
    let followsEditor = false;
    let overlaySnapshot = null;
    let parameterState = null;

    let outputRuns = Promise.resolve();

    function queueRun(task) {
      outputRuns = outputRuns.then(task).catch((error) => {
        console.error("[output] could not run sketch:", error);
      });
    }

    function showOverlaySnapshot() {
      const snapshotMode = overlaySnapshot?.projection?.mode ?? "full";
      codeOverlay.setEditor(snapshotMode === overlaySettings.displayMode ? overlaySnapshot : null);
    }

    function applyOverlay(message) {
      const previousMode = overlaySettings.displayMode;
      overlaySettings = normalizeCodeOverlay(message, overlaySettings);
      if (overlaySettings.displayMode !== previousMode) showOverlaySnapshot();
      codeOverlay.setStyle(overlaySettings);
      codeOverlay.setSlotsShown(overlaySettings.slots);
      codeOverlay.setShown(overlaySettings.visible);
    }

    function showRunning(sketch) {
      hasRunSketch = true;
      clearStatus();
      if (!followsEditor) {
        overlaySnapshot = runningSnapshot(sketch.main);
        showOverlaySnapshot();
      }
      console.log("[output] sketch running");
    }

    /** A sketch sent to every output; `runId` names the interface's run it came from. */
    async function run(sketch, runId) {
      if (
        sketch.parameterRun &&
        readSketchParameters(hydra)?.parameterRun === sketch.parameterRun
      ) {
        return { success: true, skipped: true };
      }
      const result = await runner.runSketch(sketch, { runId });
      if (result.skipped) return result;
      if (primary && sketch.parameterRun)
        socket?.send({
          type: "executed",
          parameterRun: sketch.parameterRun,
          success: result.success,
        });
      if (result.success) {
        showRunning(sketch);
        applySketchParameters(hydra, parameterState, true);
      } else {
        console.error("[output] sketch failed:", result.message);
        if (socket) socket.send({ type: "error", message: result.message });
      }
      return result;
    }

    /** A run for this output alone (primary only): the interface waits for its result. */
    async function runForInterface(message) {
      const sketch = {
        setup: message.setup,
        main: message.main,
        metadata: message.metadata,
        parameterRun: message.parameterRun,
        initialPalette: message.initialPalette,
      };
      let result;
      try {
        if (message.metadata && message.metadata.outputId !== outputId) throw Error("Wrong output");
        if (message.preview) {
          const response = await executeSketch(hydra, message);
          socket?.send({ type: "result", id: message.id, ...response });
          return;
        }
        result = await primaryRunner.run(message.id, sketch);
      } catch (error) {
        result = { success: false, message: error?.message || String(error) };
      }
      if (result.success) {
        showRunning(sketch);
        if (generation && sketch.parameterRun) privateRun = sketch.parameterRun;
      } else console.error("[output] sketch failed:", result.message);
      const reply = { type: "result", id: message.id, success: result.success };
      if (!result.success) reply.message = result.message;
      if (result.bandRanges !== undefined) reply.bandRanges = result.bandRanges;
      if (result.parameters) reply.parameters = result.parameters;
      if (result.catalog) reply.catalog = result.catalog;
      if (result.success) reply.transforms = copyTransformMetadata(hydra.generator?.glslTransforms);
      socket?.send(reply);
    }

    const urlSketch = readSketchFromHash(window.location.hash);
    if (urlSketch !== null) {
      await run({ setup: "", main: urlSketch });
      if (events.signal.aborted) return;
    }

    const generation = primary && options.get("rebuild");
    let phase = generation ? "armed" : "normal";
    let privateRun = null;
    let ready;
    const connected = new Promise((resolve) => {
      ready = resolve;
    });
    function cancelRebuild() {
      if (!generation || phase === "live") return;
      phase = "failed";
      ready();
      renderLoop.stop();
      retireRenderer(hydra);
    }
    async function rebuild(draft) {
      if (
        !generation ||
        draft.generation !== generation ||
        phase !== "armed" ||
        validateDraft(draft, outputId) !== true
      )
        throw Error("Invalid replacement generation");
      phase = "executing";
      await connected;
      if (phase !== "executing") throw Error("Disconnected");
      renderLoop.stop();
      const { audio, sketch } = draft;
      if (audio.analyzer !== undefined) audioInputs.setProfile(audio.analyzer, false);
      if (audio.gainDb !== undefined) audioInputs.setGain(audio.gainDb);
      await audioInputs.choose(audio.choice);
      if (phase !== "executing") throw Error("Cancelled");
      const result = await executeCold(hydra, draft, () => phase !== "executing");
      if (phase !== "executing") throw Error("Cancelled");
      if (!result.success) {
        cancelRebuild();
        return { ...result, generation };
      }
      privateRun = sketch.parameterRun;
      phase = "live";
      primaryRunner.acceptCold(sketch);
      showRunning(sketch);
      socket.send({ type: "hello", role: "output", primary: true, cold: privateRun });
      renderLoop.start();
      return { ...result, generation, audioListening: audioInputs.getState().listening };
    }
    socket = createReconnectingSocket({
      url: buildOutputSocketUrl(window.location, outputSocketPath(outputId)),
      onOpen: (link) => {
        link.send(
          primary
            ? {
                type: "hello",
                role: "output",
                primary,
                ...(generation ? { cold: privateRun ?? "armed" } : {}),
              }
            : { type: "hello", role: "output" },
        );
        if (!hasRunSketch) setStatus("connected, waiting for a sketch");
      },
      onMessage: (message) => {
        if (generation && message.type === "cold-ready" && message.cold === "armed") ready();
        if (generation && message.type === "sketch") return;
        if (
          generation &&
          phase !== "live" &&
          ["audio", "parameters", "run"].includes(message.type)
        ) {
          if (message.type === "run")
            socket.send({
              type: "result",
              id: message.id,
              success: false,
              message:
                phase === "failed"
                  ? "Rebuild required. Open Setup and choose Rebuild & Run."
                  : "Renderer rebuilding. Wait for completion.",
            });
          return;
        }
        if (message.type === "sketch") {
          queueRun(() => run(message, message.runId));
        } else if (message.type === "run" && primaryRunner) {
          queueRun(() => runForInterface(message));
        } else if (message.type === "parameters") {
          parameterState = message;
          applySketchParameters(hydra, message);
        } else if (message.type === "state") {
          if (typeof message.nanoX === "number") window.nanoX = message.nanoX;
          if (typeof message.nanoY === "number") window.nanoY = message.nanoY;
        } else if (message.type === "overlay") {
          applyOverlay(message);
        } else if (message.type === "editor") {
          followsEditor = true;
          overlaySnapshot = normalizeEditorSnapshot(message);
          showOverlaySnapshot();
        } else if (message.type === "slots") {
          codeOverlay.setSlots(normalizeSlotsState(message));
        } else if (message.type === "flash") {
          codeOverlay.flash();
        } else if (message.type === "audio") {
          if (message.analyzer !== undefined) audioInputs.setProfile(message.analyzer, false);
          if (message.gainDb !== undefined) audioInputs.setGain(message.gainDb);
          audioInputs.choose(message);
        }
      },
      onClose: () => {
        if (phase === "executing") cancelRebuild();
        if (!hasRunSketch) setStatus("waiting for HYDRACTRL");
      },
      log: (line) => console.warn(`[output] ${line}`),
    });

    window.hydractrlOutput = {
      validateDraft: (draft) => primary && socket.isOpen() && validateDraft(draft, outputId),
      shutdown: (id) => {
        if (!primary || id !== outputId) return false;
        dispose();
        return true;
      },
      rebuild,
      cancelRebuild,
      hydra,
      socket,
      run,
      primary,
      outputId,
      monitor: () => instrumentFor(hydra)?.modulation.monitor(),
      lastSketch: () => primaryRunner?.getLastGood() ?? null,
      codeOverlay: () => ({ ...overlaySettings, shown: codeOverlay.isShown() }),
      audioInput: () => audioInputs.getState(),
      sampleAudioMonitor: () => audioInputs.sampleMonitor(),
      ...(probeMetrics ? { renderTicks: () => renderTicks } : {}),
    };

    const available = await detectOutputServer();
    if (events.signal.aborted) return;
    if (available) {
      if (!hasRunSketch) setStatus("waiting for HYDRACTRL");
      socket.connect();
    } else if (!hasRunSketch) {
      setStatus("no HYDRACTRL server on this host, open with a #sketch= link");
    }
  } catch (error) {
    dispose();
    console.error("[output] failed to start:", error);
    setStatus(`failed to start: ${error.message || error}`);
  }
}

document.addEventListener("DOMContentLoaded", init);
