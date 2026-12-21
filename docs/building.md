# Build the game from this source

A tagged checkout of this repository builds the same browser game and desktop downloads as the official release. You do not need the original CDs, the maintainer's files or any account. The game data comes from numbered, hash-checked download parts published with each release.

## What you need

- **Browser build (any OS):** Node.js 24 and about 47 GB of free disk space (44.4 GB of game data plus one 2 GB part while it unpacks). Building the two layouts adds little, because they reuse the restored files through hard links where the filesystem supports them.
- **Desktop packages:** Linux x64 with Node.js 24 and npm, Python 3.11 or later with Requests, ImageMagick, GNU coreutils, Info-ZIP `unzip` and Wine for the Windows target. Each finished ZIP takes about 29 GB.

## Build steps

```sh
git clone --branch v1.1.6 https://github.com/NostalgiaRealm/Leer-t-lekker-zelf.git
cd Leer-t-lekker-zelf
node tools/public-build/build.mjs restore
node tools/public-build/build.mjs stage --web
node tools/public-build/build.mjs stage
npm ci --prefix tools/desktop --ignore-scripts --no-audit --no-fund
node tools/public-build/build.mjs desktop linux-x64
```

The GitLab mirror (`https://gitlab.com/Nostalgia_Realm/Leer-t-lekker-zelf.git`) has the same tag and builds the same way. Its data parts are downloaded from the GitHub release.

The game data has not changed since 1.1.5, so 1.1.6 uses the same 23 parts. [inputs.json](../tools/public-build/inputs.json) points to them on the v1.1.5 release, and `stage` writes the new version only into the catalogue's version field.

1. `restore` downloads the 23 parts listed in [inputs.json](../tools/public-build/inputs.json) from the matching GitHub release, one at a time, and checks each part's SHA-256. It then unpacks 2,336 game files into `work/public-build/blobs/` and checks each file's SHA-256. It resumes an interrupted download, waits when the server answers 429 or 503 and deletes each part once unpacked. To use parts you downloaded yourself, put them in one folder and add `--parts FOLDER`. `LEARNING_LAND_DATA_URL` selects a mirror, and `LEARNING_LAND_INPUTS` moves the data folder.
2. `stage --web` writes the complete browser game to `dist/web/runtime/` and its manifest to `dist/web/runtime.json`. Serve that folder as described in [hosting](hosting.md).
3. `stage` writes the desktop layout to `dist/desktop/`. Both commands take the program code from `source/` in your checkout and print whether the result is identical to the published release tree. A changed source file is listed by name.
4. `desktop` packages that layout for `win-x64`, `linux-x64`, `mac-x64` or `mac-arm64`. Name one or more targets, or none for all four. The ZIPs and `SHA256SUMS.txt` appear in `dist/desktop/packages/`.

Play the browser build locally with `RUNTIME=dist/web/runtime node tools/serve.mjs` and open `http://127.0.0.1:8641/`.

## What is in the data parts

The parts contain every release file that is not program source: the game data packs, the 541 edition profiles, the player corrections and the compiled WebAssembly modules translated from the original Windows programs. They are one stream of files stored back to back, each file once even when both layouts use it, cut into pieces under 2 GiB. `inputs.json` lists the parts, every file with its size and SHA-256, and the layout of both builds.

These are the same bytes as in the official downloads. To rebuild them from the original discs, follow the research procedure in the [build recipe](runtime-data.md). That route needs the original media.

## Desktop signing

The build uses no certificates or personal signing identities. The Windows and Linux programs are unsigned. The macOS apps are ad hoc signed with the pinned rcodesign tool, which `tools/desktop/fetch-codesign.py` downloads and checks. The official downloads are built the same way and are not notarized by Apple. macOS may ask you to confirm opening the app the first time.

## Verified build

Each release is built this way from a fresh clone of its tag. The release notes link the build record (`public-build.json`, attached to the GitHub release): the commands, the resulting tree hashes and the package checksums. It is kept outside the tagged source, because it describes the build of that source.
