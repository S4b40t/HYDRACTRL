const FFT_SIZE = 8192;
const FLOOR = -120;
const PEAK_HOLD_MS = 1000;

export function amplitudeDbfs(value) {
  return Math.max(FLOOR, 20 * Math.log10(value));
}

export function measureSignal(samples) {
  let squares = 0;
  let peak = 0;
  for (const sample of samples) {
    squares += sample * sample;
    peak = Math.max(peak, Math.abs(sample));
  }
  return { rmsDb: amplitudeDbfs(Math.sqrt(squares / samples.length)), peakDb: amplitudeDbfs(peak) };
}

/** Tap the actual analysis graph. These nodes are only connected while sampled. */
export function createAudioMonitor(audio, raw, processed) {
  const before = audio.context.createAnalyser();
  const after = audio.context.createAnalyser();
  before.fftSize = after.fftSize = FFT_SIZE;
  before.smoothingTimeConstant = 0;
  const samples = new Float32Array(FFT_SIZE);
  const spectrum = new Float32Array(before.frequencyBinCount);
  const sampleRate = audio.context.sampleRate;
  const low = 40;
  const high = Math.min(16000, sampleRate / 2);
  const edges = Array.from({ length: 41 }, (_, i) =>
    Math.floor((low * (high / low) ** (i / 40) * FFT_SIZE) / sampleRate),
  );
  raw.connect(before);
  processed.connect(after);

  let held = FLOOR;
  let holdUntil = 0;
  let clipUntil = 0;

  return {
    sample(now) {
      before.getFloatTimeDomainData(samples);
      const input = measureSignal(samples);
      if (input.peakDb >= held || now >= holdUntil) {
        held = input.peakDb;
        holdUntil = now + PEAK_HOLD_MS;
      }
      if (input.peakDb >= -0.01) clipUntil = now + PEAK_HOLD_MS;
      before.getFloatFrequencyData(spectrum);
      const bins = [];
      for (let i = 0; i < edges.length - 1; i += 1) {
        const start = edges[i];
        const end = Math.max(start + 1, edges[i + 1]);
        let level = FLOOR;
        for (let j = start; j < end; j += 1) level = Math.max(level, spectrum[j]);
        bins.push(level);
      }
      after.getFloatTimeDomainData(samples);
      return {
        ...input,
        holdDb: held,
        clipping: now < clipUntil,
        spectrum: bins,
        processedDb: measureSignal(samples).rmsDb,
        loudness: audio.vol,
        fft: audio.fft.slice(0, 64),
        energy: audio.bins.slice(0, 64),
        ranges: audio.getBandRanges?.()?.slice(0, 64) ?? null,
      };
    },
    dispose() {
      raw.disconnect(before);
      processed.disconnect(after);
    },
  };
}
