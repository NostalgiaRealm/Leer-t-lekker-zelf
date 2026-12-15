# Restored runtime dependencies

The 541 editions retain their own launcher IDs, titles, language labels and save namespaces. The build supplies missing files from the verified collection. It leaves the original research inventory, damaged files and frozen hashes intact.

**Three repairs change the language of specific recordings.**

- English issue 12, ID 475, keeps its English program, pictures and printing templates. Its loose upload had no Audio or Xtras folder. Of 961 supplied WAV files, 285 come from English discs, 669 from Dutch issue 12 and seven from Greek issue 12. The English name prompts include the shared Sue tutorial. The garage introduction and most activity dialogue use other languages. This is a mixed-language restoration.
- Greek issue 29, ID 0, has 28 recordings affected by blank physical sectors. Another Greek issue supplied 20 common recordings. Spanish issue 29 supplied the five damaged Funstation cues and three hub cues.
- Greek issue 7, ID 204, has an entirely blank `S07_0460.WAV`. Dutch issue 7 supplied the corresponding cue. Some other original clips already mix languages.

These counts describe the files available to the player. A given session uses only some of them. The original Russian issue 3 also includes English dialogue. Its repair only adds printing components.

## What changed

The numbers in the table are zero-based release IDs from the collection manifest. Each ID on the left uses the corresponding ID on the right, in order, unless a single source serves several copies.

| Runtime releases | Source releases | Change |
| --- | --- | --- |
| 76, 92 | 61 | Complete both Spanish issue 17 uploads with matching disc files |
| 44, 79, 80, 86, 96, 104, 111, 112 | 422, 423, 424, 426, 433, 440, 410, 413 | Recover Portuguese editions from complete copies, including the truncated issue 20 and 27 runtimes |
| 315 | 253 | Restore the English issue 3 player, 55 WAVs and four supporting files |
| 472, 473, 474, 477, 478, 479, 480, 481, 482 | 254, 246, 259, 248, 249, 314, 253, 316, 11 | Complete loose English releases with files from identical-player copies of the same issues |
| 475 | 259, 246, 247, 494, 209 | Add 65 compatible English Xtras files and the mixed soundtrack described above |
| 476 | 259, 247 | Add 65 compatible English Xtras files and 855 English issue 13 recordings |
| 521 | 351 | Restore all 95 damaged Dutch issue 39 recordings and a missing animated GIF module from the standalone disc |
| 0, 204 | 213 and 42 for ID 0, 489 for ID 204 | Recover damaged Greek recordings as described above |
| 276, 401 | 270, 300 | Restore two Russian catalogue cues and one issue 40 recording |
| 409, 416 | 417 | Restore one shared Portuguese recording in each copy of issue 3 |
| 395 | 68 | Replace the damaged Spanish issue 24 WMF viewer with the verified intact module |
| 34, 122, 391, 392 | 65 | Supply the three missing Spanish issue 21 print modules |
| 381, 262, 263, 264 | 266 | Supply compatible Russian print modules to issues 1–4 |

Only ID 315 changes player bytes. The recovered English issue 3 player includes all six activity branches. The 475 and 476 players retain their own overlays. Both share the original issue 11 native interpreter and matching core DLL bytes. The Dutch Funstation recordings use `F12_` where the English script requests `F11_`. The profile aliases these paths while retaining the complete original recording bytes. Each extra print module retains its existing translated image. Its function-table offset, imports, dependencies and exception metadata are checked against the ordinary linker.

The earlier English issue 55 repair remains part of the base profile builder. ID 404 uses the four runtime components present in issue 56, ID 405.

## Build and verification

Run from the collection root after generating `work/content` and `work/recomp/all`. The build requires the full verified object store, normally `original-game-decompiled/inputs/objects`. The optional `LEARNING_LAND_OBJECTS` environment variable selects another copy of that store. This is a build-time input. Runtime selections use the bundled data.

```sh
python3 -B tools/content/repair.py
python3 -B tools/content/repair-check.py --jobs 4
python3 -B tools/content/repair-audit.py --relink
```

Run the repair generator before encoding and assembling the game packs. After assembly use `python3 -B tools/content/repair-audit.py --relink --packs`. The two optional checks use the same Python Capstone and Zstandard modules as the compiler and encoder.

The generator writes `work/oneclick/repairs/`. Its `content/` and `recomp/` directories contain the 38 replacement profiles and module bindings. Each entry in `repairs.json` reports the source IDs, changed file counts, player digests and launcher note. Each `provenance/<id>.json` maps a changed virtual path to its original source path and digest, plus the old digest for replacements. The digest list in `tools/content/repair_hashes.py` is checked against the two detailed damage reports when present.

- The generator checked the sizes and SHA-256 digests of 25,543 distinct files totaling 7,002,037,536 bytes. Across profiles there are 12,441 additions and 205 replacements. The same bytes can serve many entries.
- The private headless check ran all 38 repaired copies for 68 virtual seconds apiece. All produced nonempty audio and at least 91 distinct palette indices at the last frame. No test encountered a dialog or a failed direct WAV lookup in the Audio directory. The 38 include the 16 previously blocked starts and Dutch compilation issue 39.
- A second run of English issue 12 entered a name, chose the rocket badge, saved a 51-byte first slot and reached the original garage hub. It resolved 29 distinct WAV names by 150 seconds. The static check resolves all 1,099 numeric voice sites to 736 distinct names for the issue 12 program, and 988 sites to 678 names for the retained issue 13 program. Static name matching does not establish that every branch plays or every translated phrase fits the exact context.
- The binding audit covers 541 profiles, 335 language and issue keys, 25,720 linked native module records and 2,011 authored module groups. It checks all required digests against the direct and shared pack tables. Its two remaining authored library exceptions are an unused zero target in Italian issue 15 and the `PG87` sound icon 7266 in Italian issue 58. These are internal library links. Neither identifies a missing disc file with a verified direct replacement. Playback of that individual Italian cue remains unconfirmed.

The generated evidence under `validation/` includes `startups.json`, `login.json`, `login.png` and `audit.json`. These checks cover restored file selection and startup. They do not prove physical printing or completion of every activity.
