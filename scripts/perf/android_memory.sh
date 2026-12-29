#!/usr/bin/env bash
# Memory snapshot (run before and after a scroll session, note the totals), or a soak log.
# Usage: scripts/perf/android_memory.sh [package]                  # one snapshot
#        scripts/perf/android_memory.sh [package] soak [minutes] [every-seconds]
#        (soak prints a snapshot line every N seconds, default 30 min / 300 s: drive the app by hand)
# A steady upward trend over a soak is a leak. Use Android Studio's memory profiler to find it.
set -euo pipefail
. "$(cd "$(dirname "$0")" && pwd)/_adb.sh"
PKG="${1:-com.ika.mobile}"; MODE="${2:-once}"; MIN="${3:-30}"; EVERY="${4:-300}"
snap() { adb shell dumpsys meminfo "$PKG" | tr -d '\r' | grep -E "TOTAL PSS|TOTAL:|Java Heap|Native Heap|Graphics" | head -6 | tr -s ' ' | tr '\n' ';'; echo; }
device_banner
if [ "$MODE" != "soak" ]; then snap; exit 0; fi
end=$(( $(date +%s) + MIN * 60 ))
while [ "$(date +%s)" -lt "$end" ]; do echo "$(date +%H:%M:%S) $(snap)"; sleep "$EVERY"; done
