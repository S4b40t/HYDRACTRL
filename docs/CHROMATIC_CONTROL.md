# Chromatic Control operator test

The Windows test build is under `desktop/dist/chromatic-control/win-unpacked`.
Start its `HYDRACTRL.exe` directly. Its local `portable-data` folder is
prepared with both reference banks and the migrated Setup on both outputs.
Color Control preferences are at their defaults.
Close any other HYDRACTRL Portable instance before opening it, since both use
port 43129. The installed Portable and desktop shortcut were left in place.

## Setup and Bank

The reference files were located in the mounted Google Drive under
`Proyectos/Visuales`. The latest Biotech Setup found was
`HYDRACTRL_Setup_v1.20.0_Biotech.js`. The reference Bank was
`HYDRACTRL-BANK-R&D-01.json`. Local copies and a prepared migrated Setup are
in the adjacent `HYDRACTRL Chromatic Reference` folder. The Bank schema,
scene code, palette definitions and MIDI assignments are carried through as
authored.

To migrate your own copy of Biotech 1.20.0, run:

```powershell
node scripts/migrate-biotech-color-control.mjs original-setup.js migrated-setup.js
```

Paste the migrated file into the **Setup** tab in each output context you
intend to use. Import the Bank through the existing Bank importer and run a
scene. The migrator writes a new file and checks the expected helper source
before writing. The migrated Setup also runs on versions without the hook.

Open **Settings → Color Control**. The picker defaults to disabled,
Sequential Click, Medium, Radial Chroma enabled and Magnifying Glass enabled.
MIDI defaults to Automatic preview and Immediate application.

With the picker enabled, click an exposed portion of the rendered Sketch
canvas. Select the first hue and either choose a second hue or press **Use
one hue**. In Click and Drag, a stationary click sets both hues and a drag
past eight CSS pixels sets the second hue on release. Click outside the
picker or press Escape to cancel. Escape with the picker closed clears the
focused output's pending changes when the editor or another text input does
not own the key.

Automatic MIDI preview displays the palette grid for three seconds after
accepted movement and keeps it visible while a selection is pending.
Persistent mode can be closed and reopened from Color Control. Disabled
mode hides the grid with either application mode. The existing Confirm
mapping and either Bank/Scene Confirm button can apply staged palettes.

## Setup and renderer contract

The authored helpers opt in by calling
`hydractrlPalette(selector, kind, entries)` while building uniforms. The
selector is the original `midiParam("Palette", …)` getter with a 0–127 range.
The hook registers a validated 32-entry catalog and returns a renderer-local
getter for custom RGB stops. Existing uniform callbacks use the custom
stops when available and resolve the original Codex otherwise. The index
remains `floor(clamp(round(value), 0, 127) / 4)`. A scene without an opted-in
helper retains its original MIDI parameter behavior.

The R&D Bank maps the Claroscuro Palette to CC 110 on MIDI channel 4. The
Motion Code scenes use their authored Palette bindings where present. The
Prismatic grid shows the five authored stops, with a phase-zero sample for
the procedural Spectrum tile. Spectrum continues evolving in the output.

The endpoint algorithm takes the RGB hue direction and subtracts its
weighted luma using the shader's coefficients. It scales that direction
around target lumas 0.18 and 0.78 using two thirds of the available gamut.
This leaves headroom for the shader's 1.5 Chroma boost while keeping shadow
and highlight luma distinct for equal hues. Phosphor keeps its existing
Tint, Chroma, Focus, polarity, level, alpha and feedback processing. The
magnifier approximates the shadow and highlight colors at shared Chroma.
The scene's Tint, Focus, polarity and level determine the final image.
Tint 0 gets a picker hint.

For Prismatic, the two endpoints define five evenly interpolated RGB
stops passed to the existing gradient map. Its Chroma parameter can serve
a different scene operation, so the picker uses hue-only selection for
Prismatic scenes. Other scenes require their own compatible Setup adapter.

## Confirmation and Soft Takeover

The focused output owns its staged Bank, Scene and Palette. The Bank and
Scene selectors compose a destination using the existing navigation
rules. A Palette can be confirmed on its own. With a staged Palette,
automatic Bank/Scene confirmation waits for explicit confirmation.

A combined recall checks for a populated destination and sends the
confirmed Palette with the destination run. The destination applies the
value when its Setup helper registers, before the first frame can use its
uniforms. A combined execution pauses Hydra ticks during the guarded run
and recovery. The Bank and Scene indicators update after a successful
recall. A failed combined recall retains the pending selection and
restores the previous working sketch where available. Recovery reruns the
existing sketch, so a runtime failure can reset its feedback history.

Each output retains its staged values across focus changes. Focus suspends
the outgoing navigation timer and re-arms the existing MIDI pickup logic on
the incoming output. A picker gesture is bound to its originating output
and run. Opening, hovering, dragging and cancelling leave the composition
alone. Committing clears that output's pending Palette and retains Bank
and Scene. The original Palette target anchors pickup when leaving Custom.
When radial control sets Chroma, pickup uses the new Chroma value. Scene
initialization restores authored values unless the same confirmed transition
includes a predefined Palette. The custom hues are transient.

## Checks and limitations

- The full Windows suite passed 813 tests, with three macOS-specific skips.
  Automated tests exercise the 128 MIDI positions, gamut and luma bounds,
  geometric hits, takeover, custom reset, output protocol, failed recall
  recovery and independent or combined confirmation.
- The application importer loaded 17 reference scenes. Readback matched each
  scene source and its authored MIDI assignments.
- Windows packaged automation used Biotech 1.20.0 and the R&D Bank with a
  synthetic Web MIDI input on the authored channel and CC. It exercised the
  32-cell grid, picker gestures and cancellation, the split magnifier,
  scene reset, pending visibility, combined Scene and Palette recall,
  Bank/Scene/Palette recall into a Prismatic scene, focus isolation and saved
  UI preferences across a restart.
- Two independent native Spout receivers captured the packaged build at
  1280×720 with 60 FPS configured on both senders. With static Phosphor
  test scenes, full-frame checksums stayed identical on both outputs while
  the picker and split magnifier were active and while a MIDI palette value
  was staged. Custom and predefined palette commits changed only A.
  Sampled corner alpha stayed 0 and center alpha stayed 255 on both outputs.
  Desktop status snapshots reported 55 FPS on both senders in one run and
  60 FPS on both in a repeat. Sustained show-rig performance and cutover
  in Arena remain unverified.
- Virtual UC-33 preset 4 resolved top-row knob K02 to MIDI channel 4,
  CC 110, matching HYDRACTRL's imported Palette binding with no conflict.
  The WinMM loopback did not return the submitted packets. A separate
  test injected the controller-generated bytes through a temporary native
  virtual MIDI input. The device was visible and selected in HYDRACTRL,
  and its Web MIDI input emitted zero message events. Earlier synthetic
  Web MIDI tests of the application path passed. Physical UC-33 and
  notebook trackpad checks and a per-scene default-color pixel comparison
  remain open.

## Files

| Area | Files |
| --- | --- |
| Setup migration | `scripts/migrate-biotech-color-control.mjs` |
| Color math and tests | `src/client/core/chromaticControl.js`, `chromaticControl.test.js` |
| Operator overlays and Settings | `src/client/core/colorControls.js`, `colorControls.css`, `settingsWindow.js` |
| Navigation and entry point | `src/SlotsPanel.js`, `src/client/core/sceneConfirmation.js`, `navigationWindow.js`, `src/client/index.js` |
| Parameters and renderers | `src/client/core/parameterMappings.js`, `performanceContexts.js`, `sketchRunner.js`, `primaryRunner.js`, `src/client/output.js` |
| Desktop and output relay | `src/client/plugins/DesktopMirrorPlugin.js`, `OutputSyncPlugin.js`, `src/server/outputHub.ts`, `outputHub.test.ts` |

## Notebook rehearsal in Arena

The rehearsal used a separate copy of the Windows test build and an unsaved
Arena 7.29.0 composition. The user placed Rehearsal A on Layer 1 and
Rehearsal B on Layer 2. Both senders were 1280×720 with a 60 FPS target and
alpha enabled.

Arena initially showed black on both playing clips. Closing the other
HYDRACTRL instance reduced load. Arena's renderer was the NVIDIA GTX 960M
and the rehearsal copy used the Intel HD 530. Applying the High performance
GPU preference to the rehearsal executable and restarting it restored both
Arena feeds. Arena motion sampling found live frames on the composition.
HYDRACTRL reported about 55–60 FPS per sender in the normal spot checks
after the change. Those observations are not a continuous drop count.

The user staged Palette 12 from their controller on Output B. We added Bank
4, Scene 1 in the detached navigation window. The complete cue stayed
pending through B → A → B, and one Confirm moved only B from Patch Fever
to Living Matter. Reconnecting its sender preserved the committed raw
Palette value of 44.725806451612904, which resolves to Palette 12. A remained
on Deforming Eyes throughout. Living Matter initially lacked its two
source videos in this profile. Copies of the two installed media files
were added to the rehearsal profile. The local media server returned
partial content for both and Living Matter displayed moving imagery after
the B sender was restarted.

The pending palette grid overlapped the docked navigation controls at
the notebook's 1920×1080 desktop size. The detached cue panel let us see
and use Confirm while the grid was visible.

The operator reported that the notebook trackpad gesture and Palette and
Chroma pickup both worked on A. The running A state showed the original
Deforming Eyes scene with MIDI control re-engaged.

For the Arena alpha check, a temporary red calibration shape on B was
opaque in the center and transparent around it. At full layer opacity
with Alpha blend, the Arena monitor showed the red shape over visible
Deforming Eyes from A. The original Living Matter cue and Arena blend and
opacity were restored. Arena and the rehearsal copy were left open with
both clips playing in the unsaved composition.
