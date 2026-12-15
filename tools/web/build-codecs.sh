#!/usr/bin/env bash
# Run from the project root. Supply Zig 0.17.1 via PATH or ZIG.
set -eu
source=ffmpeg-9.0.3
ZIG="${ZIG:-$(command -v zig)}"
export ZIG
zigdir="$(dirname "$(realpath "$ZIG")")"
mkdir -p work/web-build
cd work/web-build
export ZIG_LOCAL_CACHE_DIR="$PWD/zig-cache"
export ZIG_GLOBAL_CACHE_DIR="$PWD/zig-global"
if ! test -f "$source.tar.xz"; then
  cp "../../tools/web/$source.tar.xz" .
fi
echo "ca9648b3add91f598ae8fecdddc18d8e58adc210efff22fd14a3ed39664aa7da  $source.tar.xz" | sha256sum -c -
if ! test -d "$source"; then tar -xf "$source.tar.xz"; fi
for t in cc ar ranlib; do
  args=''
  if test "$t" = cc; then args='-target wasm32-wasi -Oz -fno-sanitize=undefined'; fi
  printf '#!/bin/sh\nexec "$ZIG" %s %s "$@"\n' "$t" "$args" > "zig-$t"
  chmod +x "zig-$t"
done
cd "$source"
if ! test -f ffbuild/config.mak; then
  ./configure --arch=wasm32 --target-os=none --enable-cross-compile \
    --cc=../zig-cc --ar=../zig-ar --ranlib=../zig-ranlib --nm=false \
    --disable-all --disable-autodetect --disable-debug --disable-doc --disable-programs \
    --disable-asm --disable-inline-asm --disable-pthreads --disable-w32threads \
    --disable-os2threads --disable-network --disable-iconv --enable-small --enable-avcodec --enable-swscale \
    --enable-decoder=indeo5,cinepak,adpcm_ms --extra-cflags=-ffunction-sections
fi
# Zig supplies sys/mman.h, though WASI lacks mmap without a separate emulation library.
if grep -q "^#define HAVE_MMAP 1" config.h; then sed -i 's/^#define HAVE_MMAP 1$/#define HAVE_MMAP 0/;s/^#define HAVE_SYS_MMAN_H 1$/#define HAVE_SYS_MMAN_H 0/' config.h; fi
make -j"${JOBS:-6}" libavcodec/libavcodec.a libavutil/libavutil.a libswscale/libswscale.a
../zig-cc -I. ../../../tools/web/codecs.c libavcodec/libavcodec.a libswscale/libswscale.a \
  libavutil/libavutil.a -mexec-model=reactor -Wl,--gc-sections -Wl,--strip-all \
  -Wl,--max-memory=33554432 -o ../legacy-avi.wasm
mkdir -p ../../../source/web/codecs
target=../../../source/web/codecs
install -m 644 ../legacy-avi.wasm "$target/"
cp COPYING.LGPLv2.1 "$target/LGPL-2.1.txt"
cp LICENSE.md "$target/FFmpeg-license.txt"
if test -f "$zigdir/lib/libc/wasi/LICENSE"; then
  cat "$zigdir/LICENSE" "$zigdir/lib/libc/musl/COPYRIGHT" \
    "$zigdir/lib/libc/wasi/"LICENSE* > "$target/Zig-WASI-licenses.txt"
fi
