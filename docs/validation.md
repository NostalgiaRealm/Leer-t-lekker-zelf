# Live checks and limits

## What the 1.1.7 tests cover

1.1.7 changes only the download code: `source/content/net.js`, `source/content/packed.js`, `source/web/codecs.js`, `source/web/main.js` and `source/web/worker.js`. The game data packs, profiles and compiled modules are byte-identical to 1.1.6 apart from the version field in `content/catalog.json`.

- **Symptom:** a program that ended early was compiled while it arrived. Firefox never answered then, so the game stayed on the loading screen. A synchronous read that ended early was asked for again at the same address, and WebKit and Firefox could answer that from their cache with the short body.
- **Correction:** programs are read whole and then compiled. Lists that do not parse and files shorter than announced are asked for again after 1 to 30 seconds, or as long as `Retry-After` asks. A repeated synchronous read uses another address.

| Check | Configuration | Result |
| --- | --- | --- |
| Download functions, first one or three answers cut | `node tools/check-short-answers.mjs` in Chromium, Firefox and WebKit | Passed |
| Every whole start-up data file, first answer cut in half | Chromium, Firefox and WebKit, local server | The game asked again by itself and started |
| The same files, connection broken | Chromium and Firefox | The game asked again by itself and started |
| The same files, refused with 429 or 503 | Chromium | The game asked again by itself and started |

Not repeated: play-throughs, Android and the startup sweep of all 541 editions. Results of 27 December 2026, the day of the release:

| Check | Configuration | Result |
| --- | --- | --- |
| Four desktop ZIPs | SHA-256 here and on the game server; public samples at four places in each file | Match |
| Windows ZIP | Wine, fresh prefix | Launcher, then the name screen of the first Dutch issue, with sound |
| Linux ZIP | X11 virtual display | The same. The first run did not start, because the test announced Wayland without a Wayland display |
| Website update from 1.1.6 | Local HTTPS server, Chromium and Firefox: returning player, open tab, idle tab, new player | Passed, saves and language kept |
| Live website | 1,739 files compared in full, 103 data packs by samples, 404 and 416 answers | Match |
| Live start | Installed Chrome, new player, first Dutch issue | Name screen, no errors |

Not tested: the Mac apps beyond their signature and resource checks, native Windows, WebKit for the website update, and a returning player or open tab during the live switch. The fresh public build and the full public download of the ZIPs were not repeated for 1.1.7. The 1.1.5 downloads are no longer hosted; those of 1.1.6 are.

## What the 1.1.6 tests cover

1.1.6 changes only the desktop shell (`tools/desktop/shell/main.mjs`). The toolbar's fullscreen request is now allowed, and the window is redrawn after size and fullscreen changes under Wine. The browser and desktop runtime trees are byte-identical to 1.1.5 apart from the version field in `content/catalog.json`. Testing followed the reduced release scope, so full functional parity was not rerun.

| Check | Configuration | Result |
| --- | --- | --- |
| Desktop shell policy | `node tools/desktop/check-permissions.mjs` | Only `fullscreen` is granted. The Wine redraw is off for Windows without Wine, Linux and macOS |
| Toolbar fullscreen, Escape, F11, typing in fullscreen, sound | Windows ZIP in a fresh Wine prefix (Xvfb, 1280 × 900); Linux ZIP under headless KWin with Xwayland | Passed on both. The toolbar entered fullscreen at 1280 × 900 with the stage filling the screen. Escape and F11 off returned to the window. Letters typed in fullscreen were entered, sound was recorded and there were no exceptions. Up to 1.1.5 the toolbar button did nothing on both |
| Visible desktop after size changes | Windows ZIP under Wine, root-window captures 0.5–12 s after each change | Picture present at every step: mean brightness 98.4 windowed, 110.5 in fullscreen, 98.4 from 0.5 to 12 s after Escape and 98.3 after F11 off. In the first 1.1.6 build without the redraw it was 0.8 |
| Package trial | Windows (fresh Wine prefix) and Linux ZIPs, offline, Dutch issue 1: three letter-game deals with one wrong answer, puzzle, drawing printed to PDF, Home, relaunch with saved player | PASS on both. Print comparison lines identical to 1.1.5 |
| macOS ZIPs | `verify-macos-signatures.py`, `verify-mac-resources.py` | Passed for mac-x64 and mac-arm64: 9 resource seals, 2,051 resource hashes, 1,812 sealed runtime files. Ad hoc signature, not notarized, not run on macOS hardware |
| Startup sweep, 541 editions | Web and desktop layouts, `tools/packs/probe.py` | 541 of 541 each |
| Busy server | Chromium, `tools/web/check-limit.mjs`, cold start of 150 requests, limit 30 per 10 s | All seven cases passed: 429, 429 with `Retry-After`, 503 with a date, refusals while loading and during play, and a server without ranges |
| Controller vibration | Original players' imports | The original has no joystick or vibration code (no joystick, DirectInput or XInput imports in any of the 143 native images), so the port adds none |

### Upgrade from 1.1.5 to 1.1.6

The local HTTPS staging server from the 1.1.5 rehearsal switched from the 1.1.5 tree to a 1.1.6 tree. The 1.1.6 tree was made the way the live server does it: a hard-linked copy with only the changed file replaced, so unchanged files keep their dates and ETags. Each page's received catalogue version identified old and new.

| Case | Chromium | Firefox |
| --- | --- | --- |
| Returning player (1.1.5 profile, browser closed across the switch) | Passed: 1.1.6 catalogue, language, player and settings kept, puzzle restored; 1.16 MB transferred | Passed; 8.99 MB transferred, because Firefox does not revalidate cached ranges |
| Open tab mid-play across the switch, then relaunch and reload | Passed: catalogue 1.1.5 then 1.1.6, saves unchanged | Passed |
| Idle 1.1.5 chooser across the switch, then launch | Passed | Passed |
| New player on 1.1.6 | Passed | Passed |

No page errors, worker errors or wrong pack ranges in any case, and every response after the switch came from the 1.1.6 tree.

## What the 1.1.5 tests cover

1.1.5 changes only the browser's network layer: the shared download gate in `source/content/net.js`, its notice, the launcher loader `web/boot.js` and the worker restart. The game data packs, profiles and compiled modules are byte-identical to 1.1.4. Testing followed the reduced release scope, so full functional parity testing was not repeated. The host was heavily loaded by other projects during these runs, so the timings show magnitudes only.

| Check | Configuration | Result |
| --- | --- | --- |
| Startup sweep, 541 editions | Web and desktop layouts, `tools/packs/probe.py` | 541 of 541 each: picture, sound, input, no blocking dialog |
| Awards, toolbar repairs, players, list extrema | `toolbar-repair.py --check`, `test_prizes.py`, `check-players.mjs` (both layouts), `test_extrema.py` | Passed: 616 award paths, 272 memory checks |
| Dutch issue 1 played through | Chromium, Firefox, WebKit, fresh profiles, real mouse input | Passed: wrong and correct answer, Help with sound, reward placed, Home, relaunch with name, language and piece kept |
| Skip, fullscreen and resize | Chromium, Firefox, WebKit | Passed in Chromium and Firefox. In WebKit under heavy load, one click on the name screen was occasionally not entered (6 of 10 runs in the first series). An interleaved series on identical servers gave 1 of 6 runs on 1.1.4 and 0 of 6 on 1.1.5. Zero-delay clicks were entered in both browsers. The cause is open and not specific to 1.1.5 |
| Android Chrome | Emulator, Chrome 124, touch, 8× CPU throttle, 4 Mbit/s | Passed: touch play to the reward, seven orientation and size changes during play with aligned touch, no reload |
| Memory | Chromium, issue 1 | Minimum headroom 77.2 MB, peak 11.5 MB (1.1.4 on the same route: 77.5 MB, 11.2 MB). Android: 76.8 MB and 11.9 MB |
| Printing | Chromium, PDF only | Toolbar A4 landscape and Sue's in-game certificate A4 portrait, matching the documented digest; play continued after closing |
| Public build | Fresh clone of the release commit, `tools/public-build/build.mjs` with the 23 data parts | Restored 2,336 files by SHA-256; browser and desktop trees identical to the tested release trees; four ZIPs built without credentials |
| Desktop packages | Windows ZIP in a fresh Wine prefix and the Linux ZIP, offline, isolated display and audio | Both passed: name typed, three Milly boards with one deliberate mistake, puzzle solved, screen and worksheet PDFs, reopen restored. The macOS ZIPs passed the static signature and resource checks |
| Separate-origin hosting | The nginx example from [the hosting guide](hosting.md) in a container, HTTPS, fresh Chromium and Firefox profiles | Passed: headers, MIME types, ranges and redirect as documented; Dutch issue 1 played with sound and its progress kept after reopening |
| Busy server | Chromium, `tools/web/check-limit.mjs` | See [the request-limit record](../evidence/request-limits.json): 429 and 503 limits, refusals while loading and during play, and a server without ranges all passed on 1.1.5, while 1.1.4 stopped with an error |

### Upgrade from 1.1.4 to 1.1.5

A local HTTPS staging server repeated the live site's headers: `no-cache`, COOP/COEP/CORP, mtime-based ETags, single ranges with `If-Range`, and gzip on code. It switched the served folder from 1.1.4 to 1.1.5 by an atomic rename. Each case used its own browser profile with the normal disk cache. Chromium 145 and Firefox 159 passed all four cases with no page, worker or console errors:

| Case | Result |
| --- | --- |
| New player on 1.1.5 | Name, badge, playground, puzzle and Home; the player was saved |
| Returning player from 1.1.4 | The plain address opened 1.1.5. The language, saved player and settings were unchanged, and the saved slot restored with an identical puzzle |
| 1.1.4 tab open during the switch | The running game kept playing with ranges from the new packs and saved at Home. A relaunch in the old page and a reload both restored the slot |
| 1.1.4 launcher idle during the switch | Starting an issue loaded the 1.1.5 player and played the route |

After the switch no cached 1.1.4 copy of a changed file was used, every 206 response matched its requested range, and no pack was sent whole. A returning profile downloaded about 5.5 MB of unchanged files again, because their modification times, and therefore their ETags, differed between the two folders. The deployment keeps the previous modification time for byte-identical files to avoid this. WebKit and progress newly earned after the switch were not part of this rehearsal. The live switch is checked during each release.

## What the 1.1.2 tests cover

The results below combine local runs on successive development builds on 15 and 16 December 2026. Targeted reruns checked the fixes. The totals combine those runs with earlier successful checks. Coverage of the final packages is separate.

| Check | Coverage | What qualified |
| --- | ---: | --- |
| Original and port entry | 541 editions | Both entered an activity, requested a common activity sound and exited normally |
| New and returning players | 540 numbered editions | Enter a name, choose a badge, exit, start a new process, select the same player, open the puzzle and exit with matching player bytes |
| Play on the port | 3,242 activity entries | At least one checked interaction loop per entry, including the two Christmas entries |
| Primary difficulty choices | 2,182 cases | A win for each tracked choice, counted separately from the activity total |
| Toolbar PDF | 541 editions | Open and export a screen preview in Chrome |
| In-game printing | 529 editions with a print command | Capture at least one nonblank page from the game in a completed session |

Each numbered edition has six main activities. Tim, Milly, Biff, Sue, Funstation and Jiggle each account for 540 entries. The English Christmas special has two main rooms and no numbered player registration. Difficulty checks count 1,080 Tim wins, 1,076 Milly wins and 26 Sue wins. Multiple choices in one activity still count as one activity. Drawing, printing and puzzle routes have different goals from scored games. Individual wrong answers, retries, hints, rewards and replay were tested on selected routes. The totals do not establish that every randomized question, alternate ending, artwork choice or combination of inputs has been seen.

For the original comparison, 516 selected Wine runs used the unmodified game, 18 used repaired media and seven used a timing adjustment for audio. Of 105 normal-clock runs, 96 needed neither intervention. The remaining 436 comparisons used accelerated clocks. These tests establish navigation and a shared sound request. They cannot establish real-time or frame-for-frame equivalence. See the [original player example](retail.md).

### Repeatable examples

- **An incorrect choice and recovery.** In issue 1, try two mismatched cards, then make the right match. Complete all three boards, try the wrong drop location and put the moving piece in the right place. Restart on the same player, select the higher difficulty and play again. This exercise was checked in all 19 editions of issue 1. A detailed Dutch route follows below.
- **Football.** In Milly's issue 9 practice, miss a kick, correct it and enter the scored game. Both difficulty choices were played twice across all 13 editions, with placement, persistence and exit checks.
- **Help.** Open Jiggle with no pieces and ask for help twice. Try again with a partially filled board and after solving it. The targeted checks covered 117 empty, 38 partially filled and 66 solved starting states. Three more used Help during a move and then placed a piece. All 224 sessions closed normally. These trials include saved states. They test the controls separately from earning each piece.
- **Later issues.** A fresh Dutch player completed the four character challenges in 57 and again in 58, placed both rewards for each character and reopened both completed puzzles. Ten processes closed normally. The smallest measured gap between the guest heap and reserved pages was 36,100,128 bytes in that sequence. Dutch 57 shows only its eight pieces on the left. The right side stays blank there by design. Dutch 58 includes the second half and closing sequence.
- **Migration.** In an isolated browser profile, open Dutch 2 with a previous version's earned Dutch 1 record, return to 1, then visit 2 as a guest. Chrome retained the earlier records, restored the completed board and left the save store unchanged after guest play. The [synthetic save tests](../tools/content/save-test.mjs) cover conflicts, full rosters, malformed rows, different record lengths and repeat awards separately.

### Check the local build

Use the [build recipe](runtime-data.md) to prepare profiles and generate the corrections first. Run the following from the source root. The first four tests use synthetic input or in-memory surfaces. The last uses a temporary save directory. Omit `--node-only` to include Chrome in a fresh profile.

```sh
node tools/web/check-input.mjs
node tools/web/check-stretch.mjs
node tools/web/check-print.mjs
node tools/web/check-print-regions.mjs
node tools/content/save-test.mjs --node-only
```

The staged [pack and player checks](runtime-data.md#stage-and-verify) test original file reconstruction separately from the game-specific read corrections. A development run started all 541 editions, required rendered frames and audio, then compared the mounted player reads for desktop and web. The player check covered 352 distinct original programs and 540 editions with corrected reads. The [storage measurements](storage.md) distinguish the tested data packs from the separately versioned launcher and player code.

## Earlier Dutch playground checks

The [retail run](retail.md) in Wine and the [reference videos](video-reference.md) establish the route. Dutch release 483 uses the original numbered executable, identified by SHA-256 beginning `4c455036`. [The address trace](../original-game-decompiled/pe/interpreter.md) identifies the native expression handlers. [The cross-language branches](../original-game-decompiled/issues/match-up.json) provide icon numbers for each player.

Enter a name, choose the rocket, click the slide rabbit at (188,168), then choose the blue easy button at (235,172). The browser sends projected mouse messages to the compiled process via the worker. USER32 delivers them to the player. The authored Letters branch starts at icon 4218. Icon 4430 takes the first letter. The tutorial is separate from the shuffled round. The browser trial paired *maan* with **j** and then **m**. The English trial paired *robot* with **a** and then **r**.

Dutch icons 4808–4809 compare the two choices. A wrong answer reaches 4810, followed by feedback at 4817 or 4826. The selections clear. The correct branch at 4875 increments the count at 4879 and keeps the pair solved. The English decision and increment are 4816 and 4886. The live player opens each WAV on drive D. The host forwards samples through waveOutWrite to Web Audio. Spanish and Greek use block-compressed Microsoft ADPCM. Their decoded menu speech now matches independent FFmpeg output.

At five matches the authored program switches rounds. After fifteen, the round feedback and reward logic at 4949, 4982 and 4984 makes piece 1b available. Open the puzzle at (206,448), catch the moving house piece, and drag it to the upper left near (240,50). The first slot grows from 51 to 54 bytes. Return to the chooser, reopen issue 1, select Ada and check that the house remains. The [browser checkpoints](../evidence/browser-route.json) contain frame hashes and memory readings. A separate [virtual-clock test](../evidence/focus.json) compared the 54-byte save with the retail Wine run and matched the original PCM bytes in order for one wrong answer, fifteen successes and four round or reward lines. Both programs select from several success recordings. The recorded choice can vary.

### Repeat with the full local inputs

These diagnostic commands use the original development object directory and research inventory. For a build from the public profile index, follow the [staged checks](runtime-data.md#stage-and-verify) instead. The evidence files linked above and below are earlier measurements, separate from the combined 1.1.2 trials.

```sh
python3 tools/validation/focus.py
python3 tools/validation/dimensions.py > work/sizes.jsonl
python3 tools/validation/probes.py --all > work/startups.log
python3 tools/validation/coverage.py
CHROME=/path/to/chrome node tools/validation/languages.mjs
```

Run the development server before the last command and install Playwright or set PLAYWRIGHT_MODULE to its entry file. The headless harness drives the original process with virtual input. Its text rasterizer is diagnostic. Confirm fonts and artwork visually in Chrome. The optional argument to focus.py is a locally produced retail Player1.LLD for an exact comparison. No personal save files are required. The repeatable Dutch test uses its own temporary, initially empty save namespace.

## Memory

The earlier [five activity cycles](../evidence/heap.json) used one continuous Chrome session. From the same playground, enter the slide activity, select easy, reach a new board, then use the in-game house to return. The idle heap samples after each cycle were 7,002,928, 7,020,080, 6,997,216, 6,560,864 and 7,070,928 bytes. The entire sequence remained below its existing allocation peak of 10,263,632 bytes. The allocation frontier rose 31,120 bytes between the initial playground and the fifth return. The high-water mark stayed fixed, consistent with reuse of free blocks. The last idle point retained 141,760 bytes more than the starting sample. These short runs cannot exclude slower growth.

At every return the audio and movie buffers were empty and there were no playing voices. The 96-block media cache holds at most 12 MiB and ended at 11,012,178 bytes. The reported cache covers source ranges, separate from compiled module caches, JavaScript objects and the browser’s internal HTTP cache.

The process starts with 4,096 Wasm pages of 64 KiB each. Issue 36 alone expands to 6,144 pages (384 MiB) before the host creates its memory views. The worksheet on the repeat visit to Biff could previously exhaust the address space. Five replay tests reached printing, the puzzle, a return visit and normal exit with at least 125,964,288 bytes of guest headroom. All other issues use 256 MiB.

The guest heap starts at 44 MiB and grows toward descending virtual allocations. The following figures come from earlier Dutch 1 tests and a separate startup survey. Peak address and page floor include the reserved address space. In the scripted three-round test the highest heap address was 57,866,944 and the page boundary was 134,807,552. The 245-second sample retained 10,821,952 bytes while changing from the final board to the reward. In Chrome the reward reached a peak offset of 11,506,336 bytes. The placed piece left over 73 MiB of contiguous room. Across startup probes the smallest difference between peak heap address and final page floor was 51,852,400 bytes in Russian 34. This last number is an estimate based on sampled boundaries. It does not measure every simultaneous allocation. The route completes one activity, and gives no guarantee for every end sequence or an unlimited session.

## Runtime scope

[Earlier bundled startup records](../evidence/startups.json) sample 68 seconds of virtual time, requiring a nonblank indexed frame, submitted audio and no blocking error. An original dialog can be legitimate in other contexts. This check is deliberately conservative. All 541 guest window traces were measured. The 53 Russian pressings create 1024 × 768 clients. All 488 others use 640 × 480. The old fixed-size surface clipped the Russian alphabet. The corrected player uses the measured size for display, video, pointer projection and gamepad movement. The [language run](../evidence/languages.json) matched a full local menu clip per language and returned to the chooser. Russian 1 was rerun on the larger surface.

The port uses a 2D palette and bitmap pipeline. No real-time 3D scene, resolution slider or multisample mode is needed. The [printing tests](printing.md) check color channels, page transfer and the pixels of the exported PDF. Actual hardware output is untested. External Windows launches are restricted. Some separate utilities, legacy Director projectors and Flash components have static research only. Optional APIs remain incomplete. See [compiled coverage](recompiler.md) and [frontend tests](frontend.md).

## Self-contained release checks

The bundled startup report uses the release file maps and Wasm decoder. Each test must read the packed data, run at least 68 seconds of virtual time, present a frame with more than one color, submit sound and exit the test without a blocking dialog. To generate a new report in a separate build checkout, run the [packaged probes](runtime-data.md), then `python3 -B tools/packs/report.py "$stage" work/oneclick/probes/results.json` with `stage=work/release/1.1.4`. This replaces the [earlier startup report](../evidence/startups.json) in that checkout. The earlier unmodified-disc comparison in `tools/validation/coverage.py` writes a separate historical report.

The [fresh-browser checks](frontend.md) include selecting an alternate pressing, starting English 12, rejecting failed range requests and retrying, opening a direct issue link and returning to the chooser. The [desktop trial](desktop-builds.md) extracts the actual archive and isolates it from the network and original files. The [storage audit](storage.md) covers every logical file, including material beyond the tested scenes.

## Limits

The original Windows programs ran under Wine on Linux. Tests of the port included local Chromium, the desktop shell on Linux and the Windows shell under Wine. Some desktop trials used a newer runtime in the preceding application shell. They do not certify every distributed archive. The Android measurements in the [frontend notes](frontend.md) are historical emulator results. Native Windows and macOS gameplay, physical touch devices, physical gamepads, microphones and physical printers were not verified in these trials.
