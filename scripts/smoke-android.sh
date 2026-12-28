#!/usr/bin/env bash
# Run only in a Linux fleet emulator job. Use an empty writable data
# partition and target our emulator serial on every adb command.
set -euo pipefail
: "${FLEET_ARTIFACTS:?use fleet run --linux --emulator}"
: "${ANDROID_HOME:?Android SDK required}"
tag=${1:?provide a release tag}
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]
work=$(mktemp -d)
emulator_pid=
# shellcheck disable=SC2329 # EXIT trap below
cleanup() {
  if [[ -n "$emulator_pid" ]]; then
    kill "$emulator_pid" 2>/dev/null || true
    wait "$emulator_pid" || true
  fi
  rm -rf "$work"
}
trap cleanup EXIT
curl -fsSL --retry 3 -o "$work/llm.apk" "https://github.com/chris-straka/ccez-llm/releases/download/$tag/CcezLLM-android-arm64.apk"
# A private AVD directory avoids reusing or modifying another session's data.
avd=ccez-llm-36
mkdir "$work/$avd.avd"
cp "$HOME/.android/avd/$avd.avd/config.ini" "$work/$avd.avd/"
printf 'avd.ini.encoding=UTF-8\npath=%s/%s.avd\ntarget=android-36\n' "$work" "$avd" >"$work/$avd.ini"
export ANDROID_AVD_HOME="$work"
port=5618
serial=emulator-$port
adb start-server
if grep -q "^${serial}[[:space:]]" < <(adb devices); then
  echo "Port in use"
  exit 1
fi
"$ANDROID_HOME/emulator/emulator" -avd "$avd" -no-window -no-audio -no-snapshot -no-boot-anim \
  -gpu swiftshader_indirect -port "$port" >"$work/boot.log" 2>&1 &
emulator_pid=$!
device() { adb -s "$serial" "$@"; }
for _ in {1..120}; do
  kill -0 "$emulator_pid" || { tail -18 "$work/boot.log"; exit 1; }
  if [[ $(device shell getprop sys.boot_completed 2>/dev/null || true) = 1 ]]; then break; fi
  sleep 2
done
[[ $(device shell getprop sys.boot_completed) = 1 ]]
device shell input keyevent KEYCODE_WAKEUP
device shell wm dismiss-keyguard
device shell cmd media_session volume --stream 3 --set 0
device install "$work/llm.apk"
pkg=studio.ccez.app
device shell dumpsys package "$pkg" | grep -F "versionName=${tag#v}"
device shell am start -W -n "$pkg/.MainActivity"
for _ in {1..15}; do
  sleep 2
  device shell uiautomator dump /sdcard/hierarchy.xml >/dev/null 2>&1 || continue
  device exec-out cat /sdcard/hierarchy.xml >"$work/tree.xml"
  # First launch can present Android's notification permission sheet.
  if grep -q 'com.google.android.permissioncontroller' "$work/tree.xml"; then
    device shell input keyevent KEYCODE_BACK
    continue
  fi
  if grep -q 'android.webkit.WebView' "$work/tree.xml" && grep -q 'android.widget.EditText' "$work/tree.xml"; then
    device shell pidof "$pkg"
    device exec-out screencap -p >"$FLEET_ARTIFACTS/android.png"
    echo "Android $tag rendered the WebView and editor"
    exit 0
  fi
done
device exec-out screencap -p >"$FLEET_ARTIFACTS/android.png"
device logcat -d -b crash | tail -15
grep -oE 'class="[^"]+"|content-desc="[^"]+"' "$work/tree.xml" | sort | uniq -c | head -45
exit 1
