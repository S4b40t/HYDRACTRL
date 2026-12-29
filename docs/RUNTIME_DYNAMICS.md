# Sketch dynamics v1

Available on the version 1 instrument bridge as `hydractrl.dynamics`. Check `hydractrl.dynamics?.version === 1` when supporting older builds. Create instances once in the sketch execution, outside draw callbacks.

~~~js
const dynamics = hydractrl.dynamics
const follow = dynamics.createSpring({
  excitation: "Target",
  initial: 0,
  frequency: 2,
  frequencyUnit: "Hz",
  damping: 0.65
})
const bounce = dynamics.createSpring({ excitation: "Impulse" })
let eventId = 0
function onStrike(strength) {
  bounce.kick(++eventId, strength)
}
function readMotion(destination) {
  const frame = dynamics.frame()
  return follow.sample(frame, destination) + bounce.sample(frame)
}
~~~

Call onStrike once per detected event. Call readMotion from render callbacks. For example, a sketch can use `osc(() => 8 + readMotion(1), 0.1, 0).out()`. The host supplies the simulation frame. No wall-clock argument or additional animation loop is needed.

## Frame contract

- Each execution starts at index 0 for setup. Each host Hydra tick on this output advances the integer index once before rendering. Paused or skipped ticks do not advance it. This identity belongs to the simulation, independent of browser callbacks, shader passes, physical displays, MIDI focus and musical beats.
- The first dynamics.frame() in a tick freezes one [execution clock](MUSICAL_CLOCK.md) snapshot plus index. All consumers in this execution receive that same object until the next tick. Pass it directly. A stale, copied, fabricated or foreign output token throws. clock.read() remains an on-demand clock, unsuitable as a token.
- The first sample per instance wins. Additional reads of the same token return the stored position, even if the requested target changed. They cannot integrate again or consume queued events. Explicit reset starts a fresh sampling history.
- elapsed is monotonic physical seconds since execution start. atUs is renderer microseconds. beat, localBeat and grid are musical beats. bpm is beats per minute. The first sample after creation or reset latches the drive without pre-roll. Later samples advance from the last sampled elapsed time, clamped to 0 through 0.1 seconds. Longer stalls discard excess time. Unsampled inputs are not replayed.
- A tempo change affects cycles/beat at the next latch. The previous rate and target govern the interval just completed. Epoch changes, grid realignments and Link status transitions do not reset state or inject elapsed time. A and B have distinct tokens, clocks and state.

## Instance contract

The example shows all creation defaults for Target. Signed position is in caller-defined units. Velocity is in those units per second. Both getters are read-only and never simulate. The bridge leaves output range mapping to the sketch.

- **Target** requires a finite destination at each new sample. The destination persists until replaced.
- **Impulse** uses zero equilibrium regardless of initial position. Call kick(id, amplitude = 1) with a strictly increasing nonnegative safe integer and signed displacement amplitude. An accepted kick returns true. Duplicate and older IDs return false. Use a stable event ID if the detector is evaluated repeatedly. Multiple accepted amplitudes add. At the next uncached sample, after propagation, velocity increases by 2π times effective Hz times their sum. Position remains continuous. A kick after sampling waits for the next distinct sample. Never pass a sustained target to Impulse or kick a Target.
- **configure({ frequency, frequencyUnit, damping })** accepts partial tuning changes. Frequency is 0.01–40 Hz or cycles/beat, with effective Hz capped at 60. Damping ratio is dimensionless, 0.01–5, with 1 critical. Changes latch at the next uncached sample without altering position or velocity. Excitation is fixed per instance.
- **reset(position = initial, velocity = 0)** sets both immediately, retains tuning and clears pending events, event sequence and timing history. The next sample establishes the new time origin.
- **dispose()** is idempotent. Execution disposal, including replacement, automatically releases all remaining instances. Sampling, tuning, resetting and kicking a disposed spring throw. Final getters remain readable. A same-execution preset recall keeps state.
- Numeric motion inputs must be finite and within ±Number.MAX_SAFE_INTEGER. The same analytical transition and frequency conversion serve MOD and sketches. MOD additionally handles detector edges, shaping and limits. See [solver and numerical comparisons](DYNAMICS_CONSISTENCY.md).
