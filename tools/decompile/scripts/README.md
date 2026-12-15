# Static script recovery

Run from the collection project root. The input manifests must already exist and their listed files must be staged. Use a normal Python interpreter with assertions enabled, olefile and pefile, a C++17 compiler with OpenSSL headers, Java, and Rust with Cargo.

```sh
python3 -B tools/decompile/scripts/probe.py
python3 -B tools/decompile/scripts/reference.py
python3 -B tools/decompile/scripts/director.py
python3 -B tools/decompile/scripts/menu.py
python3 -B tools/decompile/scripts/flash.py
python3 -B tools/decompile/scripts/ancillary.py
python3 -B tools/decompile/scripts/xtra.py
python3 -B tools/decompile/scripts/verify.py
```

The first command streams the entire input set and verifies the hashes. It takes significantly longer than the later readers. The second downloads the pinned parser sources and JPEXS tool into work/scripts, then builds an isolated Rust example. It uses the checked-in dependency lock. These tools parse files statically. They do not execute guest code. The native and Authorware exports must already exist for the associated checks, including original-game-decompiled/authorware/{containers,plugins}.json, the records directory, work/authorware/flash, work/authorware/swf-links.json, work/authorware/registration.json, the native Flash Xtra Ghidra exports and the packed FlashJester outputs from tools/decompile/ghidra/screensaver.py.

- [Ruffle](https://github.com/ruffle-rs/ruffle/tree/532277c23df471aaa4a0c7709e7a25f45bc53836) at 532277c23df471aaa4a0c7709e7a25f45bc53836 is licensed under MIT OR Apache-2.0. reference.py verifies Git blob hashes for its Rust parser source. The local example exercises only SWF and AVM1 parsing. The recovered evidence describes timing and input comparisons.
- [JPEXS Free Flash Decompiler 26.6.0](https://github.com/jindrapetrik/jpexs-decompiler/releases/tag/version26.6.0) is an external GPL tool. Its ZIP is checked against SHA-256 91ca988d223ba111e0c73b70b2c4929e1d042083cae9c5be13bf605c5f5c2615. Both script and P-code exports run headless in work/scripts, under a project-local Java home.
- [ProjectorRays](https://github.com/ProjectorRays/ProjectorRays) at dbd7f7589c689c76d81e8bfbf5b030f1cb9825c0 is an external static tool. director.py defaults to `work/scripts/ProjectorRays/build/projectorrays`. To use another checkout, set PROJECTORRAYS to the absolute path of a built executable within its Git repository. The binary digest and revision are recorded.

The [local evidence guide](../../../original-game-decompiled/scripts/README.md) explains addresses, bindings and limitations. The originals, recovered scripts and intermediates belong in the private project. The review files in work/decompile contain only locations and metadata for sensitive records.
