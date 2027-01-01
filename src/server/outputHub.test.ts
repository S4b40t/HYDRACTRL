import { describe, expect, test } from "bun:test";
import {
  MAX_AUDIO_INPUT_LENGTH,
  MAX_ERROR_LENGTH,
  MAX_PENDING_RUNS,
  MAX_RUN_ID_LENGTH,
  MAX_SKETCH_LENGTH,
  NO_OUTPUT_MESSAGE,
  type OutgoingMessage,
  createOutputHub,
  parseIncomingMessage,
} from "./outputHub";

/** Registers a client and returns the messages it received, parsed. */
function join(hub: ReturnType<typeof createOutputHub>, id: string, role?: "controller" | "output") {
  const received: OutgoingMessage[] = [];
  hub.connect(id, (text) => received.push(JSON.parse(text)));
  if (role) hub.message(id, { type: "hello", role });
  return received;
}

/** Registers the desktop app's own output, which runs the interface's sketches itself. */
function joinPrimary(hub: ReturnType<typeof createOutputHub>, id: string) {
  const received: OutgoingMessage[] = [];
  hub.connect(id, (text) => received.push(JSON.parse(text)));
  hub.message(id, { type: "hello", role: "output", primary: true });
  return received;
}

const RUN = { type: "run", id: "run-1", setup: "", main: "osc(3).out()" } as const;

const SKETCH = { type: "sketch", setup: "a.setBins(6)", main: "osc(10).out()" } as const;

describe("parseIncomingMessage", () => {
  test("routes confirmed initial palettes, renderer catalogs and output-local custom hues", () => {
    for (const code of [RUN, SKETCH]) {
      expect(parseIncomingMessage({ ...code, initialPalette: 124 })).toMatchObject({
        initialPalette: 124,
      });
    }
    const catalog = {
      kind: "phosphor",
      entries: Array.from({ length: 32 }, () => ["Color", ["#123456", "#abcdef"]]),
    };
    expect(
      parseIncomingMessage({ type: "result", id: RUN.id, success: true, catalog }),
    ).toMatchObject({
      catalog: {
        kind: "phosphor",
        entries: catalog.entries.map(([name, colors]) => [name, colors, false]),
      },
    });
    const state = { type: "parameters", parameterRun: "run-1", values: [["Palette", 124]] };
    expect(parseIncomingMessage({ ...state, customHues: [0, 359] })).toMatchObject({
      customHues: [0, 359],
    });
    expect(parseIncomingMessage({ ...state, customHues: [360, 10] })).toEqual(state);
  });

  test("preserves recognized MIDI articulation overrides with validated targets", () => {
    expect(
      parseIncomingMessage({
        type: "parameters",
        parameterRun: "run-1",
        values: [
          [
            "Rise",
            0.8,
            { attack: 200, release: -1, attackEase: "easeOut", releaseEase: "constructor" },
          ],
          ["Fall", 0, { release: 0, releaseEase: "linear" }],
        ],
      }),
    ).toEqual({
      type: "parameters",
      parameterRun: "run-1",
      values: [
        ["Rise", 0.8, { attack: 200, attackEase: "easeOut" }],
        ["Fall", 0, { release: 0, releaseEase: "linear" }],
      ],
    });
  });

  test("accepts JSON strings and pre-parsed objects", () => {
    expect(parseIncomingMessage(JSON.stringify(SKETCH))).toEqual(SKETCH);
    expect(parseIncomingMessage(SKETCH)).toEqual(SKETCH);
  });

  test("copies display metadata from a successful primary result", () => {
    const result = {
      type: "result",
      id: RUN.id,
      success: true,
      transforms: {
        fold: {
          type: "coord",
          glsl: "ignored shader source",
          inputs: [
            { name: "amount", default: 0.5 },
            { name: "input", default: [1, 2] },
          ],
        },
        invalid: { type: "unknown", inputs: [] },
        malformed: { type: "coord", inputs: [{ name: 1 }] },
      },
    };
    expect(parseIncomingMessage(result)).toEqual({
      type: "result",
      id: RUN.id,
      success: true,
      transforms: {
        fold: { type: "coord", inputs: [{ name: "amount", default: 0.5 }, { name: "input" }] },
      },
    });
    expect(parseIncomingMessage({ ...result, success: false })).toEqual({
      type: "result",
      id: RUN.id,
      success: false,
    });
  });

  test("validates optional range baselines on sketch and successful result messages", () => {
    const bandRanges = [
      [50, 150],
      [20, 80],
      [50, 150],
    ];
    const parameters = [
      {
        name: "Level",
        min: 0,
        max: 1,
        default: 0.5,
        attack: 0,
        release: 0,
        curve: 1,
        takeover: true,
      },
    ];
    const result = { type: "result", id: RUN.id, success: true, bandRanges, parameters };
    expect(parseIncomingMessage(result)).toEqual(result);
    const sketch = { ...SKETCH, bandRanges, parameterRun: "midi-r2" };
    expect(parseIncomingMessage(sketch)).toEqual(sketch);
    expect(parseIncomingMessage({ ...sketch, bandRanges: null })).toEqual({
      ...sketch,
      bandRanges: null,
    });
    for (const invalid of [[], [[0, Number.NaN]], [[90, 20]], [[2, 2]], [[-1, 2]]]) {
      expect(parseIncomingMessage({ ...result, bandRanges: invalid })).toBeNull();
      expect(parseIncomingMessage({ ...sketch, bandRanges: invalid })).toBeNull();
    }
  });

  test("defaults a missing setup to an empty string", () => {
    expect(parseIncomingMessage({ type: "sketch", main: "osc().out()" })).toEqual({
      type: "sketch",
      setup: "",
      main: "osc().out()",
    });
  });

  test("rejects garbage, unknown types and malformed payloads", () => {
    expect(parseIncomingMessage("not json")).toBe(null);
    expect(parseIncomingMessage(42)).toBe(null);
    expect(parseIncomingMessage(null)).toBe(null);
    expect(parseIncomingMessage({ type: "reboot" })).toBe(null);
    expect(parseIncomingMessage({ type: "hello", role: "admin" })).toBe(null);
    expect(parseIncomingMessage({ type: "sketch", main: 12 })).toBe(null);
    expect(parseIncomingMessage({ type: "state" })).toBe(null);
    expect(parseIncomingMessage({ type: "state", nanoX: Number.NaN })).toBe(null);
    expect(parseIncomingMessage({ type: "state", nanoX: "0.5" })).toBe(null);
    expect(parseIncomingMessage({ type: "error", message: 1 })).toBe(null);
  });

  test("keeps only the numeric axes of a state message", () => {
    expect(parseIncomingMessage({ type: "state", nanoX: 0.25, nanoY: "x", extra: 1 })).toEqual({
      type: "state",
      nanoX: 0.25,
    });
  });

  test("rejects oversized sketches", () => {
    const main = "x".repeat(MAX_SKETCH_LENGTH + 1);
    expect(parseIncomingMessage({ type: "sketch", main })).toBe(null);
    expect(parseIncomingMessage({ type: "run", id: "r", main })).toBe(null);
  });

  test("keeps primary only for outputs", () => {
    expect(parseIncomingMessage({ type: "hello", role: "output", primary: true })).toEqual({
      type: "hello",
      role: "output",
      primary: true,
    });
    expect(parseIncomingMessage({ type: "hello", role: "output", primary: "yes" })).toEqual({
      type: "hello",
      role: "output",
    });
    expect(parseIncomingMessage({ type: "hello", role: "controller", primary: true })).toEqual({
      type: "hello",
      role: "controller",
    });
  });

  test("carries a sketch's run id when it is a sane string", () => {
    expect(parseIncomingMessage({ ...SKETCH, runId: "run-1" })).toEqual({
      ...SKETCH,
      runId: "run-1",
    });
    expect(parseIncomingMessage({ ...SKETCH, runId: 7 })).toEqual(SKETCH);
    expect(parseIncomingMessage({ ...SKETCH, runId: "x".repeat(MAX_RUN_ID_LENGTH + 1) })).toEqual(
      SKETCH,
    );
  });

  test("parses runs and results", () => {
    expect(parseIncomingMessage({ type: "run", id: "r1", main: "osc().out()" })).toEqual({
      type: "run",
      id: "r1",
      setup: "",
      main: "osc().out()",
    });
    expect(parseIncomingMessage({ type: "run", main: "osc().out()" })).toBe(null);
    expect(parseIncomingMessage({ type: "run", id: "", main: "osc().out()" })).toBe(null);
    expect(parseIncomingMessage({ type: "result", id: "r1", success: true })).toEqual({
      type: "result",
      id: "r1",
      success: true,
    });
    expect(
      parseIncomingMessage({ type: "result", id: "r1", success: false, message: "x".repeat(5000) }),
    ).toEqual({ type: "result", id: "r1", success: false, message: "x".repeat(MAX_ERROR_LENGTH) });
    expect(parseIncomingMessage({ type: "result", id: "r1", success: "yes" })).toBe(null);
    expect(parseIncomingMessage({ type: "result", success: true })).toBe(null);
  });

  test("replays a selective overlay and its projection to a late render head", () => {
    const hub = createOutputHub();
    hub.connect("operator", () => {});
    hub.message("operator", { type: "hello", role: "controller" });
    const overlay = { type: "overlay", visible: true, displayMode: "curated" };
    const editor = {
      type: "editor",
      tab: "main",
      code: "osc(7)",
      anchor: -1,
      head: -1,
      dirty: false,
      changed: [],
      removed: [],
      projection: {
        mode: "curated",
        sourceLines: [["main", 3]],
        tokens: [{ from: 4, to: 5, kind: "number" }],
      },
    };
    expect(hub.message("operator", overlay)).toBe(true);
    expect(hub.message("operator", editor)).toBe(true);
    const received = [];
    hub.connect("render-head", (message) => received.push(JSON.parse(message)));
    hub.message("render-head", { type: "hello", role: "output" });
    expect(received).toContainEqual(overlay);
    expect(received).toContainEqual(editor);
  });

  test("parses the code overlay's settings", () => {
    expect(
      parseIncomingMessage({ type: "overlay", visible: true, blendMode: "difference", opacity: 2 }),
    ).toEqual({ type: "overlay", visible: true, blendMode: "difference", opacity: 1 });
    expect(
      parseIncomingMessage({ type: "overlay", visible: false, blendMode: "url(x)", opacity: "1" }),
    ).toEqual({ type: "overlay", visible: false });
    expect(parseIncomingMessage({ type: "overlay", visible: "yes" })).toBe(null);
    expect(parseIncomingMessage({ type: "overlay" })).toBe(null);
    expect(parseIncomingMessage({ type: "overlay", visible: true, slots: false })).toEqual({
      type: "overlay",
      visible: true,
      slots: false,
    });
  });

  test("parses the audio input, the system default as two empty strings", () => {
    const input = { type: "audio", deviceId: "9f2c", label: "USB Interface" };
    expect(parseIncomingMessage({ ...input, extra: true })).toEqual(input);
    expect(parseIncomingMessage({ type: "audio" })).toEqual({
      type: "audio",
      deviceId: "",
      label: "",
    });
    expect(parseIncomingMessage({ ...input, gainDb: 100 })).toEqual({ ...input, gainDb: 24 });
    expect(parseIncomingMessage({ ...input, gainDb: "6" })).toBe(null);
    expect(parseIncomingMessage({ type: "audio", deviceId: 3 })).toBe(null);
    expect(parseIncomingMessage({ type: "audio", label: ["USB"] })).toBe(null);
    const long = "x".repeat(MAX_AUDIO_INPUT_LENGTH + 1);
    expect(parseIncomingMessage({ type: "audio", deviceId: long })).toBe(null);
    expect(parseIncomingMessage({ type: "audio", label: long })).toBe(null);
  });

  test("parses what the code overlay shows of the editor", () => {
    expect(
      parseIncomingMessage({
        type: "editor",
        tab: "setup",
        code: "osc()",
        anchor: 99,
        head: "2",
        dirty: true,
        changed: [0, -1, 2.5, "3", 4],
        removed: "nope",
      }),
    ).toEqual({
      type: "editor",
      tab: "setup",
      code: "osc()",
      anchor: 5,
      head: -1,
      dirty: true,
      changed: [0, 4],
      removed: [],
    });
    expect(parseIncomingMessage({ type: "editor", code: 1 })).toBe(null);
    expect(parseIncomingMessage({ type: "editor", code: "x".repeat(MAX_SKETCH_LENGTH + 1) })).toBe(
      null,
    );
  });

  test("parses the scenes and slots, and the flash", () => {
    expect(
      parseIncomingMessage({ type: "slots", scene: 1, slot: 3, scenes: [true, 1], slots: [] }),
    ).toEqual({ type: "slots", scene: 1, slot: 3, scenes: [true, false], slots: [] });
    expect(parseIncomingMessage({ type: "slots", scene: -1, slot: 0 })).toBe(null);
    expect(parseIncomingMessage({ type: "flash", extra: 1 })).toEqual({ type: "flash" });
  });
});

describe("createOutputHub", () => {
  test("fans a sketch out to outputs only", () => {
    const hub = createOutputHub();
    const controller = join(hub, "c1", "controller");
    const otherController = join(hub, "c2", "controller");
    const output = join(hub, "o1", "output");

    expect(hub.message("c1", SKETCH)).toBe(true);

    expect(output).toContainEqual(SKETCH);
    expect(controller.filter((m) => m.type === "sketch")).toHaveLength(0);
    expect(otherController.filter((m) => m.type === "sketch")).toHaveLength(0);
  });

  test("ignores sketches and state from clients that are not controllers", () => {
    const hub = createOutputHub();
    join(hub, "anon");
    join(hub, "o1", "output");
    const output = join(hub, "o2", "output");

    expect(hub.message("anon", SKETCH)).toBe(false);
    expect(hub.message("o1", SKETCH)).toBe(false);
    expect(hub.message("o1", { type: "state", nanoX: 0.1 })).toBe(false);
    expect(output.filter((m) => m.type === "sketch")).toHaveLength(0);
    expect(hub.getLastSketch()).toBe(null);
  });

  test("replays the last sketch and merged state to an output that connects late", () => {
    const hub = createOutputHub();
    join(hub, "c1", "controller");
    hub.message("c1", SKETCH);
    hub.message("c1", { type: "state", nanoX: 0.2 });
    hub.message("c1", { type: "state", nanoY: 0.9 });

    const late = join(hub, "o-late", "output");

    expect(late[0]).toEqual(SKETCH);
    expect(late[1]).toEqual({ type: "state", nanoX: 0.2, nanoY: 0.9 });
  });

  test("fans the code overlay out to outputs and replays it to a late one", () => {
    const hub = createOutputHub();
    join(hub, "c1", "controller");
    const output = join(hub, "o1", "output");
    const overlay = { type: "overlay", visible: true, blendMode: "screen", opacity: 0.5 } as const;

    expect(hub.message("c1", overlay)).toBe(true);
    expect(output.at(-1)).toEqual(overlay);
    expect(hub.message("o1", { type: "overlay", visible: false })).toBe(false);

    hub.message("c1", SKETCH);
    const late = join(hub, "o-late", "output");
    expect(late).toEqual([SKETCH, overlay]);
    expect(hub.getLastOverlay()).toEqual(overlay);
  });

  test("fans the audio input out to outputs and replays it to a late one", () => {
    const hub = createOutputHub();
    join(hub, "c1", "controller");
    const output = join(hub, "o1", "output");
    const input = { type: "audio", deviceId: "9f2c", label: "USB Interface", gainDb: -8 } as const;

    expect(hub.message("c1", input)).toBe(true);
    expect(output.at(-1)).toEqual(input);
    expect(hub.message("o1", input)).toBe(false);

    const configured = { ...input, analyzer: { profile: "Shared Spectrum" } };
    expect(hub.message("c1", configured)).toBe(true);
    expect(join(hub, "recovered", "output")).toEqual([configured]);
    expect(
      parseIncomingMessage({ ...input, analyzer: { profile: "Custom", ranges: [[20, 10]] } }),
    ).toBeNull();
    // Back to the system default: a late output hears that, not the old input
    const standard = { type: "audio", deviceId: "", label: "" } as const;
    hub.message("c1", standard);
    expect(join(hub, "o-late", "output")).toEqual([standard]);
    expect(hub.getLastAudio()).toEqual(standard);
  });

  test("fans the editor, the slots and the flash out, and replays all but the flash", () => {
    const hub = createOutputHub();
    join(hub, "c1", "controller");
    const output = join(hub, "o1", "output");
    const editor = {
      type: "editor",
      tab: "main",
      code: "osc(7).out()",
      anchor: 6,
      head: 6,
      dirty: true,
      changed: [0],
      removed: [],
    } as const;
    const slots = {
      type: "slots",
      scene: 0,
      slot: 2,
      scenes: [true, false, false, false],
      slots: [true, true, true],
    } as const;

    expect(hub.message("c1", editor)).toBe(true);
    expect(hub.message("c1", slots)).toBe(true);
    expect(hub.message("c1", { type: "flash" })).toBe(true);
    expect(output.slice(-3)).toEqual([editor, slots, { type: "flash" }]);
    expect(hub.message("o1", { type: "flash" })).toBe(false);

    const late = join(hub, "o-late", "output");
    expect(late).toEqual([editor, slots]);
  });

  test("tells controllers how many outputs are connected", () => {
    const hub = createOutputHub();
    const controller = join(hub, "c1", "controller");
    expect(controller).toEqual([{ type: "outputs", count: 0, primaries: 0 }]);

    join(hub, "o1", "output");
    join(hub, "o2", "output");
    expect(controller.at(-1)).toEqual({ type: "outputs", count: 2, primaries: 0 });

    hub.disconnect("o1");
    expect(controller.at(-1)).toEqual({ type: "outputs", count: 1, primaries: 0 });
    expect(hub.outputCount()).toBe(1);

    // A controller that joins later learns the current count straight away
    const lateController = join(hub, "c2", "controller");
    expect(lateController).toEqual([{ type: "outputs", count: 1, primaries: 0 }]);
  });

  test("relays output errors to controllers with the output id", () => {
    const hub = createOutputHub();
    const controller = join(hub, "c1", "controller");
    join(hub, "o1", "output");

    expect(hub.message("o1", { type: "error", message: "osc is not defined" })).toBe(true);
    expect(controller.at(-1)).toEqual({
      type: "output-error",
      message: "osc is not defined",
      outputId: "o1",
    });
    // Controllers cannot spoof output errors
    expect(hub.message("c1", { type: "error", message: "nope" })).toBe(false);
  });

  test("a failing send does not break delivery to other clients", () => {
    const log: string[] = [];
    const hub = createOutputHub({ log: (m) => log.push(m) });
    join(hub, "c1", "controller");
    hub.connect("broken", () => {
      throw new Error("socket closed");
    });
    hub.message("broken", { type: "hello", role: "output" });
    const healthy = join(hub, "o2", "output");

    expect(hub.message("c1", SKETCH)).toBe(true);
    expect(healthy).toContainEqual(SKETCH);
    expect(log.some((line) => line.includes("broken"))).toBe(true);
  });

  test("messages from unknown or disconnected clients are ignored", () => {
    const hub = createOutputHub();
    expect(hub.message("ghost", SKETCH)).toBe(false);
    join(hub, "c1", "controller");
    hub.disconnect("c1");
    expect(hub.message("c1", SKETCH)).toBe(false);
    expect(hub.controllerCount()).toBe(0);
  });
});

test("cold reconnect never receives cached or republished code and routes private parameters", () => {
  const hub = createOutputHub();
  join(hub, "c", "controller");
  hub.message("c", SKETCH);
  const viewer = join(hub, "viewer", "output");
  for (const cold of ["armed", "armed", "private-run"]) {
    const replies = join(hub, "cold");
    hub.message("cold", { type: "hello", role: "output", primary: true, cold });
    hub.message("c", SKETCH);
    expect(replies.some((m) => m.type === "sketch")).toBe(false);
    hub.message("c", { type: "parameters", parameterRun: "private-run", values: [["Rate", 1]] });
    expect(replies.some((m) => m.type === "parameters")).toBe(cold === "private-run");
    expect(viewer.some((m) => m.type === "parameters")).toBe(false);
    hub.disconnect("cold");
  }
});
describe("primary outputs", () => {
  test("count once they have a sketch to show", () => {
    const hub = createOutputHub();
    const controller = join(hub, "c1", "controller");
    const primary = joinPrimary(hub, "p1");
    expect(hub.primaryCount()).toBe(1);
    expect(controller.at(-1)).toEqual({ type: "outputs", count: 1, primaries: 0 });

    hub.message("c1", SKETCH);
    expect(primary).toContainEqual(SKETCH);
    expect(controller.at(-1)).toEqual({ type: "outputs", count: 1, primaries: 1 });
  });

  test("get the last sketch on connect and count straight away", () => {
    const hub = createOutputHub();
    const controller = join(hub, "c1", "controller");
    hub.message("c1", { ...SKETCH, runId: "run-0" });
    const primary = joinPrimary(hub, "p1");
    expect(primary[0]).toEqual({ ...SKETCH, runId: "run-0" });
    expect(controller.at(-1)).toEqual({ type: "outputs", count: 1, primaries: 1 });
  });

  test("a run goes to the primary outputs only, its result to the controller that asked", () => {
    const hub = createOutputHub();
    const controller = join(hub, "c1", "controller");
    const otherController = join(hub, "c2", "controller");
    const output = join(hub, "o1", "output");
    const primary = joinPrimary(hub, "p1");

    expect(hub.message("c1", RUN)).toBe(true);
    expect(primary).toContainEqual(RUN);
    expect(output.filter((m) => m.type === "run")).toHaveLength(0);
    expect(hub.getLastSketch()).toBe(null);
    expect(hub.pendingRunCount()).toBe(1);

    expect(hub.message("p1", { type: "result", id: "run-1", success: true })).toBe(true);
    // The primary output now has a sketch to show
    expect(controller.slice(-2)).toEqual([
      { type: "outputs", count: 2, primaries: 1 },
      { type: "result", id: "run-1", success: true },
    ]);
    expect(otherController.filter((m) => m.type === "result")).toHaveLength(0);
    expect(hub.pendingRunCount()).toBe(0);

    // Answered once: a second result for the same run is dropped
    expect(hub.message("p1", { type: "result", id: "run-1", success: true })).toBe(false);
  });

  test("the sketch that follows a run reaches every output with the run id", () => {
    const hub = createOutputHub();
    join(hub, "c1", "controller");
    const output = join(hub, "o1", "output");
    const primary = joinPrimary(hub, "p1");
    hub.message("c1", { ...SKETCH, runId: "run-1" });
    expect(output).toContainEqual({ ...SKETCH, runId: "run-1" });
    expect(primary).toContainEqual({ ...SKETCH, runId: "run-1" });
    expect(hub.getLastSketch()).toEqual({ ...SKETCH, runId: "run-1" });
  });

  test("a failed run is relayed with its message", () => {
    const hub = createOutputHub();
    const controller = join(hub, "c1", "controller");
    joinPrimary(hub, "p1");
    hub.message("c1", RUN);
    hub.message("p1", { type: "result", id: "run-1", success: false, message: "osc is not here" });
    expect(controller.at(-1)).toEqual({
      type: "result",
      id: "run-1",
      success: false,
      message: "osc is not here",
    });
    expect(controller.filter((m) => m.type === "outputs").at(-1)).toEqual({
      type: "outputs",
      count: 1,
      primaries: 0,
    });
  });

  test("a run without a primary output is answered at once", () => {
    const hub = createOutputHub();
    const controller = join(hub, "c1", "controller");
    const output = join(hub, "o1", "output");
    expect(hub.message("c1", RUN)).toBe(true);
    expect(controller.at(-1)).toEqual({
      type: "result",
      id: "run-1",
      success: false,
      message: NO_OUTPUT_MESSAGE,
      reason: "no-output",
    });
    expect(output.filter((m) => m.type === "run")).toHaveLength(0);
    expect(hub.pendingRunCount()).toBe(0);
  });

  test("waiting runs are answered when the last primary output goes away", () => {
    const hub = createOutputHub();
    const controller = join(hub, "c1", "controller");
    joinPrimary(hub, "p1");
    joinPrimary(hub, "p2");
    hub.message("c1", RUN);
    hub.disconnect("p1");
    expect(controller.filter((m) => m.type === "result")).toHaveLength(0);
    hub.disconnect("p2");
    expect(controller).toContainEqual({
      type: "result",
      id: "run-1",
      success: false,
      message: NO_OUTPUT_MESSAGE,
      reason: "no-output",
    });
    expect(hub.pendingRunCount()).toBe(0);
  });

  test("forgets the runs of a controller that leaves", () => {
    const hub = createOutputHub();
    join(hub, "c1", "controller");
    joinPrimary(hub, "p1");
    hub.message("c1", RUN);
    hub.disconnect("c1");
    expect(hub.pendingRunCount()).toBe(0);
    expect(hub.message("p1", { type: "result", id: "run-1", success: true })).toBe(false);
  });

  test("keeps the waiting runs bounded", () => {
    const hub = createOutputHub();
    join(hub, "c1", "controller");
    joinPrimary(hub, "p1");
    for (let i = 0; i < MAX_PENDING_RUNS + 5; i++) hub.message("c1", { ...RUN, id: `r${i}` });
    expect(hub.pendingRunCount()).toBe(MAX_PENDING_RUNS);
    // The oldest were forgotten
    expect(hub.message("p1", { type: "result", id: "r0", success: true })).toBe(false);
  });

  test("only controllers run and only primary outputs answer", () => {
    const hub = createOutputHub();
    const controller = join(hub, "c1", "controller");
    join(hub, "o1", "output");
    const primary = joinPrimary(hub, "p1");
    expect(hub.message("o1", RUN)).toBe(false);
    expect(hub.message("p1", RUN)).toBe(false);
    expect(primary.filter((m) => m.type === "run")).toHaveLength(0);

    hub.message("c1", RUN);
    expect(hub.message("o1", { type: "result", id: "run-1", success: true })).toBe(false);
    expect(hub.message("c1", { type: "result", id: "run-1", success: true })).toBe(false);
    expect(controller.filter((m) => m.type === "result")).toHaveLength(0);
  });
});

test("parameter values follow the matching sketch to live and late outputs", () => {
  const hub = createOutputHub();
  const live: unknown[] = [];
  const late: unknown[] = [];
  hub.connect("controller", () => {});
  hub.connect("live", (raw) => live.push(JSON.parse(raw)));
  hub.message("controller", { type: "hello", role: "controller" });
  hub.message("live", { type: "hello", role: "output" });
  const sketch = { type: "sketch", setup: "", main: "osc().out()", parameterRun: "one" };
  hub.message("controller", sketch);
  const update = { type: "parameters", parameterRun: "one", values: [["Depth", 0.75]] };
  expect(hub.message("controller", update)).toBe(true);
  expect(live).toEqual([sketch, update]);
  hub.connect("late", (raw) => late.push(JSON.parse(raw)));
  hub.message("late", { type: "hello", role: "output" });
  expect(late).toEqual([sketch, update]);
  hub.message("controller", { ...sketch, parameterRun: "two" });
  expect(hub.message("controller", update)).toBe(false);
  expect(hub.message("live", { ...update, parameterRun: "two" })).toBe(false);
  expect(
    parseIncomingMessage({ ...update, values: [["bad", Number.POSITIVE_INFINITY]] }),
  ).toBeNull();
});

test("reconnect and cold promotion receive latest calibration despite stale controller messages", () => {
  const hub = createOutputHub();
  join(hub, "ui", "controller");
  const calibration = {
    mode: "Hold",
    state: "active",
    revision: 12,
    percentile: 95,
    measuredAt: 100,
    raw: [0.1, 0.2, 0.3, 0.4],
    p95: -20,
    target: -22.5,
    correctionDb: -2,
  };
  const packet = { type: "audio", deviceId: "usb", label: "Mixer", gainDb: 3, calibration };
  expect(hub.message("ui", packet)).toBe(true);
  expect(hub.message("ui", { ...packet, calibration: { ...calibration, revision: 11 } })).toBe(
    false,
  );
  expect(hub.message("ui", { ...packet, calibration: { ...calibration, correctionDb: 45 } })).toBe(
    false,
  );
  expect(join(hub, "a", "output")).toContainEqual(packet);
  const rebuilt = join(hub, "b");
  hub.message("b", { type: "hello", role: "output", primary: true, cold: "armed" });
  expect(rebuilt).not.toContainEqual(packet);
  hub.message("b", { type: "hello", role: "output", primary: true, cold: "run-2" });
  expect(rebuilt).toContainEqual(packet);
});
