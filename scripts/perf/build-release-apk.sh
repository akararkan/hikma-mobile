#!/usr/bin/env bash
# Build a RELEASE APK for measuring (never judge speed from a dev build).
# Usage: scripts/perf/build-release-apk.sh [abis]     default abis: arm64-v8a
# gradle.properties lists armeabi-v7a,arm64-v8a,x86,x86_64 (right for a dev client and the Play
# AAB); a phone only needs its own ABI, so this overrides it for the measuring build.
# It signs with the debug keystore (android/app/build.gradle) — fine locally, NOT for the Play Store.
# Installing the result REPLACES the debug dev client on that phone; `npx expo run:android` puts it back.
set -euo pipefail
ABIS="${1:-arm64-v8a}"
cd "$(cd "$(dirname "$0")/../.." && pwd)/android"
# EXPO_PUBLIC_PERF_REPORT=1 makes the app print ONE '[perf-report] {...}' line (startup spans) to logcat:
#   adb logcat -s ReactNativeJS:W | grep perf-report
NODE_ENV=production EXPO_PUBLIC_PERF_REPORT=1 ./gradlew assembleRelease -PreactNativeArchitectures="$ABIS" --console=plain
APK="app/build/outputs/apk/release/app-release.apk"
ls -l "$APK" | awk '{print "apk:", $9, $5, "bytes"}'
echo "mapping (R8 ran if present): $(ls app/build/outputs/mapping/release/mapping.txt 2>/dev/null || echo MISSING)"
echo "install:  adb install -r android/$APK"
