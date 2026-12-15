#!/usr/bin/env bash
set -eu
export HOME=/state/home XDG_RUNTIME_DIR=/state/run WINEPREFIX=/state/pfx
export WINEDEBUG=-all WINEDLLOVERRIDES='winemenubuilder.exe,mscoree,mshtml='
export LANG=en_US.UTF-8 LIBGL_ALWAYS_SOFTWARE=1
if [[ $1 == wine ]]; then
  if ! test -d "$WINEPREFIX/drive_c"; then
    wineboot -u
    wineserver -w
  fi
  ln -snf /app "$WINEPREFIX/dosdevices/e:"
fi
cd /state
/usr/bin/node /wine-test.mjs "$@"
