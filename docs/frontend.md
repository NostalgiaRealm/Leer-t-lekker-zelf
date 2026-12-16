# Learning Land browser launcher and player

Open the collection and choose a language and issue. Each colored tile starts its recommended edition in one step. The small stack beside a tile lists its other editions. Select any of them to play it. An information button on a single-edition issue opens its notes. The original interface, activities, voices and movies run inside the game frame. All required game data comes from the website or the offline app.

## Quick clicks in 1.1.3

In Dutch issue 1, start a new player and move to a letter as you press the mouse button. In 1.1.2 the letter could change colour without appearing in the name field or playing its sound. Authorware decides which object is active when it processes the movement. A press received in the same poll can arrive too soon.

The input handler allows 65 ms for the pointer to settle, counting the time already spent at the target. An established hover needs no additional wait. A deferred press remains down for at least 40 ms. A second click received during that interval follows the first release. Loss of focus or cancellation clears pending work. Touch continues to skip active speech on contact.

[Deterministic tests](../tools/web/check-input.mjs) cover the immediate and delayed paths, a short drag followed by a second target, pen input, cancellation, focus loss and right clicks. Run `node tools/web/check-input.mjs`. In a separate Chrome test using the same 13 timed mouse movements on each build, 1.1.2 accepted six presses. With the correction all 13 entered one A each and produced sound. The matching exercise also accepted its first card on both versions. These are deliberately fast inputs. The results describe those trials and do not estimate how often a player would encounter the problem.

## Using the launcher

- Search by title, topic or exact issue number, including leading zeros. Search ignores accents. The browser remembers language changes. Home returns to the same page and search. With Guest off, compatible numbered games share a [local list of players](runtime-data.md#virtual-drives-saves-and-fonts). Check it before launching to play without saving. Closing waits for pending writes. A nonresponsive worker triggers an explicit warning after ten seconds.
- A direct URL such as `?release=483` or `#release=483` opens that exact pressing. `?lang=nl&issue=01` opens the recommended edition. The language changes to match the release. A browser that blocks automatic audio shows an Enable sound button until a gesture unlocks sound. Selecting a tile starts audio in that click.
- The loading panel shows the issue and progress as modules arrive. Home cancels a load. An unsuccessful load shows its error with Retry and Close. A retry resolves the same edition again. No launch or retry path requests local files.
- Edition notes identify repaired copies. Greek issue 7 has one Dutch recording. Greek 29 uses eight Spanish recordings. English 12 retains its English player and activities with shared English prompts and Dutch and Greek recordings for missing speech. Russian issues 3 and 20 have confirmed mixed dialogue. These notes describe the audio a player can encounter.

## Touch and keyboard

Tap the letters on a game's name screen or use the keyboard. For spelling and writing, choose the keyboard layout matching the game's language. The host passes the key position and the character encoded for that edition. It accepts Polish AltGr combinations and handles Greek and Cyrillic letters. If a browser button still has keyboard focus, select the game before using Space or Enter.

On a device with touch or a coarse pointer, the [extra controls](../source/web/touch-keys.js) appear in the margin opposite the toolbar. They depend on the issue and remain available between activities.

| Issues | Extra controls |
| --- | --- |
| 3, 10, 20, 35, 42, 44, 49, 50, 53 | Direction arrows. Hold to repeat. |
| 5, 7, 9 | Space |
| 14, 52 | Text entry, Backspace and Enter |
| 37 | Numeric entry, Backspace and Enter |

A touch inside the scene while speech is skippable advances the speech. Release and tap again to answer. In some games the movement, timer or instruction still needs to finish. Skipping silences the rest of that line while preserving the original completion event. For example, in issue 35 the banana timer begins after the instructions. Asking for Help during play leaves the timer running.

## Local development and tests

For a public source build, [generate the corrections and stage the HTTP layout](runtime-data.md). Run `STAGED=1 STAGED_WEB=1 PORT=8656 CACHE=1 node tools/serve.mjs` and open `http://127.0.0.1:8656/?lang=nl`. In a full research checkout only, `node tools/serve.mjs` at port 8641 uses the development object list and original objects on loopback. `?release=483&debug=1&guest=1` opens Dutch issue 1 with diagnostics and no persistent writes. The debug flag is restricted to loopback.

- `STAGED=1 PORT=8656 CACHE=1 node tools/serve.mjs` serves the compact desktop layout for the package version in `work/release/`. It returns an empty development descriptor and has no original-object route. Production needs no development descriptor. The runtime requires secure context, COOP same-origin, COEP require-corp, same-origin CORP, byte ranges, and correct JS and Wasm MIME types. Keep all URLs relative to the collection root.
- Local benchmark flags are optional. `CACHE=1` enables ETag revalidation and Brotli or gzip for complete eligible responses. Byte ranges stay uncompressed. `LATENCY_MS=100 MBPS=4` inserts a 100 ms response delay and a shared 4 Mbit/s transfer cap covering page and worker requests. `PROFILE=1` writes local response metadata with compressed body bytes to standard output. The default development server does not cache, compress or throttle.

## Components and input

- [main.js](../source/web/main.js) and [languages.js](../source/web/languages.js) handle the nine regional menus. [worker.js](../source/web/worker.js) constructs the mounted Win32 environment and invokes the translated entry point. The page never runs a replacement game loop. [packed.js](../source/content/packed.js) reads startup and later ranges of the selected issue’s content packs. The worker checks returned byte boundaries and passes the data to the same executable and plug-ins on each platform.
- The launcher fetches the selected edition's profile and, where needed, a single matching `content/controls/<digest>.json` in parallel. Each correction file identifies its source player. A mismatch stops the load. The [mounted drive](../source/content/mount.js) applies the affected spans to the bytes returned to the player. Original cached data remains unchanged.
- The selected profile's startup X32 modules can be fetched and compiled four at a time. Only original LoadLibrary calls activate them, in player order. Optional modules remain available through the synchronous worker reader. Missing speculative reads fall back to normal activation.
- [protocol.js](../source/web/protocol.js) shares a single-producer input ring, frame and palette counters, 640×480 or 1024×768 indexed pixels and one token per skippable media event. Worker waits use Atomics and leave the UI responsive. Input precedes a wake notification. A compare-and-exchange consumes a skip only for the currently active token.
- [player.js](../source/web/player.js) fits an exact 4:3 image to the device-pixel backing buffer with space for controls in the margin. [input.js](../source/web/input.js) uses the same physical rectangle to project pointer events and retains capture during a drag. Mouse buttons and ANSI key characters reach the Win32 queue. [stageSize](../source/host/stage.js) maps 53 Russian pressings to 1024×768 and the other 488 records to 640×480. Projection checks cover both authored resolutions. The controller's left stick or D-pad moves a virtual pointer and its primary button clicks. E, standard gamepad button 2 (Square or X) or a touch anywhere inside the active scene requests a skip. A held press and its release stay consumed. Inactive touch positions never launch the next action.
- [media.js](../source/web/media.js) presents the original MCI rectangle, clipped to the stage, and uses Web Audio for waveOut, DirectSound and movie PCM. The host owns stop, seek and completion. Pausing freezes both video and audio. The worker converts a copy of the printer's BGRA surface to RGBA for Canvas. Pages are grouped into a document in the [print preview](printing.md). System printing and PDF export require an explicit user action.
- The worker interface, Windows text rasterizer, input protocol, frame conversion, print handoff and DirectSound plumbing adapt the owner's RedCat Kleuter – In de Supermarkt project. The display mapper resolves the active issue's own loaded fonts. Unavailable Windows faces use browser substitutes. Comfortaa Bold is used only in the chooser and controls. See [the font license](../source/web/Comfortaa-OFL.txt).

## Movie decoder and source

[avi.js](../source/web/avi.js) decodes Microsoft Video 1 at 8 and 16 bits, uncompressed DIBs and PCM. It respects the declared RIFF size, including the 800,842-byte end in the 1,302,016-byte 16-bit Cdcat2.avi. Decoding past the index would incorrectly expose additional packets. Delta frames reuse one buffer.

Only two historical movie digests require [the separate decoder](../source/web/codecs.js). It uses the Cinepak, Indeo Video 5 and Microsoft ADPCM decoders from [FFmpeg 9.0.3](https://ffmpeg.org/releases/ffmpeg-9.0.3.tar.xz), with libswscale for RGBA. No external service is contacted. The WASI instance has no file or network access. The Indeo movie contains one no-picture packet at zero-based frame 56. Its previous frame stays visible for that interval.

The verified upstream tarball and detached signature are under `tools/web/`. The signing fingerprint was `FCF986EA15E6E293A5644F10B4322F04D67658D8`. The upstream archive SHA-256 is `ca9648b3add91f598ae8fecdddc18d8e58adc210efff22fd14a3ed39664aa7da`. The [build recipe](../tools/web/build-codecs.sh) and [C bridge](../tools/web/codecs.c) rebuild a replaceable, independent LGPL-2.1-or-later component. On Linux with Zig 0.17.1 and make, run `ZIG=/absolute/path/to/zig tools/web/build-codecs.sh`. The only configure adjustment switches off mmap in generated output for WASI. Rebuilt components can replace `source/web/codecs/legacy-avi.wasm`. Include [the notices](../source/web/codecs/NOTICE.txt) with the component and the corresponding source with the source distribution.

## Focused checks

Run these commands from the project root. Browser commands use Playwright, optionally pointed to by `PLAYWRIGHT_MODULE` and `CHROME`.

In local development tests for 1.1.2, Chrome opened the Polish and Greek first issues and loaded only the matching correction file on each visit and reload. The playground test reached the first card and returned to the chooser with audio closed. Normal playback, E, a simulated Square press and emulated touch were checked separately. For the migration and exercise results see [live checks](validation.md). The detailed measurements below include earlier releases.

- Set `LEARNING_LAND_URL=http://127.0.0.1:8656/` for the staged build. Run `node tools/web/check-browser.mjs` to reconcile the chooser with every catalog record, search by number and title, inject failed profile and content requests, retry, switch editions and check direct launch, sound activation and return. The staged test includes English 12. It fails on file prompts, unintended payload loading while browsing or whole-pack responses. Chrome 159.0.8154.58 reached all 541 records in 335 localized issue groups. Chooser overlap checks passed at 320×568, 390×844, 800×360, 480×800, 1024×768 and 1600×900.
- Use `LEARNING_LAND_URL=http://127.0.0.1:8656/ node tools/web/check-play.mjs` on a local stage. For the public deployment use `LEARNING_LAND_URL=https://games.nostalgiarealm.com/leertlekkerzelf/ node tools/web/check-play.mjs`. The release record identifies which deployment was tested. Each run launches a fresh browser and a clean, Dutch-language context without a debug flag. It starts the preferred Dutch issue 1, uses touchscreen taps and E, enters a test name, chooses the rocket, opens the slide activity, selects the blue level and activates a card. It waits for the visible canvas to reach each scene and checks that the issue returns to the chooser. A parallel Web Audio analyser samples the node feeding the destination. An increase in samples above 0.01 peak after the first letter and first card confirms rendered sound. It does not confirm physical speaker output. The check fails if a file picker opens, an upload occurs, a different issue profile loads or a pack is downloaded whole. Screenshots and `check.json` go into `work/oneclick/web/stage-play/` or `work/oneclick/web/public-play/`. Pass a fresh directory name as an argument to keep multiple runs.
- `node tools/web/check-input.mjs` checks projection through resizes, cursor capture, ring rollover, Polish AltGr, Cyrillic, Greek and Western European keys and skip press edges. `node tools/web/check-print.mjs` passes RGB swatches through the host's real printer DC, SetPixel, EndPage and the worker's RGBA conversion. This checks channels and preservation of the 2480×3508 source, without a physical printer.
- With the original object store and `ffmpeg` installed, `node tools/web/check-avi.mjs` compares eleven AVI masters with FFmpeg in scalar mode. For another object directory, pass the AVI file paths as arguments. The recorded comparison used FFmpeg 9.0.3. All 2,785 frame slots and 3,135,582 PCM bytes matched. This is a decoder check independent of playability.
- `node tools/web/check-skip.mjs` launches Dutch issue 1 in an isolated desktop browser, exercises E, synthetic standard gamepad button 2 and touch events plus a natural pass, and writes evidence to `work/oneclick/web/skip`. Each triggered the intro and first waveOut token's completion in the live program. Holding through the next token and releasing left it playing. The controller was simulated at the browser API, without a physical controller.

## Android test fixture

The fixture uses the Android SDK's API 35 Google Play x86_64 image in a private AVD with four virtual processors, 4 GiB RAM, 720×1600 pixels at 320 dpi and SwiftShader. Only the test AVD is addressed, via an isolated adb on port 5047. It never uses an existing Android browser account or personal emulator. On Linux the launcher uses its own process cwd path so QEMU can read an AVD inside a project folder with commas.

1. Stage the runtime and start `node tools/web/android.mjs start` in a separate terminal. Set `EMULATOR_BIN` to the SDK's stock executable when the desktop has special launch hooks. The process stays attached. Check the image using `node tools/web/android.mjs device`.
2. Run `CACHE=1 node tools/web/profile-android.mjs entry tools/web/android-entry.json` for one cold and one warm visit, including the first accepted letter and its audio token. Use `RUNS=1` for a single cold run. The tool starts a fresh staged server on loopback and reverses its port to Android. It drives Chrome through Playwright’s Android mode, taps the actual issue tile and uses the inverse game rectangle for original scene taps. It stores timings, browser screenshots, gfxinfo and process memory summaries in `work/oneclick/web/entry/`.
3. Run `CACHE=1 RUNS=1 node tools/web/profile-android.mjs matching tools/web/android-match.json` to test the matching activity. The matching board is randomized by the original. The `inspect` step saves a screenshot and reads `cold-tiles.json` or `warm1-tiles.json` from the run directory. Each contains three distinct zero-based card indices in row-major order for the selected picture, a nonmatching letter and the corresponding letter on that board. The directory also records incomplete attempts, so check the final image and any error field before drawing conclusions. Stop the test emulator with `node tools/web/android.mjs stop`.
4. The page uses CDP's requested 8× CPU slowdown. The calibration loop samples main-thread work before and after throttling. Its ratio measures JavaScript on the page. It does not establish a uniform slowdown factor on every browser subprocess. All HTTP bodies pass through the same controlled local bandwidth queue. Rates below use actual transferred bodies, excluding headers and unrelated Android traffic.

### Findings

A quick arrival and press in the same game poll highlighted the letter without entering it. A 150 ms hold alone had the same problem. Moving first, then pressing after the rollover, entered the character. The touch handler now gives the original player a 65 ms movement interval and maintains the press for at least 40 ms on quick taps. The pointer remains captured during drags. A skippable media touch takes the immediate path and never enters that sequence.

### Version 1.1.0 staged loading

A fresh API 35 device with no game media ran Chrome 124.0.6367.219 at the requested 8× CDP setting. The page loop measured 8.77× for the optimized sample. Both the cold and warm runs used 4 Mbit/s plus a 100 ms response delay. The launcher started Dutch issue 1 by tapping its tile. The first accepted letter appeared in the name field with active sound token 13. After each run the player returned to the chooser. No files or folders were selected.

| Stage | Requests | Body bytes | Pack requests | Pack bytes | Profile request to intro | Intro skip to first accepted letter |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| On-demand ranges, cold | 156 | 7,854,620 | 31 | 3,801,985 | ~12.6 s | 23.54 s |
| Three startup ranges, cold | 151 | 7,854,421 | 26 | 3,801,985 | 11.88 s | 24.34 s |
| Three startup ranges, warm | 150 | 3,428 | 26 | 0 | 4.31 s | 19.07 s |

The comparison uses the first profile request to separate loading from the emulator's initial paint. Optimized cold and warm visits recorded a visible chooser at 4.27 s and 1.50 s. Tap dispatch to intro took 12.69 s and 4.47 s. The first release-specific request followed the page's click event within 35 ms. The skip-to-input interval includes rotation, fullscreen, original transition timing, repeated voice skips and later media reads. Prefetching 741,449 bytes in three ranges reduced serialization. It did not lower the full cold path to the name form in these single samples. The warm browser revalidated the stored ranges with 304 responses. One earlier attempt ended during an Android Google certificates module restart. Its incomplete warm visit is excluded.

### Smaller 1.1.0 package with read-ahead

Stage `1fd690d878b0e42e5339c1b5934904bcfcd19d96817725460c00101aef8e331f` introduced more shared data and background reads during the introduction. On the same API 35 device at the same network limits, the 8× setting measured 7.72× in the main loop. The host was busy with a one-minute load average near 50 on 32 processors. The cold chooser rendered its first content at 8.20 s and was sampled as usable at 12.62 s after a further two animation callbacks. The warm visit reached that point at 1.73 s. These are single-run results on a software-rendered emulator.

| Visit | Requests | Body bytes | Pack requests | Pack bytes | Tap to intro | Intro skip to first accepted letter | Tap to first accepted letter |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Cold | 168 | 7,973,657 | 41 | 3,898,698 | 17.61 s | 18.05 s | 36.81 s |
| Warm | 167 | 3,713,987 | 41 | 3,710,559 | 5.10 s | 17.98 s | 24.53 s |

The smaller layout pulled more data before the intro and spent less time waiting afterward. Warm Chrome revalidated 129 responses and fetched 36 partial bodies again. Pack sizes on disk and bytes actually transferred during play measure different things. No whole pack was fetched. The first accepted letter appeared with voice token 13 in both runs. The player returned to the chooser.

The fresh browser test repeated the route on this smaller stage in Chrome 159. It fetched one profile, made 312 requests and read 12,811,489 bytes in 182 pack ranges. Active analyser intervals increased from 114 to 127 after typing “a” and from 422 to 432 after selecting “leeuw”. The card gained a magenta border. Home returned to the chooser and closed the audio context. The same stage also passed the alternate edition, English 12, failure, retry and direct-link checks.

An active movement repeat on this smaller stage used 800×360 CSS pixels at DPR 2 and a 1600×720 canvas. Across 5.63 seconds of continuous letter rollover at 8× the host made 149.69 presentations/s, the page drew 31.43 times/s and animation callbacks ran at 48.65 Hz. Median and p95 redraw intervals were 33.33 and 50.01 ms. Median and p95 rendering costs were 8.20 and 16.02 ms. The same sweep at 1× gave 150.65 presentations/s, 33.66 redraws/s and 59.58 callbacks/s. A separate earlier stage under heavier host load fell to 27.43 redraws/s. These short averages establish neither a minimum instantaneous rate nor the speed of a physical phone.

### Earlier 1.1.0 interaction checks

The packed stage at `127.0.0.1:8656` passed a fresh Chrome 159 run. The only issue profile requested was 483. The page made 217 requests including 89 valid game data ranges totaling 12,361,650 bytes. It registered “ada”, displayed the rocket choice, entered the playground and opened the blue matching level. The first card, “gieter”, gained a cyan border. The output analyser counted 113 active intervals before the first letter and 126 after it, then 424 before the card and 435 after. Home closed the context and restored the chooser. Navigation tests exercised the Dutch alternate pressing 321 and English 12. Forced HTTP 503 failures on both the profile and a content pack showed the failure dialog. Retry reached the original introduction. With Chrome’s automatic audio policy set to require an activation, a direct link displayed the in-game sound button and a touch resumed the suspended output context.

In the 8× AVD run, the selected rocket led to the playground, slide and blue level with all assets loaded on demand. The observed board indices were `[0,3,1]`. Selecting “inkt” with “k” highlighted the mismatch in magenta. Choosing “inkt” with “i” highlighted the pair in green and covered both cards. The result persisted after rotating from 800×360 to 360×800 and back. The pause control suspended the audio context, resume restarted it, and return restored the chooser. The full route made 217 requests with 16,513,314 body bytes, including 92 pack range responses totaling 12,460,878 bytes. The browser test and the emulator use different randomized boards.

The version 1.0.0 checks below are historical. The first browser check used an uncompressed, uncached development service pointing at the staged runtime. The caption and animation sequence exposed serialized Xtra and code-map requests. Moving validation off the page, limiting progress messages, batching checks within an eight-file and 8 MiB read budget and compressing responses reduced loading time. Concurrent retrieval of just the selected startup Xtras removed most of the remaining network round trips. The browser still runs module initializers in the order chosen by the executable.

### Historical 1.0.0 loading measurements

Tests used guest mode in Dutch issue 1 on Android 15 (AE3A.240806.036, Chrome 124.0.6367.219). The shared cap was 4 Mbit/s plus a 100 ms response delay. Chrome applied an 8× page CPU throttle throughout these loading runs. The test clears Chrome's cache once per invocation and opens the disc again even for the warm run. The picker interval includes the automated Android file selection and checking all original files. The chooser time starts at navigation. Start to intro starts when Start is tapped and ends on the first live media token. Each row is an observed run, in seconds.

| Build and cache | Requests | Body bytes | Chooser | Picker through verification | Start to intro |
| --- | ---: | ---: | ---: | ---: | ---: |
| Initial cold, uncompressed | 125 | 22,210,097 | 1.29 | 31.22 | 52.96 |
| Compressed, parallel verification, cold | 120 | 3,162,351 | 1.00 | 13.44 | 16.63 |
| Same build, warm | 2 | 3,428 | 0.71 | 13.75 | 1.57 |
| Selected startup modules prefetched, cold | 122 | 3,165,946 | 0.83 | 12.98 | 7.97 |

The main player shrank on the wire from 6,074,109 to 798,987 bytes. The cap alone takes about 6.33 seconds to send the entire final cold response set. Parallel fetching shares that queue. Remaining time includes restoration from the local disc, compilation and the executable's own startup. Local disc verification is the largest remaining wait on this fixture. The second build's warm test used the Android offline indicator to prevent a background service restart observed during an earlier run. The loopback server and traffic limits were unchanged.

The final motion run reached the first skippable media at 26.33 s after navigation. It waited 650 ms for the screenshot before the intro touch. The token changed at 27.24 s. The last response finished by 27.5 s. Original transitions, rotation, fullscreen and successive voice skips followed. The last opening instruction received a skip at 43.54 s. The name screen was ready by the 48.51 s screenshot, at most 21.28 s after the intro skip. This is a sampled upper bound including scripted delays. No more network requests occurred through visible letter selection, rocket choice, playground, level selection or the matching board. A separate touch run confirmed the first letter's voice token 22.20 s after the intro skip. The Android virtual device runs without speaker output. The Web Audio context ran, suspended on pause and resumed, with active media tokens on both wrong and right answers. Audible fidelity and physical-device latency remain unverified.

### Historical 1.0.0 active play and animation cadence

The following commands repeat the corresponding tests against the current stage. The normal route uses the same taps and voice skip intervals as the throttled route, without the extra pointer sweeps. The motion route switches rates in place for each pointer comparison. The sweep sends real browser pointer movement at about 60 events/s, going from one end of the letter row to the other in 300 ms, reversing for another 300 ms and repeating. The test does not write pixels or inject game state.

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

### HTTP delivery for 1.1.0

A later test of the slide on a slow connection exposed the cost of making many small network reads. The compact offline layout needed 160 range requests and about 5.50 MB between the playground and difficulty selection. The transition took 30.51 s. That layout stays local to the desktop app. The deployed [HTTP layout](storage.md#http-layout) keeps the same original program bytes in sequential compressed blocks. Measure the actual transition as well as startup when changing either layout.

The sequential HTTP layout reduced the measured slide transition to 26 requests and 18.37 seconds, including an additional 1.5-second wait for a stable button in the script. Measured request time fell from 27.17 to 12.96 seconds. On the same throttled Android profile, the active sweep reached 30.34 redraws/s and 45.77 animation callbacks/s. A cold visit to the first accepted letter transferred 7,765,913 bytes. This comparison predates the final removal of unrelated authoring materials from the packs. Scene timing varies with the original voice prompts, randomized board, emulator and host load.
