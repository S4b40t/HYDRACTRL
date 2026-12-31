# Metadata and MOD · 02.6D

## Adapter v1 handoff for Gepeto

The upstream [assignment](https://github.com/S4b40t/Biotech/blob/a10613f/docs/coda-02.6d.md), [profiles](https://github.com/S4b40t/Biotech/blob/a10613f/docs/profiles.md), [controls](https://github.com/S4b40t/Biotech/blob/a10613f/docs/controls.md) and [MOD](https://github.com/S4b40t/Biotech/blob/a10613f/docs/modulation.md) define the integration boundary. The host proposes the following opt-in JSON layout pending Gepeto's confirmation. No migration.

Set Bank metadata.biotech.library to `biotech-profile-v1`. Trusted bundled code calls `registerLibrary(id, {version:1, validate(meta), resolve(meta)})`. No Setup, external callback from JSON or live processor runs in the editor. Unknown libraries retain structural editing. Specimen 01 keeps its existing adapter.

The host passes the selected outputId, bankId, sceneId, instrument key, Bank and Scene metadata, collection metadata and optional preset from the normalized candidate with the open draft substituted. The scene document or explicit preset path wins. Otherwise the focused output contributes its preset only for the matching Bank and scene. Other drafts remain independent. Each layer contributes `parameters[id]` below its root.

| Origin | Root relative to metadata |
| --- | --- |
| Defaults | Bank biotech.defaults |
| Module | Bank biotech.profiles[instrument.profile] |
| Instrument | Bank biotech.instruments[scene.biotech.instrument] |
| Scene | Scene biotech.overrides |
| Preset | Scene presets[index] selected by ID or explicit path |

The module reference is optional. A dangling reference fails. Preset parameters accept expressive initial only. Existing runtime preset values are separate acquisition data. For MOD the highest complete modulation[id] wins from preset through module. Descriptor defaults remain runtime-only. The adapter does not infer descriptors from sketch code.

The pinned static extraction in biotechProfile.js uses Biotech a10613f (alpha.33), 04-Instrumentation sections 04.01 and 04.02, with clamp and centerDeadband from 01-Principia. The host exposes already computed template behavior on the plan for implicit rows. Keep the upstream profile function authoritative. Replace the extraction with Gepeto's versioned standalone export when available. Storage mapping, upstream export and live orchestrator adoption remain open.

Resolution returns value, origins indexed by JSON-encoded path arrays, owners with document id, absolute metadata path and layer, and masked definitions. Arrays and MOD configurations are atomic. Reset deletes one owned field below the current draft root and prevalidates the result. CodeMirror history provides Undo. The normal recovery cache holds drafts locally. Only Save or Save & Apply writes the collection.

## Renderer API

```js
const get = hydractrl.parameters.define(definition)
const sample = hydractrl.parameters.read(definition.id)
if (sample) console.log(sample.effective, get())
```

Both orders share one frozen sample per destination and execution frame, including frame zero. The next tick samples lazily. No IPC is required. Unknown IDs and disposed runs return undefined. A known inactive parameter returns manual as effective with zero displacements and saturated false. Active means an enabled processor outside bypass, even with zero signal. Bypass has its own boolean. Changed configuration, bypass transitions and preset loads invalidate cached results. An update number increases within the rack on fresh evaluation. Pair frame and update with runtime.outputId and runtime.runId across outputs or executions.

Manual and effective are in descriptor acquisition units. Requested is signed displacement before bounds, delta is effective minus manual, audioDelta is delta for Audio and zero otherwise. Saturated reports a displacement mismatch above 1e-8 except wrapping turns. For Biotech modulation() use bounded normalized continuous affine controls only. Nonlinear, discrete, circular and headroom policies remain outside alpha.33's active conversion contract.

A missing amount control (config.modId or descriptor.modId) supplies unity. Audio alone reads config.reactId or react, also unity when absent. Missing intended mappings therefore need authoring checks before live use. The registry ceiling remains 64. The 33-control probe exposes 32 eligible destinations and one excluded row.

## Verification scope

Before the change a synthetic Audio Energy reading at manual 0.85, amount 0.4 and FFT 1 returned bypass true with effective 1 and audioDelta +0.15 immediately after bypass. The regression now requires effective 0.85 and zero requested, delta and audioDelta before the next numeric getter.

Headless Chrome used the actual editor modules, app editor markup and stylesheet with a synthetic Bank, output B and local rack. It selected all 32 target buttons and verified reset and Undo. [Source](./biotech26/source26.png) · [Resolved](./biotech26/resolved26.png) · [After reset](./biotech26/reset26.png). No packaged or hardware acceptance is implied.
