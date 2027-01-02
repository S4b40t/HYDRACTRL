import { defaultDb, names, profileConfig, profiles, shared } from "../../audioProfile.js";
import { copyBandRanges } from "../../spectralRanges.ts";
import {
  SPECTRAL_FFT_SIZE,
  createBandMeter,
  normalizeRms,
  sameBandRanges,
  updateBandControls,
} from "./spectralBands.js";

/** Add the opt-in API to Hydra's audio object. The input manager owns its source. */
export function installSpectralAudio(audio) {
  if (!audio?.tick) return null;

  const drawLegacy = audio.draw.bind(audio);
  const setLegacyBins = audio.setBins.bind(audio);
  const legacyTitle = audio.canvas.title;
  let legacy = null;
  let ranges = null;
  let meter = null;
  let source = null;
  let analyser = null;

  let config = null,
    fault = "",
    override = "";
  let fixed = null,
    frame = 0,
    measuredAt = null;
  const available = () => Boolean(source && audio.context?.state === "running" && !fault);
  function reset() {
    measuredAt = null;
    for (const a of [audio.fft, audio.bins, audio.prevBins, meter?.rms]) a?.fill(0);
  }
  function blocked(method) {
    if (!config) return false;
    override = "Ignored Sketch " + method + " (host profile locked)";
    return true;
  }
  audio.analysisInfo = () => ({
    effective: fault
      ? "Unavailable"
      : ranges
        ? config?.profile === profiles[1]
          ? profiles[1]
          : profiles[2]
        : profiles[0],
    fault,
    override,
    rate: audio.context?.sampleRate,
    size: ranges ? SPECTRAL_FFT_SIZE : audio.meyda?.bufferSize,
    available: available(),
    frame,
    measuredAt,
    normalization: fixed ? "fixedDb" : "legacy",
    ...(fixed ?? {}),
    names: config?.profile === profiles[1] ? [...names] : null,
    ranges: audio.getBandRanges(),
    levels: Array.from(audio.fft, (_, i) => audio.readBand(i)),
    state: !available()
      ? "unavailable"
      : !ranges
        ? "classic"
        : measuredAt === null
          ? "waiting"
          : meter.rms.some((v) => !Number.isFinite(v) || v < 0)
            ? "invalid"
            : meter.rms.some((v) => v > 0)
              ? "measured"
              : "silence",
    settings: fixed
      ? []
      : audio.settings.map(({ smooth, cutoff, scale }) => ({ smooth, cutoff, scale })),
    rms: meter ? Array.from(meter.rms) : null,
  });
  audio.readBand = (key, raw = false) => {
    const i =
      typeof key === "string" ? (config?.profile === profiles[1] ? names.indexOf(key) : -1) : key;
    if (!source || audio.context?.state !== "running" || fault || !Number.isInteger(i) || i < 0)
      return 0;
    const value = raw ? meter?.rms[i] : audio.fft[i];
    return Number.isFinite(value) ? (raw ? value : Math.min(1, Math.max(0, value))) : 0;
  };
  function disconnect() {
    if (analyser) source.disconnect(analyser);
    analyser = null;
  }

  function setSource(next) {
    if (source === next) return;
    disconnect();
    if (next && ranges) fault = "";
    source = next;
    reset();
  }

  function clear() {
    if (!ranges) return;
    disconnect();
    // The saved settings include any global control changes made in custom mode.
    Object.assign(audio, legacy);
    audio.bins.fill(0);
    audio.prevBins.fill(0);
    audio.fft.fill(0);
    audio.canvas.title = legacyTitle;
    ranges = meter = legacy = null;
    audio.ctx.clearRect(0, 0, audio.canvas.width, audio.canvas.height);
  }

  function configure(next) {
    const copy = copyBandRanges(next);
    // Hydra reuses this context when getUserMedia completes. Creating it
    // lazily here makes synchronous Nyquist validation possible before permission.
    audio.context ??= new AudioContext();
    const { sampleRate } = audio.context;
    const nyquist = sampleRate / 2;
    if (copy.some(([, high]) => high > nyquist)) {
      throw new RangeError(`Frequency ranges cannot exceed Nyquist (${nyquist} Hz)`);
    }
    if (ranges && sameBandRanges(ranges, copy)) return;
    const nextMeter = createBandMeter(copy, sampleRate);
    legacy ??= {
      bins: audio.bins,
      prevBins: audio.prevBins,
      fft: audio.fft,
      settings: audio.settings,
    };
    setLegacyBins(copy.length);
    ranges = copy;
    meter = nextMeter;
    audio.canvas.title = copy.map(([low, high], i) => `${i}: ${low}–${high} Hz`).join("\n");
  }

  audio.getBandRanges = () => ranges?.map(([low, high]) => [low, high]) ?? null;
  audio.clearBandRanges = () => {
    if (!blocked("clearBandRanges")) clear();
  };
  audio.setBandRanges = (next) => {
    if (!blocked("setBandRanges")) configure(next);
  };
  audio.replayBands = () => (config ? undefined : audio.getBandRanges());
  audio.restoreBands = (next) => {
    if (!config) next === null ? clear() : configure(next);
  };
  function select(next) {
    config = profileConfig(next);
    fixed =
      config?.profile === profiles[1] || config?.normalization === "fixedDb"
        ? {
            floorDb: config.floorDb ?? defaultDb.floorDb,
            ceilingDb: config.ceilingDb ?? defaultDb.ceilingDb,
          }
        : null;
    fault = override = "";
    clear();
    reset();
    try {
      if (next?.profile === profiles[1]) configure(shared);
      else if (next?.ranges) configure(next.ranges);
    } catch (error) {
      fault = error.message;
    }
  }

  audio.setBins = (count) => {
    if (blocked("setBins")) return;
    // Preserve the current mode if Hydra's Array(count) would throw.
    setLegacyBins(count);
    if (!ranges) return;
    disconnect();
    audio.canvas.title = legacyTitle;
    ranges = meter = legacy = null;
    audio.ctx.clearRect(0, 0, audio.canvas.width, audio.canvas.height);
  };

  for (const [method, key] of [
    ["setSmooth", "smooth"],
    ["setCutoff", "cutoff"],
    ["setScale", "scale"],
  ]) {
    const set = audio[method].bind(audio);
    audio[method] = (value) => {
      if (fixed && blocked(method)) return;
      set(value);
      for (const settings of legacy?.settings ?? []) settings[key] = value;
    };
  }

  audio.draw = () => {
    if (!ranges) {
      drawLegacy();
      return;
    }
    const { width, height } = audio.canvas;
    const spacing = width / ranges.length;
    audio.ctx.clearRect(0, 0, width, height);
    for (let i = 0; i < ranges.length; i += 1) {
      const barHeight = height * audio.fft[i];
      audio.ctx.fillRect(i * spacing, height - barHeight, Math.max(0.5, spacing - 1), barHeight);
    }
  };

  // Hydra invokes this after its original loudness and beat processing, so
  // range changes from an onBeat handler take effect in the current frame.
  audio._updateCustomBins = () => {
    if (fault || (!source && config)) {
      reset();
      return true;
    }
    if (!ranges) return false;

    let levels = null;
    if (source && audio.context.state === "running") {
      try {
        if (!analyser) {
          const node = audio.context.createAnalyser();
          node.fftSize = SPECTRAL_FFT_SIZE;
          node.smoothingTimeConstant = 0;
          source.connect(node);
          analyser = node;
        }
        analyser.getFloatFrequencyData(meter.decibels);
        levels = meter.measure();
        frame++;
        measuredAt = performance.now();
      } catch (error) {
        fault = error.message;
        reset();
      }
    }
    if (!levels && config) reset();
    if (fixed) {
      for (let i = 0; i < meter.rms.length; i++) {
        audio.bins[i] = meter.rms[i];
        audio.fft[i] = normalizeRms(meter.rms[i], fixed);
      }
    } else updateBandControls(audio, levels);
    if (audio.isDrawing) audio.draw();
    return true;
  };

  return {
    select,
    setSource,
    dispose() {
      clear();
      setSource(null);
    },
  };
}
