#!/usr/bin/env bash
# Run with xvfb-run -a -s '-screen 0 1280x900x24 -nolisten tcp -noreset'.
set -euo pipefail
umask 077
platform=wine
if [[ ${1:-} == linux || ${1:-} == wine ]]; then platform=$1; shift; fi
if [[ $platform == wine ]]; then target=win-x64; else target=linux-x64; fi
mapfile -t record < <(python3 -B tools/desktop/verify.py --locate "$target")
test "${#record[@]}" -eq 2
id=${record[0]}
zip=${record[1]}
test -f "$zip"
scratch="${LEARNING_LAND_DESKTOP_WORK:-$PWD/work/oneclick/desktop}"
mkdir -p "$scratch"
scratch=$(realpath "$scratch")
base="$scratch/$platform-${id:0:16}"
mkdir -p "$base"/state/{home,run,shots}
if test -f "$base/route.pcm"; then
  run=$(mktemp -d "$base/preceding-XXXXXXXX")
  mv "$base/route.pcm" "$run/"
  for item in wine-test.json application.log shots; do
    if test -e "$base/state/$item"; then mv "$base/state/$item" "$run/"; fi
  done
  mkdir -p "$base/state/shots"
fi
printf '%s\n' "$base" >"$scratch/last-$platform"
printf '%s  %s\n' "$id" "$zip" >"$base/artifact.sha256"
if [[ $platform == wine ]]; then wine --version; else uname -srmo; fi >"$base/version"
extract=$(mktemp -d "$base/run-XXXXXXXX")
python3 -B tools/desktop/extract.py "$zip" "$extract"
app=$extract
if [[ $platform == linux ]]; then
  app=$extract/$(basename "$zip" .zip)
  test -x "$app/learningland"
else
  test -f "$app/LearningLand.exe"
fi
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
  wait "$record_pid" 2>/dev/null || true
  pactl unload-module "$sink_id" || true
}
trap finish EXIT
bwrap --die-with-parent --unshare-net --unshare-pid --new-session \
  --ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib64 /lib64 \
  --ro-bind /etc /etc --dev /dev --proc /proc --tmpfs /dev/shm --tmpfs /tmp --tmpfs /var --dir /var/cache \
  --ro-bind "$socket" "$socket" --ro-bind "$base/xauth" /tmp/xauth \
  --ro-bind "$XDG_RUNTIME_DIR/pulse/native" /tmp/pulse \
  --clearenv --setenv DISPLAY "$DISPLAY" --setenv PATH /usr/bin:/bin \
  --setenv PULSE_SINK "$sink" --setenv PULSE_SOURCE "$sink.monitor" \
  --setenv XAUTHORITY /tmp/xauth --setenv PULSE_SERVER unix:/tmp/pulse \
  --bind "$base/state" /state --ro-bind "$app" /app \
  --ro-bind "$PWD/tools/desktop/wine-inner.sh" /entry.sh \
  --ro-bind "$PWD/tools/desktop/wine-test.mjs" /wine-test.mjs \
  --chdir /state /bin/bash /entry.sh "$platform" "$@"
