# Audio Input and Monitoring

Open Settings and select Audio. Choose a physical input, the default microphone, or Windows System Audio (Loopback) in the Windows desktop app. Global Input Gain ranges from −24 dB to +24 dB in 1 dB steps. Reset restores 0 dB. The source and gain are saved with the application profile.

The raw monitor shows RMS, peak, a one-second peak hold, clipping and a 40 Hz to 16 kHz spectrum. The Hydra monitor shows post-gain RMS, Meyda loudness, the current `a.fft` values and Hydra's band values. The source line identifies the render head supplying the measurements and distinguishes silence, signal, and disconnection. With Spout or Syphon running, both meters sample that render head through the desktop process. Otherwise they follow the local preview. Switching away from Audio stops polling and releases the monitor taps after their idle timeout.

## Implementation

- `audioInput.js` manages source choice and the capture lifecycle. `systemAudio.js` requests Windows loopback through Electron's display-media handler. Chromium requires a video source, so Electron uses the requesting HYDRACTRL page and the renderer immediately stops and removes its video track.
- A Web Audio gain node feeds Hydra's existing Meyda analyser and optional Hz-band analysis. The raw monitor taps the signal before gain. The monitor reuses the active audio capture and reads the same Hydra values that drive the running sketch. Each rendering page retains its own input and analyser, as with physical inputs.
- Source and gain follow the existing output WebSocket and are replayed to late render heads. Monitor measurements stay within the desktop application. Existing browser and macOS microphones use their existing capture path.

## Manual validation

1. Start the Windows Portable build and its Spout sender. Add the sender to Resolume and play Claroscuro Phantom Grid with Biotech Setup v1.10.0.
2. Select Windows System Audio (Loopback) and play a steady track through the active Windows output. Confirm the Audio section identifies Spout, the raw spectrum moves, and the scene responds.
3. Adjust gain from 0 to +12 dB while the input remains steady. The post-gain level and Hydra analysis should change without a comparable change in raw level or any change to Windows playback volume.
4. Pause playback, switch between speaker and headphone endpoints, and resume. Confirm signal recovery and scene continuity. Select a physical microphone, verify its signal, and switch back to loopback. Restart the Portable and check source and gain restoration.
5. Close the Audio section and verify that the show keeps running. Repeat with the full show rig and intended output format.

A browser render head without Electron uses the default physical input when the operator selects Windows loopback. The settings status reports the fallback. Raw levels and clipping come from the sampled Web Audio window. Playback endpoint switching still needs a physical speaker-to-headphone test.
