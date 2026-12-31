// S4b40t/Biotech a10613f, 04-Instrumentation sections 04.01-02 and 01-Principia.
// Static extraction for editor validation. No Setup or dynamic evaluation.
const api = { constants: { MIDI_CENTER_LOW: 62, MIDI_CENTER_HIGH: 65, MIDI_MAX: 127 } };
function clamp(value, minimum, maximum) {
  return Math.min(Math.max(value, minimum), maximum);
}

/**
 * Hold the center at 0.5 and rescale both wings continuously.
 * @param {number} value Normalized input, clamped to [0, 1].
 * @param {number} [steps=4] Width in CC intervals, limited to 0..126.
 * Even widths give exact code counts on the 7-bit grid. Zero bypasses.
 * @returns {number} Bounded position with exact end stops.
 * @throws {TypeError} For nonfinite input or width.
 * @example centerDeadband(62 / 127) // 0.5
 */
const midi = api.constants;
const width = midi.MIDI_CENTER_HIGH - midi.MIDI_CENTER_LOW + 1;
function centerDeadband(value, steps = width) {
  if (!Number.isFinite(value) || !Number.isFinite(steps)) {
    throw new TypeError("Center deadband requires finite value and width");
  }
  const x = clamp(value, 0, 1);
  const half = clamp(steps, 0, midi.MIDI_MAX - 1) / (2 * midi.MIDI_MAX);
  if (half === 0) return x;
  const lo = 0.5 - half;
  const hi = 0.5 + half;
  if (x < lo) return (0.5 * x) / lo;
  if (x > hi) return 0.5 + (0.5 * (x - hi)) / (1 - hi);
  return 0.5;
}

Object.assign(api, { clamp, centerDeadband });
{
  const templates = Object.freeze([
    "normalized",
    "centered",
    "bipolar",
    "gesture",
    "stepped",
    "choice",
  ]);
  function parameter(spec = {}) {
    const fail = (message) => {
      throw new RangeError(message);
    };
    const finite = Number.isFinite;
    const unit = (n) => finite(n) && n >= 0 && n <= 1;
    const own = (k) => Object.hasOwn(spec, k);
    if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
      fail("Expected a parameter definition");
    }
    const { template = "normalized", reverse = false, power = 1 } = spec;
    if (!templates.includes(template)) fail("Unknown template");
    const bipolar = template === "bipolar";
    const centered = bipolar || template === "centered";
    const gesture = template === "gesture";
    const choice = template === "choice";
    const stepped = template === "stepped";
    const discrete = choice || stepped;
    const allowed = ["template", "initial", "default"];
    if (!gesture) allowed.push("reverse");
    if (!gesture && !choice) allowed.push("range");
    if (!gesture && !discrete) allowed.push("power");
    if (centered) allowed.push("deadband");
    if (choice) allowed.push("values");
    for (const key of Object.keys(spec)) {
      if (!allowed.includes(key)) fail("Unexpected parameter key " + key);
    }
    if (own("default") && own("initial")) fail("Conflicting initializers");
    if (typeof reverse !== "boolean") fail("Expected boolean reverse");
    if (!finite(power) || power <= 0) fail("Invalid response power");
    const width = spec.deadband === undefined ? 4 : spec.deadband;
    if (!Number.isInteger(width) || width < 0 || width > 126) {
      fail("Invalid center width");
    }
    const range = own("range") ? spec.range : [bipolar ? -1 : 0, 1];
    if (!Array.isArray(range) || range.length !== 2) fail("Invalid range");
    const [lo, hi] = range;
    const span = hi - lo;
    if (!finite(lo) || !finite(hi) || !finite(span) || !span) {
      fail("Expected distinct finite endpoints");
    }
    if (
      stepped &&
      (!Number.isSafeInteger(lo) || !Number.isSafeInteger(hi) || Math.abs(span) > 127)
    ) {
      fail("Use 2 to 128 consecutive integers");
    }
    let entries;
    if (choice) {
      if (!Array.isArray(spec.values)) fail("Missing choices");
      entries = Array.from(spec.values);
      if (
        entries.length < 2 ||
        entries.length > 128 ||
        new Set(entries).size !== entries.length ||
        entries.some((x) => !finite(x))
      )
        fail("Invalid numeric choices");
    }
    const count = entries?.length ?? Math.abs(span) + 1;
    const orient = (x) => (reverse ? 1 - x : x);
    function map(input) {
      let x = orient(input);
      if (discrete) {
        // Reversed CC fractions can fall just below an integer bin.
        const scaled = x * count;
        const snap = Math.round(scaled);
        const bin =
          Math.abs(scaled - snap) < 2 * count * Number.EPSILON ? snap : Math.floor(scaled);
        const i = Math.min(count - 1, bin);
        return choice ? entries[i] : lo + Math.sign(span) * i;
      }
      if (centered) {
        const v = 2 * api.centerDeadband(x, width) - 1;
        x = (1 + Math.sign(v) * Math.abs(v) ** power) / 2;
      } else x = x ** power;
      return x === 1 ? hi : lo + span * x;
    }
    function inverse(value) {
      if (!finite(value)) fail("Expected finite initial");
      if (discrete) {
        const i = choice ? entries.indexOf(value) : (value - lo) * Math.sign(span);
        if (!Number.isInteger(i) || i < 0 || i >= count) {
          fail("Initial is outside available steps");
        }
        return orient((i + 0.5) / count);
      }
      let x = (value - lo) / span;
      if (!unit(x)) fail("Initial outside range");
      if (!centered) return orient(x ** (1 / power));
      if (x === 0.5) return 0.5;
      const wing = 0.5 - width / 254;
      const distance = Math.abs(2 * x - 1) ** (1 / power);
      x = wing * (1 - distance);
      return orient(value === lo ? 0 : value === hi ? 1 : (value - lo) / span < 0.5 ? x : 1 - x);
    }
    const target = own("initial")
      ? inverse(spec.initial)
      : own("default")
        ? spec.default
        : centered
          ? 0.5
          : 0;
    if (!unit(target) || (gesture && target !== 0)) {
      fail("Invalid normalized default or unreleased gesture");
    }
    const acquisition = { min: 0, max: 1, default: target };
    if (gesture) acquisition.takeover = false;

    // Immutable sample. Inputs are values, never stateful callbacks.
    // This first application law adds displacement in expressive units.
    function sample(input, requested = 0) {
      if (!unit(input) || !finite(requested)) fail("Invalid sample");
      if ((gesture || discrete) && requested !== 0) {
        fail("Discrete and gesture modulation requires an explicit law");
      }
      const manual = map(input);
      const value = discrete
        ? manual
        : api.clamp(manual + requested, Math.min(lo, hi), Math.max(lo, hi));
      const read = () => value;
      return Object.freeze(
        Object.assign(read, {
          input: () => input,
          manual: () => manual,
          modulation: () => requested,
          delta: () => value - manual,
        }),
      );
    }
    return Object.freeze({
      // Host projection of the template values already computed above.
      behavior: Object.fromEntries(
        Object.entries({ template, range, reverse, power, deadband: width }).filter(([key]) =>
          allowed.includes(key),
        ),
      ),
      template,
      acquisition: Object.freeze(acquisition),
      sample,
    });
  }
  api.instrumentation = { templates, parameter };
}

{
  // #04.02   Profiles
  /*
                                      .---.
                                      | A |
                                   .--'---'--.
                                 [ B ]     [ C ]
                                   |         |

                                    PROFILES
*/

  // .---[=]-- Inheritance & provenance -------------:.---------------o--[+]--o--.

  // Trace each resolved value to its authoring layer.
  // One parameter, one explicit chain. Omission restores inheritance.
  function profile(layers = {}) {
    const order = ["defaults", "module", "instrument", "scene", "preset"];
    const record = (x) => x && typeof x === "object" && !Array.isArray(x);
    const fail = (key) => {
      throw new TypeError("Invalid profile " + key);
    };
    if (!record(layers)) fail("layers");
    for (const key of Object.keys(layers)) {
      if (!order.includes(key)) fail(key);
    }
    const spec = {},
      origin = {};
    const keys = [
      "template",
      "range",
      "values",
      "reverse",
      "power",
      "deadband",
      "initial",
      "default",
      "description",
    ];
    for (const layer of order) {
      if (!Object.hasOwn(layers, layer)) continue;
      const patch = layers[layer];
      if (!record(patch)) fail(layer);
      const has = (k) => Object.hasOwn(patch, k);
      if (has("initial") && has("default")) fail(layer + " target");
      if (has("initial") || has("default")) {
        const old = has("initial") ? "default" : "initial";
        delete spec[old];
        delete origin[old];
      }
      for (const [key, value] of Object.entries(patch)) {
        if (!keys.includes(key) || value == null) fail(layer + "." + key);
        if (layer === "preset" && key !== "initial") fail("preset." + key);
        if (key === "template" && spec.template && value !== spec.template)
          fail(layer + " template change");
        if (key === "description" && typeof value !== "string") fail(key);
        spec[key] = Array.isArray(value) ? Object.freeze([...value]) : value;
        origin[key] = layer;
      }
    }
    const { description, ...numeric } = spec;
    const plan = api.instrumentation.parameter(numeric);
    if (plan.template === "gesture" && origin.initial === "preset") {
      fail("gesture recall");
    }
    return Object.freeze({
      plan,
      spec: Object.freeze(spec),
      origin: Object.freeze(origin),
    });
  }
  api.instrumentation.profile = profile;
}
export const { profile } = api.instrumentation;
