# Selective Code Overlay

Open Settings, select Editor, and enable Show code over the visuals. Choose a display mode in Code Overlay.

| Mode | What appears |
| --- | --- |
| Full Code | The active Setup or Main tab, with the original overlay behavior. This is the default. |
| Curated Code | Completed display blocks in Setup, followed by completed blocks in Main. |
| Editor Selection | The current selection in the active tab. A cursor without a selection shows no code. |

Put each marker on its own JavaScript comment line.

```js
// @display
osc(12, speed, chroma)
  .modulate(noise(3))
  .diff(src(o0))
  .out(o0)
// @enddisplay
```

The overlay omits the markers and retains indentation, syntax highlighting and the original source locations. A marker inside a string, a template string or a block comment is ordinary sketch text. Nested or incomplete blocks are omitted. A curated view with no valid blocks shows no code. The scene and slot indicator follows its existing setting even when the selected mode has no code.

The editor builds a display snapshot with projected offsets, source lines and tokens. The existing output hub replays the snapshot and settings to new output connections. The runner still receives the complete Setup and Main code, and changing modes does not run a sketch. Opacity, blend mode, scene and slot visibility and run flash are available in each mode.

## Manual validation

1. In Setup and Main, annotate several sections and run the sketch once. Open a Spout receiver, enable the overlay, and compare Full Code and Curated Code.
2. Select part of a line and switch to Editor Selection. Extend the selection across lines, then clear it. Confirm that only the selection is drawn and clearing it hides the code.
3. Change opacity and blend mode. Stop and restart the sender, then restart the Portable. Check that saved display settings load and the render head restores the overlay as the editor publishes its current state.

The phone interface uses its existing separate mobile overlay. Editor Selection is live editor state. The selected mode persists, and any selection shown after launch comes from the active editor.
