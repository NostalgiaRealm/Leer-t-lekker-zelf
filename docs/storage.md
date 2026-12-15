# How the collection fits in a single download

All sizes below use decimal bytes. The browser and the four offline distributions consume the same data. The ZIP stores the already compressed packs directly, so extracting the app does not expand all of the original media.

| Stage | Bytes |
| --- | ---: |
| Distinct game files after whole-file sharing | 58,241,873,340 |
| First build with Zstandard and a simple audio predictor | 43,606,096,293 |
| After lossless predictive audio coding | 39,991,203,222 |
| After sharing repeated sections inside different programs and libraries | 29,094,282,427 |

The comparison uses the same 220,895 content digests at each step. The final inventory has 556,391 path references. The 73 data packs save 14,511,813,866 bytes against the first compressed build. The platform application, translations, profiles and ZIP records add a small amount to each download.

## Program data

`share.py` examines 788 executables and Authorware files of at least 256 KiB. It finds boundaries using a rolling hash, identifies matching chunks by SHA-256, then joins chunks into runs where all occurrences agree on adjacency. It caps decoded frames at 128 KiB and stores 210,540 runs for 947,478 references. These files occupied 15,183,761,022 bytes in the original compressed layout. The shared representation takes 4,286,840,227 bytes. Localized changes retain their own bytes. An offset table lets the original game seek directly to a run.

## Recordings

The encoder tries a reversible predictor and Zstandard on mono 16-bit PCM, then uses a separate predictive Rice frame when it is smaller. Each frame has its own checksum. No resampling, quality reduction or removal of dialogue is involved. Other formats retain their original bytes after decompression. All entries use whole-file sharing.

## Verification

Run the [build and audit commands](runtime-data.md). The verifier checks the union of all ranges for gaps and overlaps, hashes each pack, and reads all the original file streams through the shipped Wasm decoder. Each reconstructed file must match its original SHA-256. The issue profiles keep restored files separate from the frozen source inventory.

At launch the browser uses the selected profile’s measured cold reads, with a 1.5 MiB startup budget and up to 5 MiB of background reads during play. Every range has an ordinary on-demand fallback. Changing games cancels outstanding background work. The original source of the range plan is a recorded trace of read times, file hashes and 128 KiB block numbers in `tools/packs/boot.json.gz`. The table contains no game bytes or player information.

## HTTP layout

On a slow connection, distributing a single large read over many shared runs added round trips at scene changes. The web server therefore stores each program in contiguous compressed blocks. The desktop ZIP keeps the smaller shared layout because its reads are local. Both layouts use the same decoder, translated code, game files and original SHA-256 values.

The website stores 39,991,203,222 bytes of compressed data at the origin. A player only requests ranges needed for their chosen game. The two builds share 62 identical data packs. The remaining 11 desktop packs and 41 web packs encode the same programs and libraries. Web storage is independent of the desktop ZIP size.
