# How to trace the original games

Read [the repository guide](../AGENTS.md) and [the full request](../docs/request.txt). Run commands from the rebuild directory. Keep source images, acquisition copies, the local analysis and the playable build separate. Older file labels and volume titles can disagree with the actual speech.

## Choose a release

1. Filter [inputs/releases.json](inputs/releases.json) by language and issue. Keep regional codes and individual releases distinct. The Dutch compilation is indexed from 483 through 540. Index 483 is Dutch issue 1. Index 351 is the intact individual Dutch issue 39. Indexes are tied to this inventory, so verify names and hashes when refreshing it.
2. Use `player_sha256` for the authored project and `root` for relative CD paths. `launch` may point to a separate wrapper. Use the same index in `issues/bindings.json.gz`. The native group key links into `native/`. Existence in the inventory does not imply a launch test passed.
3. Each line in `inputs/paths.jsonl.gz` is a JSON array containing project path, SHA-256, bytes and a list of release indexes. Empty membership denotes a file outside an issue directory. Resolve its bytes from `inputs/objects/<first two hex characters>/<full digest>`. The original path is metadata. Preserve mixed case and regional spelling. Use the original release directory for lookups and isolate writes.
4. Look up a program in [issues/activity-list.json](issues/activity-list.json) and then `issues/activities/<digest>.json.gz`. The latter links tree positions, expressions, media calls, decision fields and save paths. Inspect the numbered icon and its parent. Independent decision arms, transitions and navigation targets matter more than adjacent file offsets.

## Look inside issue 1

```sh
python3 -B tools/decompile/authorware/view.py 4c4550 --icon 4430 --bytecode
python3 -B tools/decompile/authorware/view.py 4c4550 --icon 4809 --properties
python3 -B tools/decompile/authorware/view.py 4c4550 --flow 4218
python3 -B tools/decompile/authorware/view.py 4c4550 --record 27
```

The first command locates icon 4430 in record 2675 at offset 68c hex. Its calculation is in record 2676. The call at decoded offset 1a06 takes three arguments to SubStr. A decoded record offset is different from the offset of its compressed bytes on disc. Use the project file's column definitions, `authorware/records/<digest>.json.gz`, the entry in [containers.json](authorware/containers.json) and [the interpreter guide](pe/interpreter.md). For media use `authorware/media/<digest>.json.gz` and the issue library resolution. The A5P beside issue 49 is a separate project. See [pairs.json](authorware/pairs.json).

## Look up native code

[The native inventory](index/native-inventory.json) retains all alternate names. [The batch table](index/pe-batch.json) maps PE digests to representative images using a narrower condition than simply matching the code section. For raw image-specific data consult `pe/tables/<first 16 hex characters>.json.gz`. Native addresses use the preferred PE virtual base. Do not mix them with RVAs or physical file offsets.

Use [lookup.tsv](native/lookup.tsv) for image and address, including later saved-project corrections and supplements. Check the indicated file and line, then verify the bytes in the listing. [handlers.tsv](native/handlers.tsv) indexes expression handler tokens and initialization instructions. For XCursor and the bundled installer use [the additional image map](native/packed/analysis-images.json). Treat any inferred boundary or type as provisional until confirmed against machine code. A 16-bit NE location uses selector and offset. See [the four manual reviews](ne/manual-recovery.md).

## Repeat the checks

- The input inventory comes from `tools/decompile/index/catalog.py`, followed by `families.py` and `objects.py`. The latter preserves original data and verifies each stored object, using a local reflink where available. Do not run these commands against a partial inventory.
- `pe_tables.py`, `imports.py` and `anomalies.py` reconstruct loader data, independently check import slots and compare suspect files with the original images. `strings.py` and `re-python tools/decompile/index/dispatch.py` recover player-specific symbol and function tables. `evidence.py` compares the retained local REA observations to the native exports.
- See `tools/decompile/ghidra/` for the Ghidra scripts. The original primary run used `python3 tools/decompile/ghidra/batch.py --index original-game-decompiled/index/pe-batch.json --workers 4`. Rebuilding preserves analysis settings and needs Ghidra 12.1.4, Python with pefile and Capstone, and GNU objdump. Use `tools/decompile/index/ne.py` separately. The saved Ghidra projects under this tree should not be edited in place.
- After the authored and ancillary exports, use `python3 tools/decompile/index/bindings.py`, `python3 tools/decompile/index/activities.py`, `python3 tools/decompile/index/matching.py`, `python3 tools/decompile/index/compare.py` and `python3 tools/decompile/index/verify.py`. The last command checks release, object, native, script and authored indexes together. Add `--manifest verify` for full byte verification.
