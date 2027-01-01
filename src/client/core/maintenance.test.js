import { test, expect } from "bun:test";
import { compareVersions, exportText, filename, label } from "./setupFiles.js";
import {
  acceptCandidate,
  prepareCandidate,
  diagnostic,
  blockedRun,
  executed,
  failed,
  setupStatus,
} from "./setupExecution.js";
import { createSceneRecalls } from "./sceneConfirmation.js";
import { snapshot } from "./library.js";
import { decode, normalizeCollection } from "./collection.js";
import { executeCold, validateDraft } from "./rebuild.js";
import fixture from "./specimen.fixture.json";
test("banner precedence, build equivalence and filenames", () => {
  const versions = [
    "1.20.2",
    "2.0.0-alpha.9",
    "2.0.0-alpha.10",
    "2.0.0-alpha.39",
    "2.0.0-beta.1",
    "2.0.0-rc.1",
    "2.0.0",
    "2.0.0+build.1",
  ];
  for (const [i, v] of versions.entries()) {
    const code = "/*\n  | BIOTECH v" + v + " |\n*/";
    expect(label(code)).toBe("Biotech v" + v);
    expect(filename(code)).toBe("Biotech_v" + v + ".js");
    if (i) expect(compareVersions(v, versions[i - 1])).toContain(i === 7 ? "Same" : "Newer");
  }
  expect(label("/* | BIOTECH v2.0.0-alpha.01 | */")).toBe("Unversioned Setup");
});
for (const stage of ["picker", "createWritable", "write", "close", "cancel", "saved"])
  test("Setup export " + stage, async () => {
    const calls = [];
    function step(s) {
      calls.push(s);
      if (s === stage) throw Error(s);
    }
    const host = {
      async showSaveFilePicker() {
        if (stage === "cancel") throw new DOMException("Cancel", "AbortError");
        step("picker");
        return {
          async createWritable() {
            step("createWritable");
            return {
              write(text) {
                expect(text).toBe("draft");
                step("write");
              },
              close() {
                step("close");
              },
              abort() {
                calls.push("abort");
              },
            };
          },
        };
      },
    };
    const result = exportText("test.js", "draft", host);
    if (stage === "saved") {
      expect(await result).toBe("saved");
      expect(calls.at(-1)).toBe("close");
    } else if (stage === "cancel") expect(await result).toBe("cancelled");
    else {
      await expect(result).rejects.toThrow(stage);
      if (["write", "close"].includes(stage)) expect(calls.at(-1)).toBe("abort");
    }
  });
test("failed recall and cold replacement preserve selection until Specimen succeeds", async () => {
  const data = normalizeCollection(fixture),
    before = structuredClone(data);
  const old = { bank: 1, slot: 0 },
    target = { bank: 0, slot: 3 };
  const a = { id: "a", navigation: old },
    b = { id: "b", navigation: old };
  executed(a, "old");
  executed(b, "old");
  const recalls = createSceneRecalls(() => "a");
  expect(
    await recalls.run(
      target,
      async () => {
        failed(a, "new");
        diagnostic(a, "Execution", "Occupied method pixelatePerfect. Reload renderer.");
        return false;
      },
      () => {
        throw Error("unexpected commit");
      },
    ),
  ).toBe(false);
  expect(setupStatus(a, "new")).toBe("Rebuild required");
  failed(a, "new", true);
  diagnostic(a, "Rebuild", "phosphorPaletteUniforms is not defined");
  expect(blockedRun(a)).toContain("phosphorPaletteUniforms");
  const metadata = snapshot(data, target, "a");
  prepareCandidate(a, target, metadata);
  const main = decode(data.banks[0].slots[0].code) + "\n// editor edit";
  expect(metadata.instrument).toBe("pulseWeb");
  expect(metadata.bank.biotech.instruments.pulseWeb.profile).toBe("claroscuro");
  expect(metadata.scene.name).toBe("Specimen");
  expect(
    validateDraft(
      {
        outputId: "a",
        sketch: { setup: "", main, metadata, parameterRun: "test" },
        audio: {},
        live: { values: {} },
      },
      "a",
    ),
  ).toBe(true);
  failed(a, "new", true);
  expect(a.navigation).toEqual(old);
  expect(a.candidate.sceneId).toBe(metadata.sceneId);
  const frame = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
  try {
    const renderer = () => ({
      hush() {},
      synth: {},
      o: [{ fbos: [], tick() {}, render() {} }],
      tick() {
        this.o[0].tick();
      },
      regl: { _gl: { isContextLost: () => false, getError: () => 0, NO_ERROR: 0 } },
    });
    const cold = (main, setup = "") =>
      executeCold(
        renderer(),
        { sketch: { main, setup, parameterRun: "cold", metadata }, live: { values: {} } },
        () => false,
      );
    const incompatible = await cold("phosphorPaletteUniforms()");
    expect(incompatible.success).toBe(false);
    expect(incompatible.message).toContain("phosphorPaletteUniforms");
    expect(a.navigation).toEqual(old);
    // Exercise the real Scene 04 text with a stand-in for GPU and Biotech globals.
    const result = await cold(
      main,
      `
      const Biotech={instrument:id=>{if(id!=="pulseWeb") throw Error(id);return {}}};
      const chain=new Proxy({},{get:()=>()=>chain});
      const osc=()=>chain, shape=osc, src=osc, gaussianBlur=osc, o0={},o1={};
      const phosphor={unified:()=>chain};
    `,
    );
    expect(result.message ?? result.success).toBe(true);
  } finally {
    if (frame) globalThis.requestAnimationFrame = frame;
    else delete globalThis.requestAnimationFrame;
  }
  expect(acceptCandidate(a, target)).toBe(true);
  executed(a, "new");
  expect(blockedRun(a)).toBeUndefined();
  expect(a.navigation.editorSlot).toEqual(target);
  expect(b.navigation).toEqual(old);
  expect(setupStatus(b, "old")).toBe("Current");
  expect(data).toEqual(before);
});
