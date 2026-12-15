# Reading the 32-bit Windows analysis

Start with [the address index](lookup.tsv) and [the verified interpreter assignments](handlers.tsv). Use [the additional image index](packed/lookup.tsv) for the decompressed XCursor library and the FlashJester support files. All instruction addresses are hexadecimal virtual addresses at the recorded image base. The code is Ghidra 12.1.4 pseudocode. Function names, calling conventions, signatures, boundaries, and pointer types can be inferred incorrectly. The original instruction bytes and runtime evidence take precedence.

## Trace a function

1. Match the input's SHA-256 to a member in [the PE group list](../index/pe-batch.json). The group ID is the first 16 hex characters of its representative's digest. The group concerns mapped native content. Regional media and authored overlays remain separate.
2. Find the image ID and address in `lookup.tsv`. Follow its `source` column using the table below. The C line number is one-based. Body ranges include both endpoints. Multiple ranges form a single function.
3. At the same address inspect `disassembly.asm`, then use `calls.csv`, `data_refs.csv`, `imports.csv`, `exports.csv`, `strings.csv`, `symbols.csv` and `sections.csv` to resolve references. Saved and supplemental entries use `references.tsv` beside their individual listing.
4. For script calls search `handlers.tsv` by player and token. It gives the handler address, initializer write, instruction bytes, direct operand or intermediate register, originating constant assignment, listing source and C line. The [interpreter definitions](../pe/native-functions.json) carry argument and flag details.

| Source | C file under this directory | Purpose |
| --- | --- | --- |
| primary | `<image>/decompiled.c` | Export made during the original Ghidra analysis |
| saved | `saved/<image>/decompiled.c` | Function created or resized by Ghidra's final post-script analysis |
| supplement | `supplements/<image>/decompiled.c` | Additional procedures inferred on copies of the saved projects |
| review | `review/<image>/decompiled.c` | The [x87 power operation](review/5c0183313682de67/README.md) recovered in its caller |

For example, the supplied Dutch issue 1 player is [4c4550366a811e53](4c4550366a811e53/verified.json). Its PE entry is `004ee180`. Token 31065 is assigned by the instruction at `0043137d` to `VideoSpeed` at `004d1170`. Token 31087 is assigned at `004317cf` to `VideoText` at `004d1210`. Their [supplemental listing](supplements/4c4550366a811e53/decompiled.c) begins these procedures at lines 563 and 600. The corresponding English player `2fa45e13ea1a9311` uses `004c1f50` and `004c1ff0`.

Each original database consists of `<image>/project/<image>.gpr` and its sibling `<image>.rep` directory. The empty project marker is intentional. Copy the pair together to a path without commas before opening it in Ghidra. Opening the only verified copy can change database files and invalidate the saved digests.

## What was checked

[The 132 primary analyses](coverage.json) represent 481 unique PE files. The initial export includes 131,350 function entries. Ghidra produced C for 131,349 of them. The JS32 x87 function at `10035252` needed an [independent review](review/5c0183313682de67/README.md). [Post-analysis reconciliation](saved/coverage.json) found 564 additional starts, 521 resized bodies and zero removed starts. All 1,085 affected functions have a new listing. The final saved projects contain 131,914 entries.

[The supplemental pass](supplements/coverage.json) proposed 3,922 entries. Nine already existed with exactly matching body ranges in the saved projects and appear in `saved/`. The remaining 3,913 matched independent Capstone and Ghidra instruction boundaries. Four have direct interpreter-table evidence at the two pairs of addresses above. The other 3,909 remain heuristic. Plausible instruction sequences in unused code or data can give false positives. [The combined index](lookup.json) lists 135,827 distinct image/address pairs. Its 2,611 interpreter slots across eight players resolve to 2,391 distinct entry points. The assignment audit checked 2,576 immediate writes, 20 via EAX and 15 via EBP against input bytes.

[The byte audit](audit.json) matched all 5,948,923 primary and 70,679 supplemental instructions to the input PE images. The saved-project comparison separately matched 52,223 instructions in the resized and added functions. Those counts overlap. A byte match establishes the origin of the listing. It cannot confirm which paths the game takes, whether an indirect call resolves, or whether the inferred C behaves like the original program.

### Limits and gaps

- [Executable gap accounting](gaps.json) retains padding, defined data, mixed ranges and fully undefined ranges separately. The initial Ghidra export classified 917,522 bytes as ambiguous, including 331,331 inside mixed ranges. After matching saved and supplemental functions, 376,151 bytes remain in entirely undefined ranges. Another 668,561 bytes are in mixed ranges containing both data and undefined bytes. The classification describes the analyzer's knowledge, so these numbers cannot be interpreted as counts of missing code.
- Of 4,509 initially decoded bytes outside a function, 973 acquired owners in the saved projects and 3,522 fall in the recorded regions following no-return calls. The earlier tags remain in `unreachable_after_noreturn.csv`. The [Spanish compilation launcher review](review/6e7de8d96b3f37ea/decompiled.c) extends the `00424e64` fragment back by 13 bytes to the matching stack frame at `00424e57`. This is an alternate boundary for the same routine. The last byte is at `1001900a` in the packed XCursor entry. The call at `10019002` lands on this byte, a pop of EBP inside the overlapping apparent jump at `10019007`. The entry for the [expanded cursor code](packed/xcursor.json) is `1000283a`.
- Retain the 46 primary error bookmarks in `analysis_errors.csv` and the warnings in the generated C. An example false start is `00441a40` in `fbc685e0f4de317a`. Its aligned pointer-like data decode into two apparent far calls outside the image. [The audit](audit.json) counts all 59,164 primary call rows without a resolved direct destination. This includes expected indirect dispatch. The primary export also includes the two compressed input views with zero executable-section flags. Analyze their expanded code through [the additional image guide](packed/README.md).
- Ghidra reported shared OSGi cache write warnings during concurrent primary jobs. Every completed project passed import, export, save, reopen and digest checks. The current launcher uses one private settings folder per worker. The audit includes log digests, diagnostic address counts, and recovery methods. Raw machine-local logs and command arguments stay in `work/ghidra/`.

## Reproduction

Run at the collection root on Linux with the staged files, [PE index](../index/pe-batch.json), interpreter definitions and Authorware exports present. The scripts use Ghidra 12.1.4, Java 25, Python with pefile, Capstone and Unicorn, 7-Zip, ClamAV and systemd user services. Set `GHIDRA_HEADLESS` to the absolute path of `support/analyzeHeadless` when using another installation. The local `re-python` command selects the analysis Python environment. The helper scripts `RecoverGaps.java` and `ExportModule.java` were adapted from the sibling Alex on the Farm project under `tools/native/ghidra/`.

```sh
D=tools/decompile/ghidra
python3 -B "$D/batch.py" --workers 4
python3 -B "$D/batch.py" --audit --workers 3
re-python -B "$D/supplement.py"
re-python -B "$D/saved.py"
re-python -B "$D/power.py"
re-python -B "$D/boundary.py"
re-python -B "$D/audit.py"
re-python -B "$D/lookup.py"
```

The first command resumes complete receipts and isolates failed attempts. It uses up to four workers with a 4,352 MiB memory limit each and no swap. The audit verifies the primary artifacts without launching Ghidra. Rebuilding the additional views and final gap summaries is covered in [the packed image guide](packed/README.md). Run regenerations on a working tree before producing the final repository manifest, since the analysis receipts include timestamps and Ghidra databases contain session metadata.
