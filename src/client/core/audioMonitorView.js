import { INPUT_GAIN_MAX, INPUT_GAIN_MIN } from "../../audioGain.js";
import { compatibility, defaultDb, names, profiles, shared } from "../../audioProfile.js";
import { defaults, settings } from "../../calibration.js";
import { collection } from "./collection.js";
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
    <strong>Input</strong><p class="audio-monitor-source"></p><div class="audio-monitor-levels"></div>
    <div class="audio-monitor-gain">
      <label>Input Gain · post-compensation trim
        <input type="range" min="${INPUT_GAIN_MIN}" max="${INPUT_GAIN_MAX}" step="1">
      </label>
      <output></output>
      <button type="button">Reset</button>
    </div>
    <div>
    <strong>Calibration</strong><br>
    <label><input class="auto" type="checkbox"> Auto gain</label>
    <button type="button" class="hold">Hold</button>
    <button type="button" class="restart">Reset correction</button>
    <div class="gainInfo"></div>
    <details><summary>Advanced gain settings</summary><div class="calibrationDetails"></div>
    <form class="advanced">
    ${Object.entries(settings)
      .map(
        ([key, [, min, max, step, label]]) =>
          `<label style="display:block">${label} <input type="number" required name="${key}" min="${min}" max="${max}" step="${step}"></label>`,
      )
      .join("")}
    <button>Apply settings</button>
    <button type="button" class="defaults">Restore defaults</button>
    <div role="alert" class="invalid"></div></form></details>
    </div><div><strong>Spectral analysis</strong><br>
    <label>Analyzer <select class="profiles"><option value="">Hydra Classic · allow Sketch overrides</option>
    ${profiles.map((p) => "<option>" + p + "</option>").join("")}</select></label>
    <input class="ranges" aria-label="Custom ranges in Hz as JSON pairs" style="width:100%" hidden>
    <label class="method" hidden>Conditioning <select><option value="legacy">Hydra legacy</option><option value="fixedDb">Fixed dB</option></select></label>
 <div class="bounds" hidden>
 <strong>Analysis &amp; conditioning · Fixed dB</strong><br>
 <label>Floor dBFS <input class="floor" type="number" min="-120" max="12" step="any"></label>
 <label>Ceiling dBFS <input class="ceiling" type="number" min="-120" max="12" step="any"></label>
 <button type="button" class="restore">Restore Defaults</button>
 </div>
 <button type="button" class="apply">Apply</button>
    <button type="button" class="recommended" hidden>Apply Collection profile</button>
    <div class="problem" role="alert"></div>
    <div class="summary"></div>
    </div>

    <div class="meters"></div>
    <details><summary>Diagnostics</summary>
    <div class="technical" style="white-space:pre-wrap;max-height:12em;overflow:auto"></div>
    <div class="audio-monitor-readings">
      <div>
        <strong>Raw input</strong>

        <canvas width="400" height="100" role="img" aria-label="Raw spectrum from 40 Hz to 16 kHz"></canvas>
        <div class="audio-monitor-frequency"><span>40 Hz</span><span>800 Hz</span><span>16 kHz</span></div>
      </div>
      <div>
        <strong>Hydra analysis</strong>
        <div class="audio-monitor-processed"></div>
        <div class="audio-monitor-bins"></div>
      </div>
    </div>
    </details>
  `;
  const events = new AbortController();
  const slider = panel.querySelector("input[type=range]");
  const value = panel.querySelector("output");
  const reset = panel.querySelector("button");
  const canvas = panel.querySelector("canvas");
  const source = panel.querySelector(".audio-monitor-source");
  const levels = panel.querySelector(".audio-monitor-levels");
  const processed = panel.querySelector(".audio-monitor-processed");
  const bins = panel.querySelector(".audio-monitor-bins");
  const find = (cls) => panel.querySelector("." + cls);
  const picker = find("profiles"),
    custom = find("ranges"),
    recommended = find("recommended");
  const form = find("advanced"),
    auto = find("auto"),
    hold = find("hold");
  function fill() {
    const prefs = audioInputs.preferences();
    auto.checked = prefs.auto;
    for (const [key, value] of Object.entries(prefs.config))
      form.elements.namedItem(key).value = value;
    find("invalid").textContent = "";
  }
  function display() {
    const s = audioInputs.gainSnapshot();
    hold.disabled = s.mode === "Manual";
    hold.textContent = s.mode === "Hold" ? "Resume" : "Hold";
    find("gainInfo").textContent = [
      s.mode,
      s.fresh ? s.state : "missing",

      "Correction " + s.correctionDb.toFixed(2) + " dB",

      "Effective " + s.effectiveDb.toFixed(2) + " dB",
    ].join(" · ");
    find("calibrationDetails").textContent =
      "Raw Total " +
      labelDb(s.raw ? 20 * Math.log10(s.raw[3] || 1e-12) : null) +
      " · P" +
      s.percentile +
      " " +
      labelDb(s.p95) +
      " · Target " +
      labelDb(s.target);
  }
  fill();
  display();
  auto.onchange = () => {
    audioInputs.configure(auto.checked, audioInputs.preferences().config);
    display();
  };
  hold.onclick = () => {
    audioInputs.toggleHold();
    display();
  };
  find("restart").onclick = () => {
    audioInputs.resetCalibration();
    display();
  };
  find("defaults").onclick = () => {
    audioInputs.configure(auto.checked, defaults);
    fill();
    display();
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    try {
      audioInputs.configure(
        auto.checked,
        Object.fromEntries(
          Object.keys(settings).map((key) => [key, form.elements.namedItem(key).valueAsNumber]),
        ),
      );
      fill();
      display();
    } catch (error) {
      find("invalid").textContent = error.message;
    }
  };
  const initial = audioInputs.getProfile();
  picker.value = initial?.profile ?? "";
  custom.value = JSON.stringify(initial?.ranges ?? shared);
  const method = find("method").querySelector("select");
  method.value = initial?.normalization ?? "legacy";
  function fillDb(db) {
    find("floor").value = db.floorDb;
    find("ceiling").value = db.ceilingDb;
  }
  fillDb(audioInputs.getBounds());
  const fixed = (profile) =>
    profile === profiles[1] || (profile === profiles[2] && method.value === "fixedDb");
  const update = () => {
    find("method").hidden = picker.value !== profiles[2];
    find("bounds").hidden = !fixed(picker.value);
    custom.hidden = picker.value !== "Custom";
  };
  method.onchange = update;
  find("restore").onclick = () => {
    fillDb(defaultDb);
    apply(picker.value);
  };
  update();
  const expected = () => collection().data.metadata?.audio?.profile;
  function apply(profile) {
    try {
      audioInputs.setProfile(
        profile
          ? {
              profile,
              ...(fixed(profile)
                ? {
                    normalization: "fixedDb",
                    floorDb: find("floor").valueAsNumber,
                    ceilingDb: find("ceiling").valueAsNumber,
                  }
                : {}),
              ranges: profile === "Custom" ? JSON.parse(custom.value) : undefined,
            }
          : null,
      );
      picker.value = profile;
      update();
      find("problem").textContent = "";
    } catch (error) {
      find("problem").textContent = error.message;
    }
  }
  picker.addEventListener("change", update, { signal: events.signal });
  find("apply").addEventListener("click", () => apply(picker.value), { signal: events.signal });
  recommended.addEventListener("click", () => apply(expected()), { signal: events.signal });
  const meters = find("meters");
  for (const name of names) {
    const row = doc.createElement("div");
    row.innerHTML = '<meter min="0" max="1"></meter> <span></span>';
    meters.append(row);
  }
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
    display();
    const input = sample?.input;
    const signal = sample?.signal;
    const info = sample?.analysis;
    const config = audioInputs.getProfile(),
      wanted = expected();
    recommended.hidden = !profiles.includes(wanted);
    const effective = info?.effective;
    const warning = compatibility(config, wanted);
    find("summary").classList.toggle(
      "alert",
      Boolean(
        warning || info?.fault || info?.override || (wanted && effective && wanted !== effective),
      ),
    );
    find("summary").textContent = [
      "Global " + (config?.profile ?? "Hydra Classic · unlocked"),
      "Collection " + (typeof wanted === "string" ? wanted : "—"),
      "Effective " + (effective ?? "—"),
      warning,
      wanted && effective && wanted !== effective ? "Collection differs from output" : "",
      info?.fault,
      info?.override,
    ]
      .filter(Boolean)
      .join(" · ");
    meters.hidden = effective !== profiles[1];
    if (!meters.hidden)
      names.forEach((name, i) => {
        const row = meters.children[i],
          level = signal ? (info.levels?.[i] ?? 0) : 0;
        row.firstChild.value = level;
        row.lastChild.textContent =
          name +
          " " +
          shared[i].join("–") +
          " Hz · RMS " +
          (signal ? info.rms[i].toFixed(4) : "—") +
          " · Level " +
          level.toFixed(3) +
          (level >= 1 ? " SAT" : "");
      });
    find("technical").textContent = info
      ? [
          (info.rate ?? "—") +
            " Hz · FFT " +
            (info.size ?? "—") +
            " · " +
            (info.size ? (info.rate / info.size).toFixed(2) : "—") +
            " Hz/bin",
          "Applied compensation " +
            info.compensationDb.toFixed(2) +
            " dB · effective " +
            info.effectiveDb.toFixed(2) +
            " dB",
          info.normalization === "fixedDb"
            ? "Fixed dB · " +
              info.floorDb +
              " to " +
              info.ceilingDb +
              " dBFS · " +
              info.state +
              " · frame " +
              info.frame
            : "Legacy · smoothing / cutoff / scale",
          ...(info.settings ?? []).map(
            (s, i) =>
              i +
              "  " +
              [s.smooth, s.cutoff, s.scale].join(" / ") +
              (info.rms && signal ? " · RMS " + info.rms[i].toFixed(5) : ""),
          ),
        ].join("\n")
      : "Waiting for analysis";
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
            return `${name}  FFT ${entry.toFixed(3)}${entry >= 1 ? " SAT" : ""}  ·  Energy ${(signal.energy[i] ?? 0).toFixed(3)}`;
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
