# MIDI control

Open **System → Settings → MIDI → Device** and select a MIDI input. The selected
input and its navigation profile are saved in HYDRACTRL. If a selected input
disconnects, HYDRACTRL waits for it to return. At launch a changed MIDI port ID
can be recovered when exactly one input matches the saved manufacturer and name.
During a session, explicitly select the matching replacement to recover its
profile after an ID change. Choose **Automatic MIDI input**
to use an available device, or explicitly select the replacement input.

## Set up a UC-33 or another controller

| Control | Row in MIDI Settings | What to do |
| --- | --- | --- |
| Rotary knob | Scene selector | Click **Learn** and turn the knob. Use absolute CC with a 0–127 range. |
| Optional button | Confirm scene | Click **Learn**, press the button, and release it for immediate recall. |
| Two buttons | Previous bank and Next bank | Learn each button separately. |
| Optional knob | Bank selector | Learn an absolute CC to select one of the four banks directly. |
| Other knobs or faders | Parameters tab | Learn them after saving and running a sketch with parameter declarations. |

HYDRACTRL records the message type, channel, and number from the controller.
The navigation profile starts with empty assignments. Leave spare buttons
unassigned. For a button that sends a high CC on press and a low CC on release,
use the default momentary mode. For a latching button that sends 0 and 127 on
alternate presses, select **Use toggle** on its mapping row. Buttons that send
Note On and Note Off can be learned too.

The scene selector divides the dial into 16 equal ranges. Previous and Next
bank wrap across four banks and retain the pending scene number. A bank change
starts from the active scene number when nothing is pending.

In **Settings → Navigation**, choose **Automatic** or **Manual**. Automatic is
the default and recalls the final destination after 1, 2 (default), or 3
seconds. Manual holds the pending destination until you use the mapped
**Confirm scene** control or the on-screen button. Confirm also works in
Automatic mode. Changing modes leaves the pending choice visible for explicit
confirmation. The next distinct selector destination uses the new mode.
Confirming an empty scene leaves the running sketch playing.

**Detach Bank/Scene Navigation** opens the named scene list. Choose a bank to
browse its 16 slots. Choosing a scene row arms that destination using the
current confirmation mode. Yellow marks the active scene and green marks the
pending destination. A physical selector moves the list to the pending row.
Close the window or press **Reattach** to restore the main slots panel.

Start a sketch with two nonblank single-line comments to name its bank and
scene, for example:

```js
// CLAROSCURO
// Phantom Grid
```

The most frequent bank header wins, with earlier slots breaking ties. Missing
names use the bank or scene number. The list uses saved slot thumbnails and
displays a placeholder when a preview is missing.

Clicking a slot, using a keyboard shortcut, or recalling a slot from a legacy
MIDI Note On still recalls it immediately. Generic Note On retains its
existing slot mapping when the note has no explicit assignment. The nanoPAD2
keeps its saved pad notes, scene following, and XY controls. Its pad notes and
XY controls are reserved. Use **Learn pad for active slot** in the nanoPAD2
profile to edit a legacy pad assignment.

In **Settings → MIDI → Navigation**, use **Learn** to replace a binding, **Clear** to remove it, or **Reset navigation**
to clear the selected input's navigation profile. If a bank contains a sketch
assignment that shares a control with a global action, the global action takes
precedence and the sketch row shows the conflict.

## Declare parameters in the Sketch tab

This example references the two functions declared in Setup below.

```js
const depth = midiParam("Distortion depth", {
  default: 0.12,
  min: 0,
  max: 0.5,
  attack: 1700,
  release: 200,
  attackEase: smootherstep,
  releaseEase: easeOut,
  takeover: false,
});

osc(20).modulate(noise(3), depth).out();
```

`midiParam(name, options)` registers a named parameter during sketch execution and
returns a getter. Pass the getter where Hydra accepts a dynamic value, or
compose it in another getter such as `() => 1 + depth()`. The name must be
unique within the sketch. A sketch can declare up to 64 parameters. Required
options are `default`, `min`, and `max`, with the default between the bounds.
Optional settings are:

| Option | Default | Behavior |
| --- | --- | --- |
| `attack` | `0` | Duration in milliseconds when the target is above the current value. |
| `release` | `0` | Duration in milliseconds when the target is below the current value. |
| `attackEase` | Linear | Synchronous function that shapes an increasing transition. |
| `releaseEase` | Linear | Synchronous function that shapes a decreasing transition. |
| `curve` | `1` | Exponent on the normalized CC value. For example, `2` gives finer control at the low end. |
| `takeover` | `true` | Catch or cross the current value before the control changes the parameter. Set to `false` for absolute control without pickup. |

For a feedback sketch such as Tidal Memory, the same physical knob can
instead learn a parameter named `"Feedback persistence"` with a range suitable
for that sketch, for example `{ default: 0.92, min: 0.6, max: 0.99 }`. A mapping
belongs to a saved bank slot and its parameter name. The current parameter
values start from the sketch defaults on recall. Move a physical knob through
the new sketch's value to pick up control.

Save and run the sketch in a slot before learning its parameters. Open
**Settings → MIDI → Parameters** to see the bank and scene, filter **All**,
**Mapped**, or **Unmapped**, and edit or clear an assignment. Recognized
parameter names are grouped into families. All other parameters appear in
Scene-specific. Expand **Articulation** on a mapped row to adjust Attack,
Release, or easing, or restore the sketch defaults. The
assignments persist when reopening HYDRACTRL and travel with the sketch in a
bank export. An imported older bank file needs no MIDI metadata. Exported
bindings identify the CC and channel, and can be relearned if the destination
controller uses different settings.

On desktop, HYDRACTRL sends parameter targets to the active output renderer
using the sketch execution's ID. The renderer updates its existing getters.
The browser's local renderer, breakout, and connected output pages can use the
same parameters. MIDI input and navigation are managed by the HYDRACTRL
application.

## Shape the transition

`curve` maps the CC position to a target. Each duration accepts 0 to 60,000 ms.
A duration of 0 applies that direction immediately. For symmetric articulation,
set both durations to the same value and pass the same function to both easing
options. Replace older `smoothing` and `easing` declarations with the two
directional options.

Declare reusable functions in **Setup**:

```js
const smootherstep = t => t ** 3 * (t * (6 * t - 15) + 10);
const easeOut = t => 1 - (1 - t) ** 2;
```

HYDRACTRL passes progress from 0 to 1 to the chosen callback and uses exact
start and target values at the endpoints. Use pure callbacks that return
finite numbers. A throw or invalid return uses linear progress for that
sample. Custom easing may overshoot the target within the declared parameter
range. Output is clamped to `min` and `max`. Each renderer creates the
callbacks by running the same Setup and Sketch.

Each new target starts from the interpolated value at that moment. A reversal
can change speed immediately. Repeated messages for the same target leave the
current transition running. Long ease-in settings can trail a continuously
moving control because each new target starts a new transition.

## Override articulation in a mapping

Learn a CC for the parameter, then expand **Articulation** on its row. Enter
the two durations in milliseconds, choose the two easings, and click **Save
articulation**. A blank duration or **Sketch default** inherits that field
from the declaration. Overrides apply to the next target change and can be
removed with **Use sketch defaults**. Saved overrides use built-in easing
names and travel with the binding in a bank export. Relearning preserves the
overrides. Clearing a binding removes its overrides. Existing saved bindings
retain their CC assignments and inherit their sketch settings.

## Use momentary controls

Use a CC that sends 127 on press and 0 on release. For idle at minimum, set
`default` to `min` and use `takeover: false`. A scene recall starts from its
declared defaults. When HYDRACTRL loses or switches away from the active MIDI
input, direct-control parameters return toward their defaults and Soft Takeover
requires pickup again. The app can only detect a controller preset change if
the MIDI input changes. If a preset switch leaves an active value behind or a
device misses a release message, use **Reset parameter values** or recall the
scene. A held button can legitimately send no further messages, so there is no
automatic release timeout.

The [diagnostic sketches](./midi-easing/README.md) provide isolated examples.

## Verification

Run `bun test`, `bun run lint`, and `bun run build`. With the app server running,
run `node scripts/midi-smoke.js`. Set `CHROMIUM_PATH` if using a system Chromium and
`HYDRACTRL_URL` if the server is on a different address. The browser test uses
simulated Web MIDI inputs and a real primary output page.

Physical acceptance still requires a UC-33 to learn the actual rotary, lower
button, bank buttons, and faders, check their button modes and full ranges, and
verify USB disconnect/reconnect on the target system. Test the nanoPAD2 scene
buttons and XY pad on a physical unit. With a Windows Spout receiver or a macOS
Syphon receiver attached, confirm that scene changes and parameter moves
appear in the receiver and pending markers stay in the application interface.
