# Web and desktop builds

## Player instructions

The browser and all four desktop packages accept the same original folders and disc images. See [runtime media and saves](runtime-data.md) before selecting an issue. The downloads contain the launcher, translated program modules and host services. Bring the matching original disc or extracted folder.

| Platform | File ending | Start |
| --- | --- | --- |
| Windows x64 | `-win-x64.zip` | Extract the entire folder and open `LearningLand.exe` |
| Linux x64 | `-linux-x64.tar.gz` | Extract and run `./learningland` in the resulting directory |
| macOS Intel | `-mac-x64.zip` | Extract and launch `Learning Land.app` |
| macOS Apple silicon | `-mac-arm64.zip` | Extract and launch `Learning Land.app` |

Keep support files alongside the executable. Windows builds are unsigned. The macOS bundles have ad hoc signatures without Apple notarization. Normal macOS security checks may prevent launch. Check the release validation record for actual tested systems.

Progress uses an application profile independent of the installation folder or version. The default profile is `Learning Land` beneath the platform application data folder, usually `%APPDATA%`, `~/.config` or `~/Library/Application Support`. The private desktop origin `learningland://game/` remains stable across upgrades. Browser and desktop saves have separate origins. Closing requests game shutdown and waits for pending saves. If the app does not respond, the confirmation explains the risk of losing progress.

## Building locally

Use Linux x64, Node 24, npm, Python 3.11 or later, ImageMagick, zip, unzip and GNU tar. Prepare the content profiles and linked Wasm before staging. The root `package.json` supplies the version. The desktop tool package pins Electron 45.3.2 and electron-builder 26.18.0. Its version placeholder is replaced with the root version when packaging.

```sh
npm ci --prefix tools/desktop --ignore-scripts --no-audit --no-fund
node tools/desktop/stage.mjs
node tools/content/browser-test.mjs --staged --xcursor
node tools/desktop/build.mjs
python3 tools/desktop/verify.py --manifest
```

`stage.mjs` reads `work/content` and `work/recomp/all`. The original, verified program files must be available to compare every module before private data removal. `LEARNING_LAND_OBJECTS` can point to the input object directory. `LEARNING_LAND_XCURSOR` can point to the privately expanded `xcursor.analysis.bin` when present. These paths are used only during the build.

Only `work/release/<version>/runtime/` belongs on a web server. The sibling `runtime.json` is a build manifest recording the Git revision when staged in a repository, version, runtime tree and shell digests, file hashes, stripped image counts and the four optional data supplements. The public server needs COOP `same-origin`, COEP `require-corp`, same-origin resources, correct module MIME types, `application/wasm` and `font/otf`. Serve the runtime under its own base path without a private `dev.json` or `objects` route. Do not copy the checkout or the development server.

To produce one package, pass `win-x64`, `linux-x64`, `mac-x64` or `mac-arm64` to `build.mjs`. The script calls electron-builder with publishing disabled and no personal signing identities. The icon is rasterized from the launcher's own SVG. A temporary directory link gives the macOS packager a path without the apostrophe in the project name. Output stays under the project.

The Mac signer is the pinned rcodesign 0.29.0 tool. The helper verifies the official download and executable hashes before use. Build tools under `tools/desktop` adapt the local Barbie Paardrijclub project’s macOS signing and verification routines. They check Mach-O page and special-slot hashes, nested code references, sealed resources and ad hoc entitlements independently on Linux. These static checks cannot establish Gatekeeper approval or gameplay on macOS.

The resulting files are in `work/release/<version>/packages/`. Archive verification compares the complete packaged runtime to the staged hashes and reads the desktop application archive to check the shell and version. The Windows executable must be PE x64. The Linux executable must retain its executable bit. macOS verification runs on freshly extracted ZIPs. The four-target build writes `release-manifest.json` and `SHA256SUMS.txt`. Run `sha256sum -c SHA256SUMS.txt` from the package directory to verify the finished artifacts.

## Testing the Windows ZIP with Wine

This harness requires Wine, Bubblewrap, a private Xvfb screen, PulseAudio-compatible `pactl` and `parec`, Python with python-xlib, Pillow and NumPy, and Node 22 or later at `/usr/bin/node`. The private media layout includes `work/nl/iso/1/` and `work/nl/files/1/1/`. The test extracts the actual packaged ZIP. Its isolated prefix, X authority, audio capture, screenshots and logs are stored under `work/desktop/wine-<artifact-hash-prefix>/`. The prefix is specific to the archive and reused on relaunch.

```sh
xvfb-run -a -s '-screen 0 1280x900x24 -nolisten tcp -noreset' bash tools/desktop/wine.sh
```

Wine launches the extracted executable with `--release=483`. Chromium compatibility switches are supplied only in this isolated test, including `--enable-features=NetworkServiceInProcess2 --disable-direct-composition --disable-gpu --no-sandbox`. The package itself enables sandboxing, context isolation and web security. Browser diagnostics use a loopback port confined to the private network namespace. The harness imports the supplied compilation ISO through the normal picker and clicks Start. It waits up to twenty minutes for manual test input and close.

From another terminal, with the test Python environment active, inspect the captured frames and send only the next appropriate controls. Coordinates are expressed in the 640 × 480 game surface. An example sequence after the introductory guidance has finished follows.

```sh
python3 tools/desktop/wine-input.py key=a wait=.4 key=d wait=.4 key=a wait=.7 shot=name
python3 tools/desktop/wine-input.py 439,262 wait=3 462,48 wait=2 441,259 wait=4 shot=playground
python3 tools/desktop/wine-input.py 188,168 wait=5 235,172 wait=6 shot=activity
```

Observe the actual tile layout. Use one incorrect and one correct choice. Complete three rounds and open the reward puzzle at (206,448). The first piece moves. An example drag is `drag=522,276-240,50`. Capture `shot=placed` after the piece settles. The helper prints a SHA-256 digest of the 1006 × 756 RGB game crop. Return home, use the in-game exit at (606,453), confirm at (374,198) and wait for the chooser. Send `python3 tools/desktop/wine-input.py close` to quit. Run the harness again with the same artifact and choose the saved rocket. Open the puzzle and compare `shot=reopened`. Retail behavior is documented in [the reference run](retail.md).

`python3 tools/desktop/wine-audio.py` checks the private monitor recording against the original WAVs. It writes timing and correlation measurements beside the capture. A previous capture is moved into a `preceding-*` folder on relaunch. Pass that folder as the first argument to analyze it after restarting. Avoid publishing recorded audio, private save stores, screenshots containing names or user profiles.
