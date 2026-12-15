# Learning Land · Leer ’t lekker zelf

[Play in your browser](https://games.nostalgiarealm.com/leertlekkerzelf/) · [Ready to Play](https://www.nostalgiarealm.com/ready-to-play/) · [GitHub downloads](https://github.com/NostalgiaRealm/Leer-t-lekker-zelf/releases) · [GitLab downloads](https://gitlab.com/Nostalgia_Realm/Leer-t-lekker-zelf/-/releases) · [Release notes](RELEASES.md)

Pick a language and click an issue to play De Agostini’s educational CD-ROM series. Search by original number, local title or English topic. All game data loads automatically. The website works without downloading the desktop collection. No discs, file selection or account are required.

## Playing offline

Choose the single [ZIP for your computer](docs/desktop-builds.md). Extract the complete folder and open the application. Each ZIP includes the whole collection for offline play, even on first launch. Allow space for both the download and the extracted folder until you remove the ZIP.

## Controls and progress

Click, tap or drag in the original scene. Press **E**, the gamepad’s **Square / X** button or tap once to advance a playing introduction or voice cue. Release before skipping again. During a spoken prompt a touch skips it. Tap again to select an answer. The toolbar provides pause, printing, sound, fullscreen and Home. Home returns to the chooser.

Select an activity’s printer to use its original worksheet or drawing. For the current scene, select the toolbar printer or press **Ctrl+P** (**⌘P** on Mac). The [print preview](docs/printing.md) offers **Print** and **Save as PDF**. Close it to resume the same activity.

Choose a player or enter a name inside the game. Progress stays local to the same browser or app, language, issue and edition. Reopen that edition to continue. Guest mode discards changes.

## Included editions

The [complete matrix](docs/coverage.md) lists 335 language and issue combinations, including the English Christmas special. All 541 editions and alternate copies include their game files. Some restorations use speech in a different language. See the [repair notes](docs/repairs.md) and [per-copy startup results](evidence/startups.json).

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

The focused [original-player comparison](docs/retail.md) and [port checks](docs/validation.md) follow the playground letter game through feedback, three rounds, a puzzle reward and reload. All nine menus were exercised in Chrome. Startup and toolbar PDF checks cover all editions. Further branches can encounter unsupported routines or damaged original files. Physical printers, optional extensions, separate Windows utilities and completion of the full series remain unverified. Native Windows and macOS gameplay have not been tested.

## Build and research

The browser and desktop hosts run the original Authorware interpreter, translated from x86 to WebAssembly at build time. The runtime includes the issue programs, data, speech, fonts, video and resources. The browser requests ranges for the selected game. The desktop app reads those same ranges directly from its installation.

- [Storage and verification](docs/storage.md) · [Build the complete runtime](docs/runtime-data.md) and [restore private research](docs/source-restore.md)
- [Native compiler, addresses, coverage and unresolved code](docs/recompiler.md)
- [Web runtime and testing](docs/frontend.md) and [desktop build and Wine instructions](docs/desktop-builds.md)
- [Research guide](original-game-decompiled/LLM_GUIDE.md) and [release procedure](docs/publishing.md)

The original private research tree is preserved against a full SHA-256 manifest. The public source contains reviewed indexes, address maps, metadata and local restoration tools. Some original files, research databases and raw decompiler output contain third-party data or private records and require the matching local material. See the [restoration boundary](docs/source-restore.md). This project makes no grant of rights to original games or artwork. The [optional video decoder](source/web/codecs/NOTICE.txt) has its own license and corresponding source.
