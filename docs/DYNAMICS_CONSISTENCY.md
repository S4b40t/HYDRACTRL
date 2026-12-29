# Dynamics consistency · 02.4E

Base d60e7a86. See [Musical clock](MUSICAL_CLOCK.md) for timing and execution lifetime.

## Solver decision

The previous semi-implicit Euler solver chose substeps from the frame interval. At 2 Hz and damping 0.65, 30 FPS used two steps, 60 FPS one and 120 FPS one smaller step. The onset also received a whole preceding frame of motion. Priming with silence then applying unit Audio Energy reproduced all reported peaks.

The new internal transition solves x″ + 2ζωx′ + ω²(x − target) = 0 exactly for a held target and angular frequency. It uses damped sine and cosine below critical damping, the repeated root at critical damping and real decaying roots above it. The overdamped difference uses expm1 to preserve precision near critical damping. Each processor owns position and velocity.

Advance the previous drive and rate to the observation time, then latch Target or add ω times the shaped input to velocity on an Impulse edge. A new drive first affects position on the next positive step. This removes startup pre-roll and can make existing impulses stronger. No gain compensation was applied because the former loss varied with frame rate. Keep the 100 ms interruption cap, 60 Hz effective ceiling, damping limits, manual range policy, MOD and audio-only REACT scaling. Zero intensity and bypass clear motion.

Physical elapsed seconds drive motion. For cycles/beat, hold the sampled host BPM until the next observation. Grid jumps never directly advance the solver. No new musical position accumulator. Samples cannot recover unseen tempo changes or transients. Different detection times, continuous input smoothing and continuously varying inputs can still produce different trajectories. Equal timestamps reuse audio observations. Multiple reads at different timestamps within one display frame remain distinct observations.

## Accuracy and local cost

Run `bun test ./src/client/core/spring.test.js` and `bun scripts/spring-benchmark.js`. Windows x64, Bun 1.5.0. The benchmark compares the internal transition with fourth-order Runge–Kutta using steps no larger than 1 ms or 0.05 divided by ω max(1, 2ζ). Timings are medians of seven batches of 100,000 updates on a switching target at 2 Hz and ζ = 0.65. They exclude detection, rendering and IPC.

| FPS | Old peak | New sampled peak | Max position difference vs RK4 | Analytical ns | RK4 ns |
| --- | ---: | ---: | ---: | ---: | ---: |
| 30 | 0.354156 | 0.474604 | 3.66e-9 | 51.6 | 1340.9 |
| 60 | 0.362575 | 0.475955 | 4.00e-9 | 64.8 | 673.1 |
| 120 | 0.419994 | 0.477847 | 3.22e-9 | 39.4 | 355.4 |

Peak observations sample different points around the crest. At the common 30 FPS timestamps the unit impulse peaks at 0.474604 for all three rates. RK4 errors above cover one second of Target and Impulse at damping 0.65, 1 and 2. The processor tests require absolute differences below 1e-11 at shared timestamps across regular and irregular subdivisions, sustained and transient Energy, both units, tempo steps and damping from 0.01 to 5 including both sides of critical. Analytical cost is constant per observation. RK4 is a reference, with work increasing at high frequency or damping.

## Audio events in Portable biotech.9

The first smoothed sample of a unit step scaled a kick by 1 − exp(−dt / smoothing). With 50 ms smoothing, both Energy and Hit produced matched peaks 0.230934, 0.134535 and 0.072860 at 30, 60 and 120 FPS. Spring Impulse now injects angular frequency times the signed onset value, shaped before injection when Curve first is selected. Legacy still shapes the response. Smoothing is disabled for Impulse and its stored value is preserved. For equal detected onsets, all three rates and irregular subdivisions now peak at 0.474604 on the shared 30 Hz observations, with or without smoothing. Existing smoothed kicks can feel substantially stronger. Use Amount to adjust output depth.

Audio Hit remains a unit detector event subject to the existing gap. Direct and the raw signal monitor retain the single-sample indication. Impulse uses the discrete event. For Follower and Spring Target, a fixed 50 ms gate gives short hits time to drive continuous motion without tying their strength to display FPS. A new accepted hit extends the gate to 50 ms after that hit. Sustained energy does not retrigger. Negative polarity reverses the gate and bipolar rests at −1. Bypass or zero strength clears the drive.

The processor splits the elapsed interval at gate expiry. With smoothing enabled, the exponential smoothing filter feeds the response at fixed 1/240 s intervals anchored at onset, preserving partial intervals across calls. This adds at most one filter step of latency and bounds work under the existing 100 ms stall cap. No changes to the analytical spring transition or public runtime API. Tempo and Free Hit waveforms retain their cycle-based widths. Unequal onset detection times and missed events remain sampling limitations.

Run `bun test ./src/client/core/dynamicsEvents.test.js` for matched trajectories, repeated reads, retriggering and duration conversion.

## Follower display in Portable biotech.9

Existing attack and release are seconds per exponential time constant τ. One duration closes 63.212% of the remaining distance. The MOD editor displays explicit **Attack (ms to 95%)** and **Release (ms to 95%)** while retaining canonical legacy seconds internally. The displayed values are rounded to 0.001 ms, with nonzero sub-resolution values preserved. Viewing or accepting an unchanged display does not write a new time constant.

- Display milliseconds = 1000 × ln(20) × τ. Divide by the same factor on edit. Zero remains immediate. Defaults 0.02 and 0.18 seconds display as 59.915 and 539.232 ms.
- Preserve unrounded values until edited. The existing 60 second maximum maps to approximately 179,744 ms. Reinterpreting legacy numbers as 95% durations would make responses nearly three times faster.
- If serialized units change later, require a versioned convention and unit, treat missing tags as legacy, convert exactly once across defaults, overrides and presets, and retain legacy export. Do not convert smoothing or gap. Convergence assumes a constant target without additional smoothing or interrupted time.

## Original sketch bridge proposal

The implemented [v1 contract](RUNTIME_DYNAMICS.md) supersedes the proposal below.

Keep hydractrl.version 1 compatible. Offer an optional independently versioned hydractrl.dynamics namespace with version 1 and capability detection. Example for discussion only:

~~~js
const motion = hydractrl.dynamics.createSpring({
  excitation: "Target",
  frequency: 2,
  frequencyUnit: "Hz", // or "cycles/beat"
  damping: 0.65,
  initial: 0
})
const position = motion.sample(frame, target)
motion.dispose()
~~~

Each instance owns its state. Impulse mode accepts signed, explicitly identified events via motion.kick(id, amplitude), consumed once at the next sample, with zero resting target. Use the same velocity scaling and limits as modulation. Provide reset(position = 0) and idempotent disposal, automatically registered with the owning execution. Guard calls after disposal. No state sharing on output focus changes.

A host frame token should carry a stable frame sequence and one clock snapshot with elapsed seconds and BPM. Cache the first result per token, defer subsequent kicks to the next token and reject out-of-order frames. The current clock samples on demand, so reliable display-frame identity needs host support before publishing this API. Reserve Inertia for later work.
