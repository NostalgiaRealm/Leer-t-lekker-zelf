# Learning Land and Leer ’t lekker zelf · original program analysis

This is a local, indexed reconstruction from the disc images and regional file sets. It contains original byte streams, generated disassembly and pseudocode, recovered program data and checks. It is an inspection tree. The original C sources, original build system and complete authoring environment were not supplied.

Start with [the coverage and exceptions](COVERAGE.md), [the navigation guide](LLM_GUIDE.md) and [the release table](inputs/releases.json). For the matching-game check, follow [the activity trace](issues/README.md) to [the interpreter](pe/interpreter.md). [The source map](../docs/edition-coverage.md) describes the acquisition pass. [The archive audit](../docs/local-audit.json) covers the separate local game archive.

| Directory | Contents |
| --- | --- |
| inputs | Original files stored once per SHA-256, with all source paths and release memberships |
| index | Architecture, image sections, overlays, equivalence rules and the 132 primary PE targets |
| native | PE projects, address-labelled listings, function exports, extra procedures, packed components and checks |
| pe | Imports, exports, relocations, resources, linear disassembly, script function tables and evidence |
| ne | Segmented 16-bit projects and listings, five resource-only modules and manual review |
| authorware | Containers, decompressed record indexes, flowlines, expressions, media, plug-ins and project comparisons |
| scripts | [Flash, Director, CD menus, printing, HTML and supporting material](scripts/README.md) |
| issues | [Activity trees, save layouts, filenames and cross-release bindings](issues/README.md) |

Use [the integrated verification](verification.json) for the frozen counts. The local `manifest.sha256.gz` is a compressed JSON array of relative path, byte length and SHA-256 triples for all other files in this tree. Its own digest and counts are recorded outside the tree. Rebuild only after finishing analysis, then check independently.

```sh
python3 tools/decompile/index/verify.py --manifest write
python3 tools/decompile/index/verify.py --manifest verify
```

## Privacy and restoration

The local tree includes third-party content, historical save records, author information and plug-in registration data. Never copy this entire directory to a public service. The release instruction for clearance and verified local-media import applies to original files **and** derived data containing the same material. The local review lists are in `work/authorware/registration.json` and `work/decompile/script-review.json`. Keep acquisition archives, temporary credentials and personal information outside public exports. A public release requires separate validation of its tracked files, media restoration, generated source archives and hashes.
