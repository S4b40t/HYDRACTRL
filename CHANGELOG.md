# Changelog

All notable changes to HYDRACTRL are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). The browser
version and the desktop app share one version number; see
[RELEASING.md](./RELEASING.md) for how a release is cut.

## [Unreleased]

## [1.2.2-portable.biotech.15] - 2027-01-02

- Normalize Shared Spectrum from measured post-gain RMS with editable dBFS bounds, add renderer diagnostics and optional fixed dB for Custom, and group Audio controls.
- Add Playing to Audio MOD with hysteresis and adjustable presence time.

## [1.2.2-portable.biotech.14] - 2027-01-02

- Separate live MOD Amount and saved Depth, add pickup indicators and MIDI Learn, and carry referenced Biotech definitions across Banks.

- Add opt-in shared Auto audio gain, assignable Hold, post-compensation trim and [Laboratory diagnostics](docs/audio-calibration.md).

## [1.2.2-portable.biotech.13] - 2027-01-01

- Add host audio profiles, Shared Spectrum RMS and level readings, named MOD bands and Collection compatibility monitoring.

## [1.2.2-portable.biotech.12] - 2027-01-01

Prepare a stored Sketch without running it, then rebuild the selected output explicitly.
Adds per-output recovery guidance, native Setup and Collection saves, prerelease
banner recognition and a coordinated profile comparison during packaging.

## [1.2.2-portable.biotech.11] - 2027-01-01

Combines Rebuild & Run with execution-scoped parameters.read(), Biotech metadata editing, named palette defaults and the alpha.39 profile. Existing Setups and Collections stay in place.

## [1.2.2-portable.biotech.10] - 2026-12-29

The desktop Setup toolbar adds [Rebuild & Run](docs/REBUILD_AND_RUN.md) and independent Setup execution indicators. Rebuilding interrupts the selected sender and clears its feedback history. Ordinary Run retains strict GLSL conflict checks.

## [1.2.2-portable.biotech.9] - 2026-12-29

MOD Spring Impulse uses shaped onset strength independently of smoothing. Audio Hit drives Spring Target and Follower for 50 ms. Follower Attack and Release display milliseconds to 95% convergence without changing stored time constants. See [Dynamics consistency](docs/DYNAMICS_CONSISTENCY.md).

## [1.2.2-portable.biotech.8] - 2026-12-29

MOD Spring now uses an analytical solver shared with the [runtime Dynamics API v1](docs/RUNTIME_DYNAMICS.md). Sketches can create independent springs with per-output frame snapshots, live tuning and automatic disposal. Existing impulses may feel stronger because the new solver removes frame-dependent damping. No preset or profile conversion is required.

## [1.2.2-portable.biotech.7] - 2026-12-28

Local Tempo modulation follows the host's continuous musical position across sparse evaluation and tempo changes. Sketches can read execution-relative localBeat and the host clockEpoch. Invalid timing packets are rejected. Equivalent modulation settings preserve live processor state on recall. See [Musical clock](docs/MUSICAL_CLOCK.md).

## [1.2.2-portable.biotech.6] - 2026-12-28

Restore legacy active modulation after disabling it. Track unsaved MOD edits per target and output with the destination scope. Browse numbered presets separately from the live selection. MOD and Presets now use independent, resizable windows with remembered geometry and docking.

## [1.2.2-portable.biotech.5] - 2026-12-28

Explicit modulation eligibility independent of hardware. Create, enable or disable configurations in MOD. Specimen Memory uses its own amount while Position and Density retain their dedicated controls. See [MOD descriptors](docs/MODULATION.md).

## [1.2.2-portable.biotech.4] - 2026-12-28

Seven editable motion choices in MOD, named curve placement with backward-compatible storage, an inline Bipolar checkbox and consistent detached scrollbar styling.

## [1.2.2-portable.biotech.3] - 2026-12-28

MOD can be moved and resized, carries its dimensions across docking and shows the selected target, signal path and live values. Resolved displays the effective value and labeled source together.

## [1.2.2-portable.biotech.2] - 2026-12-28

Local Windows candidate. Adds modulation monitoring and calibration, manual scene presets, optional shared-knob confirmation and clearer Metadata focus and subview indicators. Experimental comparison remains disabled. Restore the matching pre-migration executable and profile together for rollback.

## [1.2.2-portable.biotech.1] - 2026-12-27

Collection v2 atomic local saves, metadata editing, isolated feedback cleanup, shared tempo hold and version 1 instrument hooks. Includes a disposable Specimen 01 fixture. No production library or packaged deployment.

## [1.2.2-portable.unified.5] - 2026-12-23

- Manage Shared and Independent Setup sources, import and export JavaScript, and see version and pending rerun status.

## [1.2.2-portable.unified.4] - 2026-12-19

- Add trackpad custom palettes and a MIDI preview of the active Biotech Codex.
- Confirm staged Palette, Bank, and Scene in one action on the focused output.
- Carry forward independent dual Spout outputs, focused preview, and Windows loopback audio.
- Include a Biotech 1.20.0 Setup migration utility and the notebook rehearsal results.

## [1.2.2-portable.unified.3] - 2026-11-28

- Give MIDI parameters independent attack and release durations and easing functions.
- Save per-direction overrides in MIDI mappings and reset parameters to their sketch defaults.

## [1.2.2-portable.unified.2] - 2026-11-25

- MIDI parameters accept a custom JavaScript easing function for smoothed
  transitions, including functions declared in Setup.
- Improve Hydra completions, delimiter pairing, and editor keyboard navigation.
- Add Portable-specific suggestions and signatures for MIDI, spectral audio,
  and Link. Show transforms registered on the desktop primary renderer.

## [1.2.2-portable.unified.1] - 2026-11-25

- Integrate configurable spectral analysis and ship diagnostic sketches and WAV.
- Preserve MIDI parameter values and spectral baselines across primary output recovery.
- Include Windows GPU preference selection alongside Ableton Link and Signature Assist.
- Preserve shader alpha on transparent desktop output and capture music without voice processing.

## [1.2.2-portable.midi-signature-link.1] - 2026-11-24

- Add opt-in Ableton Link timing and a companion test peer to the Windows Portable.
- Carry forward MIDI control, Signature Assist, and the existing Portable profile and local origin.

## [1.2.2] - 2026-11-13

Choose the audio input `a.fft` listens to, a quieter code overlay, and setup
code that stays put when you change slots.

### Added

- **Audio input**: choose what `a.fft` listens to, under AUDIO INPUT in the
  system panel: the system default or any input your computer has, such as
  an audio interface or a loopback device. The desktop app had no way to
  pick one. The outputs listen to the same input (the desktop app's
  Syphon/Spout output, `/output` pages, the breakout window), and switching
  doesn't interrupt the visuals. Your choice is remembered. While the chosen
  input isn't connected, `a.fft` listens to the system default and goes back
  to it when it returns.

### Changed

- **Code overlay**: a quieter, squarer look. The code is set in Fira Code
  with its ligatures, as in the editor, with subtle colors that set comments,
  strings and numbers apart. Marks replace the words: a filled square while
  the code on screen runs, a hollow one once it is edited, and two small tabs
  while you edit Setup; the cursor is a block. The scenes and slots moved to
  the top right corner, clear of hydra's audio bins, as one tight grid: the
  four scenes stand in a column right of the pads, as tall as the two rows
  of pads. Lines beside them wrap short of them.

### Fixed

- The slots panel's clear button now works in the desktop app: it
  asks what to clear (this scene, all scenes or only the thumbnails) in a
  dialog of its own, where it used the browser's prompt, which the desktop
  app can't show. Clearing only the thumbnails now clears all of them, and a
  cleared scene's slots no longer keep the outline of the code they held.
- Picking a slot while the Setup tab is open no longer replaces your setup
  code with the slot's: the editor shows the Sketch tab with the slot's code
  and your setup code stays as you left it. Saving and sharing a link from
  the Setup tab now take the sketch too, where they took the setup code.

## [1.2.1] - 2026-10-22

Show your code to the audience: a live code overlay on the Syphon and Spout
output, and the nanoPAD2's scene button working in the desktop app.

### Added

- **Code overlay**: your code over the visuals as you type it, the way
  hydra's own editor shows it, so the audience can follow along. It goes out
  on the desktop app's Syphon/Spout output, on `/output` pages and in the
  breakout window, and the interface shows it too while its UI is hidden.
  - It follows the editor about 15 times a second, cursor and selection
    included, without costing the visuals a frame, and shows the Setup tab
    while you edit that.
  - A tag says whether the code on screen is RUNNING or EDITED since it last
    ran, a mark in the margin shows each line that differs from what runs,
    and the code flashes when it runs, like it does in the editor.
  - Optionally, a corner shows your scenes and slots: which slots hold a
    saved sketch, which scenes have any, and which slot is active.
  - It has a blend mode and an opacity of its own. Switch it on and set it up
    in the system panel, under CODE OVERLAY, or in the desktop app with
    **Output › Show Code on Output**.

### Changed

- `Ctrl/⌘ + `` ` `` now cycles through three states: the first press hides
  the UI, the second shows or hides the code overlay, the third brings the UI
  back. Hiding or showing the UI never changes what the outputs show, and
  `Esc` still brings the UI back straight away.
- The desktop app runs on Electron 45 (Chromium 156).

### Fixed

- The nanoPAD2's scene button works in the desktop app on macOS. The app ran
  on Chromium 152 (Electron 44), whose Web MIDI on macOS loses the start and
  end of SysEx messages, which is how the nanoPAD2 reports its scene.
- Should a scene change on the nanoPAD2 ever go unnoticed, its pads still
  work: each scene's pads play their own notes, so the first pad you press on
  another scene switches to that scene and selects its slot.

## [1.2.0] - 2026-10-10

HYDRACTRL Desktop, the standalone app with Syphon and Spout output, and a new
home for the project at [hydractrl.d17e.dev](https://hydractrl.d17e.dev/).

### Added

- **HYDRACTRL Desktop**: a standalone app for macOS (Apple Silicon and Intel)
  and Windows that runs the full interface and shares your visuals as a Syphon
  (macOS) or Spout (Windows) source for Resolume, MadMapper, VDMX,
  TouchDesigner, OBS and anything else that speaks either
  ([#6](https://github.com/dxviie/HYDRACTRL/issues/6)).
  - Each sketch renders once, on the output, and the interface shows the
    output's own frames: what you see is exactly what Resolume, MadMapper or
    OBS receive, letterboxed to the output's shape. While the output is
    stopped, the interface renders on its own.
  - A sketch with an error never reaches the output. The error shows in the
    editor and the output keeps playing the last sketch that worked.
  - An Output menu and settings window: resolution presets up to 4K or a
    custom size, 24 to 120 fps, sender name, preview window, alpha channel,
    start at launch and optional network access.
  - Output status, frame rate and a start/stop button in the interface's
    system panel.
  - Drop images and videos on the editor to use them in a sketch. The app
    copies them into its media folder and adds the line that loads each
    one, such as `s1.initVideo("/media/clip.mp4")`. Choose the folder in
    the settings window; files already in it stay where they are.
  - The macOS app is signed and notarized by Apple, so it opens like any
    other app.
- A chrome-less `/output` page that mirrors the interface live over a
  WebSocket, for OBS browser sources, TouchDesigner's Web Render TOP or a
  second browser window.
- Desktop builds for every release, attached to the GitHub release and
  linked from the landing page.
- A landing page at hydractrl.d17e.dev, set like a hydra session: the sketch
  playing behind it is code you can edit and run, and opens in the app with
  one click. It has the desktop downloads, a roadmap and a sign-up for an
  email when a new version is out.
- When you run a sketch with Ctrl/⌘ + Enter or the Run button, its code
  flashes for a moment in the interface theme's own colour, the way hydra's
  editor does. Auto-run leaves it alone, and so does a system set to reduce
  motion.
- The version number in the About panel, the server's startup banner and
  `/api/capabilities`.
- The server honours the `PORT` and `HOST` environment variables.
- The browser version works on iPads and other tablets. They get the full
  interface instead of the phone view, without MIDI and the breakout window,
  which don't work there, and it all works by touch: drag panels by their
  title bars, resize the editor, the docs and the slots by the grip in their
  corner, fling the XY pad, and tap anywhere to bring back a hidden
  interface.
- The browser version installs as an app: Chrome and Edge offer to install
  it, and phones and tablets can add it to the home screen. It then opens
  without the browser's toolbars.
- Send feedback from inside the interface: the About panel's Send feedback
  button, or the speech bubble in the system panel, opens the contact form in
  a panel. Your HYDRACTRL version, browser or desktop app, OS and browser go
  along with the message.

### Changed

- The browser version moved from the site root to
  [hydractrl.d17e.dev/app](https://hydractrl.d17e.dev/app). Links shared
  with the old address still open their sketch.
- Sketch links copied in the desktop app or on a local server point at the
  browser version, so anyone can open them.
- New starter scenes: Tide, Chained, Pulse and Mint, the sketches behind the
  landing page, replace the two old ones when you start with no saved scenes.
  Pulse follows the XY pad. Scenes you already have are left alone.
- A new logo: the hydra's heads each have a character of their own. One
  keeps its jaws shut and stays in control, one howls with its eyes closed
  and one rages. The chains wrap round the body and bite into it. The
  starter scenes that load the logo show the new one.
- New icons, a white hydra on black: the favicon, the home screen icons, the
  logo in the landing page header and the desktop app, whose icon now has
  rounded corners like the other apps in the Dock.
- The code editor uses [Fira Code](https://github.com/tonsky/FiraCode), with
  its ligatures, and the rest of the interface IBM Plex Mono. Both are
  bundled, so they work offline and in the desktop app.
- Tighter panels: the editor's Sketch and Setup tabs sit in its title bar,
  and every panel has less padding around its contents.
- Frame rates show as whole numbers, so the system panel keeps its width
  when the rate wobbles around 60.
- The Light and Pop 90s themes are redesigned, each with its own editor
  colors: Light is ink on white with a violet accent, Pop 90s has cream
  panels with black outlines, sunny title bars, hot pink and teal.
- The breakout window's size is a dropdown next to its Open button. It
  remembers the size you picked, and picking another resizes an open
  breakout window.
- The slots panel resizes by the grip in its corner, like the editor: the
  slots stay square and grow with the panel, from 40 to 100 pixels. This
  replaces the Slot Size slider in the system panel; the size you set there
  carries over.

### Removed

- The old project page at dxviie.github.io/HYDRACTRL. The project lives at
  [hydractrl.d17e.dev](https://hydractrl.d17e.dev/) now.

### Fixed

- Running a sketch that plays a video again no longer leaves the previous
  run's video playing in the background, one more on every run.
- Sketches that use `nanoX` and `nanoY` also render on phones, where there
  is no XY pad: both start at the centre (0.5).
- On touch screens, the first tap resumes suspended audio for `a.fft`.
- The docs panel fits the window, so its last functions and its resize
  corner stay within reach on shorter screens.
- `Alt/⌥ + X` and `Alt/⌥ + I` export and import banks on a Mac too, where
  Option turned them into other characters.

## [1.1.0] - 2026-07-06

### Added

- Share sketches as URLs: `Alt/⌥ + U` copies a link with the sketch in it,
  and opening the link runs the sketch without touching your saved banks
  ([#5](https://github.com/dxviie/HYDRACTRL/issues/5)).
- A plugin system with an event bus, quota-safe storage, notifications and
  error isolation. Plugins can also be registered at runtime from the
  browser console; see [docs/PLUGINS.md](./docs/PLUGINS.md).
- An audio watchdog that logs `a.fft` dropouts and resumes suspended audio
  ([#1](https://github.com/dxviie/HYDRACTRL/issues/1)).
- `Esc` brings back a hidden interface.
- Unit tests, and a CI workflow that runs the linter, the tests and the build.

### Changed

- The info panel, breakout view, mobile UI, MIDI controls, auto-run and slot
  advance became built-in plugins.

### Fixed

- The UI toggle (`Ctrl/⌘ + backtick`) works on every keyboard layout
  ([#7](https://github.com/dxviie/HYDRACTRL/issues/7)).
- Hiding the interface hides the slots panel too.
- Running out of browser storage no longer throws in the middle of a save,
  and a failed start shows an error instead of a black screen.

## [1.0.0] - 2025-06-12

The first public version.

### Added

- A live-coding editor built on CodeMirror 6, with hydra syntax
  highlighting, completions, error messages, five themes and auto-run.
- Scene management: 64 scenes in 4 banks of 16 slots with thumbnails,
  keyboard shortcuts and "move to next slot on save".
- MIDI control for the Korg nanoPAD2, including its XY pad (`nanoX` and
  `nanoY`) with a small physics engine. The XY pad works with a mouse too.
- A setup code tab that runs before every sketch.
- Audio reactivity with hydra's `a.fft`.
- The hydra documentation, built in.
- A breakout window at a chosen resolution.
- Import and export of scene banks as JSON, thumbnails included.
- p5.js inside sketches.
- A mobile mode that loads random scene banks, built from community sketches
  collected by Jamie Faye Fenton.
- A standalone executable (`bun run build:exe:full`) that also serves local
  images and videos to sketches.

[Unreleased]: https://github.com/dxviie/HYDRACTRL/compare/v1.2.2...HEAD
[1.2.2]: https://github.com/dxviie/HYDRACTRL/compare/v1.2.1...v1.2.2
[1.2.1]: https://github.com/dxviie/HYDRACTRL/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/dxviie/HYDRACTRL/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/dxviie/HYDRACTRL/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/dxviie/HYDRACTRL/releases/tag/v1.0.0
