# Checking an installed release

These checks exercise the packages that people actually download. Use a
published tag that still has assets. No provider account is required.

## Windows and Linux

Run the [Installed packages workflow](https://github.com/chris-straka/ccez-llm/actions/workflows/installed-smoke.yml)
from the Actions tab or with the GitHub CLI.

```sh
gh workflow run installed-smoke.yml --ref main -f tag="$(gh release view --json tagName --jq .tagName)"
```

Each job uses a fresh x64 runner. The Windows job installs the NSIS
package and looks for a responsive window and its WebView2 process.
The Ubuntu job installs the Debian package and checks for a visible X11
window and a WebKit web process under Xvfb.

These are startup checks. They leave ARM64 Windows, the AppImage,
upgrades, keyring prompts and interactive desktop integration for
separate tests. See the [Windows](windows.md) and [Linux](linux.md)
notes for the wider test plans.

## Android

The [emulator check](../../scripts/smoke-android.sh) uses a Linux fleet
worker with the Android SDK and an API 36 AVD named `ccez-llm-36`.
Its system image needs ARM translation to run the arm64 APK on x86_64.
The script copies the AVD configuration into a temporary directory,
boots silently without a window, and addresses only its own emulator.
It checks the installed version, dismisses the notification prompt,
waits for the WebView and editor, and saves a screenshot.

```sh
fleet run --linux --emulator --snapshot --cores 4 --mem 5 --timeout 10 \
  --artifacts .screenshots/android -- bash scripts/smoke-android.sh \
  "$(gh release view --json tagName --jq .tagName)"
```

The emulator exercises a fresh install. It cannot establish performance
on a physical device or verify every manufacturer's background limits.
