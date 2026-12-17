import { INPUT_GAIN_MAX, INPUT_GAIN_MIN } from "../../audioGain.js";
import { SYSTEM_AUDIO } from "./systemAudio.js";

function labelDb(db) {
  if (!Number.isFinite(db)) return "—";
  return db <= -120 ? "−∞ dBFS" : `${db.toFixed(1)} dBFS`;
}

export function createAudioMonitorView(section, audioInputs) {
  const doc = section.ownerDocument;
  const panel = doc.createElement("div");
  panel.className = "audio-monitor";
  panel.innerHTML = `
    <div class="audio-monitor-gain">
      <label>Global Input Gain
        <input type="range" min="${INPUT_GAIN_MIN}" max="${INPUT_GAIN_MAX}" step="1">
      </label>
      <output></output>
      <button type="button">Reset</button>
    </div>
    <p class="audio-monitor-source"></p>
    <div class="audio-monitor-readings">
      <div>
        <strong>Raw input</strong>
        <div class="audio-monitor-levels"></div>
        <canvas width="400" height="100" role="img" aria-label="Raw spectrum from 40 Hz to 16 kHz"></canvas>
        <div class="audio-monitor-frequency"><span>40 Hz</span><span>800 Hz</span><span>16 kHz</span></div>
      </div>
      <div>
        <strong>Hydra analysis</strong>
        <div class="audio-monitor-processed"></div>
        <div class="audio-monitor-bins"></div>
      </div>
    </div>
  `;
  const events = new AbortController();
  const slider = panel.querySelector("input");
  const value = panel.querySelector("output");
  const reset = panel.querySelector("button");
  const canvas = panel.querySelector("canvas");
  const source = panel.querySelector(".audio-monitor-source");
  const levels = panel.querySelector(".audio-monitor-levels");
  const processed = panel.querySelector(".audio-monitor-processed");
  const bins = panel.querySelector(".audio-monitor-bins");
  const drawing = canvas.getContext("2d");

  slider.addEventListener("input", () => audioInputs.setGain(slider.valueAsNumber), {
    signal: events.signal,
  });
  reset.addEventListener("click", () => audioInputs.setGain(0), { signal: events.signal });
  section.insertBefore(panel, section.querySelector(".hint"));

  function drawSpectrum(spectrum) {
    const { width, height } = canvas;
    drawing.clearRect(0, 0, width, height);
    if (!spectrum?.length) return;
    const color = canvas.ownerDocument.defaultView.getComputedStyle(canvas).color;
    drawing.fillStyle = color;
    const bandWidth = width / spectrum.length;
    for (let i = 0; i < spectrum.length; i += 1) {
      const portion = Math.max(0, Math.min(1, (spectrum[i] + 100) / 100));
      drawing.fillRect(i * bandWidth, height * (1 - portion), bandWidth - 2, height * portion);
    }
  }

  function render(sample, head, defaultLabel) {
    const input = sample?.input;
    const signal = sample?.signal;
    const name =
      input?.device?.label ||
      (!input?.listening && input?.choice?.label) ||
      defaultLabel ||
      "Default microphone";
    const connection = !input
      ? "Waiting for renderer"
      : !input.listening
        ? "Disconnected"
        : !signal
          ? "Waiting for analysis"
          : signal.rmsDb <= -90
            ? "Active · silence"
            : "Active · signal";
    const fallback =
      input?.missing && input?.listening && input.choice?.deviceId !== SYSTEM_AUDIO.deviceId
        ? " · using default input"
        : "";
    source.textContent = `${head} · ${name} · ${connection}${fallback}${input?.error ? ` · ${input.error}` : ""}`;
    levels.textContent = signal
      ? `RMS ${labelDb(signal.rmsDb)} · peak ${labelDb(signal.peakDb)} · hold ${labelDb(signal.holdDb)}${signal.clipping ? " · CLIP" : ""}`
      : "RMS — · peak — · hold —";
    levels.classList.toggle("clipping", Boolean(signal?.clipping));
    drawSpectrum(signal?.spectrum);
    processed.textContent = signal
      ? `Post-gain RMS ${labelDb(signal.processedDb)} · loudness ${(signal.loudness || 0).toFixed(2)}`
      : "Post-gain RMS —";
    bins.textContent = signal?.fft.length
      ? signal.fft
          .map((entry, i) => {
            const range = signal.ranges?.[i];
            const name = range ? `${range[0]}–${range[1]} Hz` : `Bin ${i}`;
            return `${name}  FFT ${entry.toFixed(3)}  ·  Energy ${(signal.energy[i] ?? 0).toFixed(3)}`;
          })
          .join("\n")
      : "FFT — · energy —";
  }

  return {
    setGain(db) {
      slider.value = db;
      value.textContent = `${db > 0 ? "+" : ""}${db} dB`;
    },
    render,
    isVisible: () => panel.isConnected && !panel.ownerDocument.hidden,
    dispose: () => events.abort(),
  };
}
