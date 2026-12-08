# Portable performance interface implementation

## Baseline

The local branch is `feature/portable-performance-interface`. Its integration
baseline is `2e1c41cf37851d8f5c7d92eee2dde3ee184d1f32`. This applies the
source-only [scene navigation export from PR #13](https://github.com/S4b40t/HYDRACTRL/pull/13)
at `9c894d303ad0445675a089c01b6b5e5f7521204a` to
[`feature/midi-eased-smoothing`](https://github.com/S4b40t/HYDRACTRL/tree/feature/midi-eased-smoothing)
at `9b9060fc01cbd26ed068511ee545668c730f780a`, the fork's latest integrated
Unified Portable base. That base includes v2 and the articulation changes
represented in [PR #12](https://github.com/S4b40t/HYDRACTRL/pull/12). The
integration kept both Link and navigation initialization in the client.

The original show revision `e9797dd` is identified in the export commit.
The fork could not resolve that SHA, and the original show profile and the
canonical AntiFastClub bank were unavailable in Cloud. The tests use
synthetic banks with the documented comment convention.

## Implementation decisions

- `sceneConfirmation.js` remains the recall coordinator. It bounds
  Automatic mode to 1, 2 or 3 seconds, queues the current destination behind
  an in-flight recall, and clears obsolete scheduled work on a mode change.
  The pending destination remains visible and can be confirmed explicitly.
  A new distinct selector destination uses the selected mode. Existing
  configurations use Automatic and retain their saved delay. Attached slot
  clicks, keyboard shortcuts, and legacy direct MIDI pads retain immediate
  recall.
- `SlotsPanel.js`, `sceneMetadata.js` and `navigationWindow.js` read and
  display saved headers and thumbnails. The most frequent nonempty bank
  header wins, with the earliest slot breaking ties. The detached bank
  buttons only browse, while scene rows arm a destination. The editor
  tracks the running and pending locations independently. Metadata updates
  after saves, imports, clearing operations and thumbnail writes.
- The Electron Settings window reuses the native renderer, its validation
  and its settings and service IPC. The editor owns its existing control
  instances and moves them into the same-origin Settings document.
  Electron verifies the named popup's opener and exact URL. The readiness
  signal and settings-only graphics and Link handlers check the sender
  and frame. The desktop settings file remains available during startup
  and interface load failures. The browser uses the same category layout
  with the controls it supports.
- `StatsPanel.js` and its service plugins surface FPS, frame count, BPM,
  resolution, and available output, Link, MIDI and audio status. System
  retains output start/stop, Breakout, XY Pad, documentation and the Link
  Test Scene where available.
- `MidiUiPlugin.js` keeps the existing MIDI manager as the source of truth.
  Device, Navigation and Parameters share a single Learn flow. Leaving a
  MIDI tab or category, closing Settings, switching devices or running a
  different sketch cancels Learn. Parameter filtering uses saved bindings.
  Family assignment uses explicit names with case and separator normalization.
  Articulation remains collapsed until opened and uses the existing
  per-mapping storage and reset behavior.

### Settings control inventory

| Category | Controls from the baseline |
| --- | --- |
| General | Server and network preference, media folder, theme and panel opacity |
| Output | Spout/Syphon start, stop and restart, sender name, dimensions, FPS, preview, alpha, autostart, Breakout size and Windows graphics preference |
| Audio | Audio input selection and status. Spectral ranges remain a sketch API through `a.setBandRanges()` and `a.fft`. |
| Synchronization | Ableton Link enablement, beats per cycle, status and diagnostic copy where supported |
| MIDI | Input and connection state, nanoPAD2 pad actions, navigation and sketch bindings, Learn/Clear/reset, parameter values and articulation |
| Navigation | Automatic delay, detached selector and Move to next slot on save, with the new Automatic/Manual mode |
| Editor | Code overlay, blend, opacity, slot indicator and Auto Run. Signature Assist gains an enable switch and defaults on. |
| Diagnostics | Dropped frames, server mode, logs, version, shortcuts and application information |

## Executed checks

| Check | Result |
| --- | --- |
| `bun test` | 784 passed, 0 failed. Includes all automatic delays, manual confirmation and timer races, preference defaults, text-only metadata parsing, parameter families and native permission checks. |
| `bun run lint` and `git diff --check` | Passed |
| `bun run build` and Linux server compile/staging | Passed |
| Unpacked Linux x64 Electron build | Passed |
| Browser performance interface smoke | Passed. Covers legacy preferences, named slots and stored previews, manual recall, physical-selector simulation, save/import/clear refresh, Settings reopen, MIDI filtering and Learn cancellation. |
| Browser MIDI smoke | Passed on rerun. Covers device switching, Learn conflicts, output synchronization, bank import and articulation overrides. |
| Browser Signature Assist and Editor QoL smokes | Passed |
| Browser spectral smoke | Passed on rerun. An earlier run observed zero analyzer creations at the count assertion. The baseline comparison and final run both passed. |
| Linux Electron source and packaged smokes | 39/39 each. Covers Settings category focus, native detach/reattach, server and media controls, persistence and application shutdown. |

The Linux build reports native texture sharing as unavailable. This verifies
the existing unavailable state on Linux. Windows Spout, macOS Syphon and a
physical MIDI controller require their respective hosts. The screenshots
show synthetic bank names and fixtures.

## Coda Local handoff

Fetch the branch from the supplied Git bundle in a local HYDRACTRL clone.
The bundle requires the Unified Portable base at `9b9060f`, available on
`feature/midi-eased-smoothing` in the fork. Use a separate feature worktree.

```powershell
git fetch "C:\path\portable-performance-interface.bundle" feature/portable-performance-interface:refs/heads/feature/portable-performance-interface
git worktree add ..\HYDRACTRL-performance feature/portable-performance-interface
cd ..\HYDRACTRL-performance
bun install --frozen-lockfile
bun test
bun run lint
bun run build
cd desktop
bun install --frozen-lockfile
$env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
bunx electron-builder --win --x64 --dir --publish never --config electron-builder.portable.yml
cd ..
node desktop/scripts/stage-portable.mjs desktop/dist/win-unpacked
node desktop/scripts/portable-restart-smoke.mjs desktop/dist/win-unpacked/HYDRACTRL.exe
```

Run the restart smoke on the staged test executable. Use a copy of the
working Portable's entire `portable-data` folder for the following
profile acceptance checks. Close both Portable instances before copying
and run only one at a time on port 43129.

| Windows or hardware acceptance | Expected observation |
| --- | --- |
| Existing profile and restart | Compare all four banks, the canonical 15 populated AntiFastClub sketches, Setup, stored previews, MIDI device/profile, per-parameter articulation, editor preferences and the output format across two starts. |
| Physical UC-33 and nanoPAD2 | Use the existing assignments. Sweep bank and scene controls rapidly across all four banks. Test 1, 2 and 3 seconds in Automatic and pause longer than three seconds in Manual. Confirm by MIDI and on-screen, and test rapid repeated confirmation, momentary and toggle behavior and nanoPAD2 pad/XY behavior. |
| Second display | Detach, move the preselector to the second screen, reconnect the display, close, reopen and reattach. Check yellow and green highlights and scrolling across banks while the output continues playing. |
| Spout and GPU | Connect the show receiver to the established sender. Test resolution, frame rate, sender name, preview, autostart, GPU preference and restart. Compare alpha on/off and confirm editor, Spout and browser output remain synchronized during preselection, recall and articulation. |
| Link and audio | With the Link Test Peer, verify peer state, BPM, quantum and diagnostic copy. Switch the physical audio input and verify spectral reactivity and status in the editor and output. |
