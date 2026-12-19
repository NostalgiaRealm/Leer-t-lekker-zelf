# Learning Land · Leer ’t lekker zelf

**Full functional parity testing has been run for version 1.1.4.** Every activity in all 541 editions was reached. The game was compared with the original program in 4,879 replays, 69 save-dependent replays and 480 puzzle placement routes. Native runs of the original under Wine served as an independent check. Every difference found was fixed, traced to a deliberate repair of the original, or is listed as open below.

- **Fixed in 1.1.4:**
  - Faults inherited from the original:
    - A Jiggle puzzle that stopped accepting pieces after Help in issues 11–17 (83 editions).
    - Milly 58 losing a correct drop made during the reminder prompt.
    - A silent Dutch catalogue line, restored in 86 Dutch editions.
    - Tim's vote count in issue 41.
    - Help and award issues in 7, 28, 44, 50, 57 and 58.
  - Port fault: Flash drawing in issues 16–18.
  - Each fix has a regression check and was retested.
- **Checked:**
  - Saves, progress and relaunch.
  - Puzzle placement.
  - Hub Help waits.
  - Printing: all 541 toolbar PDFs and every in-game print command.
  - Worksheet text in Chrome.
  - Memory through repeated play and the ending.
  - Browser, touch and mobile: all 541 choices, touch play, skipping, screen geometry and switching editions passed in Chrome on the final build.
- **Not run:**
  - 364 planned repeat runs under Wine (owner's decision).
  - Two rarely reached waits, Tim 57 print help and Dutch edition 415, which share their structure with tested ones.
  - Real Windows or macOS hardware, a physical printer, touch hardware or a microphone.
  - Damaged original discs (edition 315, English 472–482) were compared using repaired copies.
  - One Dutch catalogue line has only English recordings and stays silent.
  - Still open: three residual image samples whose media cause was not traced, one Jiggle 36 pixel case, and Italian issue 57 ignoring Home while an unplaced piece wanders (the same on the original).

See [what was checked for the releases](docs/validation.md).

[Play in your browser](https://games.nostalgiarealm.com/leertlekkerzelf/) · [Ready to Play](https://www.nostalgiarealm.com/ready-to-play/) · [GitHub downloads](https://github.com/NostalgiaRealm/Leer-t-lekker-zelf/releases) · [GitLab downloads](https://gitlab.com/Nostalgia_Realm/Leer-t-lekker-zelf/-/releases) · [What changed in 1.1.4](RELEASES.md)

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

- [Storage and verification](docs/storage.md) · [Build the complete runtime](docs/runtime-data.md) and [restore private research](docs/source-restore.md)
- [Native compiler, addresses, coverage and unresolved code](docs/recompiler.md)
- [Web runtime and testing](docs/frontend.md) and [desktop build and Wine instructions](docs/desktop-builds.md)
- [Research guide](original-game-decompiled/LLM_GUIDE.md) and [release procedure](docs/publishing.md)

The original private research tree is preserved against a full SHA-256 manifest. The public source contains reviewed indexes, address maps, metadata and local restoration tools. Some original files, research databases and raw decompiler output contain third-party data or private records and require the matching local material. See the [restoration boundary](docs/source-restore.md). This project makes no grant of rights to original games or artwork. The [optional video decoder](source/web/codecs/NOTICE.txt) has its own license and corresponding source.
