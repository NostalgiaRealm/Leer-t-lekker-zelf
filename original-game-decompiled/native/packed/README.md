# Expanded and nested Windows components

[The image map](analysis-images.json) connects each supplied file or nested record to its analysis view. [The address index](lookup.tsv) uses the same lookup rules as the [primary set](../README.md), rooted here. The first four analysis images have reconstructed headers for static disassembly. They retain the image base, original section virtual addresses and extracted section content. Their file offsets and section permissions describe these analysis views. Use the original media to inspect the distributed PE header. The fifth image is the unmodified projector from a zlib record.

| Source | Analysis image | Role |
| --- | --- | --- |
| d2ec62089c28968d | [8312d6f36eae26e0](8312d6f36eae26e0/verified.json) | XCursor library, used in Italian issue 28 |
| 2cc1428e33eed63f | [7acbab03c2662622](7acbab03c2662622/verified.json) | FlashJester self-extracting screen saver installer |
| 272ea3e07f9ef893 | [61d8945554955678](61d8945554955678/verified.json) | Nested FlashJester setup executable |
| c4e2c4b98be86e0a | [66326bc47d6a17ad](66326bc47d6a17ad/verified.json) | Nested JesterSS support DLL |
| 213cb695b91280cb | [213cb695b91280cb](213cb695b91280cb/verified.json) | Flash 4 projector embedded in the separate screen saver |

## XCursor

The Italian disc contains an ASPack-compressed plug-in. ClamAV 1.4.7 expanded its four packed blocks. The original uncompressed read-only data contain a consistent import directory at RVA `aebc` and five COM exports. The recovered entry at `1000283a` agrees with the packed metadata. The [script method crosswalk](xcursor.json) compares seven registered method names at `1000c75c` with the switch at `100020e0`, jump table at `10002180`, handler call sites and Windows API calls.

Italian issue 28 uses two methods in icon 6078, named `sposta cursore`. Property 1001 points to expression 900 at record 1527, byte 11704. Import 48 invokes `XC_W2S`, selector 6 at `100023f0`. It converts (350, 350) from client coordinates to screen coordinates. Import 49 invokes `XC_SetCursorPos`, selector 3 at `100022b0`, with the returned pair. The native handlers call `ClientToScreen` and `SetCursorPos` respectively. The other five registered methods remain in the native index. The analysis does not assert that a user exercised any of these paths.

## FlashJester

Both Spanish issues 21–30 compilation variants carry the same installer and standalone `Learning_Land.scr` in `varios`. These are ancillary files. [The two SPIS/LH5 containers](payloads.json) yielded six records, with lengths and stored additive checksums verified. The enclosed screen saver is byte-identical to the [loose copy](../fbc685e0f4de317a/verified.json). The installer also supplies a separate setup program, the JesterSS DLL, and three text files. For the three Delphi support images a bounded CPU instance expanded the packed blocks with their common 2,263-byte, SHA-256 checked numerical decoder. Only that decoder and its tables were mapped as executable. The decoder received isolated data and scratch buffers. The installer, screen saver and game were never launched during this extraction.

In the screen saver, `00436914` reads a 220-byte footer and two 796-byte headers. `004367e0` computes the header checksum by multiplying the previous accumulator by three and adding each byte modulo 2³². [Extraction records](flashjester.json) preserve the verified checksums, file offsets, stored sizes, output sizes and hashes. The zlib streams contain the 1,039,262-byte projector and `background_256.bmp`. At offset 286720 the projector has a 752,534-byte uncompressed version 4 SWF. Its internal length agrees with the projector trailer.

[Verification](lookup.json) covers all five images. They have 7,035 saved function entries plus 224 separate candidates. The primary 211,946 instructions and supplemental 4,482 instructions match the corresponding analysis-image bytes. The [saved-project comparison](saved/coverage.json) checks later changes separately. [Gap accounting](gaps.json) retains unresolved data/code boundaries. Keep these records separate from primary image totals to avoid double counting the packed inputs and the duplicate screen saver.

## Reproduction

Run after the primary export from the collection root. The extraction scripts verify the known inputs, process the supplied copies in `work/ghidra/packed/`, and generate working views there. The final command writes both gap summaries.

```sh
D=tools/decompile/ghidra
python3 -B "$D/screensaver.py"
re-python -B "$D/packed.py"
re-python -B "$D/packed_analysis.py"
re-python -B "$D/packed_analysis.py" --audit
re-python -B "$D/supplement.py" --packed
re-python -B "$D/saved.py" --packed
re-python -B "$D/packed_lookup.py"
re-python -B "$D/gaps.py"
```
