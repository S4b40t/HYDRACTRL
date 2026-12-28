# Biotech 2.0 · Milestone 04 review

Build `1.2.2-portable.biotech.1` is a development checkpoint. Collection format 2, sandbox API 1 and the disposable Specimen schema 1 are independent. No production library, migration of artwork, Windows distribution or post-review features are included.

## Play the study

From the built Windows checkout, open `Specimen-01.cmd`. It uses the repository Electron runtime, local built assets and a new temporary fixture profile. It denies device permissions. Close the window to end the session. The desktop shortcut remains on the installed Portable. Rebuild with `bun run build` if assets are missing.

1. Iris starts in Bank 1, scene 1 with Metadata open. The source shown is the shared instrument. Set damping from 0.65 to 0.32, validate with Ctrl+Enter and use Apply. The spring rings longer. Save with Ctrl+S to persist within this session. Try 1.5 for a slower, overdamped response.
2. Click Halo in slot 2. The instrument is shared, while Halo overrides zoom to 2.4. Resolved shows values and paths to their origins. Select Halo in the document list and drill down through biotech and overrides to edit only that subtree. Removing its zoom reveals 1.8, inherited from Iris. Changing initial zoom requires an explicit recall. Use Follow Scene to unpin.
3. Ctrl+F searches the current source with local replacement. Ctrl+Shift+F searches saved metadata. Pick a match to pin a document without recalling its scene. Format, Validate, Save local, Apply and Save & Apply are independent of Sketch auto-advance. Invalid drafts stay local. Discard draft reloads saved data after confirmation.
4. For desktop A/B validation use `bun run build`, then in desktop run `bun run build:server` and `bun run smoke --dev --biotech`. The test seeds a disposable profile, starts two Windows Spout outputs, recalls Iris and Halo, edits the shared damping on A, reads live values in both renderers and recalls again. The ordinary smoke command is `bun run smoke --dev`. No external receiver is required for these checks.
5. For manual A/B, use a disposable rehearsal profile with the review source build. Import docs/Specimen-01.json into an empty Bank via Replace current Bank, choosing Specimen 01 as source. Enable and start both outputs. Focus A and recall Iris, focus B and recall Halo, then focus A and Save & Apply damping 0.32. B should keep 0.65 and its feedback. A fresh recall uses 0.32. The fixture has three sample snapshots on Iris, exercised via hooks only.

The editable source is docs/Specimen-01.sketch.txt. Run `bun scripts/specimen.mjs` from root to regenerate the import file. Run `desktop/node_modules/electron/dist/electron.exe scripts/biotech-review.cjs` to exercise hidden WebGL readback and metadata controls. An optional second argument is a trusted private storage dump containing the three B2 sketches and their Setup. Never commit it.

## Example of the storage change

A minimal v1 input, with URI-encoded base64 for the sketch `// x`, can be generated with `btoa(encodeURIComponent("// x"))`. A v1 slot like this

```json
{"slotIndex":0,"code":"JTJGJTJGJTIweA=="}
```

becomes a v2 slot with a generated identity. This example shows optional metadata after authoring.

```json
{"slotIndex":0,"id":"study-0","code":"JTJGJTJGJTIweA==","metadata":{"name":"Iris","biotech":{"instrument":"iris","overrides":{}},"presets":[]}}
```

The containing Bank has an ID and `metadata.biotech` like this

```json
{"library":"specimen-01","version":1,"instruments":{"iris":{"zoom":1.8,"damping":0.65}}}
```

The local store materializes four Banks, indexed 0–3, and sparse slot arrays, indexed 0–15. Export adds exportDate. One Web Storage setItem replaces the entire verified document at hydractrl-collection-v2. Legacy keys stay in place. This avoids a multi-key activation window and incurs a full serialization per save. A quota rejection leaves the previous document active. A snapshot comparison rejects concurrent changes before writing. This assumes one editor owns the profile. There is no cross-process compare-and-swap or filesystem durability guarantee beyond Chromium's storage engine.

Use ⇄ for moving or duplicating selected scenes. Merge copies into free destinations. Replace Bank and Replace Collection are separate actions. Bank-local instrument dependencies are string keys in a definition's dependencies array. The host copies their transitive closure and rejects unequal definitions or incompatible schema markers. Duplicate scene and preset IDs are remapped in metadata. Unrecognized namespaces pass through. Setup is separate.

## Sandbox v1

The async sketch receives lexical `hydractrl`. The existing page global `window.hydractrl` remains the plugin host. This is a lifecycle API for trusted JavaScript, not an isolation boundary. Legacy midiParam, hydractrlPalette and audio a remain available.

| Call | Contract |
|---|---|
| hydractrl.version | Numeric 1 |
| runtime.outputId, runtime.runId | a or b and the parameterRun string on controller runs. Standalone untracked sketches can lack a run ID. |
| runtime.onDispose(fn), runtime.guard(fn), runtime.isActive(), runtime.subscribe(target,event,fn,options) | Synchronous cleanup, guarded function, boolean, and owned event listener. Bare setTimeout, setInterval and requestAnimationFrame are scoped. Explicit global registrations, third-party subscriptions and promises require cleanup or a guard. |
| metadata.snapshot() | Deeply frozen snapshot of outputId, bankId, sceneId, collection, bank, scene, instrument. Unslotted sketches only have outputId. Successful preview swaps snapshots without mutating the old object. |
| connect({resolve,validate,preview,monitor,capture,recall}) | Renderer-local synchronous functions. validate(snapshot) throws on invalid configuration. preview(snapshot) returns true for compatible edits. No callbacks cross IPC. |
| metadata.resolve(snapshot), metadata.validate(snapshot), modulation.monitor() | Delegated reads. Specimen monitor returns damping ratio, zoom multiplier, follower, spring displacement x and elapsed seconds. |
| parameters.define({id,name,aliases,unit,kind,eligible,min,max,default,defaultMapping,takeover,attack,release,curve}) | Returns a live getter. Stable ID and name are distinct. Ranges use descriptor units. Attack and release are milliseconds. defaultMapping is an optional CC binding with zero-based channel. Only define during execution. |
| parameters.describe(), parameters.compatible(a,b) | Local descriptors. Compare ID, unit, kind and bounds. Performer CC precedence is stable ID, unique aliases, name, then default. AR is a legacy alias for MOD. |
| presets.capture(), presets.recall(values) | Provisional renderer fixture hooks. Iris captures manual zoom and memory. Recall maps finite eligible IDs to local targets. No controller persistence, pickup coordination or navigation semantics yet. |
| clock.read(), clock.createBeatTrigger() | Read continuous beat, aligned grid, BPM, quantum in beats, phase in beats, normalizedPhase in [0,1), epoch, status, synced and elapsed seconds since run start. Poll the returned trigger for null or {index,downbeat}. Each cursor suppresses repeated indices and skips missed beats. |
| window.hydractrlLink.createBeatTrigger(), .tempo(bpm), .tap() | Separate Link-only trigger and desktop editor controls. Local edits accept 20–400 BPM when unsynced. Two taps derive BPM from milliseconds between taps. A main-process anchor shared by both outputs holds tempo on loss. The browser-only fallback is 120 BPM. |

Tempo in the study uses grid, Free uses elapsed seconds, pulse uses time since the latest rising edge. Audio follows the first FFT band. Spring damping is dimensionless. Rotation uses degrees and position uses normalized canvas widths. Discrete density is rounded to polygon sectors. The Palette selector uses the host 0–127 convention. See the source for all ranges.

**Provisional decisions for production review**

- Keep the library adapter registration in core/adapters.js independent from the renderer callbacks. Confirm the schema marker, dependency representation and ID alias policy before authoring production metadata.
- Decide which initial values are live-editable. The study accepts damping without rebuilding the sketch and rejects changed initial zoom. Save & Apply saves first, so a rejected preview can leave a saved edit awaiting recall.
- Confirm whether a future preview must also target passive mirrors. The current acknowledged path addresses the selected primary renderer. It reuses the existing run/result channel with empty code, a preview discriminator, metadata capped at 262144 serialized characters and run, output and scene checks.
- Review the Hydra 1.3.29 adapter on dependency upgrades. It clears both feedback halves after hush, tracks replacement source textures and ignores stale media writes. Runtime recovery reruns the last good sketch and restores manual targets. Feedback history cannot be recovered.
