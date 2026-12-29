import {
  createLinkTimeline,
  projectLink,
  wrapBeat,
} from "../../../desktop/src/shared/linkClock.js";

// Reject unusable time coordinates before arithmetic (including finite overflow).
export const coordinate = (n, fallback = 0) =>
  Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER ? n : fallback;
export const tempo = (bpm) => (Number.isFinite(bpm) && bpm >= 20 && bpm <= 999 ? bpm : 120);
const fallback = createLinkTimeline(0);
export function executionClock(
  runtime,
  host = globalThis.hydractrlLink,
  now = () => performance.now(),
) {
  const start = coordinate(now());
  let previous, startBeat;
  function read() {
    const ms = Math.max(start, coordinate(now(), start));
    const elapsed = Math.max(previous?.elapsed ?? 0, (ms - start) / 1000);
    let sample;
    try {
      sample = host?.read?.();
    } catch {
      sample = null;
    }
    if (!sample || coordinate(sample.beat, null) === null) {
      if (host && previous) {
        previous = {
          ...previous,
          elapsed,
          atUs: Math.max(previous.atUs, ms * 1000),
          status: "stale",
          synced: false,
          peers: 0,
        };
        return { ...previous };
      }
      sample = {
        ...projectLink(fallback, ms * 1000),
        bpm: 120,
        quantum: 4,
        status: host ? "stale" : "local",
      };
    }
    const beat = Math.max(previous?.beat ?? sample.beat, sample.beat);
    startBeat ??= beat;
    const grid = coordinate(sample.grid, beat);
    const quantum =
      Number.isFinite(sample.quantum) && sample.quantum >= 0.001 && sample.quantum <= 64
        ? sample.quantum
        : 4;
    const phase = wrapBeat(grid, quantum);
    previous = {
      beat,
      grid,
      bpm: tempo(sample.bpm),
      quantum,
      phase,
      normalizedPhase: phase / quantum,
      status: sample.status ?? "local",
      synced: sample.synced === true,
      peers: coordinate(sample.peers),
      epoch: coordinate(sample.epoch),
      clockEpoch: coordinate(sample.clockEpoch),
      atUs: Math.max(previous?.atUs ?? 0, coordinate(sample.atUs, ms * 1000)),
      elapsed,
      localBeat: beat - startBeat,
    };
    return { ...previous };
  }
  // Both origins precede setup, parameter registration and the first frame.
  read();
  return {
    read,
    createBeatTrigger() {
      let high = Math.floor(read().beat);
      return runtime.guard(() => {
        const { beat, grid, quantum } = read(),
          index = Math.floor(beat);
        if (index <= high) return null;
        high = index;
        return { index, downbeat: Math.floor(grid) % quantum === 0 };
      });
    },
  };
}
