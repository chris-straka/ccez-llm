# Ccez LLM on macOS

[User guide](../README.md) · [Latest release](https://github.com/chris-straka/ccez-llm/releases/latest)

## Choose an installer

Open **Apple menu → About This Mac** and look for the chip or processor.
The release provides two disk images.

| Mac           | Download                          |
| ------------- | --------------------------------- |
| Apple Silicon | `CcezLLM-macos-apple-silicon.dmg` |
| Intel         | `CcezLLM-macos-intel.dmg`         |

Open the disk image, drag **LLM** into Applications, then launch it from
Applications. The app uses a self-signed certificate and has no Apple
notarization. If macOS blocks the first launch, check
[Apple’s guide to opening downloaded apps](https://support.apple.com/en-us/102445)
for the specific warning. The [web app](https://llm.ccez.uk/) and
[local demo](../../README.md#try-the-local-demo) are available without
installing a desktop bundle.

## Using the Mac app

- [Connect a model](../README.md#connect-a-model) with **Cmd+,**.
  **DeepSeek (Mac)** assumes access to a private network gateway.
- Press **Control+Option+Space** in another app to open Quick Ask.
  The main app handles the reply and saves the thread in the chat list.
- Closing the main window leaves the app running for Quick Ask. Click
  the Dock icon to reopen the window.

## Signing and updates

The [release workflow](../../.github/workflows/release.yml) builds
`aarch64-apple-darwin` and `x86_64-apple-darwin` separately. Both use
the same signing identity across releases to keep Keychain access
consistent. The in-app updater verifies its own signatures using the
public key in [tauri.conf.json](../../src-tauri/tauri.conf.json).
The `.app.tar.gz` archives, signature files, and `latest.json` are for
the updater.

The [development launcher](../../scripts/tauri-dev.sh) uses a separate
local certificate named `Ccez Dev`. The certificate is specific to the
development machine. For frontend work on a fresh checkout, use
`bun run dev`.
