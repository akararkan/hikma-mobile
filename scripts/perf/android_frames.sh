#!/usr/bin/env bash
# Janky frames while scrolling (dumpsys gfxinfo).
# Usage: scripts/perf/android_frames.sh [package] reset     # before the scroll test
#        scripts/perf/android_frames.sh [package] report    # after ~20 s of the SAME scroll gesture
# The output format varies a little between Android versions: read the raw lines too.
set -euo pipefail
. "$(cd "$(dirname "$0")" && pwd)/_adb.sh"
PKG="${1:-com.ika.mobile}"; MODE="${2:-report}"
if [ "$MODE" = "reset" ]; then adb shell dumpsys gfxinfo "$PKG" reset >/dev/null; echo "frame counters reset"; exit 0; fi
device_banner
adb shell dumpsys gfxinfo "$PKG" | tr -d '\r' | awk '
  /Total frames rendered|Janky frames|50th percentile|90th percentile|95th percentile|99th percentile|Number Missed Vsync|Number High input latency|Number Slow UI thread|Number Slow bitmap uploads|Number Slow issue draw commands|Number Frame deadline missed/ { print }'
