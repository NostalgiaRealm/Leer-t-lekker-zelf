# Live checks and limits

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

The bundled startup report uses the release file maps and Wasm decoder. Each test must read the packed data, run at least 68 seconds of virtual time, present a frame with more than one color, submit sound and exit the test without a blocking dialog. To generate a new report in a separate build checkout, run the [packaged probes](runtime-data.md), then `python3 -B tools/packs/report.py "$stage" work/oneclick/probes/results.json` with `stage=work/release/1.1.2`. This replaces the [earlier startup report](../evidence/startups.json) in that checkout. The earlier unmodified-disc comparison in `tools/validation/coverage.py` writes a separate historical report.

The [fresh-browser checks](frontend.md) include selecting an alternate pressing, starting English 12, rejecting failed range requests and retrying, opening a direct issue link and returning to the chooser. The [desktop trial](desktop-builds.md) extracts the actual archive and isolates it from the network and original files. The [storage audit](storage.md) covers every logical file, including material beyond the tested scenes.

## Limits

The original Windows programs ran under Wine on Linux. Tests of the port included local Chromium, the desktop shell on Linux and the Windows shell under Wine. Some desktop trials used a newer runtime in the preceding application shell. They do not certify every distributed archive. The Android measurements in the [frontend notes](frontend.md) are historical emulator results. Native Windows and macOS gameplay, physical touch devices, physical gamepads, microphones and physical printers were not verified in these trials.
