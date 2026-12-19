import { describe, expect, test } from "bun:test";
import {
  customColors,
  endpoint,
  normalizeCatalog,
  paletteIndex,
  wheelPoint,
} from "./chromaticControl.js";
import { createParameterMappings } from "./parameterMappings.js";
import { createSceneConfirmation } from "./sceneConfirmation.js";
import { runWithRecovery } from "./primaryRunner.js";
import { applySketchParameters, readSketchParameters } from "./sketchRunner.js";

const entries = Array.from({ length: 32 }, (_, i) => [String(i), ["#335555", "#cfaaaa"]]);
const catalog = { kind: "phosphor", entries };
const palette = { name: "Palette", default: 100, min: 0, max: 127 };
const chroma = { name: "Chroma", default: 1, min: 0, max: 1.5 };
const sketch = {
  setup: `var entries = ${JSON.stringify(entries)};`,
  main: `const get = midiParam("Palette", { default: 100, min: 0, max: 127 });
    const custom = hydractrlPalette(get, "phosphor", entries);
    probe(get, custom);`,
  parameterRun: "next",
};

describe("chromatic control", () => {
  test("retains four MIDI values per Codex entry", () => {
    for (let i = 0; i < 32; i++) {
      for (let j = 0; j < 4; j++) expect(paletteIndex(i * 4 + j)).toBe(i);
    }
    expect(normalizeCatalog(catalog).entries).toHaveLength(32);
    expect(normalizeCatalog({ kind: "phosphor", entries: entries.slice(1) })).toBeNull();
  });

  test("endpoints preserve tonal range and leave room for shader saturation boost", () => {
    for (let hue = 0; hue < 360; hue++) {
      for (const light of [0.18, 0.78]) {
        const color = endpoint(hue, light);
        expect(color[0] * 0.2126 + color[1] * 0.7152 + color[2] * 0.0722).toBeCloseTo(light, 7);
        expect(
          color.every(
            (v) => light + (v - light) * 1.5 >= -1e-8 && light + (v - light) * 1.5 <= 1 + 1e-8,
          ),
        ).toBe(true);
      }
    }
    const [dark, bright] = customColors([120, 120], "phosphor");
    expect(bright[1]).toBeGreaterThan(dark[1]);
    expect(customColors([30, 310], "prismatic")).toHaveLength(5);
  });

  test("wheel geometry shares chroma and rejects outside coordinates", () => {
    const rect = { width: 300, left: 10, top: 20 };
    expect(wheelPoint(160, 170, rect).chroma).toBe(0);
    expect(wheelPoint(260, 170, rect)).toMatchObject({ hue: 0, chroma: 1 });
    expect(wheelPoint(160, 320, rect)).toMatchObject({ hue: 90, chroma: 1.5 });
    expect(wheelPoint(311, 170, rect)).toBeNull();
  });

  test("uses the original binding and pickup, then restores defaults on activation", () => {
    const control = { type: "cc", channel: 3, number: 110 };
    const values = [];
    const picked = [];
    const mappings = createParameterMappings({
      read: () => new Map([["Palette", control]]),
      onPalette: (value) => {
        picked.push(value);
        return true;
      },
      onChange: (state) => values.push(state),
    });
    mappings.activate("one", {}, [palette, chroma], [], catalog);
    mappings.setCustom([50, 90], 1.3);
    expect(mappings.dispatch({ ...control, value: 99 }, 90)).toBe(true);
    expect(picked).toEqual([]);
    mappings.dispatch({ ...control, value: 104 }, 99);
    expect(picked).toEqual([104]);
    expect(values.at(-1).customHues).toEqual([50, 90]);
    expect(mappings.getValue("Palette")).toBe(100);
    expect(mappings.getValue("Chroma")).toBe(1.3);
    mappings.setPalette(104);
    expect(mappings.snapshot().customHues).toBeUndefined();
    mappings.activate("two", {}, [palette, chroma], [], catalog);
    expect(mappings.getValue("Palette")).toBe(100);
    expect(mappings.getValue("Chroma")).toBe(1);
  });

  test("destination reads confirmed Palette during construction and failure recovers custom colors", async () => {
    let observed;
    let getColors;
    const hydra = {
      hush() {},
      probe(get, custom) {
        observed = get();
        getColors = custom;
      },
    };
    expect((await runWithRecovery(hydra, sketch, null)).success).toBe(true);
    expect(observed).toBe(100);
    expect((await runWithRecovery(hydra, { ...sketch, initialPalette: 12 }, sketch)).success).toBe(
      true,
    );
    expect(observed).toBe(12);
    applySketchParameters(hydra, {
      parameterRun: "next",
      values: [["Palette", 12]],
      customHues: [30, 120],
    });
    expect(getColors()).toEqual(customColors([30, 120], "phosphor"));
    const result = await runWithRecovery(hydra, { main: "void 0", initialPalette: 16 }, sketch);
    expect(result.success).toBe(false);
    expect(readSketchParameters(hydra).customHues).toEqual([30, 120]);
    expect(getColors()).toEqual(customColors([30, 120], "phosphor"));
    delete globalThis.probe;
    delete globalThis.h;
    delete globalThis.hush;
  });

  test("confirms palette independently, combines changes and retains rejected destinations", async () => {
    let active = { bank: 0, slot: 0 };
    const applied = [];
    const selection = createSceneConfirmation({
      getActive: () => active,
      getMode: () => "manual",
      onChange() {},
      applyPalette(value) {
        applied.push(value);
        return true;
      },
      recall(target, value) {
        if (target.bank === 2) return false;
        active = target;
        applied.push([target, value]);
        return true;
      },
    });
    selection.setPalette(0);
    await selection.confirm();
    expect(applied).toEqual([0]);
    const destination = { bank: 1, slot: 2 };
    selection.select(destination);
    selection.setPalette(40);
    await selection.confirm();
    expect(applied.at(-1)).toEqual([destination, 40]);
    selection.select({ bank: 2, slot: 0 });
    selection.setPalette(127);
    await selection.confirm();
    expect(selection.getPending()).toEqual({ bank: 2, slot: 0 });
    expect(selection.getPalette()).toBe(127);
    selection.setPalette(undefined);
    expect(selection.getPending()).toEqual({ bank: 2, slot: 0 });
  });
});
