#!/usr/bin/env bash
# Shared by the perf scripts: find adb (PATH first, then the default SDK location)
# and make sure exactly one device is selected. Source this file; do not run it.
if command -v adb >/dev/null 2>&1; then ADB="$(command -v adb)"
elif [ -x "$HOME/Library/Android/sdk/platform-tools/adb" ]; then ADB="$HOME/Library/Android/sdk/platform-tools/adb"
else echo "adb not found (install Android platform-tools or add it to PATH)" >&2; exit 2; fi

count="$("$ADB" devices | awk 'NR>1 && $2=="device" {n++} END {print n+0}')"
if [ "$count" -eq 0 ]; then echo "no Android device connected (check the cable, USB debugging, and the 'Allow USB debugging' prompt)" >&2; exit 3; fi
if [ "$count" -gt 1 ] && [ -z "${ANDROID_SERIAL:-}" ]; then
  echo "more than one device connected: set ANDROID_SERIAL=<serial> (adb devices -l)" >&2; exit 4
fi
adb() { "$ADB" "$@"; }

# Record what was measured on: every number in a report must carry this.
device_banner() {
  echo "device: $(adb shell getprop ro.product.model | tr -d '\r') | android $(adb shell getprop ro.build.version.release | tr -d '\r') (API $(adb shell getprop ro.build.version.sdk | tr -d '\r')) | RAM $(adb shell grep MemTotal /proc/meminfo | tr -d '\r' | awk '{printf "%.1f GB", $2/1048576}') | animation scale $(adb shell settings get global window_animation_scale | tr -d '\r')"
}
