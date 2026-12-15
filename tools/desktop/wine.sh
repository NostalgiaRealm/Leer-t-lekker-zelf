#!/usr/bin/env bash
# Run with xvfb-run -a -s '-screen 0 1280x900x24 -nolisten tcp -noreset'.
set -euo pipefail
umask 077
version=$(node -p "require('./package.json').version")
zip="work/release/$version/packages/Learning-Land-$version-win-x64.zip"
test -f "$zip"
id=$(sha256sum "$zip" | cut -d' ' -f1)
base="$PWD/work/desktop/wine-${id:0:16}"
mkdir -p "$base"/{app,state/{home,run,shots}}
if test -f "$base/route.pcm"; then
  run=$(mktemp -d "$base/preceding-XXXXXXXX")
  mv "$base/route.pcm" "$run/"
  for item in wine-test.json application.log shots; do
    if test -e "$base/state/$item"; then mv "$base/state/$item" "$run/"; fi
  done
  mkdir -p "$base/state/shots"
fi
printf '%s\n' "$base" >work/desktop/last-wine
sha256sum "$zip" >"$base/artifact.sha256"
wine --version >"$base/version"
unzip -oq "$zip" -d "$base/app"
cmp "$base/app/LearningLand.exe" "work/release/$version/unpacked/win-unpacked/LearningLand.exe"
image=$(find work/nl/iso/1/ -name '*.iso' -print -quit)
test -f "$image"
cp "$XAUTHORITY" "$base/xauth"
printf '%s\n' "$DISPLAY" >"$base/display"
socket="/tmp/.X11-unix/X${DISPLAY#:}"
sink="ll_desktop_$$"
sink_id=$(pactl load-module module-null-sink sink_name="$sink" rate=44100 channels=2)
export PULSE_SINK="$sink" PULSE_SOURCE="$sink.monitor"
parec --format=s16le --rate=22050 --channels=1 >"$base/route.pcm" &
record_pid=$!
finish() {
  kill "$record_pid" 2>/dev/null || true
  pactl unload-module "$sink_id" || true
}
trap finish EXIT
bwrap --die-with-parent --unshare-net --unshare-pid --new-session \
  --ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib64 /lib64 \
  --ro-bind /etc /etc --dev /dev --proc /proc --tmpfs /dev/shm --tmpfs /tmp --tmpfs /var --dir /var/cache \
  --ro-bind "$socket" "$socket" --ro-bind "$base/xauth" /tmp/xauth \
  --ro-bind "$XDG_RUNTIME_DIR/pulse/native" /tmp/pulse \
  --setenv XAUTHORITY /tmp/xauth --setenv PULSE_SERVER unix:/tmp/pulse \
  --bind "$base/state" /state --ro-bind "$base/app" /app \
  --ro-bind "$PWD/$image" /disc/LL01.iso --ro-bind "$PWD/work/nl/files/1/1" /disc/issue \
  --ro-bind "$PWD/tools/desktop/wine-inner.sh" /entry.sh \
  --ro-bind "$PWD/tools/desktop/wine-test.mjs" /wine-test.mjs \
  --chdir /state /bin/bash /entry.sh "$@"
