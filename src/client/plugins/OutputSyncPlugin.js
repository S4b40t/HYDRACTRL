/**
 * OutputSyncPlugin - keeps external render heads in step with the UI.
 *
 * Every successful run on the main instance (the core emits `sketch:run`) is
 * published to the server's output socket, together with the XY-pad values
 * (`nanoX`/`nanoY`) whenever they change, and what the code overlay plugin
 * has for the outputs: its settings (`overlay:changed`), the editor as you
 * type (`overlay:editor`), the scenes and slots (`overlay:slots`) and the
 * flash of a run (`overlay:flash`). The audio input chosen for a.fft goes
 * out too (`audio:input`), so the outputs listen to the same one. Render
 * heads load `/output` and
 * mirror whatever is played here: the companion output app (Syphon/Spout/NDI),
 * an OBS browser source, a TouchDesigner Web Render TOP, another browser...
 *
 * The plugin stays dormant when the page is not served by the HYDRACTRL server
 * (for example on the static demo site), detected via `/api/capabilities`.
 *
 * In the desktop app, while the interface shows the Syphon/Spout output's own
 * frames (`mirror:changed`), the XY pad's moves are what you see there, so they
 * are sent every frame instead of every other one.
 */
import { createReconnectingSocket } from "../core/ReconnectingSocket.js";
import {
  buildOutputSocketUrl,
  detectOutputServer,
  outputSocketPath,
} from "../core/outputProtocol.js";

/** How often the XY-pad values are sampled for changes (ms). */
export const STATE_POLL_MS = 33;
/** The same while the desktop app shows the output's own frames (ms). */
export const MIRROR_STATE_POLL_MS = 16;
/** Minimum change on either axis before a new state message is sent. */
export const STATE_EPSILON = 1e-4;

/** True when the XY state moved enough (or there is no previous state) to be worth sending. */
export function stateChanged(previous, next, epsilon = STATE_EPSILON) {
  if (!previous) return true;
  return (
    Math.abs(previous.nanoX - next.nanoX) > epsilon ||
    Math.abs(previous.nanoY - next.nanoY) > epsilon
  );
}

/** Read the XY-pad globals the UI exposes to sketches; null when they are absent or invalid. */
export function readXyState(target = globalThis) {
  const { nanoX, nanoY } = target;
  if (!Number.isFinite(nanoX) || !Number.isFinite(nanoY)) return null;
  return { nanoX, nanoY };
}

export function createOutputSyncPlugin(options = {}) {
  return {
    id: "output-sync",
    name: "Output Sync",
    description: "Mirrors the running sketch and XY-pad values to external outputs over WebSocket",

    setup(ctx) {
      const detect = options.detect || detectOutputServer;
      const socketFactory = options.socketFactory || createReconnectingSocket;
      const outputId = options.outputId ?? "a";
      const url = options.url || buildOutputSocketUrl(window.location, outputSocketPath(outputId));
      const matches = (data) => (data?.outputId ?? "a") === outputId;
      const pending = new Map();
      let nextRun = 0;
      const prefix = Math.random().toString(36).slice(2);
      let primaryCount = 0;
      function setPrimaries(count) {
        const wasReady = primaryCount > 0;
        primaryCount = count;
        if (outputId === "b" && wasReady !== count > 0) {
          ctx.events.emit("performance:primary", { ready: count > 0 });
        }
      }
      function settle(id, result) {
        const task = pending.get(id);
        if (!task) return;
        pending.delete(id);
        clearTimeout(task.timer);
        task.resolve(result);
      }
      function failPending() {
        for (const id of pending.keys())
          settle(id, { success: false, message: "Output B disconnected." });
      }
      function runPrimary(sketch) {
        if (!socket?.isOpen() || !primaryCount) {
          return Promise.resolve({
            success: false,
            message: "Start Output B before running its sketch.",
          });
        }
        const id = `${prefix}-b-${++nextRun}`;
        return new Promise((resolve) => {
          const timer = setTimeout(
            () => settle(id, { success: false, message: "Output B did not answer." }),
            10000,
          );
          pending.set(id, { resolve, timer });
          if (!socket.send({ ...sketch, type: "run", id })) {
            settle(id, { success: false, message: "Output B disconnected." });
          }
        });
      }

      let socket = null;
      let pollTimer = null;
      let outputCount = 0;
      let lastSentState = null;
      let overlay = null;
      let editorSnapshot = null;
      let slots = null;
      // undefined where the page has no say in the audio input
      let audioInput = ctx.audioInputs?.getChoice?.();
      let audioGain = ctx.audioInputs?.getGain?.();
      let lastAudio = null;
      let pollMs = STATE_POLL_MS;
      let disposed = false;

      function currentSketch() {
        const editor = ctx.editor?._editor;
        if (editor && typeof editor.getAllCode === "function") {
          const { setup, main } = editor.getAllCode();
          return { setup: setup || "", main: main || "" };
        }
        const main = ctx.editor?.state?.doc?.toString?.();
        return typeof main === "string" ? { setup: "", main } : null;
      }

      let quarantined = false;
      const offRebuild = ctx.events.on("setup:execution", (state) => {
        if (state.outputId === outputId && state.rebuilding !== undefined)
          quarantined = state.rebuilding || !!state.failed;
      });
      function pushSketch(sketch) {
        if (sketch?.privateGeneration) return false;
        if (!socket || !sketch || typeof sketch.main !== "string") return false;
        const message = { type: "sketch", setup: sketch.setup || "", main: sketch.main };
        // Ran on the desktop app's own output first, which then skips it
        if (sketch.runId) message.runId = sketch.runId;
        if (sketch.metadata) message.metadata = sketch.metadata;
        if (sketch.parameterRun) message.parameterRun = sketch.parameterRun;
        if (sketch.initialPalette !== undefined) message.initialPalette = sketch.initialPalette;
        if (sketch.bandRanges !== undefined) message.bandRanges = sketch.bandRanges;
        return socket.send(message);
      }

      function pushState(force = false) {
        if (!socket || !socket.isOpen()) return;
        const state = ctx.getOutputXY?.(outputId) ?? readXyState();
        if (!state) return;
        if (force || stateChanged(lastSentState, state)) {
          lastSentState = state;
          socket.send({ type: "state", ...state });
        }
      }

      function pushOverlay() {
        if (!socket || !overlay) return false;
        return socket.send({ type: "overlay", ...overlay });
      }

      function pushEditor() {
        if (!socket || !editorSnapshot) return false;
        return socket.send({ type: "editor", ...editorSnapshot });
      }

      function pushSlots() {
        if (!socket || !slots) return false;
        return socket.send({ type: "slots", ...slots });
      }

      function pushAudioInput() {
        if (!socket || audioInput === undefined) return false;
        const configuration = {
          type: "audio",
          calibration: ctx.audioInputs?.getCalibration?.(),
          analyzer: ctx.audioInputs?.getProfile?.(),
          deviceId: audioInput?.deviceId || "",
          label: audioInput?.label || "",
          ...(audioGain === undefined ? {} : { gainDb: audioGain }),
        };
        const key = JSON.stringify(configuration);
        if (key === lastAudio) return false;
        if (!socket.send(configuration)) return false;
        lastAudio = key;
        return true;
      }

      function handleMessage(message) {
        if (message.type === "executed" && !quarantined) {
          const current = ctx.getRunningSketch?.(outputId);
          if (
            current &&
            !current.privateGeneration &&
            current.parameterRun === message.parameterRun
          )
            ctx.events.emit("setup:replayed", {
              outputId,
              success: message.success,
              setup: current.setup,
            });
        }
        if (message.type === "result") {
          settle(message.id, { ...message, runId: message.id });
        } else if (message.type === "outputs") {
          setPrimaries(Number(message.primaries) || 0);
          const count = Number(message.count) || 0;
          if (quarantined) outputCount = count;
          if (count !== outputCount) {
            ctx.notify(
              count > outputCount
                ? `Output connected (${count})`
                : `Output disconnected (${count})`,
            );
            if (outputId === "a") ctx.events.emit("output:count", { count });
          }
          outputCount = count;
        } else if (message.type === "output-error") {
          ctx.notify(`Output error: ${message.message}`, { type: "error" });
        }
      }

      const offRun = ctx.events.on("sketch:run", (sketch) => {
        if (matches(sketch)) {
          quarantined = false;
          pushSketch(sketch);
        }
      });

      function pushCurrentSketch() {
        if (quarantined) return false;
        const saved = ctx.getRunningSketch?.(outputId);
        const sent = pushSketch(saved ?? (outputId === "a" ? currentSketch() : null));
        if (sent) pushParameters(ctx.getSketchParameters?.(outputId));
        return sent;
      }

      function pushParameters(state) {
        if (state) socket?.send({ type: "parameters", ...state });
      }
      const offParameters = ctx.events.on("sketch:parameters", (state) => {
        if (matches(state)) pushParameters(state);
      });

      const offOverlay = ctx.events.on("overlay:changed", (settings) => {
        if (!matches(settings) || typeof settings?.visible !== "boolean") return;
        const { visible, slots: showSlots, blendMode, opacity, displayMode } = settings;
        overlay = {
          visible,
          slots: showSlots,
          blendMode,
          opacity,
          ...(displayMode ? { displayMode } : {}),
        };
        pushOverlay();
      });

      const offEditor = ctx.events.on("overlay:editor", (snapshot) => {
        if (!matches(snapshot) || typeof snapshot?.code !== "string") return;
        editorSnapshot = snapshot;
        pushEditor();
      });

      const offSlots = ctx.events.on("overlay:slots", (state) => {
        if (!state || !matches(state)) return;
        slots = state;
        pushSlots();
      });

      const offFlash = ctx.events.on("overlay:flash", (state) => {
        if (matches(state)) socket?.send({ type: "flash" });
      });

      const offCalibration = ctx.events.on("audio:calibration", () => {
        audioInput = ctx.audioInputs.getChoice();
        audioGain = ctx.audioInputs.getGain();
        pushAudioInput();
      });
      const offAudioInput = ctx.events.on("audio:input", (state) => {
        audioInput = state?.choice ?? null;
        audioGain = ctx.audioInputs?.getGain?.();
        pushAudioInput();
      });

      function schedulePoll() {
        if (pollTimer !== null) clearInterval(pollTimer);
        pollTimer = setInterval(() => pushState(false), pollMs);
      }

      const offMirror = ctx.events.on("mirror:changed", ({ active } = {}) => {
        pollMs = active ? MIRROR_STATE_POLL_MS : STATE_POLL_MS;
        if (pollTimer !== null) schedulePoll();
      });

      function start() {
        if (disposed) return;
        socket = socketFactory({
          url,
          onOpen: (link) => {
            link.send({ type: "hello", role: "controller" });
            pushAudioInput();
            pushCurrentSketch();
            pushState(true);
            pushOverlay();
            pushEditor();
            pushSlots();
          },
          onMessage: handleMessage,
          onClose: () => {
            lastSentState = null;
            lastAudio = null;
            setPrimaries(0);
            failPending();
          },
          log: (line) => console.warn(`[output-sync] ${line}`),
        });
        socket.connect();
        schedulePoll();
      }

      Promise.resolve(detect())
        .then((available) => {
          if (available) start();
          else console.info("[output-sync] no output server on this host, plugin idle");
        })
        .catch((error) => console.warn("[output-sync] detection failed:", error));

      return {
        api: {
          isConnected: () => socket !== null && socket.isOpen(),
          outputCount: () => outputCount,
          pushSketch: pushCurrentSketch,
          runPrimary,
        },
        dispose() {
          disposed = true;
          setPrimaries(0);
          failPending();
          offRebuild();
          offRun();
          offParameters();
          offOverlay();
          offEditor();
          offSlots();
          offFlash();
          offCalibration();
          offAudioInput();
          offMirror();
          if (pollTimer !== null) clearInterval(pollTimer);
          pollTimer = null;
          if (socket) socket.dispose();
          socket = null;
        },
      };
    },
  };
}
