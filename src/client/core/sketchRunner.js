import { resolvePreset } from "./presets.js";
/**
 * Shared sketch execution, used by the main page (for the main and breakout
 * instances) and by the chrome-less output page, so every render head runs a
 * sketch exactly the same way.
 *
 * The sketch is wrapped in an async function (top-level await works) with the
 * hydra instance's functions exposed as globals, the way hydra's own editor
 * does. Errors are returned, never thrown; how they are shown is up to the
 * caller (toast on the UI, console + relay on an output).
 */

import { validateExecution } from "./adapters.js";
import { customColors, normalizeCatalog, normalizeHues } from "./chromaticControl.js";
import { createSketchParameters } from "./sketchParameters.js";

import { createInstrument, previewInstrument } from "./instrument.js";
import { beginRun, resetOutputs, serialize } from "./lifecycle.js";
const runningParameters = new WeakMap();

export function applySketchParameters(hydra, state, immediate = false) {
  const active = runningParameters.get(hydra);
  if (!active || !state || active.run !== state.parameterRun) return false;
  active.registry.apply(state.values, immediate);
  const hues = normalizeHues(state.customHues);
  active.colors = hues && active.catalog ? customColors(hues, active.catalog.kind) : null;
  active.hues = hues;
  return true;
}

export function readSketchParameters(hydra) {
  const active = runningParameters.get(hydra);
  if (!active) return null;
  const state = { parameterRun: active.run, values: active.registry.values() };
  if (active.hues) state.customHues = active.hues;
  return state;
}

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

/** Join setup and main code the way the editor tabs expect: setup first, then main. */
export function combineSketchCode(setup = "", main = "") {
  const setupCode = typeof setup === "string" ? setup.trim() : "";
  const mainCode = typeof main === "string" ? main.trim() : "";
  return setupCode ? `${setupCode}\n\n${mainCode}` : mainCode;
}

/** The video elements a hydra instance's sources show (initVideo, initCam...). */
function sourceVideos(hydra) {
  const videos = new Set();
  for (const source of Array.isArray(hydra?.s) ? hydra.s : []) {
    const media = source?.src;
    if (media && typeof media.pause === "function") videos.add(media);
  }
  return videos;
}

/**
 * hush() drops the sources of the previous run without stopping them, and a
 * video that nothing shows keeps playing, and decoding, in the background:
 * one more for every run of a sketch that calls s0.initVideo(). Pause the
 * videos the new run doesn't show.
 */
function pauseDroppedVideos(previous, hydra) {
  const current = sourceVideos(hydra);
  for (const video of previous) {
    if (current.has(video)) continue;
    try {
      video.pause();
    } catch (_error) {
      // not a media element after all
    }
  }
}

/**
 * Wrap a sketch in an async function (top-level await works) that exposes the
 * hydra instance's functions as globals, the way hydra's own editor does.
 * Throws when the code has a syntax error; runs nothing.
 */
function buildSketchFunction(code) {
  return new AsyncFunction(
    "hydra",
    "midiParam",
    "hydractrlPalette",
    "a",
    "hydractrl",
    "{setTimeout,setInterval,requestAnimationFrame,setFunction}",
    `
      // Set global h variable to hydra for convenience
      globalThis.h = hydra;
      // Make hydra functions available in global scope
      Object.keys(hydra).forEach((key) => {
        if (typeof hydra[key] === "function" && key !== "eval") {
          globalThis[key] = hydra[key].bind(hydra);
        }
      });

      // Execute the user's code
      try {
        ${code}
        return { success: true };
      } catch (e) {
        console.error("Error in Hydra code:", e);
        return {
          success: false,
          error: e,
          message: e.message || "Unknown error",
        };
      }
    `,
  );
}

/**
 * Check a sketch for syntax errors without running it or touching any hydra
 * instance, so a typo can be turned down before anything is hushed.
 * @param {{setup?: string, main?: string}} sketch
 * @returns {string | null} The error message, or null when the code parses.
 */
export function checkSketchSyntax({ setup = "", main = "" } = {}) {
  try {
    buildSketchFunction(combineSketchCode(setup, main));
    return null;
  } catch (error) {
    return (error && error.message) || "Syntax error";
  }
}

/**
 * Run a sketch on a hydra instance.
 * @param {object} hydra - A hydra-synth instance (needs `hush()` and its generator functions).
 * @param {{setup?: string, main?: string}} sketch
 * @returns {Promise<{success: true} | {success: false, message: string, error?: unknown}>}
 */
export function executeSketch(h, sketch) {
  return serialize(h, () => (sketch?.preview ? previewControl(h, sketch) : executeOne(h, sketch)));
}
function previewControl(h, sketch) {
  const result = previewInstrument(h, sketch.parameterRun, sketch.metadata);
  const c = sketch.metadata?.control;
  if (result.success && c?.op === "preset")
    applySketchParameters(
      h,
      { parameterRun: sketch.parameterRun, values: c.values, customHues: c.customHues },
      true,
    );
  return result;
}
async function executeOne(
  hydra,
  { setup = "", main = "", parameterRun, bandRanges, initialPalette, metadata } = {},
) {
  const registry = createSketchParameters();
  const state = { run: parameterRun, registry, catalog: null, hues: null, colors: null };
  let paletteGetter;
  function register(name, options) {
    const getter = registry.register(name, options);
    if (name === "Palette" && options.min === 0 && options.max === 127) paletteGetter = getter;
    return getter;
  }
  function registerPalette(selector, kind, entries) {
    if (typeof selector !== "function" || selector !== paletteGetter || state.catalog)
      return () => null;
    state.catalog = normalizeCatalog({ kind, entries });
    if (!state.catalog) return () => null;
    if (Number.isFinite(initialPalette)) registry.apply([["Palette", initialPalette]], true);
    return () => state.colors;
  }
  const syntax = checkSketchSyntax({ setup, main }) || validateExecution(metadata);
  if (syntax) return { success: false, message: syntax };
  const scope = beginRun(hydra);
  const start = performance.now();
  const clock = {
    createBeatTrigger() {
      let high = Math.floor(clock.read().beat);
      return scope.runtime.guard(() => {
        const { beat, grid, quantum } = clock.read();
        const index = Math.floor(beat);
        if (index <= high) return null;
        high = index;
        return { index, downbeat: Math.floor(grid) % quantum === 0 };
      });
    },
    read() {
      const now = performance.now();
      const beat = now / 500;
      return {
        ...(globalThis.hydractrlLink?.read() ?? {
          beat,
          grid: beat,
          bpm: 120,
          phase: beat % 4,
          normalizedPhase: (beat % 4) / 4,
          quantum: 4,
          status: "local",
          synced: false,
          epoch: 0,
        }),
        elapsed: (now - start) / 1000,
      };
    },
  };
  let accepted = false;
  const previousVideos = sourceVideos(hydra);
  try {
    runningParameters.delete(hydra);
    const audio = hydra.synth?.a;
    if (bandRanges === null) audio?.clearBandRanges?.();
    else if (bandRanges !== undefined) audio?.setBandRanges?.(bandRanges);
    const startingBands = audio?.getBandRanges?.();

    // Reset all outputs so leftovers from the previous sketch don't linger
    resetOutputs(hydra);

    const code = combineSketchCode(setup, main);

    // A syntax error in the sketch throws here, at construction time
    const fn = buildSketchFunction(code);

    const result = await fn(
      hydra,
      register,
      registerPalette,
      audio ?? globalThis.a,
      createInstrument(hydra, scope, clock, register, parameterRun, metadata, registry),
      scope,
    );
    if (result?.success && initialPalette !== undefined && !state.catalog) {
      return {
        success: false,
        message: "The destination scene does not support palette confirmation.",
      };
    }
    if (result?.success) {
      const parameters = registry.definitions();
      if (metadata?.preset) {
        const resolved = resolvePreset(parameters, metadata.preset, metadata.carry, initialPalette);
        registry.apply(resolved.values, true);
        state.hues = normalizeHues(resolved.customHues);
        if (state.hues && state.catalog)
          state.colors = customColors(state.hues, state.catalog.kind);
      }
      const successfulRun = { success: true };
      if (parameters.length) {
        runningParameters.set(hydra, state);
        successfulRun.parameters = parameters;
      }
      if (state.catalog) successfulRun.catalog = state.catalog;
      if (startingBands !== undefined) successfulRun.bandRanges = startingBands;
      accepted = true;
      return successfulRun;
    }
    return {
      success: false,
      error: result?.error,
      message: result?.message || "Unknown error",
    };
  } catch (error) {
    console.error("Error running Hydra code:", error);
    return {
      success: false,
      error,
      message: (error && error.message) || "Failed to execute Hydra code",
    };
  } finally {
    if (!accepted) {
      scope.runtime.dispose();
      pauseDroppedVideos(sourceVideos(hydra), {});
    }
    registry.seal();
    pauseDroppedVideos(previousVideos, hydra);
  }
}
