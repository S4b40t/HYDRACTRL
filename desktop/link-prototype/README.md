# HYDRACTRL Link Test Peer

Link Test Peer is a small Windows utility for manually syncing the tempo and beat grid of a Link-enabled HYDRACTRL session to music playing in any player. It works without Ableton Live.

[Download the Windows x64 ZIP](https://github.com/S4b40t/HYDRACTRL/releases/tag/link-test-peer-v1.0.0). Extract it and open `LinkTestPeer.exe`. Share the release link or the complete ZIP, which includes the README, licenses and corresponding source.

## Use it with HYDRACTRL

1. In a Link-enabled HYDRACTRL build, open **Output → Ableton Link…**, enable Link and leave **Beats per cycle** at 4.
2. Launch **Link Test Peer**. Both programs should show one peer when they find each other. Other connected Link apps can also receive the shared tempo and grid.
3. Enter a BPM from 40 to 300, such as `137.5`, and press **Enter** or **Set BPM**. You can also use the presets or tap along with the music using **Tap Tempo** or **Space** when focus is outside the BPM field. The third valid tap gives the first estimate.
4. Press **Align Beat** on a musical downbeat. This moves the shared grid so the press marks beat 1 of the four-beat cycle. The BPM stays the same. The double-bordered **1** identifies the downbeat.
5. To compare the visual against the music, load **Link Test Scene** from HYDRACTRL's Stats panel. Use **Disconnect** when you're finished.

The utility takes its timing from Ableton Link. It does not listen to or play the music. See the [Windows testing guide](https://github.com/S4b40t/HYDRACTRL/blob/feature/link-test-peer-manual-sync/docs/LINK_WINDOWS_TEST.md) for acceptance checks and automation commands.

## Build the Windows executable

The release contains `Source/HYDRACTRL-peer-source.zip`, `Source/Ableton-Link-source.zip`, and `Source/Asio-source.zip`. For a source checkout, use Ableton Link at `5ba907ae027a8c2ec8824463e37296dcefc5e9be` and its standalone Asio submodule at `8806a6803cde7054c3049d3666d3ec36786568c5`.

To rebuild the release with the same toolchain, extract the release ZIP, open PowerShell in the extracted folder, and set `$compiler` to `bin/clang++.exe` from [LLVM-MinGW 20261117 UCRT x64](https://github.com/mstorsjo/llvm-mingw/releases/tag/20261117) (Clang 23.1.6).

```powershell
$compiler = 'C:/path/to/llvm-mingw-20261117-ucrt-x86_64/bin/clang++.exe'
Expand-Archive Source/HYDRACTRL-peer-source.zip -DestinationPath Build/Peer
Expand-Archive Source/Ableton-Link-source.zip -DestinationPath Build/Link
Expand-Archive Source/Asio-source.zip -DestinationPath Build/Link/modules/asio-standalone

$flags = @(
  '-std=c++17', '-O2', '-static', '-mwindows', '-DLINK_PLATFORM_WINDOWS=1',
  '-DINCL_EXTRA_HTON_FUNCTIONS=1', '-D_WIN32_WINNT=0x0601', '-DASIO_STANDALONE=1',
  '-DASIO_NO_TYPEID=1', '-DASIO_VERSION_NAMESPACE=link_asio_1_38_2', '-DASIO_HAS_THREADS=1',
  '-IBuild/Link/include', '-IBuild/Link/modules/asio-standalone/include'
)
& $compiler @flags Build/Peer/desktop/link-prototype/testPeer.cpp -o Build/LinkTestPeer.exe `
  -liphlpapi -lws2_32 -lmswsock -luser32 -lgdi32
```

The [Windows testing guide](https://github.com/S4b40t/HYDRACTRL/blob/feature/link-test-peer-manual-sync/docs/LINK_WINDOWS_TEST.md#standalone-build-and-automated-checks) also shows how to build the `LinkTestPeer` target with CMake and Visual Studio.

## Source and notices

The release lists the source revisions in `Source/Build versions.txt`. It includes license notices for the HYDRACTRL peer, Ableton Link, Asio and the compiler runtime in `Licenses/`. The [LLVM source](https://github.com/llvm/llvm-project/tree/5b10d2d74929eae78912771222c9855af97496f4) and [MinGW-w64 source](https://github.com/mingw-w64/mingw-w64/tree/41eb042358a52011b35350392130dcdc94a8ead8) are available at the revisions used by the toolchain.
