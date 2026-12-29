# Graphics 02.5B.1 — Developer renderer reload

Historical investigation. For the implemented operation and acceptance checklist see [Rebuild & Run](REBUILD_AND_RUN.md).

Investigation against HYDRACTRL 6953052 and hydra-synth 1.3.29. Desktop primary outputs only. No dependency on an external Setup library.

## Decision

Choose A, an explicit cold restart of one running desktop output, followed by one execution of a frozen draft. Target the manager by output ID in desktop/src/main/index.js. Reuse the stop/start lifecycle in desktop/src/main/output.js with a dedicated startup mode. The existing restart menu routes to A and is insufficient. Leave normal restart and Run unchanged. Reject unavailable targets, including local-only preview, before teardown.

| Property | A. Replace selected render window and bridge | B. Replace Hydra inside the window |
| --- | --- | --- |
| Registration | Fresh document, module state and synth | Fresh factory creates a new source subclass, but old chains, globals and closures can retain the old one |
| Cleanup | Explicit shutdown plus document destruction bounds renderer-owned work | Must extract per-instance ownership from src/client/output.js, swap canvas, loop, runner, audio, socket handlers and every captured reference, fence asynchronous media and remove global listeners |
| Visible cost | Sender disappears and returns under its configured name. Mirror and preview may blank or freeze. Receiver may need to reconnect. | Bridge could stay advertised, with stale or blank frames during replacement. Continuity is unproven. |
| Both | All selected feedback buffers, textures, simulation state and local phase can be lost. Media and audio may need to reacquire. | Same history loss even if sender survives. |

A has lower lifecycle risk. B merits a separate prototype only if sender continuity becomes essential. Neither promises a seamless live transition. No measured outage duration. It spans teardown, window startup, handshake, shader compilation, first shared frame and receiver reacquisition. Failure can leave the target dark indefinitely. The other output must keep rendering. Shared GPU load can still affect frame timing.

## Required implementation before exposing a control

1. In src/client/index.js capture target, current in-memory Setup and Sketch, metadata, parameter values, palette and selection identity at invocation. Validate syntax and payload before stopping. Keep controller, editors, undo histories, dirty flags, Bank, slots, presets, focus, MIDI mappings and audio preference stores alive. Never save, import or switch selections. Shared Setup supplies text only. Do not execute on the sibling. Do not mark newer edits as run. Audit normal runLane side effects including ranA, preset initialization and persistence.
2. Add narrow desktop IPC with per-output busy lock and generation ID. Reject overlapping requests and ordinary runs for that head until settled. Cancel outstanding work explicitly, ignore stale replies, frames and disconnects. Never reroute A to local Hydra during loss of primary (DesktopMirrorPlugin), or let B readiness change focus (OutputSyncPlugin). Keep normal sibling traffic flowing.
3. Add a one-shot startup handshake in output.js and src/server/outputHub.ts. Arm it before stopping. Identify the replacement primary by lane and generation. Suppress lastSketch replay, controller republish and stale parameter messages for that generation, including reconnects after failure. Restore current audio device preference and applicable state before execution. Start only after ready. A connected socket or running sender alone is insufficient. Send the captured run exactly once to that primary. Do not broadcast to other clients. Keep stale code quarantined until explicit recovery or successful replacement.
4. Expose idempotent active-run disposal in core/lifecycle.js. In output.js stop scheduling, invalidate queued work, dispose runtime timers/listeners, pending media, tracks, audio nodes, overlays, socket and regl resources before closing the bridge. Bound shutdown and verify old contents and sender are gone before starting. Report teardown failure. Document destruction backs up pagehide cleanup. Never close shared controller devices or reset the GPU process.
5. Keep beginRun signature checks intact. Neither hush nor deleting the map removes synth generators or source prototype methods. Bypass primaryRunner.js lastGood recovery for this action. Hydra glsl-source.js out() catches output.render errors. Instrument the render boundary to record failures before Hydra catches them, including deferred draw errors. Require successful execution and a fresh frame attributable to that run before committing running state. Registration alone cannot validate unused GLSL. Report unexercised definitions as unverified. Distinguish renderer readiness from actual receiver display.
6. On syntax failure leave old output running. After teardown report the failing stage, keep drafts and selections, and mark the target failed. No implicit retry, old-sketch replay, global reset or automatic fallback. A partially registered definition may remain after compilation fails. Require another explicit cold reload for corrected conflicting code. Restore compatible live values by parameter identity, flag missing or incompatible values without rewriting saved data.

## Evidence and acceptance

69 existing tests passed across lifecycle, primaryRunner, outputHub and desktop output manager. A Bun probe used the installed GeneratorFactory and real beginRun with a synthetic color transform. Same signature was accepted, changed signature threw, and 100 sequential fresh factories accepted revisions while B retained its original method. This tests registration only, without WebGL, concurrency or native senders.

| Case | Required desktop verification |
| --- | --- |
| Changed | Normal Run conflicts. Cold reload displays the revised transform without old replay. Repeat for src generators and conflicting definitions within one draft. |
| Unchanged | Normal Run deduplicates. Explicit reload still restarts once and loses history. |
| Failed compilation | Exercise malformed used GLSL through out(), JS syntax error, delayed draw failure and unused GLSL. Verify truthful status, zero retries and explicit corrected reload. |
| Rapid requests | Double click during stop, handshake and compile. Assert one teardown and one run, busy response, stale replies ignored, timeout releases lock without replay. Repeat cycles and monitor tracks, listeners, contexts and GPU memory. |
| Isolation | Test both directions with shared and independent Setup, different same-name transforms, unsaved edits during restart and focus changes. Compare Bank, selections, MIDI and audio preferences before and after. Record sibling frame sequence, sender identity, feedback continuity and control response. Measure last good to first new frame in Spout receiver and check preview restoration. |

Scope spans controller, desktop main/preload, output protocol, renderer lifecycle, compile reporting and automated plus packaged tests. Native Spout, physical devices, GPU disposal and timing remain unverified. No UI or runtime changes in this investigation.
