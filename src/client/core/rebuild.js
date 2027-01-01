import { profileConfig } from "../../audioProfile.js";
import { validCalibration } from "../../calibration.js";
import { validateExecution } from "./adapters.js";
import { tickHydra } from "./dynamics.js";
import { resolvePreset } from "./presets.js";
import { applySketchParameters, checkSketchSyntax, executeSketch } from "./sketchRunner.js";

export function validateDraft({ outputId, sketch, live, audio }, target) {
  if (
    outputId !== target ||
    sketch?.metadata?.outputId !== target ||
    typeof sketch.setup !== "string" ||
    typeof sketch.main !== "string" ||
    typeof sketch.parameterRun !== "string" ||
    !/^[\w.-]{1,96}$/.test(sketch.parameterRun) ||
    !live?.values ||
    typeof live.values !== "object" ||
    Array.isArray(live.values) ||
    !audio ||
    typeof audio !== "object" ||
    (audio.calibration !== undefined && !validCalibration(audio.calibration)) ||
    (audio.gainDb !== undefined && !Number.isFinite(audio.gainDb)) ||
    (audio.choice != null && typeof audio.choice.deviceId !== "string") ||
    Object.values(live.values).some((v) => !Number.isFinite(v))
  )
    return "Invalid execution payload";
  try {
    if (audio.analyzer !== undefined) profileConfig(audio.analyzer);
  } catch (error) {
    return error.message;
  }
  return checkSketchSyntax(sketch) || validateExecution(sketch.metadata) || true;
}

// Hydra's out() catches errors from Output.render. Remember the original failure
// even if the caller returns normally. No permanent instrumentation.
export async function checkedFrame(h, run, draw) {
  let failure;
  let draws = 0;
  const restore = [];
  try {
    for (const output of h.o)
      for (const key of ["render", "tick"]) {
        const original = output[key];
        const own = Object.hasOwn(output, key);
        restore.push(() => {
          if (own) output[key] = original;
          else delete output[key];
        });
        output[key] = function (...args) {
          try {
            const result = original.apply(this, args);
            if (key === "tick") draws++;
            return result;
          } catch (error) {
            failure ??= error;
            throw error;
          }
        };
      }
    const result = await run();
    if (failure) throw failure;
    if (!result.success) throw Error(result.message);
    draws = 0;
    await draw();
    if (failure) throw failure;
    if (!draws) throw Error("No new output frame");
    return result;
  } finally {
    for (const reset of restore) reset();
  }
}

export async function executeCold(h, draft, aborted) {
  const { sketch, live } = draft;
  let stage = "Execution";
  try {
    return await checkedFrame(
      h,
      async () => {
        const result = await executeSketch(h, sketch);
        if (!result.success) return result;
        const restored = resolvePreset(result.parameters ?? [], live);
        applySketchParameters(h, { ...restored, parameterRun: sketch.parameterRun }, true);
        return { ...result, restored };
      },
      async () => {
        stage = "Frame";
        await new Promise((resolve) => requestAnimationFrame(resolve));
        if (aborted()) throw Error("Cancelled");
        tickHydra(h, Math.max(17, 1000 / (h.synth.fps || 60) + 1));
        const gl = h.regl._gl;
        if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) throw Error("WebGL draw failed");
      },
    );
  } catch (error) {
    return { success: false, message: stage + ": " + error.message };
  }
}
