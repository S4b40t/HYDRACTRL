import { advanceSpring, angularFrequency } from "./spring.js";

const duration = 0.05;
const step = 1 / 240;

// Convert discrete Audio Hit events to a timed drive for continuous dynamics.
// Split at the falling edge even if no renderer samples that instant.
export function hitDrive(c) {
  const state = { x: 0, v: 0 };
  const rest = c.polarity === "Bipolar" ? -1 : 0;
  let end = Number.NEGATIVE_INFINITY,
    previous,
    w,
    smooth = 0,
    held = 0,
    until = step;
  function advance(input, seconds) {
    while (seconds > 1e-12) {
      const h = c.smoothing ? Math.min(seconds, until) : seconds;
      const drive = c.smoothing ? held : input;
      if (c.dynamics === "Spring") advanceSpring(state, drive, w, c.damping, h);
      else {
        const tau = drive > state.x ? c.attack : c.release;
        state.x = tau ? drive + (state.x - drive) * Math.exp(-h / tau) : drive;
      }
      if (c.smoothing) {
        // Hold each filter output for a fixed physical interval across render calls.
        smooth += (input - smooth) * -Math.expm1(-h / c.smoothing);
        until -= h;
        if (until <= 1e-12) {
          held = smooth;
          until = step;
        }
      }
      seconds -= h;
    }
  }
  return (t, bpm, event, reset) => {
    if (reset) {
      previous = undefined;
      end = Number.NEGATIVE_INFINITY;
      state.x = state.v = smooth = held = 0;
      until = step;
      return 0;
    }
    if (previous !== undefined) {
      const stop = Math.min(previous + 0.1, t);
      const edge = Math.max(previous, Math.min(stop, end));
      advance(c.polarity === "Negative" ? -1 : 1, edge - previous);
      advance(rest, stop - edge);
    }
    if (event) {
      end = t + duration;
      held = smooth;
      until = step;
    }
    if (c.dynamics === "Follower") {
      const current = c.smoothing ? held : t < end ? (c.polarity === "Negative" ? -1 : 1) : rest;
      if ((current > state.x ? c.attack : c.release) === 0) state.x = current;
    }
    previous = t;
    w = angularFrequency(c, bpm);
    return state.x;
  };
}
