# Setup Management · Unified v5

## Upgrade and rollback

1. Close HYDRACTRL. Verify the ZIP with Get-FileHash and the adjacent .sha256 file. Extract into a new writable directory. Keep the original installation intact.
2. Back up the entire old portable-data directory. Copy it beside the new HYDRACTRL.exe **before first launch**. Never combine two existing profiles.
3. Open the new executable. If the controls are hidden, cycle Ctrl + backquote until the UI appears. Open Setup. New, single-source and matching profiles use Shared. Distinct authored A and B sources stay Independent. The default placeholder does not count as authored code.
4. Export custom sources first. For a compatible Biotech installation, import HYDRACTRL_Setup_v1.20.2_Biotech.js from this folder. It includes Chromatic Control. Confirm the target and run a compatible Scene on each desired output. Restart and check your Bank, MIDI, audio, color and output settings.
5. To roll back, close v5 and launch the untouched previous executable with its own profile. Export any later changes first. Older builds cannot read v5 Setup edits.

## During a set

Open **Setup** to see the draft identity. Click **Shared** to split the current text into independent drafts. Click **Independent** to share again. If they differ, choose A or B or cancel. Export each before merging for easy recovery.

**Import Setup** reads a trusted UTF-8 .js file and checks syntax. Review the incoming version, affected outputs and any downgrade warning. Confirming replaces the draft only. **Export Setup** saves the current draft, including changes you have yet to run. Bank files do not carry Setup.

The Setup tab lists enabled outputs awaiting a rerun. Run each Scene explicitly when safe. A failed run leaves the prior successful Setup in effect. A newly enabled B can still have an older running Scene. Shared source leaves the two renderers, feedback, controls and pending selections separate.

Optional metadata belongs at the start of the file.

    /**
     * @setup Biotech
     * @version 1.20.2
     * @author M4n0
     * @released 2026-12-23
     */

## Recovery and rehearsal

The operator origin stores drafts in hydractrl-setup-v1. A divergent merge first verifies a JSON record under hydractrl-setup-backup-<UUID>. In a disposable copy, use the operator window's developer tools under Application → Local Storage to recover the a or b string from that JSON. Legacy keys are retained. Keep the original profile as the full rollback.

Before going live, check both Spout names, alpha over a contrasting layer, physical MIDI pickup and palette confirmation, audio response, Link phase and sustained frame rate on the show rig.

## Portable maintenance

Setup and Collection export use a native save dialog. The controller stages a sibling
file, flushes and closes it, then renames it over the destination. Retry Export with
a writable location if a sync provider rejects replacement. Saved confirms local
commit only. A browser download request cannot confirm completion.
Biotech banners accept SemVer including prerelease and build identifiers.
The suggested filename is Biotech_v2.0.0-alpha.39.js for alpha.39.
