# HYDRACTRL Link Experimental · 10–15 minute Windows check

You need Windows 10 or 11 (x64), a Link-enabled HYDRACTRL build and the standalone `LinkTestPeer.exe`. Test on a private network without other active Link sessions. The peer changes the shared tempo and can move the shared beat grid. Use any music player for the listening check.

1. Launch your Link-enabled `HYDRACTRL.exe`. For an experimental ZIP, first extract the entire package and launch `HYDRACTRL/HYDRACTRL Link Experimental.exe`.
2. Choose **Output → Ableton Link…**. Enable **Ableton Link** and leave **Beats per cycle** at 4. The helper should change from **Starting** to **Local timing**, with zero peers.
3. In the extracted `Link Test Peer` folder, double-click `LinkTestPeer.exe`. Both programs should show one peer. HYDRACTRL should show **Synced** and the same BPM as the test peer. If Windows prompts about network access, allow both programs on the private network used for this test.
4. In HYDRACTRL’s Stats panel, click **Link Test Scene** and confirm the Sketch tab replacement. The square should step through four positions in teal, pulse on each beat, and flash gold on the first beat of the cycle. If the button is out of view, open the Stats panel or copy the supplied `Link Test Scene.js` into the Sketch tab and press **Run**. The scene needs no Setup edits or saved bank.
5. Enter **137.53** in the peer’s BPM field and press Enter. Verify the session readout in both apps. Try **137.5** with **Set BPM**, then try **301** and check that the session stays at 137.5. While editing the field, change the tempo from a separate Link peer if one is available. The session readout should follow it and the field should keep your draft. Test the **90 BPM**, **140 BPM**, and **120 BPM** presets.
6. Play an electronic track and click **Tap Tempo** with each kick. You can use Space with focus outside the BPM field. Each registered tap flashes **Tap**. The third tap gives the first estimate and sets the session tempo. Keep tapping to refine the estimate. The estimate clears after a pause and the session keeps its latest tempo.
7. On a musical downbeat, press **Align Beat** once. It moves the shared four-beat grid so the press marks beat 1, the double-bordered indicator. The BPM stays the same. Compare the peer’s highlighted beat and the Link Test Scene to the track. Change tracks, tap again and align on the new downbeat. Record these listening observations separately from the automated tests.
8. Click **Disconnect** in the peer. HYDRACTRL should return to **Local timing** with zero peers. The square should turn red and continue at the last tempo. Click **Reconnect**. The peer count and teal/gold cycle should return. A single repositioning of the square can occur when the timing grids meet again. The next tap should start a fresh estimate.
9. If you use Resolume, start Spout from the **Output** menu and select the HYDRACTRL sender. Repeat one tempo change and one disconnect/reconnect. The visual in Resolume should follow the same cycle and BPM changes. Restart output once and check that the visual resumes.
10. Close HYDRACTRL and the peer normally. Both windows should close. If you close HYDRACTRL first, the test peer should return to zero peers without a restart.

If a step fails, click **Copy Link Diagnostics** in Link settings and paste it into the GitHub issue. Include the step number, what happened, the peer’s BPM and peer count, and whether Spout was on. The report contains timing and helper status. Review it before posting.

## Standalone build and automated checks

With Visual Studio 2022, CMake, and the Link and Asio revisions pinned in `desktop/scripts/build-link-portable.ps1`, build only the companion target from the repository root.

```powershell
cmake -S desktop/link-prototype -B desktop/.link-experiment-staging/native -G "Visual Studio 17 2022" -A x64 "-DABLETON_LINK_DIR=<Link SDK checkout>" -DHYDRACTRL_LINK_TEST_PEER=ON
cmake --build desktop/.link-experiment-staging/native --config Release --target LinkTestPeer
```

Run `Release/LinkTestPeer.exe` from the native build folder alongside the existing Portable. For packaging and licensing, see [Ableton Link Phase 2](ABLETON_LINK_PHASE_2.md).

The Windows Link workflow runs the packaged desktop smoke test with `HYDRACTRL_LINK_TEST_PEER` set to the companion path. The test sends the legacy pipe commands and the new `bpm <decimal>`, `tap <monotonic microseconds>`, `align` and `sample-sync` commands. It checks decimal propagation to a real receiver, invalid entries, tap estimates and resets, shared downbeat alignment, and reconnect. Renderer tests in `src/client/core/linkClient.test.js` cover beat-trigger suppression across regrids.

Tap Tempo averages up to six consecutive intervals from a monotonic clock. Gaps over 1.5 seconds start a fresh sequence, and intervals under 200 ms are ignored. BPM is 60 seconds divided by the mean interval. Tempo changes preserve the current beat. Align Beat uses Link's own host clock and `forceBeatAtTime()` with a quantum of four, which broadcasts the new downbeat immediately. Link's `requestBeatAtTime()` would quantize to the existing shared grid when peers are present. Link transmits tempo as an integer microsecond beat period, so remote BPM readouts can differ by a small rounding amount.
