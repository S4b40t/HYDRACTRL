# HYDRACTRL Portable for Windows x64

1. Extract the entire archive to a writable folder. Keep the runtime files together.
2. Close any previous HYDRACTRL Portable using port 43129.
3. Open **HydractrlPortable.cmd** or **HYDRACTRL.exe**. Both use the same profile.
4. Close the app normally before backing up, copying, or moving that profile.

New profiles start at 1280 × 720, 60 FPS, with Spout alpha enabled. In Desktop Settings, the Output section shows whether Spout is available and running. Use a Spout receiver to verify the shared texture.

## Storage and recovery

The **portable-data** folder beside HYDRACTRL.exe holds the browser profile, scene banks, Setup, settings, logs, and default media. The renderer uses the fixed local origin **http://127.0.0.1:43129**. If that port is in use, close the other listener and retry. Moving or renaming the parent folder preserves the profile when you move its contents together.

Before upgrading, export the banks and copy the Setup text as additional backups. To carry over the previous Signature Assist Portable's main profile, close both apps, then copy **signature-test-data/main** to **portable-data** in the new extraction before its first launch. Keep the original copy. For the old biotech or smoke modes, launch that mode in the original copy and export its banks and copy Setup. Those modes used different origins. Custom absolute media paths may need to be selected again. If the new extraction already has data, back it up before replacing any profile files.

## Build validation

Run the standard Windows desktop package with `electron-builder --win --x64 --dir --publish never --config electron-builder.portable.yml` from `desktop`, after stamping a `-portable.*` prerelease version. Stage it with `node desktop/scripts/stage-portable.mjs desktop/dist/win-unpacked` from the repository root. Run `node desktop/scripts/portable-restart-smoke.mjs <fresh extraction>/HYDRACTRL.exe` on Windows.

See **BUILD-INFO.json** for the source revision and build version. This prerelease is unsigned.
