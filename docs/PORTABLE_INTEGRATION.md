# Antonio's maintained Portable

Build from integration/portable, descended from consolidated integration/biotech-11.
Keep root and desktop versions identical. Run bun test src scripts at the root and
bun test src in desktop before packaging. These cover the profile adapter, named
palettes, parameters.read(), dual output, Setup ownership, renderer replacement
and the Laboratory Scene 04 fixture. Use a clean committed tree.

For coordinated builds set BIOTECH_GENERATED_PROFILE to the absolute path of
the corresponding generated dist/biotech-profile-v1.mjs. The before-pack hook
compares its bytes to the imported vendor module and verifies the pinned SHA-256.
Use node scripts/check-portable-profile.mjs FILE for a standalone read-only check.
Use desktop/electron-builder.portable-link.yml with a fresh output directory,
then node desktop/scripts/stage-portable.mjs DIRECTORY. Name the folder and ZIP
using the printed version and revision. Never launch another Portable on port
43129 while the show application is running.
