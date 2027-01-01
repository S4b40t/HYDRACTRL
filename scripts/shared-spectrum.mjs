// Chromium Web Audio experiment adapted from Biotech tests/webgl/audio-bands.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { shared } from "../src/audioProfile.js";
import {
  createBandMeter,
  SPECTRAL_FFT_SIZE as size,
  updateBandControls,
} from "../src/client/core/spectralBands.js";
const browser = await chromium.launch({
  channel: process.env.BIOTECH_CHROMIUM ? undefined : "msedge",
  executablePath: process.env.BIOTECH_CHROMIUM,
});
try {
  const page = await browser.newPage();
  for (const rate of [44100, 48000]) {
    const meter = createBandMeter(shared, rate);
    const audio = {
      bins: [0, 0, 0, 0],
      prevBins: [],
      fft: [],
      settings: shared.map(() => ({ smooth: 0.4, cutoff: 2, scale: 10 })),
    };
    for (const [tones, active, amplitude = 0.1] of [
      [[], []],
      [[80], [0, 3]],
      [[200], [3]],
      [[1000], [1, 3]],
      [[3000], [3]],
      [[8000], [2, 3]],
      [[14000], [3]],
      [[18000], []],
      [
        [80, 1000, 8000],
        [0, 1, 2, 3],
      ],
      [[150], null],
      [[250], null],
      [[80], [0, 3], 0.05],
      [[80], [0, 3], 0.8],
      [[], []],
    ]) {
      meter.decibels.set(
        await page.evaluate(
          async ({ size, rate, tones, amplitude }) => {
            const ctx = new OfflineAudioContext(1, size * 3, rate),
              a = ctx.createAnalyser(),
              src = ctx.createBufferSource();
            a.fftSize = size;
            a.smoothingTimeConstant = 0;
            src.buffer = ctx.createBuffer(1, size * 3, rate);
            const x = src.buffer.getChannelData(0);
            for (const hz of tones)
              for (let i = 0; i < x.length; i++)
                x[i] += amplitude * Math.sin((2 * Math.PI * i * hz) / rate);
            src.connect(a).connect(ctx.destination);
            src.start();
            const pause = ctx.suspend((2 * size) / rate),
              done = ctx.startRendering();
            await pause;
            const db = new Float32Array(size / 2);
            a.getFloatFrequencyData(db);
            await ctx.resume();
            await done;
            return Array.from(db);
          },
          { size, rate, tones, amplitude },
        ),
      );
      const levels = meter.measure();
      for (let i = 0; i < 40; i++) updateBandControls(audio, levels);
      if (!active) {
        const edge = meter.rms[tones[0] === 150 ? 0 : 1];
        assert.ok(edge > 0.02 && edge < 0.07);
        continue;
      }
      for (let i = 0; i < 4; i++) {
        const rms = active.includes(i)
          ? amplitude * Math.sqrt((i === 3 ? tones.length : 1) / 2)
          : 0;
        assert.ok(
          Math.abs(meter.rms[i] - rms) < 0.0015,
          [rate, tones, i, meter.rms[i], rms].join(" "),
        );
        assert.ok(Math.abs(audio.fft[i] - Math.max(0, Math.min(1, (100 * rms - 2) / 10))) < 0.006);
      }
    }
    console.log(rate, "Hz passed");
  }
} finally {
  await browser.close();
}
