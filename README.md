# Learning Land · Leer ’t lekker zelf

**Full functional parity testing was not run for 1.1.5.** This release changes only how the browser game downloads its files, so the 1.1.5 tests cover the changed parts plus a representative sample of play:

- **Played through:** Dutch issue 1 from a fresh profile with real mouse input in Chromium, Firefox and WebKit. One activity was completed with a wrong and a correct answer, Help and the reward; after Home and a relaunch, progress and settings were kept. Touch play of the same issue passed in Android Chrome, in both orientations and while resizing.
- **Smoke-loaded:** all 541 editions started with picture, sound and input in both the web and desktop layouts.
- **Checked:** saves and awards, toolbar and in-game printing to PDF, skipping, fullscreen and resizing, memory headroom, [busy-server handling](evidence/request-limits.json) and the [upgrade from 1.1.4](docs/validation.md#upgrade-from-114-to-115). Each desktop ZIP was built from a fresh clone of the release tag with the public data parts and started to its first screen, Windows in a fresh Wine prefix. The browser build from that clone was played from a separate origin.
- **Not tested:** real Windows or macOS hardware, real phones, a physical printer and audible output on a real device. In headless WebKit under heavy load, a mouse click occasionally failed to enter a letter. 1.1.4 behaves the same, and the cause is open.

The game data and compiled players are byte-identical to 1.1.4. For 1.1.4, every activity in all 541 editions was compared with the original program in 4,879 replays, 69 save-dependent replays and 480 puzzle placement routes. Every difference found was fixed, traced to a deliberate repair of the original, or is listed as open in [the 1.1.4 notes](https://github.com/NostalgiaRealm/Leer-t-lekker-zelf/releases/tag/v1.1.4).

[Play in your browser](https://games.nostalgiarealm.com/leertlekkerzelf/) · [Ready to Play](https://www.nostalgiarealm.com/ready-to-play/) · [GitHub downloads](https://github.com/NostalgiaRealm/Leer-t-lekker-zelf/releases) · [GitLab downloads](https://gitlab.com/Nostalgia_Realm/Leer-t-lekker-zelf/-/releases) · [What changed in 1.1.5](RELEASES.md) · [Build it yourself](docs/building.md) · [Host it yourself](docs/hosting.md)

Choose a language and search De Agostini’s educational CD-ROM series by issue number, local title or English topic. Click a tile to play the recommended edition or use the stack beside it to choose another copy. The website loads the game automatically. You can play without a disc, account or desktop download.

## Playing offline

Choose the single [ZIP for your computer](docs/desktop-builds.md). Extract the complete folder and open the application. Each ZIP includes the whole collection for offline play, even on first launch. Allow space for both the download and the extracted folder until you remove the ZIP.

## Controls and progress

Click, tap or drag in the original scene. Press **E**, the gamepad’s **Square / X** button or tap once to advance a playing introduction or voice cue. Release before skipping again. A tap that skips speech does not also choose an answer. Some demonstrations still have to finish moving before they accept input. On a touchscreen, look beside the game for arrows, a space bar or a keyboard in activities that use those keys. The toolbar provides pause, printing, sound, fullscreen and Home. Home returns to the chooser.

Select an activity’s printer to use its original worksheet or drawing. For the current scene, select the toolbar printer or press **Ctrl+P** (**⌘P** on Mac). The [print preview](docs/printing.md) offers **Print** and **Save as PDF**. Close it to resume the same activity.

Choose a player or enter a name and pick a badge. To continue in another numbered issue, select the same name in the same language. Compatible issues now share a six-player list. Dutch issue 29 uses its own list. The English Christmas special has no sign-in screen.

**Upgrading from an earlier version?** Your browser or app imports previous saves automatically. A name can move to another slot. If a full list had to stay separate, reopen the exact edition where you played. [How saves work](docs/runtime-data.md#virtual-drives-saves-and-fonts) explains what carries over. Progress stays on this device in the same browser profile or desktop app. Guest mode leaves saved players alone.

## Included editions

The [edition matrix](docs/coverage.md) lists 335 language and issue combinations, including the English Christmas special. All 541 editions and alternate copies include their game files. Some restorations use speech in a different language. See the [repair notes](docs/repairs.md) and [earlier startup results](evidence/startups.json).

| Menu | Numbered issues | Notes |
| --- | ---: | --- |
| Nederlands | 58 | All five compilation discs. Issue 39 includes the restored recordings. |
| English | 27 | Plus Christmas. Issue 12 has English, Dutch and Greek recordings. |
| Español | 32 | Issues 1–32. |
| Русский | 52 | 1024 × 768. English clips in 3 and 20. |
| Português (Portugal) | 58 | Includes the unusual executable spelling for 33. |
| Português (Brasil) | 1 | Issue 3 only. |
| Italiano | 58 | Issue 28 restores its cursor module in memory. |
| Polski | 2 | Issues 1 and 2. |
| Ελληνικά | 46 | Six gaps through 52. Some replacement clips in 7 and 29 are in Dutch or Spanish. |

## What was checked

The [play tests](docs/validation.md) exercised the six main activities in each of the 540 numbered editions and both rooms in the Christmas special. Selected routes included wrong answers, retries, saved rewards and returning to play. The [original-game comparison](docs/retail.md) shows one playground route in detail. [Printing checks](docs/printing.md) covered screen PDFs in all 541 editions and at least one original print command in each edition that offers one.

These checks span several development builds. Individual questions, random combinations, timings and printed designs can still differ from the discs. Windows testing used Wine on Linux. Native Windows and macOS gameplay and physical printers remain untested.

## Build and research

The browser and desktop hosts run the original Authorware interpreter, translated from x86 to WebAssembly at build time. The runtime includes the issue programs, data, speech, fonts, video and resources. The browser requests ranges for the selected game. The desktop app reads the same game files from a more compact layout on disk.

- [Build the game from this source](docs/building.md) with public, hash-checked data parts, and [host the browser game on your own site](docs/hosting.md)
- [Storage and verification](docs/storage.md) · [Rebuild the data from the discs](docs/runtime-data.md) and [restore private research](docs/source-restore.md)
- [Native compiler, addresses, coverage and unresolved code](docs/recompiler.md)
- [Web runtime and testing](docs/frontend.md) and [desktop build and Wine instructions](docs/desktop-builds.md)
- [Research guide](original-game-decompiled/LLM_GUIDE.md) and [release procedure](docs/publishing.md)

The original private research tree is preserved against a full SHA-256 manifest. The public source contains reviewed indexes, address maps, metadata and local restoration tools. Some original files, research databases and raw decompiler output contain third-party data or private records and require the matching local material. See the [restoration boundary](docs/source-restore.md). This project makes no grant of rights to original games or artwork. The [optional video decoder](source/web/codecs/NOTICE.txt) has its own license and corresponding source.
