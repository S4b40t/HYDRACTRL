# Rebuild & Run

Use this desktop development command after changing a registered GLSL function. Ordinary Run still rejects a changed definition under the same name. The command requires a running desktop output. A browser or local preview alone cannot rebuild.

1. Select A or B and open **Setup**. Check the target in the button tooltip.
2. Choose **Rebuild & Run**. On Windows, check the output letter in the Spout warning. Cancel is the default. Confirmation applies even when no receiver is known to be watching.
3. Wait for the first rendered frame. The selected sender disappears and returns under the same name. Feedback, simulation state and GPU history are lost. The receiver may freeze, blank or require reconnection. The sibling keeps its own renderer.
4. If compilation fails, correct the code and explicitly rebuild again. If startup leaves no primary, start that output before rebuilding. Check receiver routing before going live.

The command captures the current Setup and Sketch when invoked. Later edits and focus changes cannot redirect it. It does not save a slot, apply a preset, import a Bank or update the last saved startup Setup. Existing editor autosave still operates. Use the normal save and Run workflow when ready to retain the work. Live parameter restoration uses stable IDs and compatible types, with warnings for unresolved or clamped values. Momentary actions are not retriggered.

The private rebuild draft goes only to the replacement primary. Other browser outputs retain their previous broadcast. Ordinary Restart Output uses the normal replay path and may restore the previous broadcast until you do a successful ordinary Run.

## Reading the Setup toolbar

| Indicator | Meaning |
| --- | --- |
| Not executed | No confirmed execution for this output in this session. |
| Current | The editable Setup matches the last successful execution. |
| Modified since execution | Text differs. Reverting it restores Current when the prior run remains valid. |
| Rebuilding | An operation is pending for this output. |
| Failed | Execution or replacement failed. A syntax error before shutdown leaves the original renderer running. After shutdown, the previous picture cannot be recovered automatically. |

Shared text can change both indicators. Running A updates only A. The indicator tracks Setup text independently of Sketch edits and file save state. Successful rendering tests the paths used for the first frame. Unused GLSL, future callbacks and external receiver display remain unverified.

## Manual check for Antonio

- Use a copy of the Portable with a disposable profile. Close any other Portable using port 43129.
- Route both senders in Arena. Keep B running feedback while rebuilding A, then reverse. Check sender names, alpha, preview and receiver recovery.
- With live audio and the UC-33, check input reacquisition, pickup, mappings and sibling response throughout. Check selected scenes, presets, unsaved text, undo and dirty marks.
- Edit shared Setup and update only A. Repeat after splitting to Independent. Try Cancel, a syntax error, a used invalid shader and a corrected rebuild.
- Rehearse repeated replacements under the actual show load before relying on the operation. Avoid rebuilding a visible output during performance.

## Switching libraries and recovering a failed output

After importing a changed Setup, each running output retains its old Setup until execution.
Open Setup → Load Without Running and choose a Bank and scene by grid address and name.
This replaces the focused Sketch draft after confirmation. It leaves the active scene and
saved Collection alone. Edit the Sketch, then return to Setup → Rebuild & Run. Confirm
Spout interruption when prompted. The new scene starts with its authored defaults.
A failed replacement leaves the prepared Sketch editable. Hover the output indicator
for the most recent failure in this session. If the output is unavailable, start it first.

Running corresponds to Current and Setup changed to Modified since execution in the table above.
Rebuild required indicates a registration conflict. Rebuild failed with Run unavailable
means the previous renderer was taken out of service. Ordinary scene recall cannot
repair it. Load Without Running remains available.
