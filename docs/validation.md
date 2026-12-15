# Live checks and limits

## Original input through the interpreter

The [retail run](retail.md) in Wine and the [reference videos](video-reference.md) establish the route. Dutch release 483 uses the original numbered executable, identified by SHA-256 beginning `4c455036`. [The address trace](../original-game-decompiled/pe/interpreter.md) identifies the native expression handlers. [The cross-language branches](../original-game-decompiled/issues/match-up.json) provide icon numbers for each player.

Enter a name, choose the rocket, click the slide rabbit at (188,168), then choose the blue easy button at (235,172). The browser sends projected mouse messages to the compiled process via the worker. USER32 delivers them to the player. The authored Letters branch starts at icon 4218. Icon 4430 takes the first letter. The tutorial is separate from the shuffled round. The browser trial paired *maan* with **j** and then **m**. The English trial paired *robot* with **a** and then **r**.

Dutch icons 4808–4809 compare the two choices. A wrong answer reaches 4810, followed by feedback at 4817 or 4826. The selections clear. The correct branch at 4875 increments the count at 4879 and keeps the pair solved. The English decision and increment are 4816 and 4886. The live player opens each WAV on drive D. The host forwards samples through waveOutWrite to Web Audio. Spanish and Greek use block-compressed Microsoft ADPCM. Their decoded menu speech now matches independent FFmpeg output.

At five matches the authored program switches rounds. After fifteen, the round feedback and reward logic at 4949, 4982 and 4984 makes piece 1b available. Open the puzzle at (206,448), catch the moving house piece, and drag it to the upper left near (240,50). The first slot grows from 51 to 54 bytes. Return to the chooser, reopen issue 1, select Ada and check that the house remains. The [browser checkpoints](../evidence/browser-route.json) contain frame hashes and memory readings. A separate [virtual-clock test](../evidence/focus.json) compared the 54-byte save with the retail Wine run and matched the original PCM bytes in order for one wrong answer, fifteen successes and four round or reward lines. Both programs select from several success recordings. The recorded choice can vary.

### Repeat with the full local inputs

```sh
python3 tools/validation/focus.py
python3 tools/validation/dimensions.py > work/sizes.jsonl
python3 tools/validation/probes.py --all > work/startups.log
python3 tools/validation/coverage.py
CHROME=/path/to/chrome node tools/validation/languages.mjs
```

Run the development server before the last command and install Playwright or set PLAYWRIGHT_MODULE to its entry file. The headless harness drives the original process with virtual input. Its text rasterizer is diagnostic. Confirm fonts and artwork visually in Chrome. The optional argument to focus.py is a locally produced retail Player1.LLD for an exact comparison. No personal save files are required. The repeatable Dutch test uses its own temporary, initially empty save namespace.

## Memory

The [five activity cycles](../evidence/heap.json) used one continuous Chrome session. From the same playground, enter the slide activity, select easy, reach a new board, then use the in-game house to return. The idle heap samples after each cycle were 7,002,928, 7,020,080, 6,997,216, 6,560,864 and 7,070,928 bytes. The entire sequence remained below its existing allocation peak of 10,263,632 bytes. The allocation frontier rose 31,120 bytes between the initial playground and the fifth return. The high-water mark stayed fixed, consistent with reuse of free blocks. The last idle point retained 141,760 bytes more than the starting sample. These short runs cannot exclude slower growth.

At every return the audio and movie buffers were empty and there were no playing voices. The 96-block media cache holds at most 12 MiB and ended at 11,012,178 bytes. The reported cache covers source ranges, separate from compiled module caches, JavaScript objects and the browser’s internal HTTP cache.

The process starts with 4,096 Wasm pages of 64 KiB, fixed at 256 MiB. The heap starts at 44 MiB and grows toward descending virtual allocations. Peak address and page floor include the reserved address space. In the scripted three-round test the highest heap address was 57,866,944 and the page boundary was 134,807,552. The 245-second sample retained 10,821,952 bytes while changing from the final board to the reward. In Chrome the reward reached a peak offset of 11,506,336 bytes. The placed piece left over 73 MiB of contiguous room. Across startup probes the smallest difference between peak heap address and final page floor was 51,852,400 bytes in Russian 34. This last number is an estimate based on sampled boundaries. It does not measure every simultaneous allocation. The route completes one activity, and gives no guarantee for every end sequence or an unlimited session.

## Runtime scope

[Bundled startup records](../evidence/startups.json) sample 68 seconds of virtual time, requiring a nonblank indexed frame, submitted audio and no blocking error. An original dialog can be legitimate in other contexts. This check is deliberately conservative. All 541 guest window traces were measured. The 53 Russian pressings create 1024 × 768 clients. All 488 others use 640 × 480. The old fixed-size surface clipped the Russian alphabet. The corrected player uses the measured size for display, video, pointer projection and gamepad movement. The [language run](../evidence/languages.json) matched a full local menu clip per language and returned to the chooser. Russian 1 was rerun on the larger surface.

The port uses a 2D palette and bitmap pipeline. No real-time 3D scene, resolution slider or multisample mode is needed. The [printing tests](printing.md) check color channels, page transfer and the pixels of the exported PDF. Actual hardware output is untested. External Windows launches are restricted. Some separate utilities, legacy Director projectors and Flash components have static research only. Optional APIs remain incomplete. See [compiled coverage](recompiler.md) and [frontend tests](frontend.md).

## Self-contained release checks

The bundled startup report uses the release file maps and Wasm decoder. Each test must read the packed data, run at least 68 seconds of virtual time, present a frame with more than one color, submit sound and exit the test without a blocking dialog. To regenerate the [startup report](../evidence/startups.json), use the [packaged probes](runtime-data.md) followed by `python3 -B tools/packs/report.py "$stage" "$probe/results.json"` with the stage and probe paths used in that check. The earlier unmodified-disc comparison in `tools/validation/coverage.py` writes a separate historical report.

The [fresh-browser checks](frontend.md) include selecting an alternate pressing, starting English 12, rejecting failed range requests and retrying, opening a direct issue link and returning to the chooser. The [desktop trial](desktop-builds.md) extracts the actual archive and isolates it from the network and original files. The [storage audit](storage.md) covers every logical file, including material beyond the tested scenes.
