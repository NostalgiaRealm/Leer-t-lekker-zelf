#!/usr/bin/env bash
# Build the Zstandard and lossless 16-bit LPC/Rice block decoder. The encoder uses the same upstream Zstandard 1.5.7.
set -euo pipefail
cd "$(dirname "$0")/../.."
d=work/oneclick/zstd
mkdir -p "$d"
file=zstd-1.5.7.tar.gz
if ! test -s "$d/$file"; then
  python3 -B - "$d/$file" <<'PYTHON'
from pathlib import Path
import sys
sys.path.insert(0, "tools/acquisition")
from download_limits import Provider

dest = Path(sys.argv[1])
url = "https://github.com/facebook/zstd/releases/download/v1.5.7/" + dest.name
response = Provider("github.com").request("GET", url, file=True, timeout=(15, 90))
response.raise_for_status()
partial = dest.with_suffix(".download")
partial.write_bytes(response.content)
partial.replace(dest)
PYTHON
fi
echo "eb33e51f49a15e023950cd7825ca74a4a2b43db8354825ac24fc1b7ee09e6fa3  $d/$file" |sha256sum -c -
tar -C "$d" -xzf "$d/$file"
src="$d/zstd-1.5.7"
(cd "$src/build/single_file_libs"; sh create_single_file_decoder.sh)
export ZIG_GLOBAL_CACHE_DIR="$PWD/work/web-build/zig-global" ZIG_LOCAL_CACHE_DIR="$PWD/work/web-build/zig-cache"
"${ZIG:-zig}" cc -O3 -target wasm32-wasi -DNDEBUG -fno-sanitize=undefined -I "$src/build/single_file_libs" -mexec-model=reactor -Wl,--strip-all -Wl,-z,stack-size=524288 -Wl,--max-memory=4194304 -Wl,--gc-sections tools/packs/decoder.c -o "$d/blocks.wasm"
out=${BLOCKS_DIR:-source/web/codecs}
mkdir -p "$out"
install -m 644 "$d/blocks.wasm" "$out/blocks.wasm"
install -m 644 "$src/LICENSE" "$out/Zstandard-BSD.txt"
