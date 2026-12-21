# Self-contained desktop builds

## Playing offline

Choose the ZIP for your computer and extract it completely. The download includes every available edition and the launcher. Choose a language and click an issue to play. The game reads the installed files directly. No disc, installation of the original game, file selection or network connection is required.

| Platform | File ending | Start |
| --- | --- | --- |
| Windows x64 | `-win-x64.zip` | Extract into a new folder and open `LearningLand.exe` |
| Linux x64 | `-linux-x64.zip` | Extract with `unzip` and run `./learningland` in the resulting directory |
| macOS Intel | `-mac-x64.zip` | Extract and launch `Learning Land.app` |
| macOS Apple silicon | `-mac-arm64.zip` | Extract and launch `Learning Land.app` |

Budget about 60 GB for the archive and the extracted game together. Use a filesystem that supports files over 4 GiB and an extractor with ZIP64 support. On Linux and macOS keep Unix permissions and symbolic links intact. Keep all support files alongside the executable. Windows builds are unsigned. The macOS bundles have ad hoc signatures without Apple notarization. Normal macOS security checks may prevent launch. Check the release validation record for actual tested systems.

Progress uses an application profile independent of the installation folder or version. The default profile is `Learning Land` beneath the platform application data folder, usually `%APPDATA%`, `~/.config` or `~/Library/Application Support`. The private desktop origin `learningland://game/` stays stable across upgrades. Browser and desktop saves have separate origins. Keep using the same profile when upgrading. Version 1.1.2 automatically imports earlier progress into [compatible six-player lists](runtime-data.md#virtual-drives-saves-and-fonts). Reopen the original edition if its roster needed a separate list. Closing requests game shutdown and waits for pending saves. If the app does not respond, the confirmation explains the risk of losing progress.

## Building locally

Use Linux x64, Node 24, npm, Python 3.11 or later, ImageMagick, GNU coreutils and Info-ZIP `unzip`. Prepare the content profiles, generated player corrections, repairs, linked Wasm and packed media via the [build recipe](runtime-data.md). Keep the Python environment active. The macOS signing tool downloader uses Requests and POSIX file locking when the verified archive is absent. The root `package.json` supplies the version. The desktop tool package pins Electron 45.3.2 and electron-builder 26.18.0. Its version placeholder is replaced when packaging.

```sh
npm ci --prefix tools/desktop --ignore-scripts --no-audit --no-fund
node tools/desktop/stage.mjs
node tools/desktop/check-protocol.mjs
node tools/desktop/check-permissions.mjs
node tools/desktop/build.mjs
python3 -B tools/desktop/verify.py --manifest
```

`stage.mjs` writes `work/release/<version>/runtime/` and a sibling `runtime.json` manifest. Use `LEARNING_LAND_STAGE` to select a different staging directory. In a release build, use the same staged revision for web and all desktop targets. The manifest records the version, Git revision, distribution tree, desktop shell, member sizes, SHA-256 digests and inventory totals. The desktop builder refuses changes to the staged runtime or shell. Use a clean staging directory when rebuilding. Existing ZIPs are protected against overwriting.

Use the [HTTP layout](runtime-data.md#stage-the-http-layout) on a web server. Web hosting requires COOP `same-origin`, COEP `require-corp`, same-origin resources, correct module MIME types, `application/wasm` and `font/otf`. Serve `content/packs/*.llp` verbatim and honor single byte ranges with status 206. Serve the corresponding `content/controls/*.json` files alongside the edition profiles. The desktop shell implements these requests in-process through `learningland://game/`. It checks paths and symlink targets, streams larger responses, and keeps game files outside the Electron application archive. The protocol tests use sparse files and check ranges above 4 GiB, end-of-file handling and rejected paths.

To produce one package, pass `win-x64`, `linux-x64`, `mac-x64` or `mac-arm64` to `build.mjs`. The script runs electron-builder with publishing disabled and no personal signing identities. The icon is rasterized from the launcher's own SVG. A temporary directory link gives the macOS packager a path without the apostrophe in the project name. Build intermediates stay under `work/oneclick/desktop/`.

`zip64.py` calculates stage hashes and CRCs with bounded memory. The media packs already contain independently compressed blocks of up to 128 KiB. File maps can address either a contiguous run of blocks or separate extents shared by several files. Each pack is stored once per ZIP with standard ZIP64 directory offsets and 4 KiB aligned data. GNU `cp --reflink=auto` and Linux `copy_file_range` allow shared physical blocks on compatible filesystems. Other filesystems may need space for all unpacked and packaged copies. Each ZIP is self-contained on any filesystem.

The Mac signer is the pinned rcodesign 0.29.0 tool. The helper verifies official download and executable hashes before use. Build tools under `tools/desktop` adapt the local Barbie Paardrijclub project’s macOS signing and verification routines. They check Mach-O page and special-slot hashes, nested code references, sealed resources and ad hoc entitlements independently on Linux. Static verification cannot establish Gatekeeper approval or gameplay on macOS.

The four-target build verifies each finished ZIP and writes `release-manifest.json` and `SHA256SUMS.txt` beside the ZIPs under `work/release/<version>/packages/`. Verification reads the entire packaged runtime and compares its hashes to the stage. It also checks the shell and version inside `app.asar`, each catalog entry against its issue profile, every packed extent, deduplication, translated module references, all 58 Dutch issues and per-language coverage. The Windows executable must be PE x64. The Linux executable must be ELF x64 and retain its executable bit. Both macOS ZIPs must extract with intact framework symlinks. `verify.py --manifest` repeats all checks independently. Run `sha256sum -c SHA256SUMS.txt` from the package directory to check the artifact digests.

## Isolated Linux and Wine trials

The harness requires Bubblewrap, a private Xvfb screen, PulseAudio-compatible `pactl` and `parec`, Python with python-xlib, Pillow and NumPy, and Node 22 or later at `/usr/bin/node`. Testing the Windows package also requires Wine. Use separate runs for Linux and Windows.

```sh
xvfb-run -a -s '-screen 0 1280x900x24 -nolisten tcp -noreset' bash tools/desktop/wine.sh linux
xvfb-run -a -s '-screen 0 1280x900x24 -nolisten tcp -noreset' bash tools/desktop/wine.sh wine
```

Each test extracts a verified ZIP into a new directory. Inside a private network namespace, the application sees that extracted folder read-only, the system runtime, isolated display and audio, and its own writable profile. The original media, developer checkout and personal profiles are absent. Browser diagnostics use a loopback port confined to that namespace. The test selects Dutch and clicks the issue 1 card in the launcher. Use `--release=483` to test direct launch instead, or `--smoke` for an automatic close after 21 seconds. The normal harness waits up to twenty minutes for test input and close.

Wine compatibility switches `--enable-features=NetworkServiceInProcess2 --disable-direct-composition --disable-gpu --no-sandbox` apply only to this isolated Wine test. The package enables sandboxing, context isolation and web security. Record Wine results separately from native Windows testing.

The isolated profile, X authority, audio capture, screenshots and logs are under `work/oneclick/desktop/<platform>-<artifact-hash-prefix>/`. A new artifact starts with an empty profile. A relaunch of the same archive reuses its profile for persistence checks. Prior captures move into `preceding-*` on relaunch.

From another terminal with the test Python environment active, inspect the captured frames and send only the next appropriate controls. Coordinates are expressed in the 640 × 480 game surface. Adapt timing to the on-screen prompts. Replace `wine` with `linux` to target the Linux test.

```sh
python3 tools/desktop/wine-input.py wine shot=current
python3 tools/desktop/wine-input.py wine key=a wait=.4 key=d wait=.4 key=a wait=.7 shot=name
python3 tools/desktop/wine-input.py wine 439,262 wait=3 462,48 wait=2 441,259 wait=4 shot=playground
python3 tools/desktop/wine-input.py wine 188,168 wait=5 235,172 wait=6 shot=activity
```

Observe the actual tile layout. Use one incorrect and one correct choice. Complete three rounds and open the reward puzzle at (206,448). The first piece moves. An example drag is `drag=522,276-240,50`. Capture `shot=placed` after the piece settles. The helper prints a SHA-256 digest of the RGB game crop. Return home, use the in-game exit at (606,453), confirm at (374,198) and wait for the chooser. Send `python3 tools/desktop/wine-input.py wine close` to quit. Run the harness again with the same artifact and choose the saved rocket. Open the puzzle and compare `shot=reopened`. Retail behavior is documented in [the reference run](retail.md).

Outside the test sandbox, `python3 tools/desktop/wine-audio.py` can compare a Wine monitor recording against the original WAVs under `work/nl/files/1/1/AUDIO`. Pass a Linux test directory or a preceding capture directory as the first argument to analyze that run. Timing and correlation measurements are written beside the capture. Keep recorded audio, private save stores, screenshots containing names and user profiles out of the release.

## Print from the game

Use an activity’s print button, or use the toolbar printer to capture the current scene. Check the [preview](printing.md) before printing. If the system reports no available printers, **Print** opens a PDF save dialog. **Save as PDF** is always available. Cancel the dialog to return to the preview.
