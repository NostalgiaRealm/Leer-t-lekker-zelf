# Static coverage and known exceptions

The analysis began after the acquisition snapshot of 15 December 2026. [The cross-check](verification.json) connects the following independent exports. Counts in this document refer to input data or static code. They are separate from gameplay, distribution approval and release testing.

## Input and native coverage

| Check | Result |
| --- | --- |
| Local objects | 222,528 unique digests, 83,245,545,279 bytes, 545,870 logical paths including staged aliases |
| Release mapping | All 541 sets match their recorded counts and hashes. All 58 Dutch compilation entries have a decoded player |
| 32-bit images | 481 distinct PE files, 132 primary native representatives, 125,001 resource descriptors |
| Native procedures | 131,914 saved-project entries plus 4 interpreter-confirmed additional starts and 3,909 heuristic candidates |
| Instruction checks | 5,948,923 primary and 70,679 supplemental instructions matched source bytes. Function boundaries remain inferred |
| Expression handlers | 2,611 slots across eight player groups, 2,391 distinct image and address combinations |
| 16-bit companions | 49 NE files including 44 with code and 5 resource-only images. Of 11,585 candidates, 11,581 have generated C and [four have manual review](ne/manual-recovery.md) |
| Misleading extensions | [Five other files](pe/anomalies.json) accounted for, including duplicate WAV data and two damaged NRG members |

The primary C export had one assembly-only x87 function. See [the review at 10035252](native/review/5c0183313682de67/decompiled.c). The primary native pass also reports 46 Ghidra error bookmarks and 917,522 bytes of ambiguous executable gaps before additional candidate recovery. Preserve the linear listings for those bytes. The supplementary pass recovers extra starts and documents overlaps. Some candidate instructions can be embedded data or unreachable. Neither a decompiler warning nor the presence of pseudocode is proof of runtime failure or success.

[Additional analysis images](native/packed/analysis-images.json) cover the Italian 28 cursor extension and the bundled Spanish screensaver installer, its setup and supporting DLL, and a nested projector. The Italian game calls XC_W2S and XC_SetCursorPos at icon 6078. The Spanish screensaver belongs to the compilation extras. Compare [their coverage](native/packed/coverage.json) independently of the primary PE table. The five NE files without code are LL_ICON.ICL resource libraries. The executable NE files use segmented addresses.

## Authored content

The 827 distinct Authorware carriers comprise 355 PCRS players, 38 ACRS authoring projects, 140 ALIB libraries and 294 PLIB libraries. The 353 main player digests serve the 541 release folders. [Independent activity comparisons](issues/comparison.json) use normalized icon labels and variable assignments. All 540 numbered copies score highest against the corresponding Dutch number in each of the first four activities. The English Christmas special has no numbered Dutch counterpart. The comparison checks the structure of the programs, without inferring audio language or completeness. Two additional Polish players are bootstrap menus. Header version fields 5 and 6 occur across the set. They do not identify a retail product version by themselves.

- [Byte verification](authorware/verification.json) covered 1,284 file paths, 2,195,277 decoded records, 4,302,335 icon entries and 6,998,396 properties. The 3,503,078 expression fields account for 197,238,061 bytes and 22,096,496 instructions. The lookup accepted all 587,082 retained token streams. [The decoder report](authorware/stats.json) preserves 3,503,073 expressions in high-level form and five in labelled stack form.
- All five stack-form cases occur in issue 16 at the 1010 speech calculation. Dutch and English icon 2257 and Greek, Portuguese and Spanish 2259 load a double from offset zero where the usual pattern concatenates the filename suffix. In the Dutch player the literal load at 00428f60 reads eight header bytes and the assignment at 00429430 verifies the preceding slot is a reference. It appears possible to reach MediaPlay with a stale filename. Retain the original bytes. This is a static inference.
- [The correspondence check](authorware/correspondence.json) records 292 undecodable records. Of these, 278 belong to damaged English 3 release 315. The intact English player starts with 078eab065657b429. [The exception ledger](authorware/exceptions.json) locates the 563 lost fields in its matching player, with all 8,444 jointly available icon fields agreeing. Six records in the separate Dutch 48 test.A5P and eight type-28 records in Dutch 2 ancillary projects remain unavailable. These are separate from the numbered Dutch players. No supplied Dutch game player failed record decoding.
- Dutch 49 pairs a separate authoring project with a packaged game. Of the 7,661 aligned expression fields, 5,921 are byte-identical and 1,740 differ only in proven icon number remapping. The authored tree and delivered player have different total field counts. See [the comparisons](authorware/pairs.json).
- [The media inventory](authorware/media-stats.json) covers 246,640 pictures, 635,876 drawing commands, 1,413,156 animation frame entries and 198,692 WAVE groups. Some retained development references are stale. The reports flag 294 missing chunk links, 117 inactive link fields and 14 use-count differences. Additional direct picture links and frame bounds need runtime comparison. These counts can include repeated references. They are not counts of missing gameplay assets.
- [The issue guide](issues/README.md) describes all six main branches, the Christmas exception, per-issue progress, original file bindings, the two distinct reward paths and the focused right and wrong comparison. The issue 1 players resolve 103 distinct voice clips on 18 copies. One partial English upload lacks all the matching-game cues.
- [The ancillary checks](scripts/verification.json) cover five compilation menus, 32 Director assets, the deployed Flash timelines, settings scripts, printing and help. The normal buttons resolve 58 distinct issue folders. A reused double-click target for issue 8 is stale on the four later discs. Flash host events, timing, inactive authoring material and the contents of STAR.FLA are bounded by [the separate script review](scripts/README.md).

[Coverage by language](../docs/edition-coverage.md) remains the source for exact gaps. The original issue 39 on disc 4 has 95 damaged recordings. Use the complete separate Dutch disc for this issue. No source was patched to hide a difference.
