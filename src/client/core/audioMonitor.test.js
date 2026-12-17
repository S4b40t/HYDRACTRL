import { expect, test } from "bun:test";
import { measureSignal } from "./audioMonitor.js";
import { createLoopbackCapture } from "./systemAudio.js";

test("raw RMS and peak use full-scale amplitude", () => {
  expect(measureSignal([0, 0])).toEqual({ rmsDb: -120, peakDb: -120 });
  const result = measureSignal([-1, 0, 1, 0]);
  expect(result.peakDb).toBe(0);
  expect(result.rmsDb).toBeCloseTo(-3.01, 2);
});

test("loopback releases the temporary video and rejects an empty audio stream", async () => {
  const video = {
    readyState: "live",
    stop() {
      this.readyState = "ended";
    },
  };
  const audio = {
    readyState: "live",
    stop() {
      this.readyState = "ended";
    },
  };
  const videoTracks = [video];
  const stream = {
    getVideoTracks: () => videoTracks.slice(),
    getAudioTracks: () => [audio],
    getTracks: () => [...videoTracks, audio],
    removeTrack: (track) => videoTracks.splice(videoTracks.indexOf(track), 1),
  };
  const target = new EventTarget();
  const open = createLoopbackCapture(
    () => target.dispatchEvent(new Event("hydractrl:loopback")),
    { getDisplayMedia: async () => stream },
    target,
  );
  expect(await open()).toBe(stream);
  expect(video.readyState).toBe("ended");
  expect(videoTracks).toHaveLength(0);
  expect(audio.readyState).toBe("live");
  audio.stop();
  await expect(open()).rejects.toThrow("did not provide an audio track");
});
