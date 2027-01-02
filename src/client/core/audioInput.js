/**
 * Which audio input a.fft listens to.
 *
 * hydra asks for the system's default microphone the moment an instance is
 * created and offers no way to pick another. `attach` creates the instance
 * and answers that one request itself, with the chosen input, and `choose`
 * moves every instance to another input while it runs: the analyser keeps
 * its settings (bins, cutoff, smoothing) and only its source changes.
 *
 * A choice is `{ deviceId, label }`, or null for the system default. Device
 * ids are the browser's own and change (another browser, cleared site data),
 * so an input is found again by its label. An input that isn't connected
 * leaves a.fft on the system default until it is back.
 */

import { inputGainAmplitude, normalizeInputGain } from "../../audioGain.js";
import { defaultDb, profileConfig, shared, validateDb } from "../../audioProfile.js";
import { createCalibration, validCalibration } from "../../calibration.js";
import { createAudioMonitor } from "./audioMonitor.js";
import { installSpectralAudio } from "./spectralAudio.js";
import { SPECTRAL_FFT_SIZE, createBandMeter } from "./spectralBands.js";
import { SYSTEM_AUDIO, createLoopbackCapture } from "./systemAudio.js";

export const PROFILE_KEY = "hydractrl-analyzer";
export const AUDIO_GAIN_KEY = "hydractrl-input-gain-db";
export const AUDIO_INPUT_KEY = "hydractrl-audio-input";

// Not inputs of their own: the system default and (on Windows) the one for calls
const ALIASES = new Set(["default", "communications"]);

/** A choice as `{ deviceId, label }`, or null for the system default. */
export function normalizeAudioInput(value) {
  if (!value || typeof value !== "object") return null;
  const deviceId = typeof value.deviceId === "string" ? value.deviceId : "";
  const label = typeof value.label === "string" ? value.label : "";
  if (deviceId === SYSTEM_AUDIO.deviceId) return SYSTEM_AUDIO;
  if (ALIASES.has(deviceId) || (!deviceId && !label)) return null;
  return { deviceId, label };
}

export function sameAudioInput(a, b) {
  if (!a || !b) return !a && !b;
  return a.deviceId === b.deviceId && a.label === b.label;
}

/**
 * The inputs to choose from, `{ inputs: [{ deviceId, label }], defaultLabel }`.
 * Labels are empty until the page may use the microphone. `defaultLabel` is
 * what the browser calls the system default, where it says ("" elsewhere).
 */
export async function listAudioInputs(mediaDevices) {
  const inputs = [];
  let defaultLabel = "";
  if (typeof mediaDevices?.enumerateDevices !== "function") return { inputs, defaultLabel };
  for (const device of await mediaDevices.enumerateDevices()) {
    if (device.kind !== "audioinput") continue;
    if (device.deviceId === "default") defaultLabel = device.label || "";
    if (!device.deviceId || ALIASES.has(device.deviceId)) continue;
    inputs.push({ deviceId: device.deviceId, label: device.label || "" });
  }
  return { inputs, defaultLabel };
}

/** The input a choice means among those connected: the same id, else the same label. */
export function findAudioInput(choice, inputs) {
  if (!choice) return null;
  return (
    inputs.find((input) => input.deviceId === choice.deviceId) ||
    (choice.label ? inputs.find((input) => input.label === choice.label) : null) ||
    null
  );
}

function stopStream(stream) {
  for (const track of stream?.getTracks?.() ?? []) track.stop();
}

function isLive(stream) {
  return Boolean(stream?.getAudioTracks?.().some((track) => track.readyState === "live"));
}

/** hydra's own request, for the default microphone: `{ video: false, audio: true }`. */
function isMicrophoneRequest(constraints) {
  return Boolean(constraints?.audio) && !constraints.video;
}

// Voice processing can remove bass or flatten amplitude before either FFT sees it.
const AUDIO_CAPTURE = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
};

/**
 * One hydra instance's analyser and the input it listens to.
 * `report` is called whenever that changes.
 */
function createListener(mediaDevices, report, captureLoopback, initialGain) {
  let audio = null;
  let gainDb = initialGain;
  let compensationDb = 0;
  let tap;
  function disconnectTap() {
    if (tap) tap.source.disconnect(tap.analyser);
    tap = null;
  }
  function measure() {
    const context = audio?.context;
    if (
      !gain ||
      context.state !== "running" ||
      !context.createAnalyser ||
      missing ||
      !isLive(stream) ||
      !sameAudioInput(wanted, openedFor)
    )
      return null;
    if (!tap) {
      const analyser = context.createAnalyser();
      analyser.fftSize = SPECTRAL_FFT_SIZE;
      analyser.smoothingTimeConstant = 0;
      audio.source.connect(analyser);
      tap = { source: audio.source, analyser, meter: createBandMeter(shared, context.sampleRate) };
    }
    const { meter, analyser } = tap;
    analyser.getFloatFrequencyData(meter.decibels);
    meter.measure();
    return { time: context.currentTime, bands: Array.from(meter.rms) };
  }
  const effectiveDb = () => gainDb + compensationDb;
  let gain = null;
  let monitor = null;
  let monitorTimeout;
  let spectral = null;
  let stream = null;
  let unwatch = () => {};
  // The input in use, null for the system default
  let device = null;
  // The choice the stream was opened for, and whether it had to do without it
  let openedFor = null;
  let missing = false;
  let error = null;
  let wanted = null;
  // Gives hydra the stream it asked for, until it has one
  let handOver = null;
  let queue = Promise.resolve();
  let released = false;

  const state = () => ({
    choice: wanted,
    device,
    missing,
    listening: isLive(stream),
    error,
  });

  async function openExact(deviceId) {
    try {
      return await mediaDevices.getUserMedia({
        audio: { ...AUDIO_CAPTURE, deviceId: { exact: deviceId } },
      });
    } catch (_error) {
      return null;
    }
  }

  /** The connected input with the choice's label under another id, and whether labels show. */
  async function lookUp(choice) {
    let inputs = [];
    try {
      ({ inputs } = await listAudioInputs(mediaDevices));
    } catch (_error) {
      // no list: the system default it is
    }
    const match = choice.label
      ? inputs.find(
          (input) => input.label === choice.label && input.deviceId !== choice.deviceId,
        ) || null
      : null;
    return { match, labelled: inputs.some((input) => input.label) };
  }

  /** A stream of the chosen input, or of the system default when it isn't connected. */
  async function open(choice) {
    if (choice?.deviceId === SYSTEM_AUDIO.deviceId) {
      if (captureLoopback) {
        return { stream: await captureLoopback(), device: SYSTEM_AUDIO, missing: false };
      }
      const stream = await mediaDevices.getUserMedia({ video: false, audio: AUDIO_CAPTURE });
      return { stream, device: null, missing: true };
    }
    let labelled = true;
    if (choice) {
      const direct = choice.deviceId ? await openExact(choice.deviceId) : null;
      if (direct) return { stream: direct, device: choice, missing: false };
      const found = await lookUp(choice);
      labelled = found.labelled;
      const byLabel = found.match ? await openExact(found.match.deviceId) : null;
      if (byLabel) return { stream: byLabel, device: found.match, missing: false };
    }
    const fallback = await mediaDevices.getUserMedia({ video: false, audio: AUDIO_CAPTURE });
    if (choice && !labelled) {
      // Labels only show once the page may listen, which it now does
      const { match } = await lookUp(choice);
      const byLabel = match ? await openExact(match.deviceId) : null;
      if (byLabel) {
        stopStream(fallback);
        return { stream: byLabel, device: match, missing: false };
      }
    }
    return { stream: fallback, device: null, missing: Boolean(choice) };
  }

  function watch(opened) {
    const tracks = opened.getAudioTracks?.() ?? [];
    const onEnded = () => {
      if (opened !== stream || released) return;
      if (!isLive(opened)) {
        clearMonitor();
        spectral?.setSource(null);
      }
      missing = Boolean(wanted);
      report();
      use(wanted);
    };
    for (const track of tracks) track.addEventListener?.("ended", onEnded);
    return () => {
      for (const track of tracks) track.removeEventListener?.("ended", onEnded);
    };
  }

  async function apply(force) {
    // hydra never asked for a microphone here, or its analyser didn't start
    if (released || (!handOver && !audio?.meyda)) return state();
    const choice = wanted;
    if (!force && isLive(stream) && !missing && sameAudioInput(choice, openedFor)) return state();

    let opened;
    try {
      opened = await open(choice);
    } catch (failure) {
      // Nothing to listen to, or not allowed: keep what there is
      error = failure?.message || String(failure);
      report();
      return state();
    }
    if (released || !sameAudioInput(choice, wanted)) {
      stopStream(opened.stream);
      return state();
    }

    if (!handOver) {
      try {
        const source = audio.context.createMediaStreamSource(opened.stream);
        if (gain) {
          source.connect(gain);
          spectral?.setSource(null);
          clearMonitor();
          disconnectTap();
          audio.source.disconnect(gain);
        } else {
          audio.meyda.setSource(source);
        }
        audio.source = source;
        audio.stream = opened.stream;
      } catch (failure) {
        stopStream(opened.stream);
        error = failure?.message || String(failure);
        report();
        return state();
      }
    }

    const previous = stream;
    unwatch();
    stream = opened.stream;
    device = opened.device;
    missing = opened.missing;
    openedFor = choice;
    error = null;
    if (handOver) {
      // hydra builds its analyser on this stream
      handOver(stream);
      handOver = null;
      await Promise.resolve(); // Hydra's getUserMedia reaction exposes the source.
      if (released) return state();
      if (audio?.context?.createGain && audio.source && audio.meyda) {
        gain = audio.context.createGain();
        gain.gain.value = inputGainAmplitude(effectiveDb());
        audio.meyda.setSource(gain);
        audio.source.connect(gain);
      }
    }
    spectral?.setSource(isLive(stream) ? (gain ?? audio?.source) : null);
    stopStream(previous);
    unwatch = watch(stream);
    report();
    return state();
  }

  /** Listen to a choice. Resolves to the state once it does, or can't. */
  function use(choice, force = false) {
    wanted = choice;
    const done = queue.then(() => apply(force));
    queue = done.catch(() => {});
    return done;
  }

  /**
   * Create a hydra instance (`create()` returns it) and answer its request
   * for the default microphone with the chosen input.
   */
  function attach(create, choice) {
    wanted = choice;
    if (typeof mediaDevices?.getUserMedia !== "function") {
      const hydra = create();
      audio = hydra?.synth?.a ?? null;
      spectral = installSpectralAudio(audio);
      return hydra;
    }
    const original = mediaDevices.getUserMedia;
    const own = Object.hasOwn(mediaDevices, "getUserMedia");
    let asked = false;
    mediaDevices.getUserMedia = (constraints) => {
      if (asked || !isMicrophoneRequest(constraints)) {
        return original.call(mediaDevices, constraints);
      }
      asked = true;
      return new Promise((resolve) => {
        handOver = resolve;
      });
    };
    let hydra;
    try {
      hydra = create();
    } finally {
      if (own) mediaDevices.getUserMedia = original;
      else Reflect.deleteProperty(mediaDevices, "getUserMedia");
    }
    audio = hydra?.synth?.a ?? null;
    spectral = installSpectralAudio(audio);
    if (asked) use(choice);
    return hydra;
  }

  function clearMonitor() {
    clearTimeout(monitorTimeout);
    monitor?.dispose();
    monitor = null;
  }

  function sampleMonitor() {
    const input = state();
    const analysis = { ...audio?.analysisInfo?.(), effectiveDb: effectiveDb(), compensationDb };
    if (!input.listening || audio?.context?.state !== "running" || !gain) {
      clearMonitor();
      return { input, analysis, signal: null };
    }
    monitor ??= createAudioMonitor(audio, audio.source, gain);
    clearTimeout(monitorTimeout);
    monitorTimeout = setTimeout(clearMonitor, 500);
    return { input, analysis, signal: monitor.sample(performance.now()) };
  }

  function setGain(db, correction = compensationDb) {
    compensationDb = correction;
    gainDb = db;
    if (gain)
      gain.gain.setTargetAtTime(
        inputGainAmplitude(effectiveDb()),
        audio.context.currentTime,
        0.015,
      );
  }

  function release() {
    clearMonitor();
    disconnectTap();
    released = true;
    unwatch();
    spectral?.dispose();
    if (gain) {
      audio.source.disconnect(gain);
      gain.disconnect();
    }
    stopStream(stream);
    stream = null;
    audio?.canvas?.remove();
    if (audio?.context?.state !== "closed") audio?.context?.close?.().catch(() => {});
  }

  return {
    attach,
    use,
    release,
    measure,
    state,
    select: (config) => spectral?.select(config),
    setGain,
    sampleMonitor,
    clearMonitor,
    needsInput: () => !isLive(stream) || (missing && wanted?.deviceId !== SYSTEM_AUDIO.deviceId),
  };
}

/**
 * The audio input of every hydra instance on a page.
 *
 * @param {object} [options]
 * @param {MediaDevices} [options.mediaDevices]
 * @param {object} [options.storage] - Keeps the choice (`getJSON`/`setJSON`).
 * @param {(state: object) => void} [options.onChange] - Called with
 *   `getState()` when the choice, the input in use or the inputs connected change.
 */
export function createAudioInputs(options = {}) {
  const mediaDevices =
    options.mediaDevices !== undefined ? options.mediaDevices : globalThis.navigator?.mediaDevices;
  const { storage, onChange = () => {} } = options;
  const captureLoopback =
    options.captureLoopback ??
    createLoopbackCapture(globalThis.hydractrlLoopback?.activate, mediaDevices);
  let choice = normalizeAudioInput(storage?.getJSON?.(AUDIO_INPUT_KEY));
  let gainDb = normalizeInputGain(storage?.getJSON?.(AUDIO_GAIN_KEY));
  const key = "hydractrl-auto-gain";
  const learner = options.follower ? null : createCalibration(storage?.getJSON?.(key));
  let revision = Date.now() * 1000;
  let calibration = learner ? { ...learner.snapshot(), revision } : null;
  let appliedCorrection = 0;
  let timer;
  function publish() {
    const next = learner.snapshot();
    revision = Math.max(revision + 1, Date.now() * 1000);
    if (next.correctionDb !== calibration.correctionDb)
      for (const { listener } of listeners) listener.setGain(gainDb, next.correctionDb);
    const changed = calibration.mode !== next.mode;
    calibration = { ...next, revision };
    if (changed) announce();
    options.onCalibration?.();
  }
  function tick() {
    const sample = listeners[0]?.listener.measure();
    if (!sample && !calibration.raw) return;
    learner.observe(sample?.time, sample?.bands);
    publish();
  }
  function diagnostic(listener) {
    if (!calibration) return null;
    const { raw, measuredAt, correctionDb } = calibration;
    const effectiveDb = gainDb + correctionDb;
    const ageMs = measuredAt === null ? null : Date.now() - measuredAt;
    return structuredClone({
      ...calibration,
      input: listener?.state() ?? getState(),
      ageMs,
      fresh: ageMs !== null && ageMs >= 0 && ageMs < 250,
      trimDb: gainDb,
      effectiveDb,
      adjusted: raw?.map((x) => x * inputGainAmplitude(effectiveDb)) ?? null,
    });
  }
  let config = null;
  try {
    config = profileConfig(storage?.getJSON?.(PROFILE_KEY) ?? null);
  } catch (error) {
    console.warn(error);
  }
  let disposed = false;
  const dbKey = PROFILE_KEY + "-db";
  let bounds = defaultDb;
  try {
    bounds = validateDb(
      config?.floorDb !== undefined ? config : (storage?.getJSON?.(dbKey) ?? defaultDb),
    );
  } catch (error) {
    console.warn(error);
  }
  let defaultOutput;
  let deviceRevision = 0;

  async function list() {
    const devices = await listAudioInputs(mediaDevices);
    if (captureLoopback) devices.inputs.unshift(SYSTEM_AUDIO);
    return devices;
  }
  // One for each hydra instance; the first is the page's main instance
  const listeners = [];

  function getState() {
    const [main] = listeners;
    return main
      ? { ...main.listener.state(), choice }
      : { choice, device: null, missing: false, listening: false, error: null };
  }

  const announce = () => onChange(getState());

  /** Create a hydra instance with `create()`; its a.fft listens to the chosen input. */
  function attach(create) {
    const listener = createListener(mediaDevices, announce, captureLoopback, gainDb);
    const hydra = listener.attach(create, choice);
    if (calibration?.correctionDb) listener.setGain(gainDb, calibration.correctionDb);
    const audio = hydra?.synth?.a;
    if (audio) {
      audio.gainSnapshot = () => diagnostic(listener);
      const analysis = audio.analysisInfo;
      if (analysis) audio.analysisInfo = () => ({ ...analysis(), gain: diagnostic(listener) });
    }
    if (learner && !listeners.length) timer = (options.schedule ?? setInterval)(tick, 50);
    if (config) listener.select(config);
    listeners.push({ hydra, listener });
    return hydra;
  }

  function detach(hydra) {
    const index = listeners.findIndex((entry) => entry.hydra === hydra);
    if (index < 0) return;
    const [{ listener }] = listeners.splice(index, 1);
    listener.release();
    if (!listeners.length) clearInterval(timer);
    if (index === 0 && learner) {
      learner.clear();
      publish();
    }
  }

  /** Listen to an input, `{ deviceId, label }`, or to the system default (null). */
  async function choose(next) {
    const before = choice;
    choice = normalizeAudioInput(next);
    if (learner && !sameAudioInput(before, choice)) {
      if ((before?.deviceId || before?.label) !== (choice?.deviceId || choice?.label))
        learner.reset();
      publish();
    }
    storage?.setJSON?.(AUDIO_INPUT_KEY, choice);
    announce();
    await Promise.all(listeners.map(({ listener }) => listener.use(choice)));
    return getState();
  }

  /** An input was plugged in or pulled out: go back to the chosen one if it had gone. */
  async function refresh() {
    const revision = ++deviceRevision;
    let outputChanged = false;
    if (captureLoopback && mediaDevices.enumerateDevices) {
      try {
        const outputs = (await mediaDevices.enumerateDevices())
          .filter((device) => device.kind === "audiooutput")
          .map(({ deviceId, groupId, label }) => [deviceId, groupId, label]);
        if (disposed || revision !== deviceRevision) return;
        const signature = JSON.stringify(outputs);
        outputChanged = defaultOutput !== undefined && signature !== defaultOutput;
        defaultOutput = signature;
      } catch (_error) {
        // Track-ended events still retry if enumeration is unavailable.
      }
    }
    if (disposed || revision !== deviceRevision) return;
    const reopen = outputChanged && choice?.deviceId === SYSTEM_AUDIO.deviceId;
    for (const { listener } of listeners) {
      if (reopen || listener.needsInput()) listener.use(choice, reopen);
    }
    announce();
  }

  mediaDevices?.addEventListener?.("devicechange", refresh);
  if (captureLoopback) refresh();

  return {
    attach,
    detach,
    choose,
    refresh,
    getChoice: () => choice,
    getCalibration: () => structuredClone(calibration),
    gainSnapshot: () => diagnostic(listeners[0]?.listener),
    preferences: () => learner.preferences(),
    configure(auto, values) {
      learner.configure(auto, values);
      storage?.setJSON?.(key, learner.preferences());
      publish();
    },
    toggleHold() {
      if (learner.preferences().auto) {
        learner.toggle();
        publish();
      }
    },
    resetCalibration() {
      learner.reset();
      publish();
    },
    async follow(message) {
      const next = message.calibration;
      if (
        learner ||
        (next !== undefined && !validCalibration(next)) ||
        (calibration && (!next || next.revision <= calibration.revision))
      )
        return;
      const input = normalizeAudioInput(message.choice ?? message);
      if (next) calibration = structuredClone(next);
      if (message.analyzer !== undefined) this.setProfile(message.analyzer, false);
      const trim = message.gainDb === undefined ? gainDb : normalizeInputGain(message.gainDb);
      const correction = calibration?.correctionDb ?? 0;
      if (trim !== gainDb || correction !== appliedCorrection) {
        appliedCorrection = correction;
        gainDb = trim;
        for (const { listener } of listeners) listener.setGain(trim, correction);
      }
      if (!sameAudioInput(input, choice) || Object.hasOwn(message, "choice")) await choose(input);
    },
    getBounds: () => ({ ...bounds }),
    getProfile: () => structuredClone(config),
    setProfile(value, persist = true) {
      const next = profileConfig(value);
      if (JSON.stringify(next) === JSON.stringify(config)) return;
      config = next;
      if (next?.floorDb !== undefined) {
        bounds = validateDb(next);
        if (persist) storage?.setJSON?.(dbKey, bounds);
      }
      if (learner) publish();
      if (persist) storage?.setJSON?.(PROFILE_KEY, config);
      for (const { listener } of listeners) listener.select(config);
      announce();
    },
    getGain: () => gainDb,
    setGain(db) {
      const next = normalizeInputGain(db);
      if (next === gainDb) return;
      gainDb = next;
      storage?.setJSON?.(AUDIO_GAIN_KEY, gainDb);
      for (const { listener } of listeners) listener.setGain(gainDb);
      if (learner) publish();
      announce();
    },
    sampleMonitor: () =>
      listeners[0]?.listener.sampleMonitor() ?? { input: getState(), signal: null },
    clearMonitor: () => listeners[0]?.listener.clearMonitor(),
    getState,
    list,
    dispose() {
      clearInterval(timer);
      disposed = true;
      mediaDevices?.removeEventListener?.("devicechange", refresh);
      for (const { listener } of listeners) listener.release();
      listeners.length = 0;
    },
  };
}
