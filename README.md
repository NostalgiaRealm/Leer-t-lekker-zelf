# Learning Land · Leer ’t lekker zelf

Play De Agostini’s educational CD-ROM series in one searchable launcher. Choose a language, find an issue by number or title, and open the matching original disc image or folder. Files stay on the device. The launcher checks the media before starting the game.

[Browser edition](https://games.nostalgiarealm.com/leertlekkerzelf/) · [GitHub downloads](https://github.com/NostalgiaRealm/Leer-t-lekker-zelf/releases) · [GitLab downloads](https://gitlab.com/Nostalgia_Realm/Leer-t-lekker-zelf/-/releases) · [Release notes](RELEASES.md)

## Play

1. Use a current desktop browser or Chrome on Android, or unpack the [desktop application](docs/desktop-builds.md) for Windows x64, Linux x64, Intel Mac or Apple silicon. Keep the application files together.
2. Select your spoken language. Search by original number, local title or English topic. Pick the edition matching your own media. A star identifies the preferred copy. Choose an ISO, a data BIN or an extracted issue folder. Extract ZIP, RAR, 7z and NRG containers first.
3. Start the issue. Choose a player or enter a name when prompted. Progress is local to this browser or app, language, issue and disc identity. Guest mode discards changes. Reopen the same edition to continue. Keep the media accessible while playing.
4. Click, tap or drag in the original scene. Press **E**, the gamepad’s **Square / X** button or tap the stage once to advance a playing introduction or voice cue. Release before skipping again. During a spoken prompt, a touch skips it. Tap again to select the answer. The toolbar provides pause, sound, fullscreen and Home. Home returns to the language and issue chooser.

The collection needs local game media. No game downloads, personal profiles or registration keys are included. See [verified inputs and common import problems](docs/runtime-data.md).

## What was checked

The catalog identifies 541 pressings and folders. **524 passed a screen and audio startup check**. These represent 333 numbered language-and-issue combinations and one English Christmas special. One additional damaged copy is selectable with a warning. Sixteen incomplete copies are inventory-only. The [full matrix](docs/coverage.md) and [per-copy startup results](evidence/startups.json) distinguish these cases.

| Menu | Numbered issues with a passing startup | Notes |
| --- | ---: | --- |
| Nederlands | 58 | All five compilation discs. For 39 use the separate issue disc. |
| English | 26 | Plus Christmas. Only incomplete material for 12. Issue 55 also needs four files from 56. |
| Español | 32 | 1–32. Choose the complete pressing of 17. |
| Русский | 52 | 1024 × 768. Mixed English audio in 3 and 20. Damaged media in 16. |
| Português (Portugal) | 58 | Damaged media in 3. The spelling of the launcher differs in 33. |
| Português (Brasil) | 1 | Issue 3 only. |
| Italiano | 58 | Issue 28 restores its cursor module in memory. |
| Polski | 2 | Issues 1 and 2. |
| Ελληνικά | 46 | Six gaps through 52. Some recordings in 7 and 29 are damaged. |

The focused [original-player comparison](docs/retail.md) and [port checks](docs/validation.md) follow the playground letter game through feedback, three rounds, a puzzle reward and reload. All nine menus were exercised in Chrome. Most other issues have startup checks only. Further branches can encounter unsupported routines or damaged original files. Printers, optional extensions, separate Windows utilities and completion of the full series remain only partially covered. Native Windows and macOS gameplay have not been tested.

## Build and research

The browser and desktop hosts run the original Authorware interpreter, translated from x86 to WebAssembly at build time. The selected original media supply the issue program, data, speech, fonts, video and resources. No install to a Windows system is required.

- [Build a selected edition from an extracted disc](docs/source-restore.md)
- [Native compiler, addresses, coverage and unresolved code](docs/recompiler.md)
- [Web runtime and testing](docs/frontend.md) and [desktop build and Wine instructions](docs/desktop-builds.md)
- [Research guide](original-game-decompiled/LLM_GUIDE.md) and [release procedure](docs/publishing.md)

The original private research tree is preserved against a full SHA-256 manifest. The public source contains reviewed indexes, address maps, metadata and local restoration tools. Some original files, research databases and raw decompiler output contain third-party data or private records and require the matching local material. See the [restoration boundary](docs/source-restore.md). This project makes no grant of rights to original games or artwork. The [optional video decoder](source/web/codecs/NOTICE.txt) has its own license and corresponding source.
