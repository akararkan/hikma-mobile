#!/usr/bin/env bash
# Cold start (TotalTime from `am start -W`), median and p90.
# Usage: scripts/perf/android_startup.sh [package] [activity] [runs]
#   defaults: com.ika.mobile .MainActivity 10
# Env:      WARMUP=1 (default) discards the first run; ANDROID_SERIAL picks a device.
# Install a RELEASE build first (scripts/perf/build-release-apk.sh) — a dev build is always slower.
# TotalTime is until the first frame of the activity, NOT until the feed is usable:
# read the in-app marks (src/shared/perf/marks.ts) for "feed visible".
set -euo pipefail
. "$(cd "$(dirname "$0")" && pwd)/_adb.sh"
PKG="${1:-com.ika.mobile}"; ACT="${2:-.MainActivity}"; RUNS="${3:-10}"; WARMUP="${WARMUP:-1}"
device_banner
times=""; n=0; i=0
total=$((RUNS + WARMUP))
while [ "$i" -lt "$total" ]; do
  i=$((i + 1))
  adb shell am force-stop "$PKG"; sleep 2
  out="$(adb shell am start -W -n "$PKG/$ACT" | tr -d '\r')"
  t="$(printf '%s\n' "$out" | awk '/TotalTime:/ {print $2}')"
  if [ -z "$t" ]; then echo "run $i: no TotalTime in output" >&2; continue; fi
  if [ "$i" -le "$WARMUP" ]; then echo "run $i: ${t} ms (warm-up, discarded)"; else echo "run $i: ${t} ms"; times="$times $t"; n=$((n + 1)); fi
  sleep 3
done
[ "$n" -gt 0 ] || { echo "no successful runs" >&2; exit 1; }
printf '%s\n' $times | sort -n | awk '
  { a[NR] = $1 }
  END {
    m = a[int((NR + 1) / 2)]; p = a[int(NR * 0.9 + 0.5)]; if (p == "") p = a[NR]
    printf "runs: %d  median: %d ms  p90: %d ms  min: %d ms  max: %d ms\n", NR, m, p, a[1], a[NR]
  }'
