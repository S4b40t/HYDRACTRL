// [default, minimum, maximum, step, label]
export const settings = {
  target: [-22.5, -60, 0, 0.1, "Target dBFS"],
  gate: [-54, -96, -1, 0.1, "Activity above dBFS"],
  window: [2, 0.5, 10, 0.1, "Window s"],
  minimum: [1, 0.1, 10, 0.1, "Active time s"],
  percentile: [95, 50, 100, 1, "Percentile"],
  limit: [12, 0, 24, 0.1, "Limit ±dB"],
  up: [0.75, 0.01, 12, 0.01, "Rise dB/s"],
  down: [4, 0.01, 24, 0.01, "Fall dB/s"],
};
export const defaults = Object.fromEntries(
  Object.entries(settings).map(([key, [value]]) => [key, value]),
);
export function validateSettings(input) {
  const config = {};
  for (const [key, [, min, max]] of Object.entries(settings)) {
    const value = input?.[key];
    if (!Number.isFinite(value) || value < min || value > max) throw RangeError("Invalid " + key);
    config[key] = value;
  }
  if (config.minimum > config.window || config.gate >= config.target)
    throw RangeError("Active time must fit the window and gate must be below target");
  return config;
}

export function createCalibration(saved) {
  let config;
  try {
    config = validateSettings(saved?.config);
  } catch {
    config = { ...defaults };
  }
  let auto = saved?.auto === true,
    held = false,
    correctionDb = 0;
  let samples = [],
    previous = null,
    active = false,
    p95 = null,
    raw = null,
    measuredAt = null;
  function clear() {
    samples = [];
    previous = null;
    active = false;
    p95 = raw = measuredAt = null;
  }
  function reset() {
    clear();
    held = false;
    correctionDb = 0;
  }
  function observe(time, bands, now = Date.now()) {
    if (
      !Number.isFinite(time) ||
      !bands?.every((x) => Number.isFinite(x) && x >= 0) ||
      bands.length !== 4
    ) {
      clear();
      return;
    }
    if (previous !== null && time <= previous) return;
    const dt = previous === null ? 0 : time - previous;
    previous = time;
    measuredAt = now;
    raw = bands;
    const db = 20 * Math.log10(bands[3]);
    const moving = active && dt <= 0.15;
    active = db > config.gate;
    if (active && moving) samples.push({ time, db, weight: dt });
    const start = time - config.window;
    samples = samples.filter((s) => s.time > start);
    if (samples.length) samples[0].weight = Math.min(samples[0].weight, samples[0].time - start);
    const duration = samples.reduce((sum, s) => sum + s.weight, 0);
    p95 = null;
    if (duration + 1e-8 < config.minimum) return;
    let remaining = (duration * config.percentile) / 100;
    for (const s of [...samples].sort((a, b) => a.db - b.db)) {
      p95 = s.db;
      remaining -= s.weight;
      if (remaining <= 1e-9) break;
    }
    if (!auto || held || !active || !moving) return;
    const desired = Math.max(-config.limit, Math.min(config.limit, config.target - p95));
    correctionDb += Math.max(-config.down * dt, Math.min(config.up * dt, desired - correctionDb));
  }
  return {
    observe,
    clear,
    reset,
    toggle() {
      if (auto) {
        held = !held;
        active = false;
      }
    },
    configure(next, values) {
      const valid = validateSettings(values);
      if (auto !== next) reset();
      else if (JSON.stringify(valid) !== JSON.stringify(config)) clear();
      config = valid;
      auto = next === true;
    },
    preferences: () => ({ auto, config: { ...config } }),
    snapshot: () => ({
      mode: !auto ? "Manual" : held ? "Hold" : "Auto",
      correctionDb,
      target: config.target,
      percentile: config.percentile,
      state: !raw
        ? "missing"
        : raw[3] <= 10 ** (config.gate / 20)
          ? "silence"
          : p95 === null
            ? "learning"
            : "active",
      measuredAt,
      raw: raw?.slice() ?? null,
      p95,
    }),
  };
}

export function validCalibration(s) {
  return (
    Number.isSafeInteger(s?.revision) &&
    s.revision > 0 &&
    ["Manual", "Hold", "Auto"].includes(s.mode) &&
    ["missing", "silence", "learning", "active"].includes(s.state) &&
    Number.isFinite(s.correctionDb) &&
    Math.abs(s.correctionDb) <= 24 &&
    (s.mode !== "Manual" || s.correctionDb === 0) &&
    Number.isFinite(s.percentile) &&
    s.percentile >= 50 &&
    s.percentile <= 100 &&
    Number.isFinite(s.target) &&
    s.target >= -60 &&
    s.target <= 0 &&
    (s.p95 === null || Number.isFinite(s.p95)) &&
    (s.raw === null
      ? s.measuredAt === null
      : Array.isArray(s.raw) &&
        s.raw.length === 4 &&
        s.raw.every((x) => Number.isFinite(x) && x >= 0) &&
        Number.isFinite(s.measuredAt))
  );
}
