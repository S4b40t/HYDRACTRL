# HYDRACTRL musical clock · 02.4A

Read `hydractrl.clock.read()` once per logical sample and share the snapshot. Reads sample time on demand. Two calls in a video frame can have different timestamps.

| Coordinate | Meaning and use |
| --- | --- |
| beat | Nondecreasing musical position projected from the host anchor. BPM describes the current rate. Never multiply the latest BPM by a past interval to reconstruct position. |
| localBeat | beat minus the execution's initial beat. Use for Local Tempo. |
| grid | Shared musical grid, including intentional forward or backward realignments. Use for Global and Auto Tempo. phase wraps grid by quantum. normalizedPhase divides phase by quantum. |
| elapsed | Physical seconds since execution construction. Use for Local and Auto Free. |
| atUs | Renderer monotonic microseconds. Global Free uses these seconds across runs in that renderer. This origin is not shared across processes. |
| Audio | FFT observations and onset history belong to the processor. They are independent of Link alignment. REACT affects Audio only. |

## Lifecycle and precision

Capture physical and beat origins before setup, registration and rendering. A standalone rack without localBeat samples beat at construction or the first valid reading. A and B own separate executions even when using the same grid. Focus switches and in-place preset recalls keep origins. A genuine run, including a recall that runs a new scene, captures new origins.

Equivalent normalized modulation settings retain filters, spring state and onset history through metadata changes. Changed settings reconstruct that processor, including amount edits. Disabling removes it and enabling starts fresh. Its waveform still uses the execution clock. Identical elapsed timestamps reuse the audio observation. Missing samples cannot reconstruct onsets. Dynamics cap integration steps at 100 ms of elapsed time per evaluation. Spring frequency in cycles per beat uses instantaneous BPM. Filtered output can therefore depend on sampling even when waveform position agrees.

## Synchronization

- Desktop startup waits for the first snapshot attempt up to 600 ms. The host starts at 120 BPM and runs locally without peers. Without IPC a renderer projects its own 120 BPM fallback. A late initial anchor can advance position. Separate fallback renderers have no synchronization guarantee.
- Tempo changes project the previous anchor to the change instant before changing rate. The period is rounded to microseconds. With host beats 10, 12, 15 and rates 120, 120, 180, both dense and sparse readers finish at local beat 5.
- Link acquisition and reconnection can reset the grid. Loss of peers leaves local progression at the last rate. Small phase errors up to 1/8 beat slew both coordinates over 500 ms. Larger errors, resets or quantum changes re-anchor grid and increment epoch without moving beat backwards.
- Discard invalid, out-of-order and excessive round-trip packets. An enabled feed older than 600 ms reports stale and projects the last anchor without claiming sync. A missing execution host sample holds prior musical values. Invalid processor coordinates use finite fallbacks.
- clockEpoch identifies host timing remaps such as suspend/resume. The renderer refreshes its offset and projects the received anchor directly. Already published beats are a lower bound. If stale projection ran ahead, beat may hold until the host catches up. Grid follows the new anchor immediately. OS sleep duration depends on platform clocks. IPC latency and polling mean A/B are not sample-locked.

## Future Biotech gestures

The execution beat trigger polls integer continuous beats and emits only the latest crossing. Its downbeat flag samples floor(grid) modulo Link quantum. The Link trigger polls synchronized grid crossings only, re-arms on epoch changes and suppresses repeats. Neither provides scheduled delivery or a reliable four-beat bar event.

Keep immediate activation as default. For next beat, next bar and explicit intervals use grid lengths 1, 4 (independent of Link quantum) and a finite positive beat length respectively. For grid origin zero the strictly next boundary is (floor(grid / length) + 1) × length, including negative grid. Define the origin explicitly for other alignments. Local gestures can instead use localBeat when that is the intended policy.

Future work needs per-execution pending actions, cancellation on replacement, preset ownership rules, an explicit regrid/reconnect policy, deduplication and late-frame handling. A timestamped host dispatch facility would be needed for sub-frame accuracy. No gesture scheduler or UI is included here.
