# Authorware program recovery

Start with [the input index](containers.json). Choose an executable, project or library by `sources[].path` or by issue and language. The full SHA-256 identifies its record directory, project and media analysis. Files shared across releases have one analysis and multiple source paths. An issue can contain several programs.

This is static analysis. It preserves the authored instructions, control links and original input addresses. Readable expressions are reconstructed pseudocode. Only the optional token streams carry editable-source information. Whether a branch runs, what a plug-in draws and how a particular release behaves require the original player and separate runtime checks.

## Read a program

Run from the collection project root with Python 3.10 or later. Each prefix below selects exactly one SHA-256. The examples use locally restored analysis and extracted media.

```sh
aw=tools/decompile/authorware
python3 -B "$aw/view.py" 4c4550
python3 -B "$aw/view.py" 4c4550 --icon 4430 --bytecode
python3 -B "$aw/view.py" 4c4550 --flow 4218
python3 -B "$aw/view.py" 2b0866 --icon 8 --tokens
python3 -B "$aw/view.py" 2b0866 --icon 13 --tokens --bytecode
python3 -B "$aw/view.py" cf0d2fe --icon 2257 --bytecode
python3 -B "$aw/view.py" 4c4550 --record 27
python3 -B "$aw/view.py" 4c4550 --sound 60
```

`--flow` walks descendants in structural order. It includes both framework branches and avoids cycles. `--properties` also shows non-script fields. `--bytecode` prints decoded-record offsets, both raw words, instruction labels and operands. `--record` emits a decoded record after checking the original file and record hashes. `--sound` joins the original pieces and wraps bare PCM samples in a WAVE header. Both commands write under `work/authorware/extracted/<sha256>/`. A negative sound ID refers to a separate descriptor.

For Dutch issue 1 the 25,521,560-byte executable has the SHA-256 prefix `4c4550`. Its raw PE sections end at file offset `0x161400`, where the PCRS package starts. The 6,088 directory entries contain 9,007 occupied icons and 8,318 expression fields with 48,534 instructions. Of those fields, 901 also retain editable tokens. All 9,007 nodes are reachable structurally. See [the interpreter trace](../pe/interpreter.md) for native calls.

For example, the calculation titled `Letter1` is icon 4430 at header record 2675 offset `0x68c`. In decoded property record 2676 the expression starts at `0x19ba` and the instructions span `[0x19f6,0x1a3a)`. The decoder resolves the two nested calls against this player's resource table.

```text
MU_Letter1 := LowerCase(SubStr(MU_CardPicked, 1, 1))
MU_LetterLog := ((MU_LetterLog ^ MU_Letter1) ^ "|")
```

The operator `^` concatenates strings. The first call at `2676+0x1a06` has words `000e 0018`. Reading the pair at expression offset `0x18` yields three arguments and function `0x7924`, `SubStr`. The next instruction at `2676+0x1a0a` calls `LowerCase` with the result.

## Reproduce the analysis

Use the [Dutch and regional inventory](../../docs/edition-inventory.json), `docs/dutch-files.jsonl.gz`, `docs/edition-files.jsonl.gz` and the extracted paths in `containers.json`. The [tools](../../tools/decompile/authorware/) use Python's standard library. The PE indexing step [strings.py](../../tools/decompile/index/strings.py) supplies `../pe/builtins.json` and `../pe/system-variables.json` from the analyzed PE resources. The following commands assume those two files are present.

```sh
set -e
aw=tools/decompile/authorware
python3 -B "$aw/containers.py" --jobs 6
python3 -B "$aw/correspondence.py"
python3 -B "$aw/recover.py" --jobs 6
python3 -B "$aw/media.py" --jobs 6
python3 -B "$aw/sites.py"
python3 -B "$aw/pairs.py"
python3 -B "$aw/exceptions.py"
python3 -B "$aw/titles.py"
python3 -B "$aw/verify.py" --jobs 6
python3 -B "$aw/test_recovery.py" -v
```

The first step streams records from one input at a time per worker. It caches the small structural records in `work/authorware/decoded/` for reuse. A complete run reads tens of gigabytes. Lower `--jobs` to reduce peak memory. `recover.py --select PREFIX` or `media.py --select PREFIX` only refreshes selected outputs. Global summaries require a full run. Use `recover.py --resume` only for an interrupted run with unchanged inputs, decoder and symbol tables.

The private recovery includes the original bytes and text of registration calls. `sites.py` writes the 659 call coordinates across 233 files to `work/authorware/registration.json` without argument values. `view.py` suppresses registration-related expressions in its script listing. Raw records, full projects, player overlays and extracted material still need the collection's publication exclusions and local restoration procedure. No launcher or game was executed by these tools.

## Coverage and validation

The input scan covers 1,719 paths with the executable and Authorware extensions selected by `containers.manifest`. Six distinct non-Authorware inputs lack the required overlay. Of the original paths, 1,284 contain Authorware, comprising 827 distinct SHA-256 values.

| Package | Files | Directory |
| --- | ---: | --- |
| PCRS packaged player | 355 | 338 compact and 17 full |
| ACRS authoring project | 38 | Full |
| ALIB authoring library | 140 | Full |
| PLIB packaged library | 294 | Compact |

[Verification](verification.json) checked the manifest and all 1,284 source hashes, header bytes and immediate control links. It reread available icon and property pages, compared 6,998,396 field locations and checked all 197,238,061 bytes of the recovered expressions. Record inflation and hashing occur during the initial directory scan. The verification pass rereads the structural pages and checks that every readable picture has an entry in the media analysis.

| Quantity | Observed |
| --- | ---: |
| Indexed records | 2,195,569 |
| Records passing range, inflation where needed and size checks | 2,195,277 |
| Decoded bytes in those records | 41,702,017,812 |
| Occupied or reserved icon headers | 4,302,335 |
| Icons with an available property page | 4,302,228 |
| Structurally reached icons | 4,302,065 |
| Authored expression fields | 3,503,078 |
| Distinct byte streams counted separately per container | 559,587 |
| Instructions, including terminators, by field occurrence | 22,096,496 |
| Fields with retained tokens | 587,082 |
| Fields lifted to readable expressions | 3,503,073 |
| Fields retained as labelled stack instructions | 5 |

[Totals](stats.json) and [per-input counts](report.json.gz) include symbol resolutions, opcodes, property tags and warnings. No referenced function or variable lacks an identified source, apart from the deliberately anonymous variable described below. No unhandled editable token marker was encountered. These checks cover encoding and structural consistency. They cannot establish semantic equivalence of the reconstructed expressions.

## Finding a byte

- `records/<sha256>.json.gz` stores `columns` and `records` arrays. Offsets in this file are absolute input-file offsets. SHA-256 values on rows cover decoded bytes. Null indicates unavailable data. `unmapped` records spans outside the checked header, index and readable payloads, with an offset, length and SHA-256. They include failed record regions. `overlap` compares successfully mapped spans.
- `projects/<sha256>.json.gz` supplies named column lists for `icons`, each icon's `fields` and the `links` dictionary. The icon ID is the first column, independent of array position. `pages[id // 256]` lists header, property and two optional auxiliary record IDs. `header_offset` addresses bytes in the decoded header record. `property_offset + field.offset` addresses the field value in the decoded property record. The four-byte field header precedes that value. Compressed bytes require inflation before using these offsets.
- A tag from 1000 through 2999 identifies a script field. Its value is a zero-based index into `expressions` in that same project. `code` is the complete field value in hex. `pc` and `end` are byte offsets from the expression start, with `end` exclusive. The address of instruction `j` in a decoded property record is `property_offset + field.offset + pc + 4*j`. The two words are little-endian opcode and operand.
- `media/<sha256>.json.gz` stores record IDs, offsets and decoded command fields for pictures, animations, bitmaps and sound. [Plug-in sites](plugins.json) join the 137 Flash and 60 animated GIF icons to their property and media records, external filename expressions and original offsets. A compressed record's stored and decoded byte counts can differ. The exact stored length is in the record directory.

## Recovered structure

A standalone package starts at zero. In a player the start is the maximum raw PE section end. The package tag is followed by its bytewise complement. The directory uses absolute offsets. The 30-byte full entry supplies the ID, type, stored size, decoded size and storage flags. A 10-byte packed entry uses its one-based row number as ID. A compressed packed entry ends at the next nonempty data offset or the declared package end. `read_record` checks bounds, zlib completion, lack of trailing bytes in the compressed span and exact decoded length.

Record 1 is 606 little-endian words. Word 0 gives capacity, word 2 points to the caption pool and word 4 to per-icon attributes. An attribute shifted right by eight can reference the alternate name pool at word 9. Words 5 and 6 locate the 16-byte link table and name pool. Word 10 holds variable names, 11 author notes, 13 import aliases, 15 plug-in names, 16 module references, 17 external names, 28 the caption hash cache and 36 library references. Module and library entries sometimes retain an authoring path of length `u32(+8)` starting at `+12`. This is separate in `author_paths`. Lookup names begin at `+16+length` and include relative names and shorter aliases. A development path alone does not establish a dependency at runtime.

Starting at word 94, each four-word page entry covers 256 icon slots. The type 36 directory has 257 16-bit offsets. The type 37 property page has 257 32-bit offsets. Types 38 and 39 have addresses in `pages` and `records` but their remaining semantics are unresolved. With `w` the first 32 bits of an icon header, the type is `w >> 28` and the caption offset is `(w & 0x000fffff) | ((w & 0xc00000) >> 2)`. Words at byte offsets 4, 6 and 8 give parent, next sibling and first child. The lower nibble of byte 3 selects a variable, sometimes unaligned, body offset. [The reader](../../tools/decompile/authorware/recover.py) retains the full header.

Type 12 has two extra framework branch heads. Type 13 includes a navigation target or a special action. The index resolves 484,306 ordinary navigation targets and preserves 51 special cases in the headers. Types 1, 4 and 14 may own a direct picture or plug-in record. Types 1, 9 and 10 may refer to a linked display, movie or sound. Root 1 is the main flow used in structural comparisons. Separate roots, including hidden library content, stay in the project. Reserved root roles and some special navigation actions remain inferred.

Properties have a two-byte tag and length, followed by the value padded to even alignment. Zero ends the list. Tag 35 stores an owner, flags and a list of record IDs. Tags 5 and 75 can hold signed coordinate pairs, 10, 22, 63, 64 and 74 can hold text, and 11 and 12 hold word arrays. Remaining non-script values are kept as hex if their layout is uncertain. Text uses a per-input code page inferred from the source language, Windows-1251 for Russian, 1253 for Greek, 1250 for Polish and 1252 otherwise. Historical authoring text may use another encoding. The source bytes are authoritative.

### Expressions and control flow

An expression starts with three 16-bit words giving total byte length, instruction start in units of four bytes, and editable token start in bytes or zero. The literal pool is before the first instruction. Literal and call operands address bytes from the expression header. Jumps use indices from the first instruction. Five fields have five bytes after the declared length. They remain in `code` with a `trailing` count. Early zero opcodes are labelled `end-expression` when encountered before the last instruction. The byte stream preserves later branch targets.

[The decoder](../../tools/decompile/authorware/bytecode.py) handles literals, variables, icon-qualified references, calls, comparisons, assignment, lists, indexed stores, short-circuit conditions, branches and loops. Comparisons can leave the left operand in the player until opcode 15. Direct and indexed counting loops retain their increment and bound logic. Recoverable item iteration, `next repeat` and `exit repeat` are rendered as structured statements. Displayed grouping and variable annotations are explanatory. Coercion, evaluation timing and side effects depend on the original interpreter. `tokens` expands editable streams, including literal text, comments and spacing where present. It is an expansion of saved tokens, not a byte-for-byte transcription of the authoring editor.

Function and system-variable names come from each executable's own PE string resources. For non-player files the decoder uses only entries with identical IDs and names across *every* available player in the same version and flags group. The chosen SHA-256 or generation appears under `native_source`. Imported functions use project-local IDs. System ID `0x20b6` intentionally has no name. Icon-qualified forms of `0x2044` and `0x2063` can select `0x20bc` and `0x20bd`.

### Title lookup

[The caption audit](title-hashes.json) compares 4,176,896 slots across all 355 packaged players, including empty slots and excluding only absent directory pages. Every available slot matches. See Dutch 1 [disassembly](../native/4c4550366a811e53/disassembly.asm) at `004989c0` and `00498a05–00498a19`. After the single-byte lowercase conversion, each signed byte contributes to a signed 16-bit accumulator by `h = (4*h + (h >> 14) + byte) & 0xffff`, with an arithmetic shift of signed `h`. A nonempty title whose hash is zero receives 1. Empty slots have zero. Greek issues 49 and 50 require character-by-character lowercase for capital sigma even at the end of a word. Contextual Unicode lowercase changes nine stored hashes. This table is a search aid and cannot uniquely identify a title.

### Pictures, animation and sound

[The media summary](media-stats.json) and [input-level reports](media-report.json.gz) count 246,640 PIG drawing records, 635,876 commands, 30,389 text runs and 51,430 inline payloads. PIG commands have tag, decoded offset, size and partial operands. These include rectangle coordinates, color values, media references and inline payload hashes where present. The original drawing record retains the remaining operands. The analysis does not reproduce rendering.

The 34,836 animation directories contain 1,413,156 frame rows. Type 51 stores 32-byte rows for bounds, flags, palette, image and mask references. Chunk numbers address the one-based list including the directory itself. The decoder validated 2,231,195 ranges into type 56 chunks. The inferred loop flag is retained. Sound groups include 198,692 RIFF/WAVE streams and 5,276 PCM descriptors. Type 54 describes PCM followed by type 55 blocks. Type 60 carries packaged audio. Type 57 descriptors with a property 2 list use the negative record ID as a distinct sound key.

Media warnings retain the original locations. There are 74 frame-range mismatches, 26 audio streams one byte shorter than their RIFF declarations, seven missing media heads and 1,426 chunk-type conflicts, 1,388 with a different recorded owner. Five unexpected picture references have direct scene owners, and another 9,983 lack a direct owner in the recovered links. There are 125 unidentified sound groups and 21 other image headers. `not_linked` indicates unproven ownership. A resource may still be referenced indirectly, by a different project or by a plug-in.

## Authoring and runtime comparison

[The pair index](pairs.json) covers all 38 authoring projects and 39 comparisons to sibling primary players. Each populated `pairs/<project>-<player>.json.gz` gives both icon IDs, property tag and occurrence, local expression indices and comparison category. The comparison uses root 1, ordered sibling positions and a separate branch selector for framework paths. It requires the same icon type. `same` compares the instruction start word, constants and complete instruction bytes, omitting the declared total length, editable-token offset and tokens. `icon-relocation` additionally permits differences confined to icon-target words of matching variable descriptors, with the old and new targets linked by the same structural map.

Dutch 49 has a 56,586,261-byte A5P (`2b0866`) with 5,486 records. Its 57,457,883-byte executable (`00ff20b`) starts the package at `0x161400` and has 5,917 records.

| Evidence | Authoring project | Player |
| --- | ---: | ---: |
| Icon slots | 10,269 | 10,347 |
| Script fields | 8,638 | 7,731 |
| Fields with editable tokens | 8,638 | 1,151 |
| Fields outside the paired set | 977 | 70 |

The projects share 10,267 paths of the same icon type, including 9,468 whose titles also match. All 7,661 aligned field positions have matching bodies under the rules above. Of these, 5,921 match directly and 1,740 differ only by mapped target IDs. Other fields, including library content outside root 1, remain separate. This does not establish identical whole-project behavior.

## Damage, exceptions and unresolved behavior

[Record correspondence](correspondence.json) describes all 292 failures in ten inputs. The [field comparison](exceptions.json) identifies the affected script offsets separately from the independently intact version. No original file or failed record was overwritten.

- English issue 3 from the NRG (`800d2089`) has 278 failed records. The ISO player (`078eab06`) has equal length, player, header and directory bytes, and matches all 1,792 readable record hashes. Two header pages, three property pages, one auxiliary page and 272 media records are affected. Comparing the decoded projects confirms 8,444 identical available icons. There are 512 absent headers and 107 headers without properties. All 563 missing expression fields, 3,437 instructions and 36,180 bytes are present in the intact player. The NRG export remains incomplete.
- Eight ancillary Dutch issue 2 A4Ps each have a 14-byte truncated type 28 caption table. Reconstructing candidate tables from captions reproduces the compressed and inflated prefixes in all eight. One requires a stored word at vacated slot 7, corroborated by the unused title at caption pool offset 8. The omitted suffix of each stream is unverified.
- Dutch issue 48's ancillary `test.A5P` has six invalid index entries. Record 3705 declares 42 stored bytes at file offset 40,062,889. An independent, checksum-valid zlib stream there actually occupies 6,477 bytes and expands to 19,456 bytes. It overlaps the starts of records 3706–3710, one type 39 auxiliary page, two type 62 images and two type 52 drawings. Its caption cache agrees on 9,726 of 9,728 slots. Hash 8590 appears at slot 9278 instead of 3127. The audit records this evidence separately. The six indexed records still count as failures.
- All five stack-only expressions occur in issue 16, caption `1010`, field 1001, in Dutch, English, Greek, Spanish and European Portuguese. They match 886 comparison sites in the respective players byte-for-byte except instruction 13. The ordinary pair `(12,35)` concatenates the audio file extension. The observed pair `(1,0)` reads a floating value from the expression header. Dutch icon 2257 has the expression at record 298 offset `0x2d82` and the instruction at `0x2e06`. Compare icon 2251 in that player. The [native pseudocode](../native/4c4550366a811e53/decompiled.c) at `00428f60`, `00429430` and `004289a0` indicates a value push, a non-reference assignment path and cleanup of extra results. On this path `AUDIOPLAY` may retain its previous value. The listing preserves the original instruction. Actual playback needs runtime confirmation.
- Of 27 traversal warnings, 24 arise from the damaged English copy. Dutch 57, Portuguese 57 and Greek 14 each reference an absent slot. The 270 structurally detached slots include 269 from the damaged copy and an occupied reserved slot zero in an English issue 10 A4P. The remaining project warnings comprise 117 unresolved media link fields, 294 references to missing chunks and 14 media-use count discrepancies. Refer to `issues`, `unvisited` and `traversal_errors` in each project before treating a link as live.

## Format references

The [dexvert Authorware notes and readers](https://github.com/Sembiance/dexvert/tree/a9fe8564c2e0b1aae1631529debc871bd0f6c6e9/bin/vibeExtract/authorware) were consulted for package layouts, PIG command lengths, animation records and PCM descriptors. The referenced revision carries the [Unlicense](https://github.com/Sembiance/dexvert/blob/a9fe8564c2e0b1aae1631529debc871bd0f6c6e9/LICENSE), subject to individual file notices. This implementation uses its own readers, with no bundled dexvert code, fonts, or supporting data. Tentative type descriptions in those notes do not determine the collection's icon semantics. The project-specific flowline, symbol, control and pairing analysis here is based on the extracted files and the native interpreter evidence linked above. The tool license does not grant rights to the game or its media.
