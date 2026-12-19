# Native recompilation

[Build the runtime](runtime-data.md) from a release checkout. The compiler runs before the game starts. It translates the original 32-bit Windows players and their native extensions to WebAssembly. The translated player interprets its own Authorware documents. JavaScript implements the operating system interface. The original C sources and the authoring environment were unavailable.

## From PE to Wasm

1. [collection.py](../tools/recomp/collection.py) reads the [release index](../original-game-decompiled/inputs/releases.json), verified CD profiles and [PE families](../original-game-decompiled/index/pe-batch.json). It assigns common imports, reserves exception wrappers and allocates non-overlapping image addresses for every combination in use.
2. [recompile.py](../tools/recomp/recompile.py) checks the source hash, maps PE headers and sections and applies base relocations. [build.py](../tools/recomp/build.py) reads the [function lookup](../original-game-decompiled/native/lookup.tsv), the separate packed-image table and the per-image verification records. The input to instruction decoding is the verified machine code. Recovered C provides a reference when inspecting a procedure.
3. Capstone decodes direct flow, additional function pointers and callback targets. The compiler recognizes Delphi cleanup continuations and SEH thunks and checks x87 stack depth and flag use. [lift.py](../tools/recomp/lift.py) lowers instructions. [replacements.py](../tools/recomp/replacements.py) handles compiler helpers with special calling conventions. [wasmgen.py](../tools/recomp/wasmgen.py) writes Wasm modules. Each module passes `wasm-validate` before linking.
4. [link.py](../tools/recomp/link.py) verifies variants against the family representative. It rejects data patches that overlap instructions, relocations or import slots. Per-release metadata selects the media paths, entry points, module table offsets, variant data and DLL dependencies. The parser requires matching executable-section hashes for any alternative main image. A subset may use a locally supplied member of the proven player family when the representative is absent.
5. [modules.js](../source/recomp/modules.js) activates a side module on demand. After `Machine.instantiate`, `attachModules(machine, read)` accepts a synchronous reader of translation-relative paths. The returned function looks up each module by path, base or descriptor. It installs the code map, applies local data, activates dependencies and binds native import slots. Win32 loader code owns entry-point notifications. The process shares a Wasm table and one linear memory.
6. [Runtime staging](../tools/desktop/stage.mjs) packages translated modules, variant data and every selected file in independently addressable, compressed ranges. [Runtime build instructions](runtime-data.md) describe the checks for all 541 editions. Keep intermediate compilation files private.

The compiler started from the RedCat Kleuter and A2 Racer 4 static translators. The old diagnostic five-module build with no collection plan has a smaller layout and lacks the full CD bindings. Use the collection command below for current checks.

## Rebuild in a complete research workspace

A source checkout uses [the developer build recipe](runtime-data.md). The following commands assume the full frozen tree, acquisition inventory, PE inputs, expanded cursor analysis image and private review files already exist. Run these commands from the project root using an environment with Capstone and WABT.

```sh
python3 -B tools/content/build.py --check-objects
python3 -B tools/recomp/collection.py --out work/recomp/stage --jobs 4
node --expose-gc tools/recomp/check.mjs work/recomp/stage
```

Use a fresh output directory when changing the plan. `--resume` accepts an existing translation only after checking the compiler key, plan, lookup tables and all five output hashes. `--only` compiles named images and leaves linking for a separate `--step link`. Keep the currently tested build under `work/recomp/all` until the replacement passes the link and process checks. The research runner reads this build by default.

## Calling convention and address space

Each translated function receives `(esp, eax, ecx, edx)` as i32 values. It returns `(esp, eax)`. EDX and x87 return values use shared globals. EBX, EBP, ESI and EDI follow the callee-saved convention. x87 stack values use f64 and may differ from 80-bit hardware results. CPU feature queries advertise an x87-equipped processor and select scalar paths. The issue 1 fill check also forces the low-level MMX path.

| Address or range | Role |
| --- | --- |
| `0x00010000` | Host argument cleanup lengths |
| `0x00100000–0x003e0000` | Guest stack |
| `0x003e8000` | Thread information block |
| `0x003f0000` | 4,096 reserved host and exception addresses |
| `0x00400000` | Player image |
| `0x00600000–0x010fffff` | Relocated modules, aligned to 64 KiB |
| `0x01100000` | 16-bit function index at each mapped code address |
| `0x02c00000` | Start of guest heap area |

The main module and its extensions agree on an initial 4,096 memory pages (256 MiB) and a maximum of 6,144 (384 MiB). For issue 36, [the host](../source/host/runtime.js) grows memory once during initialization, before creating any typed views. This accommodates the large worksheet image on a later visit to Biff. All other games stay at the initial size. The process table has 65,536 entries. The largest staged 1.1.2 profile uses 41,348 entries. The process address plan alone cannot establish gameplay memory headroom. Heap checks must include host allocations and the browser's audio, graphics and decoding caches.

## Printer module

The mPrint library uses the Delphi calling convention. The translator returns the zero flag from the string comparison helper and passes the modified string pointer and preserved exponent through the decimal parser’s whitespace helper. The byte-swap instruction reverses the order of the four bytes in a register. These operations affect bitmap palettes, report regions and page coordinates. See [printing](printing.md).

## Interpreter and extension fixes in 1.1.2

The compiler now follows additional one-byte return callbacks in the GIF modules, indexed jump targets in Flash and helper calls that create exception frames. The translator handles more packed-integer comparisons, shifts and saturation operations used by the image library. Runtime checks exercised the GIF card game, Flash scenes and the issue 36 worksheet after these changes. The collection build still handles 477 PE inputs and 126 translations. The staged game uses 124 images and 25,720 module bindings after the [edition-specific repairs](repairs.md). The two separate utilities stay outside the runtime.

## Compiler fixes in 1.1.4

SHLD and SHRD with a nonzero immediate count now define CF, ZF, SF, PF and OF; the translator previously treated them as leaving the flags untouched, so FlashAst's fixed-point multiply (`imul; shrd eax,edx,16; adc eax,0` at `0x6a21376c`) rounded with the stale carry of the IMUL and shifted Flash edges by one unit in issues 16–18. [test_shxd.py](../tools/recomp/test_shxd.py) checks 338 carry cases against x86 semantics; the fix changes only the three FlashAst images, and the list-maximum correction in [lift.py](../tools/recomp/lift.py) ([test_extrema.py](../tools/recomp/test_extrema.py)) changes four player images. See [the 1.1.4 release notes](../RELEASES.md).

## Read the evidence

Each `images/<id>/game.addresses.tsv` row gives the preferred and linked virtual addresses, local table slot, Wasm index, source line, status, callers and any translation problem. For an active module, add its `tableBase` to the local slot. Inspect the corresponding `report.json` and use `modules.tsv` to find the binding for a particular release. `coverage.json` and `summary.json` aggregate static results. `checks.json` records instantiation, dispatch, alias, overlay, import and isolated fill tests.

The following counts describe the earlier build on 15 December 2026, before the 1.1.2 compiler changes. That run checked 477 raw PE variants across 541 release profiles. It produced 126 translations including two separate utility images. The 25,192 primary module bindings, 7,393 patches, 15,782 native import links, 157,578 code slots, 2,611 interpreter slots at 2,391 distinct target addresses and 16 alignment and boundary cases passed. No unresolved native-to-native import remained. Host API support and interactive testing are separate checks.

That earlier static translation reported 1,565 unsupported bodies, 311 decode failures, two unresolved candidates and 5,679 undiscovered candidates across the full native inventory. Entries include internal helpers, ambiguous boundaries and unreferenced procedures. Direct paths to unsupported bodies were found in JS32, AWIML32, MSVCRT and DVD. A marked path may never execute. Unsupported instructions or an unrecognized indirect transfer can still trap. Non-local exception recovery, including unusual longjmp paths, needs extra runtime checks. The eight main player groups have no blocked public entry or missing interpreter target in the table audit. The 16-bit companions and installers remain research material.

Damaged inputs retain their original identities. The linker checks the complete surviving prefix or all bytes outside the known zeroed ranges before using a supplied donor. The physical CD data stays unchanged. See [restoration details](repairs.md) for affected editions.
