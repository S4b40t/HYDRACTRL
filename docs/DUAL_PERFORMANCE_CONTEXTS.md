# Dual performance contexts

Output B is optional in the Windows desktop build. The first launch retains the saved Output A name and configuration and uses one renderer. Choose **Enable Output B** to show both previews and sender controls. Each output has its own start and stop controls, resolution, frame rate, and alpha setting. B defaults to the Spout name `HYDRACTRL B`.

Click an output preview or its label to direct the shared editor, Bank and Scene selectors, overlay controls, and expressive MIDI to that output. The focused preview is highlighted. Each output keeps its own unsaved drafts, editor tabs and selections, and last successfully executed sketch. Both can recall the same Bank slot and run it with different parameter values. Switching focus leaves both scenes running.

The main canvas displays the focused sender's full-resolution frames, including its code overlay and alpha. It preserves the sender's aspect ratio in the window. If the focused sender stops or loses its frame stream, the canvas clears until frames from that sender return or you choose the other output. With B disabled, the main canvas can still render locally while the A sender is unavailable.

The Bank, media library, MIDI configuration and mappings, physical control positions, audio source and Global Input Gain, and Link and tempo settings are shared. MIDI Soft Takeover compares the latest hardware position with the focused scene's own value. A nanoPAD2 contact stays with its original output through release. Generic unmapped XY CCs follow the current focus.

In **Settings → MIDI → Navigation**, use **Learn** next to **Toggle Output Focus** and press the preferred control. Momentary buttons act on press. Choose **Use toggle** for latching hardware that alternates On and Off on successive presses. The mapping and mode are saved with the MIDI input profile. Switching focus through MIDI and clicking the previews both use the current focus and update the same visual indicator. The mapping has no effect while B is disabled. The canonical UC-33 mappings are unchanged.

## Rendering and recovery

The desktop main process manages one Spout sender and one render window per enabled output. The server keeps independent output channels and last successful sketches. Output A retains the existing `/ws/output` route for external mirrors, and Output B uses `/ws/output/b`. Each render window owns its Hydra instance, feedback buffers, source bindings, scene parameters, and overlay. Overlay settings and Editor Selection content are scoped to the same output as the code.

Both render windows receive the shared audio source and gain. Each retains its own audio analysis instance, which adds analysis work for the second renderer and allows independent scene-level Audio Sensitivity and Audio Reactivity. Link settings are delivered to both renderers through the desktop service.

Stopping or resizing a sender affects its own renderer. On reconnection, a renderer loads its last good sketch, expressive parameters, and overlay. GPU feedback buffers rebuild from a fresh framebuffer. Disabling B releases its renderer and moves focus to A. Output configuration and focus survive an app restart.

## Windows validation

- Resolume Arena 7.29.0 received `HYDRACTRL` at 1280×720 and `HYDRACTRL B` at 960×540 together. Both senders were configured for 30 FPS with alpha enabled. Both programs used the NVIDIA GeForce GTX 960M. The composition monitor showed a moving red quadrilateral and green triangle together in both layer orders, using Alpha blending at full layer opacity.
- A packaged Windows test also sampled distinct opaque colors and transparent pixels with native Spout receivers. It ran the original Claroscuro Pulse Web and Phantom Grid scenes together with the Biotech v1.10 Setup, exercised isolated overlays and unsaved selections, verified same-slot values and pickup with simulated UC-33 input, and checked failure isolation, resize, stop, reconnect, disable and restart.
- Stabilization was tested with real Windows audio loopback while the two original Claroscuro scenes were running. Both render heads measured the test tone and applied the +12 dB Global Input Gain. The source, gain, learned MIDI binding and mode, focus, and independent scenes survived a full restart.
- Lint passed. The stabilization Bun suite reported 804 passing tests, zero failures and three macOS-specific skips. Physical UC-33 and nanoPAD2 checks and an extended rehearsal in Zetor's Arena composition with Ableton Link, Super VinZ, Mosh-Pro, and Photism remain open.

## Manual rehearsal

1. Run the Windows Portable with B disabled and confirm the saved A sender appears in Arena. Configure both programs to use the same GPU for Spout.
2. Enable B and place each sender on its own layer in an Arena test composition. Select Alpha mixing at full opacity, launch both clips, and reverse the layer order to check both transparent backgrounds.
3. Load a different scene on each output. Recall the same mapped scene on both, set different values, and switch focus. Move the UC-33 control through the stored value to verify pickup. Hold a momentary control across focus change and release it.
4. Choose one live audio input and set Global Input Gain. Set each scene's sensitivity and reactivity independently and watch both outputs through a focus change. Try different Overlay modes and Editor Selection ranges on the two outputs.
5. Stop, resize, reconnect, and disable B while monitoring A in Arena. Re-enable B and check that its saved scene and settings return.
