# Learning Land browser launcher and player

The browser opens one collection at one URL. Its original CSS and SVG illustrations belong to the launcher. Every game frame comes from the live player or a movie on the selected disc. The launcher contains no authored scenes or recorded game input.

## Running locally

From the repository root, use `node tools/serve.mjs` after generating the catalog, profiles and translations. Open `http://127.0.0.1:8641/?lang=nl`. The catalog supplies language, localized title, topic, original issue number, variant and availability. The launcher remembers the most recently chosen language on that browser. Search ignores accents and accepts exact issue numbers including leading zeros. Every listed variant remains inspectable. A damaged player or missing build disables Play.

- Choose an extracted folder, ISO or BIN in the issue dialog. Input remains local. A separate worker verifies file names, lengths and SHA-256 digests, including per-block digests on large files. The browser retains only the last successful selection until it closes or a different import begins. A CD with additional required inputs can use multiple selected images or one extracted folder.
- Each active issue uses its own profile and save key. The guest option suppresses persistence. Use the home button to return and switch languages. Closing waits for pending save writes. A nonresponsive worker triggers an explicit warning after ten seconds.
- Development mode can also serve the indexed local objects on loopback. `?release=483&debug=1` opens Dutch issue 1 from the compilation. Local-only `&autostart=1` starts it immediately. Browsers can suspend automatic audio until a user gesture. For sound tests use the Play button.
- `STAGED=1 PORT=8642 node tools/serve.mjs` serves only the staged runtime for the package version in `work/release/`. It returns an empty development descriptor and has no original-object route. Production needs no development descriptor. The runtime requires secure context, COOP same-origin, COEP require-corp, same-origin CORP and correct JS and Wasm MIME types. Keep all URLs relative to the collection root.
- Local benchmark flags are optional. `CACHE=1` enables Brotli or gzip for complete eligible responses and one-hour private caching for this controlled version. HTML revalidates and byte ranges stay uncompressed. `LATENCY_MS=100 MBPS=4` inserts a 100 ms response delay and a shared 4 Mbit/s transfer cap covering page and worker requests. `PROFILE=1` writes local response metadata with compressed body bytes to standard output. The default development server does not cache, compress or throttle.

## Components and input

- [main.js](../source/web/main.js) and [languages.js](../source/web/languages.js) handle the nine regional menus. [import-worker.js](../source/web/import-worker.js) invokes the content verifier. [worker.js](../source/web/worker.js) constructs the mounted Win32 environment and invokes the translated entry point. The page never runs a replacement game loop. Staged modules receive their verified local data through [restore.js](../source/content/restore.js).
- The selected profile's startup X32 modules can be fetched and compiled four at a time. Only original LoadLibrary calls activate them, in player order. Optional modules remain available through the synchronous worker reader. Missing speculative reads fall back to normal activation.
- [protocol.js](../source/web/protocol.js) shares a single-producer input ring, frame and palette counters, 640×480 or 1024×768 indexed pixels and one token per skippable media event. Worker waits use Atomics and leave the UI responsive. Input precedes a wake notification. A compare-and-exchange consumes a skip only for the currently active token.
- [player.js](../source/web/player.js) fits an exact 4:3 image to the device-pixel backing buffer with space for controls in the margin. [input.js](../source/web/input.js) uses the same physical rectangle to project pointer events and retains capture during a drag. Mouse buttons and ANSI key characters reach the Win32 queue. [stageSize](../source/host/stage.js) maps 53 Russian pressings to 1024×768 and the other 488 records to 640×480. Projection checks cover both authored resolutions. The controller's left stick or D-pad moves a virtual pointer and its primary button clicks. E, standard gamepad button 2 (Square or X) or a touch anywhere inside the active scene requests a skip. A held press and its release stay consumed. Inactive touch positions never launch the next action.
- [media.js](../source/web/media.js) presents the original MCI rectangle, clipped to the stage, and uses Web Audio for waveOut, DirectSound and movie PCM. The host owns stop, seek and completion. Pausing freezes both video and audio. The worker converts a copy of the printer's BGRA surface to RGBA for Canvas. Printed pages are delivered to the browser print dialog.
- The worker interface, Windows text rasterizer, input protocol, frame conversion, print handoff and DirectSound plumbing adapt the owner's RedCat Kleuter – In de Supermarkt project. The display mapper resolves the active issue's own loaded fonts. Unavailable Windows faces use browser substitutes. Comfortaa Bold is used only in the chooser and controls. See [the font license](../source/web/Comfortaa-OFL.txt).

## Movie decoder and source

[avi.js](../source/web/avi.js) decodes Microsoft Video 1 at 8 and 16 bits, uncompressed DIBs and PCM. It respects the declared RIFF size, including the 800,842-byte end in the 1,302,016-byte 16-bit Cdcat2.avi. Decoding past the index would incorrectly expose additional packets. Delta frames reuse one buffer.

Only two historical movie digests require [the separate decoder](../source/web/codecs.js). It uses the Cinepak, Indeo Video 5 and Microsoft ADPCM decoders from [FFmpeg 9.0.3](https://ffmpeg.org/releases/ffmpeg-9.0.3.tar.xz), with libswscale for RGBA. No external service is contacted. The WASI instance has no file or network access. The Indeo movie contains one no-picture packet at zero-based frame 56. Its previous frame stays visible for that interval.

The verified upstream tarball and detached signature are under `tools/web/`. The signing fingerprint was `FCF986EA15E6E293A5644F10B4322F04D67658D8`. The upstream archive SHA-256 is `ca9648b3add91f598ae8fecdddc18d8e58adc210efff22fd14a3ed39664aa7da`. The [build recipe](../tools/web/build-codecs.sh) and [C bridge](../tools/web/codecs.c) rebuild a replaceable, independent LGPL-2.1-or-later component. On Linux with Zig 0.17.1 and make, run `ZIG=/absolute/path/to/zig tools/web/build-codecs.sh`. The only configure adjustment switches off mmap in generated output for WASI. Rebuilt components can replace `source/web/codecs/legacy-avi.wasm`. Include [the notices](../source/web/codecs/NOTICE.txt) with the component and the corresponding source with the source distribution.

## Focused checks

Run these commands from the project root. Browser commands use Playwright, optionally pointed to by `PLAYWRIGHT_MODULE` and `CHROME`.

- `node tools/web/check-browser.mjs path/to/LeerLekkerZelf_1_15.iso` checks the real catalog against the DOM, searches by number and title, exercises a damaged variant and bad input, verifies the supplied Dutch DVD and checks for unintended payload loading or uploads. Chrome 159.0.8154.58 reached all 541 records in 335 localized issue groups. Chooser overlap checks passed at 320×568, 390×844, 800×360, 480×800, 1024×768 and 1600×900.
- `node tools/web/check-input.mjs` checks projection through resizes, cursor capture, ring rollover, Cyrillic key input and skip press edges. `node tools/web/check-print.mjs` passes RGB swatches through the host's real printer DC, SetPixel, EndPage and the worker's RGBA conversion. This checks channels and preservation of the 2400×3150 source, without a physical printer.
- `node tools/web/check-avi.mjs` compares the eleven actual AVI masters with FFmpeg 9.0.3 in scalar mode. All 2,785 frame slots and 3,135,582 PCM bytes matched. This is a decoder check independent of playability.
- `node tools/web/check-skip.mjs` launches Dutch issue 1 in an isolated desktop browser, exercises E, synthetic standard gamepad button 2 and touch events plus a natural pass, and writes evidence to `work/web-build/skip`. Each triggered the intro and first waveOut token's completion in the live program. Holding through the next token and releasing left it playing. The controller was simulated at the browser API, without a physical controller.

## Android test fixture

The fixture uses the Android SDK's API 35 Google Play x86_64 image in a private AVD with four virtual processors, 4 GiB RAM, 720×1600 pixels at 320 dpi and SwiftShader. Only the test AVD is addressed, via an isolated adb on port 5047. It never uses an existing Android browser account or personal emulator. On Linux the launcher uses its own process cwd path so QEMU can read an AVD inside a project folder with commas.

1. Stage the runtime and start `node tools/web/android.mjs start` in a separate terminal. Set `EMULATOR_BIN` to the SDK's stock executable when the desktop has special launch hooks. The process stays attached. Check the image using `node tools/web/android.mjs device`.
2. Copy the original Dutch disc file `LLZ1.bin` to the test device's Downloads directory. The working copy is 244,386,912 bytes with SHA-256 `ea8aecd13a5ad41764abbb82b5b70c203ec477e6857b3b270ed17987ce5e4f09`. Its 979 verified files are identical to the expected Dutch compilation profile 483. From the project root use the following command.
   
   ```sh
   node --input-type=module -e "import {adb,checkDevice} from './tools/web/android.mjs';checkDevice();adb('push','Original/language-editions/archive.org/leerhetlekkerzelf1speeltuincd/LLZ1.bin','/sdcard/Download/LLZ1.bin')"
   ```
3. Use `CACHE=1 node tools/web/profile-android.mjs run-name tools/web/android-match.json`. Set `RUNS=1` for one cold sample or leave it unset for cold and warm runs. The matching board is randomized by the original. The `inspect` step saves a screenshot and reads `cold-tiles.json` or `warm1-tiles.json` from the run directory. Each contains three distinct zero-based card indices in row-major order for the selected picture, a nonmatching letter and the corresponding letter on that board. The tool starts a fresh staged server on loopback and reverses its port to Android. It drives Chrome through Playwright's Android mode, uses the Android document tree for the native file chooser and uses the inverse game rectangle for original scene taps. It stores timings, original browser screenshots, gfxinfo and process memory summaries in `work/android/run-name/`. The directory also records incomplete attempts, so check the final image and any error field before drawing conclusions. Stop the test emulator with `node tools/web/android.mjs stop`.
4. The page uses CDP's requested 8× CPU slowdown. The calibration loop samples main-thread work before and after throttling. Its ratio measures JavaScript on the page. It does not establish a uniform slowdown factor on every browser subprocess. All HTTP bodies pass through the same controlled local bandwidth queue. Rates below use actual transferred bodies, excluding headers, local disc bytes and unrelated Android traffic.

### Findings

A quick arrival and press in the same game poll highlighted the letter without entering it. A 150 ms hold alone had the same problem. Moving first, then pressing after the rollover, entered the character. The touch handler now gives the original player a 65 ms movement interval and maintains the press for at least 40 ms on quick taps. The pointer remains captured during drags. A skippable media touch takes the immediate path and never enters that sequence.

The first browser check used an uncompressed, uncached development service pointing at the staged runtime. The caption and animation sequence exposed serialized Xtra and code-map requests. Moving validation off the page, limiting progress messages, batching checks within an eight-file and 8 MiB read budget and compressing responses reduced loading time. Concurrent retrieval of just the selected startup Xtras removed most of the remaining network round trips. The browser still runs module initializers in the order chosen by the executable.

### Android loading measurements

Tests used guest mode in Dutch issue 1 on Android 15 (AE3A.240806.036, Chrome 124.0.6367.219). The shared cap was 4 Mbit/s plus a 100 ms response delay. Chrome applied an 8× page CPU throttle throughout these loading runs. The test clears Chrome's cache once per invocation and opens the disc again even for the warm run. The picker interval includes the automated Android file selection and checking all original files. The chooser time starts at navigation. Start to intro starts when Start is tapped and ends on the first live media token. Each row is an observed run, in seconds.

| Build and cache | Requests | Body bytes | Chooser | Picker through verification | Start to intro |
| --- | ---: | ---: | ---: | ---: | ---: |
| Initial cold, uncompressed | 125 | 22,210,097 | 1.29 | 31.22 | 52.96 |
| Compressed, parallel verification, cold | 120 | 3,162,351 | 1.00 | 13.44 | 16.63 |
| Same build, warm | 2 | 3,428 | 0.71 | 13.75 | 1.57 |
| Selected startup modules prefetched, cold | 122 | 3,165,946 | 0.83 | 12.98 | 7.97 |

The main player shrank on the wire from 6,074,109 to 798,987 bytes. The cap alone takes about 6.33 seconds to send the entire final cold response set. Parallel fetching shares that queue. Remaining time includes restoration from the local disc, compilation and the executable's own startup. Local disc verification is the largest remaining wait on this fixture. The second build's warm test used the Android offline indicator to prevent a background service restart observed during an earlier run. The loopback server and traffic limits were unchanged.

The final motion run reached the first skippable media at 26.33 s after navigation. It waited 650 ms for the screenshot before the intro touch. The token changed at 27.24 s. The last response finished by 27.5 s. Original transitions, rotation, fullscreen and successive voice skips followed. The last opening instruction received a skip at 43.54 s. The name screen was ready by the 48.51 s screenshot, at most 21.28 s after the intro skip. This is a sampled upper bound including scripted delays. No more network requests occurred through visible letter selection, rocket choice, playground, level selection or the matching board. A separate touch run confirmed the first letter's voice token 22.20 s after the intro skip. The Android virtual device runs without speaker output. The Web Audio context ran, suspended on pause and resumed, with active media tokens on both wrong and right answers. Audible fidelity and physical-device latency remain unverified.

### Active play and animation cadence

Repeat with the following commands after starting the fixture. The normal route uses the same taps and voice skip intervals as the throttled route, without the extra pointer sweeps. The motion route switches rates in place for each pointer comparison. The sweep sends real browser pointer movement at about 60 events/s, going from one end of the letter row to the other in 300 ms, reversing for another 300 ms and repeating. The test does not write pixels or inject game state.

```sh
node tools/web/android-calibration.mjs
CACHE=1 RUNS=1 node tools/web/profile-android.mjs motion tools/web/android-motion.json
CACHE=1 RUNS=1 CPU=1 node tools/web/profile-android.mjs normal tools/web/android-cadence.json
CACHE=1 RUNS=1 node tools/web/profile-android.mjs matching tools/web/android-match.json
```

The calibration probe repeats a fixed integer loop in the page and a dedicated worker. At 1×, 8×, then 1×, page medians were 8.1, 65.1 and 8.0 ms. Worker medians were 8.0, 8.1 and 8.0 ms. Chrome's requested 8× CPU setting was effective on the page. These measurements do not establish an equivalent slowdown in the worker executing the translated program.

All samples below used 800×360 CSS pixels, DPR 2, the full 1600×720 canvas and 100% render scale. The 4:3 image occupied 960×720 pixels. The frame counter records the original player's host presentation calls. The page batches them into actual redraws at the next animation callback. A redraw can repeat pixels and callbacks also run while the image is still. None of these counters measures physical scanout.

| Scene | CPU | Seconds | Host presents/s | Redraws/s | Callbacks/s | Redraw interval p50 / p95, ms | Render cost p50 / p95, ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Letter rollover, 330 events | 8× | 5.53 | 159.37 | 38.67 | 59.99 | 16.67 / 50.00 | 2.17 / 3.71 |
| Letter rollover, 331 events | 1× | 5.52 | 159.82 | 35.52 | 59.98 | 33.33 / 33.34 | 0.34 / 0.62 |
| Rocket to playground | 8× | 6.85 | 67.55 | 20.13 | 59.96 | 16.67 / 116.67 | 2.45 / 3.65 |
| Rocket to playground | 1× | 6.65 | 69.30 | 19.24 | 59.98 | 16.67 / 116.67 | 0.34 / 0.49 |
| Difficulty and instructions | 8× | 13.46 | 34.91 | 11.22 | 60.02 | 33.34 / 100.01 | 2.26 / 3.57 |
| Difficulty and instructions | 1× | 13.77 | 34.14 | 11.04 | 59.99 | 33.34 / 116.66 | 0.35 / 0.52 |
| Two matching attempts | 8× | 11.88 | 11.78 | 4.46 | 59.91 | 50.00 / 1083.33 | 3.49 / 13.16 |

The moving letter highlight averaged over 30 redraws/s at both settings. The throttled sample had 214 redraws and callback intervals of 16.67 ms at both median and p95. This does not imply 30 unique frames every second across every activity. Slower authored sequences had similar rates in both runs. The top row of matching cards stayed unchanged under 331 pointer movements at each rate, with zero host presents or redraws. The matching interval includes deliberate waits for speech and snapshots. Its longest callback gap was 33.34 ms.

Actual touch input entered “ada”, chose the rocket, selected the rabbit on the slide and opened the blue easy level. On the observed randomized board, “appel” and “n” remained available after a mismatch. Matching “appel” and “a” hid both, and that state persisted through rotation and pause. The comparison covered 360×696 and 800×256 with browser bars and 800×360 → 360×800 → 800×360 fullscreen. Controls remained in separate margins and accessible. The game is 2D and preserves its authored aspect ratio.
