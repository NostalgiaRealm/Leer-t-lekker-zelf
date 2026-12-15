# Restore and build from local media

Use the first procedure to build the launcher from a fresh release checkout. The second procedure is for custodians verifying the original research archive. Playing an edition requires the matching disc or extracted game folder. No step downloads game data or sends local files anywhere.

## Build one edition

Run in a fresh Linux checkout. Use Python 3.11 or later with assertions enabled, Node.js 24 and WABT with `wasm-validate` on PATH. The verification machine used Python 3.12.13 with Capstone 5.0.9 for compilation, Python 3.15.2 for the archival checks, Node.js 24.13.1 and WABT 1.0.42. Set up an isolated environment and inspect the release list.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install capstone==5.0.9
python -B tools/public-source/check.py
python -B tools/public-source/prepare.py --list
```

The first column is a release index. Language, issue, title, edition and player digest distinguish copies. The five Dutch compilation discs use release indexes 483 through 540. Index 483 is Dutch issue 1, `In de speeltuin`. The intact individual Dutch issue 39 has index 351. Keep your original disc read-only. Point `--media` at the mounted or extracted game folder. For example, on a machine with 7-Zip, unpack a copy of Dutch compilation disc 1 first.

```sh
7z x "/path/to/disc-1.iso" -owork/disc-1
python -B tools/public-source/prepare.py --release 483 --media work/disc-1/1
python -B tools/recomp/collection.py --local-media --jobs 4
node --expose-gc tools/recomp/check.mjs
LEARNING_LAND_OBJECTS=work/private/objects node tools/desktop/stage.mjs
```

The final command writes `work/release/<package-version>/runtime/`. To test that package locally, use the staged server with cross-origin isolation headers, then open the [local issue 1 page](http://127.0.0.1:8661/?release=483). Select the original issue folder or compatible image in the launcher. Keep the media accessible while playing.

```sh
STAGED=1 PORT=8661 node tools/serve.mjs
```

The import reads local files by length and SHA-256. A renamed file can match. A different pressing with the same title might have a different player digest. An unsuccessful import reports missing hashes and lengths. It never substitutes an unverified binary. Repeat `--media` for additional folders and `--release` for other indexes in the same import. A new selection requires a new working directory. Keep `work/` private. It contains executable copies and Wasm data sections before staging.

The profile index under `tools/public-source/profiles.jsonl.gz` contains release labels, file names, digests, large-file block hashes and bindings. It omits file bodies and historical save files. The first JSON line describes the catalogue. The next 541 lines are the individual profiles. The importer validates the complete decompressed index and extracts selected entries to `work/content`. The build looks up native files under `work/private/objects/<prefix>/<sha256>`. Runtime media remain on the player's own device.

## Multiple discs and the full collection

Use the same commands with `--all` in place of individual release indexes to build all 541 sets. This requires 477 exact native input files spanning 13,179,196,795 bytes. Supply only game folders. The importer walks them recursively and rejects symbolic links. An owner with one edition can compile the original local player even when its analysis representative was a different disc in the same verified code family.

For Italian issue 28 the [local decoder](../source/host/xcursor.js) reads the original Xtra and recreates the exact 99,840-byte private analysis image. The source importer uses Node and verifies the result. The browser does the same conversion in memory when the player supplies the original disc. No separate cursor download is required.

```sh
python -B tools/public-source/prepare.py --all --media "/path/to/extracted-editions"
```

Use this command in place of the single-issue preparation, followed by the same compiler, check and stage commands. Some incomplete copies have explicit companion requirements.

| Release | Matching local input |
| --- | --- |
| 404, English 55 | Include English 56, release 405, as another `--media` folder. Its COVER, MFONT, A4VFW32 and A5VFW32 files are missing on the issue 55 copy. |
| 395, Spanish 24 | An intact WMFVIEW.X32 with digest beginning `11b4650f290b4e7a`, available on release 1 |
| 159, Italian 28 | The original XCursor Xtra. The verified expansion is under `work/ghidra/packed/d2ec62089c28968d/xcursor.analysis.bin`. |
| 96 and 104, Portuguese 20 and 27 | Intact TMS_MP.DLL beginning `2cb577ef95dc3c73` for analysis |
| 315, damaged English 3 | Intact A4VFW32 beginning `9afaed5f4fa0b6bf` for analysis |

The importer checks all 64 hexadecimal digits. The runtime can request supplemental files as well. A valid compiler input does not establish that all game content exists. Known startup failures remain visible as unavailable. Use an intact copy where available.

## Restore exact private research

The frozen [manifest](../original-game-decompiled/manifest.sha256.gz) maps every research path to its byte length and SHA-256. Its own pinned SHA-256 is `bf4ca1b599a2853f9ea8c9ce352a907a7bbdc7e21ccb9e578871b539293fbcc5`. The freeze has 236,077 entries totalling 85,434,689,120 bytes, plus the 10,412,025-byte manifest. The tagged source procedure includes 4,742 explicitly reviewed members totalling 261,987,778 bytes including this manifest. They include guides, native address and call indexes, import and resource maps, activity tables, interpreter references, verification records and the locally authored analysis tools alongside the tree.

The remaining 231,336 files stay private. These include the 222,528 original objects, original path ledger, authored programs with registration arguments, saved Ghidra databases and logs, seeds, unreviewed code and script exports, historical user records and proprietary material. The [research README](../original-game-decompiled/README.md) describes the **complete local tree**. Some links and analysis commands there require those private files. A manifest is a means of verification. Original media alone cannot recreate byte-identical tool databases, timestamps or logs. Preserve the private research copy separately. The public compiler does not need that copy.

To combine an independent source checkout with the private research, point `--private` directly at the private `original-game-decompiled` directory. The output must be a fresh private destination. Allow around 86 GB plus filesystem overhead where copy-on-write is unavailable.

```sh
python -B tools/public-source/restore.py plan
python -B tools/public-source/restore.py verify-public
python -B tools/public-source/restore.py restore \
  --private "/path/to/private/original-game-decompiled" \
  --dest "/path/to/independent-private-restore"
python -B tools/public-source/restore.py verify \
  --checkout "/path/to/independent-private-restore"
```

The restore validates the public directory first. It copies into a temporary directory, using independent copy-on-write files where supported, and checks every output twice before renaming the directory. It rejects missing members, unexpected files, symlinks, case collisions, wrong lengths and digest changes. Pass `--media` one or more times to the restore command to supply **all** original objects from a separate extracted private corpus. A subset of retail discs cannot satisfy that archival check. The independent build procedure above accepts subsets.

All 152 files over 64 MiB belong to the private object store. The optional offline transfer method adapts the 64 MiB piece format from A2 Racer 4. Split only in a private environment.

```sh
python -B tools/public-source/restore.py split \
  --checkout "/path/to/private" --dest "/path/to/private-parts"
python -B tools/public-source/restore.py restore \
  --private "/path/to/private/original-game-decompiled" \
  --parts "/path/to/private-parts" --dest "/path/to/another-private-restore"
```

Each directory is named by the full object digest. The local `parts.json` contains ordered piece hashes. The restore checks every piece, the exact member set and the complete object against the original freeze. Never put these parts in a release checkout, website or game package.

## Prepare and verify a source release

From the complete private development workspace, export into a separate directory. Keep the reviewed paths in [policy.py](../tools/public-source/policy.py) pinned to the frozen manifest. Review any new tool files before changing [TOOLS.txt](../tools/public-source/TOOLS.txt). A changed freeze requires a fresh review and matching pins. Source extraction requires the private registration review and the verified CD metadata generated by `tools/content/build.py`.

```sh
python3 -B tools/public-source/restore.py verify
python3 -B tools/public-source/export.py --checkout work/public-export
python3 -B tools/public-source/check.py --checkout work/public-export
```

Stage only this projection together with the other reviewed source files. Keep downloads, private research, personal profiles, Wine prefixes, machine-specific paths, credentials, temporary files and unstripped binaries outside the source checkout. The release checker covers `original-game-decompiled/`, `tools/{decompile,recomp,public-source}/` and these two build guides. Other project files require their own release review. From the prepared repository after staging and before tagging, run the first check. Verify a clean checkout and each host-generated source archive separately when available.

```sh
python3 -B tools/public-source/check.py --index
python3 -B tools/public-source/check.py --archive "/path/to/github-source.zip" \
  --archive "/path/to/gitlab-source.tar.gz"
```

The Git check compares tracked paths, identifies ignored tracked files, checks cached export attributes and refuses unstaged changes in scope. Archive verification streams the contents without extraction. It compares paths, sizes and digests against the checkout and rejects extra files in scope. The tagged source archives carry the reviewed tree and restoration method. No standalone research archive is a public release asset.

## Local verification on 15 December 2026

A full restoration from the reviewed projection and preserved private files matched all 236,078 files including the compressed manifest. A 67,197,438-byte object reassembled correctly from two parts and a same-size modification to one part was rejected. Three single-edition builds used only their corresponding media folders. Dutch 1 and 2, indexes 483 and 484, exercised a canonical player, a different local player from the same family and a separate utility image. Italian 28, index 159, restored its cursor from the original 43,008-byte Xtra. All three builds passed WebAssembly validation, linkage checks and runtime data removal. The staged loopback server returned same-origin opener and require-corp embedder policies for the launcher, worker and Dutch issue 1 metadata.

A separate full build used only the reviewed projection, source tools and 477 PE files extracted from the original media. It regenerated the cursor image. All 126 translated binaries, code and address maps, 541 primary and 436 auxiliary metadata files, process checks and link summaries were byte-identical to the research build. See [the compiler audit](recompiler.md) for what these checks establish and what remains uncertain.
