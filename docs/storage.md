# How the collection fits in a single download

The website and the four desktop downloads use the same decoded game files. Desktop stores shared parts of large programs only once. The browser reads each program in sequential compressed blocks to reduce network round trips. These figures measure data packs only. The launcher, translated modules, profiles, print support, correction files and platform shell take additional space. The game reads the compressed packs directly after ZIP extraction.

## Measured layouts for 1.1.2

| Metric | Desktop | HTTP |
| --- | ---: | ---: |
| Paths across 541 edition profiles | 552,245 | 552,245 |
| Logical bytes across all paths | 126,339,717,322 | 126,339,717,322 |
| Distinct game files by SHA-256 | 218,523 | 218,523 |
| Distinct bytes before compression | 57,868,485,650 | 57,868,485,650 |
| Independently stored frames | 641,362 | 557,195 |
| Pack files | 73 | 103 |
| Packed bytes | 29,012,934,217 | 39,712,268,417 |

The two layouts share 62 identical pack files. The other 11 desktop packs replace 41 web packs, saving 10,699,334,200 bytes per desktop installation. A browser visit fetches only the requested ranges and the selected game's startup and read-ahead data.

These byte counts reflect the tested pack set. The staged 1.1.2 candidates retained every pack digest from the two complete verification runs. Later program corrections live in separate files. The verifier's SHA-256 of the ordered distinct digest list was `130c180b01b5a7ac8e0b395f072e4091531f081395ae9b122503b99c2e8082fd` for both layouts. It hashes each lowercase digest followed by a newline in order of first use. This is separate from the digest of the complete staged runtime.

## Earlier compression measurements

The original prototype used 43,606,096,293 packed bytes. Excluding unneeded source material and editor files would remove 279,073,939 bytes. The earlier comparison below used **218,524** content digests at each step. The current build no longer stores a redundant damaged issue 22 recording. The correct effect is already in the collection.

| Earlier stage | Bytes |
| --- | ---: |
| Distinct game files after whole-file sharing | 57,868,552,286 |
| Zstandard with a simple audio predictor | 43,327,022,354 |
| Lossless predictive audio coding | 39,712,296,430 |
| Shared sections in programs and libraries | 29,012,962,230 |

## Program data

The final desktop layout keeps 771 executables and Authorware files in shared runs. The builder, `share.py`, examines eligible files of at least 256 KiB in path order within each profile. It finds boundaries using a rolling hash, identifies matching chunks by SHA-256, then joins chunks into runs where all occurrences agree on adjacency. It caps decoded frames at 128 KiB. The earlier compression test stored 202,891 runs for 926,783 references. Those files occupied 14,944,065,867 bytes in the earlier compressed layout and 4,244,731,667 bytes with sharing. Localized changes retain their own bytes. An offset table lets the original game seek directly to a run.

## Recordings

The encoder tries a reversible predictor and Zstandard on mono 16-bit PCM, then uses a separate predictive Rice frame when it is smaller. Each frame has its own checksum. No resampling, quality reduction or removal of dialogue is involved. Other formats retain their original bytes after decompression. All entries use whole-file sharing.

## Verification

Run the [build and audit commands](runtime-data.md). The verifier checks the union of all ranges for gaps and overlaps, hashes each pack, and reads all the original file streams through the shipped Wasm decoder. Each reconstructed file must match its original SHA-256. The issue profiles keep restored files separate from the frozen source inventory.

The encoder keeps its resumable object index and compressed bytes in `work/oneclick/cache-v2/`. The current profile set determines what can enter a pack, even if an earlier run left additional cached objects. The HTTP builder reads the pre-trim index, checks the direct block sizes against the cache, then uses the same content filter as desktop. A 28,013-byte unused range in the older issue 22 pack failed the physical coverage check. Removing that range and recalculating the following offsets let both layouts pass. Regenerate the startup plans after repacking.

## HTTP layout

At launch the browser uses the selected profile’s measured cold reads, with a 1.5 MiB startup budget and up to 5 MiB of background reads during play. Every range has an ordinary on-demand fallback. Changing games cancels outstanding background work. The original source of the range plan is a recorded trace of read times, file hashes and 128 KiB block numbers in `tools/packs/boot.json.gz`. The table contains no game bytes or player information.

The [mounted drive](../source/content/mount.js) keeps up to 96 decoded blocks of 128 KiB, a maximum of 12 MiB across the open edition. Paths that name identical data share the same reader. Read-time corrections apply to the caller's buffer and leave this cache intact. Compressed read-ahead, translated modules and the browser's HTTP cache use separate memory.
