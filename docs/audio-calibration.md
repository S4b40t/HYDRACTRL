# Shared input gain (D.4)

In Settings → Audio, start with the existing trim. Manual is the default and uses the saved whole-dB input gain (−24 to +24 dB) alone. Enable Auto to start with zero correction and a new measurement window. Returning to Manual discards correction and Hold. Reset correction also clears Hold and history while keeping the selected Auto preference and trim. The slider reset changes only trim.

Hold keeps the current correction while the meter, visuals and rolling estimate continue. Resume slews from that correction. In MIDI → Navigation, learn **Audio Gain Hold** on a momentary button. CC values of 64 or higher and positive note velocities press it. A lower CC, note-off or zero-velocity note-on rearms it. Manual ignores Hold.

Advanced gain settings show the allowed numeric controls. Apply validates them together. Restore defaults restores the estimator settings. Editing settings clears the measurement window and preserves the current correction, including during Hold. New limits constrain the destination of the next slew. Only preferences, input selection, profile and trim survive restart.

## Ownership and signal path

The interface already selects the device, captures it for the main Hydra instance and controls both output sockets. Its audio input manager owns one learner. Every 50 ms it samples only the first listener's pre-gain Web Audio analyser, even when mirroring has stopped local rendering or Settings is closed. Breakout instances and output renderers never add observations. The input manager outlives scene, Bank, REACT, focus and output changes.

The 4096-point unsmoothed spectrum feeds independent RMS integrations using the existing Blackman power normalization. Total covers 30–16000 Hz, including the gaps between the three named ranges. Analysis profiles cannot move these boundaries. The existing analysis GainNode receives one amplitude multiplier, 10 raised to (correction dB + trim dB) / 20, with its existing 15 ms smoothing. Both Classic and spectral controls operate downstream. The new tap has no speaker connection.

By default, accumulate intervals bounded by active observations above −54 dBFS. After one active second within two seconds of audio time, estimate the duration-weighted 95th percentile. Clamp −22.5 dBFS minus that estimate to ±12 dB. Rise at most 0.75 dB/s and fall at most 4 dB/s. Silence ages the window without moving gain. Gaps over 150 ms contribute no elapsed credit. Missing capture, suspension or fallback from an unavailable selection clears observations and freezes correction. Selecting another input resets the session. Reopening the same selection preserves correction.

The existing audio message carries a revisioned snapshot through each hub. Renderers apply the correction once and ignore stale revisions. Rebuild drafts include the snapshot for first execution. Promotion and reconnect replay the latest snapshot. A missing controller feed leaves the last gain in place and readings become stale.

## Laboratory API (D.5)

Read a detached snapshot from the sketch's Hydra audio object. Reading or modifying the copy cannot advance or change the learner.

```js
const gain = a.gainSnapshot()
if (gain?.fresh) {
  const totalDbfs = 20 * Math.log10(gain.raw[3])
  console.log(gain.mode, gain.state, totalDbfs, gain.effectiveDb, gain.adjusted)
}
```

- The result is null before a follower has received its first snapshot. `revision` orders updates. `measuredAt` is Unix milliseconds, `ageMs` uses the reader's wall clock and `fresh` requires age from 0 to under 250 ms. Missing readings have null timestamps and arrays.
- `input.choice` and `input.device` identify the requested and local capture devices (null for default). Check `input.listening`, `input.missing` and `input.error` for local availability.
- `mode` is Manual, Auto or Hold. `state` is missing, silence, learning or active. `target` and `p95` are dBFS. The latter follows the configured `percentile` and is null until sufficient activity. `correctionDb`, `trimDb` and `effectiveDb` are dB.
- `raw` and `adjusted` are linear RMS arrays in Low, Mid, High, Total order. Adjusted values project the controller measurements through the commanded gain before mapping or clipping. For the renderer's own post-gain spectral measurements and mapped levels use the existing `a.analysisInfo().rms` and `a.fft`. Capture timing and gain smoothing can cause small differences.
