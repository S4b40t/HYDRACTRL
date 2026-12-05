# Ableton Link

The server joins Ableton Link sessions through Link's own C API, `abl_link`,
built here as a shared library and loaded with `bun:ffi`
(`src/server/link/abletonLink.ts`). No Node addon or node-gyp is involved.

```bash
bun run build:link
```

The command fetches Link at the release pinned in `scripts/build-link.js`
(`LINK_RELEASE`: the tag and the commit it must name) into `native/link/src`,
with its Asio submodule. Then it builds `CMakeLists.txt` and copies the
library into `native/link/out`, where `bun dev` finds it:

| Platform | Library             |
| -------- | ------------------- |
| macOS    | `libabl_link.dylib` |
| Windows  | `abl_link.dll`      |
| Linux    | `libabl_link.so`    |

It needs git, CMake 3.16 or later and a C++17 compiler: Xcode's command line
tools, Visual Studio's C++ workload, or g++/clang.

The desktop app's server build (`desktop/scripts/build-server.mjs`) builds
the library for the target being packaged and puts it next to the server
binary. electron-builder then signs it with the app. The server looks for it
in this order (`src/server/link/library.ts`):

1. `HYDRACTRL_LINK_LIB`
2. next to the compiled server
3. `native/link/out`

Without it, Link is unavailable and the BPM widget has no LINK button.

## Updating Link

Set `LINK_RELEASE` in `scripts/build-link.js` to the new tag and to the
commit it names (`git ls-remote https://github.com/Ableton/link refs/tags/<tag>`).
Then run `bun run build:link` and `bun test src/server/link`. Check that the
functions declared in `src/server/link/abletonLink.ts` still match
`extensions/abl_link/include/abl_link.h`.

## License

Ableton Link is © Ableton AG, licensed under the GNU GPL v2 or later (see
`LICENSE.md` in its sources). The desktop app ships it under those terms,
alongside HYDRACTRL's own AGPL v3, with that license next to the library
(`ableton-link-LICENSE.md`).

## Optional standalone Link Test Peer

Use the peer to exercise HYDRACTRL's Link synchronization on a computer
without Ableton Live. It joins as a separate endpoint so it can check
discovery and cross-application tempo synchronization instead of echoing
changes made in HYDRACTRL's own BPM widget.

After `bun run build:link` fetches the pinned SDK, build the optional peer
against that same checkout:

```bash
cmake -S native/link -B native/link/out/peer-build \
  -DLINK_SOURCE_DIR="$PWD/native/link/src/Link-4.1.1" \
  -DHYDRACTRL_LINK_TEST_PEER=ON
cmake --build native/link/out/peer-build --config Release --target LinkTestPeer
```

On Windows, launch the resulting `LinkTestPeer.exe`; generated Visual Studio
projects put it under `Release`. Open the HYDRACTRL BPM widget, enable
**LINK**, and wait for each app to report the other. In the peer, set a BPM
between 40 and 300, or tap along to music. Confirm the BPM follows in both
directions. **Align Beat** explicitly moves beat 1 of the shared four-beat
grid without changing the BPM. Run this with only test peers connected,
as alignment intentionally affects all participants in the session.
Disconnect from the test session when done. The peer does not listen to audio.

On non-Windows platforms the same peer is available with `--pipe` for test
automation. Its commands include `bpm 137.5`, `tap 1000000` (a monotonic
timestamp in microseconds), `align`, `sample-sync`, `disconnect`, and
`quit`. Run the standalone control smoke with the built binary:

```bash
python3 native/link/test-peer-smoke.py native/link/out/peer-build/LinkTestPeer
```

This optional target is not part of the app package or normal Link build.
