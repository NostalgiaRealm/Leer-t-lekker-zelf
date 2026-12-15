# Runtime media, profiles and saves

## Playing from an original copy

1. Choose the spoken language and issue in the launcher. If several editions appear, select the one matching your disc or extracted folder. The star marks the preferred copy. A compilation disc may contain several issues. Choose the issue first.
2. Select a folder containing the complete issue tree, or choose the ISO or BIN image. For a BIN/CUE set, select the BIN containing the ISO9660 data track. The reader accepts 2048-byte ISO blocks and 2352-byte raw mode 1 or 2 sectors with a data track at the start. It uses Joliet when available. For MDF, NRG, a multi-track dump, or a ZIP, RAR or 7z archive, first extract the issue files and select the folder.
3. Wait for verification to finish. A mismatched file name, size or digest prevents import. Check the edition and the folder structure if a mismatch appears. A damaged or incomplete copy remains marked as such. Matching an incomplete release cannot supply its missing speech.
4. Start the issue. Media stay on the device. Keep the files available and unchanged while playing. Pick them again after reloading the launcher. To play without loading or keeping saved progress, enable guest mode before starting.

The supplied Dutch compilation spans issues 1–15, 16–27, 28–38, 39–48 and 49–58. Dutch issue 39 defaults to the intact standalone CD, release 351. If using the fourth compilation disc, select its separate edition of issue 39, which retains the original damage.

The public runtime contains translated Wasm instructions, file manifests and the media import code. It omits the original disc objects. A release must have verified media before its program and resources can load. The local development server has a separate loopback-only object reader for a private checkout.

## Coverage

| Locale | Catalogued releases | Preferred issues |
| --- | ---: | ---: |
| Dutch | 115 | 58 |
| Italian | 65 | 58 |
| Portuguese, Portugal | 74 | 58 |
| Russian | 53 | 52 |
| Greek | 46 | 46 |
| Spanish | 140 | 32 |
| English | 45 | 28 |
| Polish | 2 | 2 |
| Portuguese, Brazil | 1 | 1 |
| Total | 541 | 335 |

The English count includes the Christmas special. Each preferred issue represents a distinct language and issue pair. Variants remain listed. The runtime catalog records 506 indexed releases, 31 partial releases and 4 needing review. The extra partial flag reflects the missing helpers in English 55. Sixteen entries are inventory-only after startup failures. These are IDs 76, 92, 96, 104, 315 and 472–482. Each points to an alternative for that issue except English 12, for which the single surviving loose copy lacks required media. The other 525 entries are selectable. This flag does not certify gameplay.

The private profile generator counted 544,134 mounted CD paths, 221,104 distinct object hashes and 3,241 authored activity branch entries across these releases. Their logical size is 124,744,825,674 bytes, including shared content multiple times and the four helper references for English 55. It excludes 192 entries such as historical player saves, registration files, system metadata, unrelated compressed archives and an original backup data file.

## Verification and mounting

Run these checks in a private checkout with the verified input tree available. Use Node 24, Python 3 and Chrome. Set `CHROME_BIN` if needed.

```sh
python3 tools/content/build.py --check-objects
node tools/content/check.mjs --discs --english55 --regions
node tools/content/font-check.mjs
node tools/content/browser-test.mjs --fonts
node tools/desktop/stage.mjs
node tools/content/browser-test.mjs --staged --xcursor
```

The font and staging commands require a linked build under `work/recomp/all/`. The image checks use the five available compilation images under `work/nl/iso/` and the separate Dutch 39 BIN. The general checks mount all 541 releases, compare each profile with its paths and object sizes, probe the player header lazily, and check case handling, ANSI round trips, read-only media and save isolation. The image tests verified all 58 Dutch compilation entries and the separate intact 39 using the same importer as the launcher. The regional tests verified 16,836 paths from 17 first and last numeric issues in the nine locales, using extracted folders plus eight matching ISO or BIN images. These checks cover file identity and mapping. Actual gameplay results belong in the separate validation records.

`work/content/catalog.json` lists all releases. A profile at `work/content/<id>.json` supplies its CD paths, exact player, save paths, activity labels and source hashes. `tools/content/build.py` joins the original inventory, issue bindings, activities and object index. It checks full SHA-256 for files over 4 MiB while generating block hashes. Smaller files use the digest from the verified index. The interactive importer checks small files individually and verifies each 4 MiB block of large files with WebCrypto. It resolves the player directory first and bounds batches at eight simultaneous files and 8 MiB of pending read data. Records for equal digests share the verified copy.

`source/content/browser.js` passes verified local Blob slices to the game worker. `prepareBrowserRelease` prepares the persistent store, and the returned mount callback supplies synchronous reads to the translated game. `source/content/node.js` implements the same interface with file descriptors. Both use a shared per-release cache of 96 blocks of 128 KiB, at most 12 MiB. The Chrome worker probe checked a real player data signature through a local Blob and a private loopback HTTP 206 response. A repeated read hit the cache without another request. Launcher styles, video/audio buffers and WebAssembly memory are separate allocations.

The virtual CD is read-only drive `D:\`. It preserves original file spelling for directory enumeration and performs case-insensitive lookup. Windows code pages are 1250 for Polish, 1251 for Russian, 1253 for Greek and 1252 for the other editions. The virtual `C:\` drive supplies Windows, system, font, temporary and authored save directories. It never writes to the original disc image or installation.

## Local module restoration

The build-time linker generates translated Wasm once per executable family. Before release, `tools/desktop/stage.mjs` zeroes every active Wasm data segment, stores offset tables and precomputed import and relocation addresses, and replaces every inline PE resource difference with an address and length. It verifies the complete canonical bytes after restoring each template from its matching original. It separately checks every alternate resource range and resulting segment against compiler output. Two executable variants need their own resource section lengths.

At launch, `source/content/restore.js` copies verified local bytes into the designated data ranges before the browser compiles each Wasm module. It applies the already recorded import addresses and relocations. All x86 translation happened at build time. Original Authorware overlays remain on the virtual CD and load on demand. No player PE, original CD objects or extracted fonts are part of the deployable runtime. The optional AV decoder and its license notices are separate.

Italian issue 28 has a packed cursor plug-in. The importer verifies its 43,008 original bytes, expands it in memory and checks the 99,840-byte result against the expected SHA-256 before making it available to the translated module. The original file remains on the virtual CD. The Chrome worker test recovered the same 230,012-byte Wasm module as the private compiler build.

Four release manifests identify an extra file for a specific optional module. If that module is loaded, the importer needs the exact matching supplementary file. Choose a directory containing the issue tree and the supplementary file under its own name, outside the original issue path. The original file remains untouched. Choosing an intact variant is simpler when offered.

| ID | Issue | Supplement |
| ---: | --- | --- |
| 96, 104 | Portuguese 20, 27 | Intact `TMS_MP.DLL` |
| 315 | English 3 | Intact `a4vfw32.xmo`, damaged player remains disabled |
| 395 | Spanish 24 | Intact `wmfview.x32` |

## Saves and fonts

The save namespace combines language, issue and the SHA-256 identity of the complete original file set. Exact mirrors can share a save. Other issues and variants remain separate. Only valid authored `C:\` save paths persist. Guest mode opens no save store. Temporary resources, installer files and scratch writes are discarded on close. Browser storage uses IndexedDB `learning-land-v1`, with preferences in the local origin. Normal exit waits for queued writes. A direct Node mount can specify `saveDir` or use the default `learning-land/saves` under `XDG_DATA_HOME` or `~/.local/share`. The desktop shell has its own persistent application profile.

The game’s translated `MFONT.U32` reads `LL_fonts.fdf` and creates temporary files on virtual drive C. GDI exposes only the resulting in-memory font resources. The Chrome test loaded the regular and bold faces and measured distinct text widths in an OffscreenCanvas, then removed them and verified the fallback widths. Node checks installation metadata and native callback results without rendering the font. The profiles contain 505 copies of the font archive and 536 copies of the module, with 504 releases carrying both. Missing fonts use the available system fallback. The port does not run a font installer on the host.

Progress and diagnostics from these checks stay in `work/content/`. Relevant files include `checks.json`, `disc-checks.json`, `fonts.json` and `staged-checks.json`.

## English issue 55

The recovered disc lacks four runtime helpers. Select the English issue 55 and 56 ISO images together, in either order. Alternatively select a folder containing both extracted issues. The importer takes `COVER.U32`, `Mfont.u32`, `a4vfw32.xmo` and `a5vfw32.xmo` by exact digest from release 405. These 129,536 bytes are additional virtual entries tagged `donor: 405` in the release 404 profile. The original data remain unchanged. The importer accepts the ISO9660 underscore spellings of spaces and ampersands only with matching digests.

The two-image test found precisely these four missing files on 55 alone, then verified all 1,205 paths and 1,188 unique objects in either image order. Use this control to repeat the incomplete startup, then launch with the verified helpers.

```sh
LEARNING_LAND_UNSUPPLEMENTED=1 node tools/run-headless.mjs --release 404 --seconds 24 --trace files,audio --out work/content/en55/control --disable COVER.U32,MFONT.U32,A4VFW32.XMO,A5VFW32.XMO
node tools/run-headless.mjs --release 404 --seconds 65 --shots 10,30,55 --trace files,audio --out work/content/en55/fixed
```

The control reached an Authorware user-code error and produced one changed frame in 24 seconds. The supplemented player reached the name-entry screen. Its captured PCM contained the complete samples for nine English disc clips, from `L55_0020.wav` through `L55_0048.wav`. This check covers startup and speech only.
