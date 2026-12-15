# Learning Land 1.1.1 runtime data

Choose a language, then an issue or edition. The browser reads the selected game from the hosted collection. Every [desktop download](desktop-builds.md) contains the whole collection for offline use. Players need no disc, installation of the original game or file picker. Guest mode skips the persistent save store.

## Edition map

Each release ID selects one player, its original virtual CD layout and its own save identity. The catalogue has 541 releases and 335 distinct language and issue combinations. The preferred pressing is the default for each combination. The English count includes the Christmas special. See [edition coverage](coverage.md) for missing regional issues and [repairs](repairs.md) for the precise donor IDs and mixed recordings.

| Locale | Releases | Preferred issues |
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

Dutch compilation IDs 483–540 correspond to issues 1–58. The five discs cover 1–15, 16–27, 28–38, 39–48 and 49–58. The preferred Dutch issue 39 is the standalone release 351. Compilation release 521 gets its damaged audio from 351. English issue 12, ID 475, retains the English program and uses a mixed soundtrack. Greek 7 and 29 also have foreign-language replacement clips.

## Build inputs for developers

Run these commands from the root of a fresh source checkout. Use Linux with a filesystem that supports large files and hard links, Python 3.11 or later, Node 24, WABT including `wasm-validate`, a C compiler and GNU coreutils. Keep the build tree private. Allow space for roughly 58 GB of verified objects, 40 GB of compression cache, 29 GB of packs, and additional compiler, validation and packaging outputs. Previously extracted media and desktop downloads need separate space. A filesystem with copy-on-write can reduce physical duplication.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install capstone==5.0.9 zstandard==0.25.0
python -B tools/public-source/check.py
python -B tools/public-source/prepare.py --list
```

The source projection contains the verified profile index. Building the entire playable collection requires the matching extracted editions or the complete object store from a [private research restoration](source-restore.md). Point `MEDIA` at the root of the extracted files. Repeat `--media` for additional directories in both commands below. The importer hashes file contents and ignores unrelated files. It expects ordinary directories and files. Extract archives, nested game folders and disc images before running it.

```sh
MEDIA=/path/to/extracted-collection
python -B tools/public-source/prepare.py --all --media "$MEDIA"
python -B tools/content/repair-inputs.py --media "$MEDIA"
export LEARNING_LAND_OBJECTS="$PWD/work/private/objects"
```

The first command using `--all` validates the research projection, writes `work/content/catalog.json` and `work/content/<id>.json`, imports all 477 original PE inputs, and expands the packed Italian issue 28 cursor for recompilation. The second command completes the object store with the audio, graphics, projects, libraries and other game files. It verifies existing files, reports missing digests and can resume after interruption. Passing `--check-only` to this second command validates availability without copying.

A developer with an independent complete restoration can avoid the second copy. In a fresh checkout set `MEDIA=/path/to/restore/original-game-decompiled/inputs/objects`, run the same `prepare.py --all --media "$MEDIA"` step, then `export LEARNING_LAND_OBJECTS="$MEDIA"`. This option reads the restored bytes directly. A research workspace that already contains verified `work/content` profiles, the expanded cursor and `original-game-decompiled/inputs/objects` can use the existing inputs with `LEARNING_LAND_OBJECTS` unset.

## Compile, repair and pack

Keep the same shell and environment throughout. The compiler builds native code once per compatible image family and links the proper player data and plug-ins per edition. See [native recompilation](recompiler.md).

```sh
python -B tools/recomp/collection.py --local-media --out work/recomp/all --jobs 4
node --expose-gc tools/recomp/check.mjs work/recomp/all
python -B tools/content/repair.py
python -B tools/content/repair-check.py --jobs 4
python -B tools/content/repair-audit.py --relink
```

In a complete research workspace with the default object directory, omit `--local-media`. The 38 replacement profiles under `work/oneclick/repairs/` override the original profile and module map only for their own IDs. Release 404 already has its four English issue 56 helpers in the base profile. The stager marks all 39 repairs. The original bindings and source files stay unchanged.

The release includes the block decoder in `source/web/codecs/blocks.wasm`. To rebuild that codec use `bash tools/packs/build.sh` with Zig 0.17.1 on the executable path or set `ZIG` to the Zig executable. The script verifies the Zstandard 1.5.7 archive by SHA-256. It reuses `work/oneclick/zstd/zstd-1.5.7.tar.gz` if available. The included AVI decoder has its own license notices.

```sh
python -B tools/packs/encode.py --jobs 12
python -B tools/packs/share.py 11
python -B tools/packs/assemble.py
python -B tools/packs/trim.py
python -B tools/content/repair-audit.py --relink --packs
python -B tools/packs/startup.py
```

1. `encode.py` confirms input SHA-256 while reading each object into independent blocks up to 128 KiB. It records frame lengths and positions in `work/oneclick/cache-v2/objects.jsonl`. The corresponding bytes are in `objects.pack`. Use a fresh cache when changing the codec or wire format. The encoder can resume with the same format.
2. `share.py 11` splits large players and Authorware files at boundaries determined by the content. Matching pieces share storage even at different file offsets. Consecutive pieces that always occur together form a single independently readable frame. The argument selects the boundary mask used for `shared11`.
3. `assemble.py` writes immutable SHA-256-named `.llp` packs and `work/oneclick/packs/index.json`. The `locations` table holds direct block sequences. The `shared` table reconstructs objects from shared extents. Use `trim.py` to remove unreferenced authoring folders, standalone source projects, editorial documents, archive subtrees and waveform caches. It repacks the affected volumes and retains shared frames used by any remaining file. The base cache and `full-index.json` are private build inputs. Ship only the files chosen by the stage manifest. The audit checks that the two sets are disjoint and together cover every needed object.
4. `startup.py` converts the measured cold-start byte reads in `tools/packs/boot.json.gz` into ranges for the current pack offsets. Each trace row records milliseconds, original object hash, first 128 KiB block and block count. The planner groups adjacent reads up to 1 MiB and writes `startup.json` and `ahead.json` for bounded initial and follow-up reads. Recompute these after changing the packs. A trace controls prefetching only. The original program still requests data and runs interactions live.

The frame tag selects plain Zstandard (0), reversible second differences plus Zstandard (1), or a lossless linear predictor and Rice-coded residuals (2). The encoder compares the two audio formats and keeps the shorter valid frame. Tag 2 includes checksums for both compressed payload and uncompressed bytes. The browser decoder uses at most 4 MiB of Wasm memory. The independent pre-sharing check reconstructed 218,524 object hashes from 562,169 frames and rejected 14,203 malformed inputs. The improved audio encoding saved 3,614,893,071 bytes before shared resource extraction.

The measured pack set maps 551,722 virtual paths totaling 126,215,836,364 logical bytes onto 218,524 distinct objects occupying 57,868,552,286 bytes before compression. Of those objects, 217,753 use direct blocks and 771 use shared extents. The 73 data packs occupy 29,012,962,230 bytes. The launcher, translated modules, profiles and platform shells add to the final size.

## Stage and verify

```sh
node tools/desktop/stage.mjs
stage=work/release/1.1.1
node tools/packs/verify.mjs "$stage" work/oneclick/verified.json
python -B tools/packs/probe.py "$stage" --out work/oneclick/probes --jobs 5
STAGED=1 PORT=8661 node tools/serve.mjs
```

Open the [local launcher](http://127.0.0.1:8661/) in a fresh browser profile. The server supplies cross-origin isolation headers and byte-range responses. The stager writes `runtime/` and `runtime.json` under the versioned directory. The website serves only `runtime/`. Desktop packages consume the same verified tree. Changing the compiled code, packs, profiles or shell requires staging and verification again.

The verifier reconstructs each original game object with the shipped decoder and checks its SHA-256, pack coverage and catalogue references. The probe starts the actual translated player for each edition for 68 virtual seconds and requires pack reads, visible frames, audio and no dialog. Add `--only 483 475 521` for a focused rerun. Startup does not certify every activity or physical printing. See the [focused checks](validation.md) and [desktop build procedure](desktop-builds.md).

## Virtual drives, saves and fonts

The mounted `D:\` drive exposes original file spelling and case-insensitive lookup. The virtual `C:\` drive supplies Windows directories, temporary files, fonts and authored save paths. The original program uses code page 1250 for Polish, 1251 for Russian, 1253 for Greek and 1252 elsewhere. The translated font module reads `LL_fonts.fdf` into temporary virtual files and GDI makes the fonts available in memory.

The save namespace combines language, issue and the original file-set identity. Exact mirrors can share progress. Distinct editions keep separate records. The browser stores game files in IndexedDB `learning-land-v1`. The desktop uses its own persistent application profile. Exit normally to let pending writes finish. Historical player saves, temporary files, credentials, disc containers and unrelated archives stay outside the runtime.

## Stage the HTTP layout

After building the desktop stage, use the same checkout and compression cache for the web server. The separate range layout keeps large reads sequential over HTTP. [Storage measurements](storage.md) describe the trade-off.

```sh
python -B tools/packs/web.py
python -B tools/packs/trim.py --web
python -B tools/packs/startup.py --web
node tools/desktop/stage.mjs --web
stage=work/release/1.1.1-web
node tools/packs/compare.mjs work/release/1.1.1 "$stage"
node tools/packs/verify.mjs "$stage" work/oneclick/web-verified.json
python -B tools/packs/probe.py "$stage" --out work/oneclick/web-probe
STAGED=1 STAGED_WEB=1 CACHE=1 PORT=8664 node tools/serve.mjs
```

Deploy this stage’s runtime directory to the game website. The comparison checks the revision, identical code, launcher, metadata, paths, lengths, original digests and save identities across both layouts. The two independent verifier runs must validate the reconstructed bytes as well.
