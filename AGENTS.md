# Ccez LLM — agent handoff

Tauri 2 + Svelte 5 (runes) + TypeScript BYOK chatbot with language-learner
aids. Desktop (macOS primary, Windows/Linux) plus Android from the same
codebase, and a static web build. The frontend owns UI and state; the Rust
backend is thin and privileged (Keychain/Keystore, updater, native
TTS/OCR/dictation, page fetch, Android background turns).

## Where to run tests

Keep all LLM testing off the owner's primary Mac (`z`) unless they
explicitly request a local run. This includes headless tests, dev servers,
test builds, browser automation, live demo checks and the native app tour.
Use hosted CI or a remote fleet worker. Select a remote target explicitly
because an unrestricted fleet job can land on the primary Mac. Use
`fleet run --linux --snapshot` for frontend checks and add `--emulator`
for Android. Run Mac-specific checks on a remote Mac. If no suitable
worker is available, report the missing verification.

## Repo map

- `src/routes/+page.svelte` — the chat route wires together state, effects,
  and components. See "Structural debt" and the
  [interaction map](docs/architecture.md#where-chat-interactions-live).
- `src/lib/components/` — markup + CSS per surface (Composer, ThreadView,
  MessageArticle, NewsPanel, settings panels, …).
- `src/lib/*.ts` — pure logic and separate DOM helpers, one concern per module.
  `src/lib/*.svelte.ts` — domain controllers that own their `$state`
  (`annotate-mode`, `news-mode`, `annotation-drafts`, `reading-panels`,
  `prompt-visibility`, `thread-scroll`).
- `src/lib/providers/` — OpenAI-compatible streaming + tool loop.
- `src-tauri/src/` — Rust commands. `turn.rs` runs the same turn loop
  natively (Android background turns) and must mirror the TypeScript
  provider; `page_text.rs` mirrors the `tools.ts` cleaners for it.
- Home Ask (Android): ccez-launcher binds `AskService`
  (`gen/android/.../HomeAsk.kt`, a Messenger behind the
  `ASK_FROM_HOME` permission: this app's key, or the launcher's
  certificate in `res/values/home_ask.xml`). It answers with DeepSeek
  (keyring key, else the Mac) and saves each thread to
  `home-asks.json`; `home_asks.rs` hands that to `importHomeAsks`
  (`chat.ts`), which files it as chat `home-<id>`. Change the message
  shape on both sides together.
- Quick Ask (macOS): ⌃⌥Space anywhere (`quick_ask.rs`) drops the
  `/quick-ask` window, Spotlight-style (made on first use, never at
  launch). The window only shows the thread; the main window answers
  (`quickAsk.ts`, `serveQuickAsk`) and files it as chat `quick-<id>`. An
  answer that lands while the window is down comes as a notification;
  ⌃⌥Space or the Dock shows it. No menu bar icon (the owner keeps
  ccez-sketch's as the only one). The red button hides the main window on
  the Mac (it has to stay alive to answer); the Dock icon brings it back.
  `e2e/quick-ask.e2e.ts` runs the window headless with a stand-in shell
  (`e2e/quick-ask-mock.ts`): test it that way while the owner is at the
  machine, never by opening the dev app's window on their screen.
- `e2e/*.e2e.ts` — Playwright, seeded via `e2e/helpers.ts`. Specs import
  `test`/`expect` from `e2e/fixtures.ts`, which fails any test that
  throws an uncaught page error; Tauri stubs need `transformCallback`
  (copy `e2e/mock-shell.ts`). CI (`check.yml` e2e, eight shards) runs
  the whole suite headless on Linux, so specs must not lean on the
  host: Mac-only rows pin `pinMacPlatform`, speech specs stub
  `SpeechSynthesis.prototype.getVoices`, and timing specs measure in
  the page, never across Playwright round trips.
- `scripts/` — release, dev-shell signing, data generators.
- `docs/` — platform notes and standing design decisions (index:
  `docs/README.md`).

## Commands

- `bun run dev` — browser-only preview at http://127.0.0.1:1420/. No Tauri
  APIs; everything must degrade cleanly here.
- `scripts/tauri-dev.sh` (`bun run tauri:dev`) — the only supported full
  shell launch on macOS: builds, signs with the local self-signed
  "Ccez Dev" cert (never re-mint it), runs with `--no-watch`. Rust edits
  need Ctrl-C and relaunch. Debug builds keep keys in the gitignored
  `src-tauri/.dev-secrets.json`, so rebuilds don't hit the Keychain.
- MCP driver sessions: `tauri-plugin-mcp-bridge` is debug-only,
  desktop-only, localhost-bound; it loads after a dev-shell relaunch.
- Driving the real Mac engine on a remote test Mac:
  `bun scripts/drive-app.ts` builds and opens "Ccez LLM Dev" in the
  background (own identifier, so its own data and keys; no link
  scheme, no updater). `bun scripts/drive.ts` then runs JavaScript,
  clicks, keys and native snapshots through the bridge (`shot`,
  `js`, `click`, `key`): no mouse, keyboard or focus. `tour` shoots
  a fixed review set (chat, chat list, every Settings page, a word
  card) into `.screenshots/tour/`: run it after any UI change, since
  WebKit-only layout bugs don't show in Chromium. `--window quick-ask`
  runs js/click/key/shot in the quick Ask window instead. To relaunch,
  quit it by its id `studio.ccez.app.dev` (osascript `quit`) and
  wait for it to exit: opening a running copy brings it forward.
  Debug builds turn off WKWebView occlusion, so a covered window
  still paints. The bridge never ships in release builds (it would
  let any local program read chats and keys).
- The owner's settings from a terminal: `bun scripts/settings.ts get
[key]` / `set <key> <value>` (`--dev` for the dev app). The desktop
  app mirrors its settings, keys blanked, to `settings.json` in its
  data folder and applies an edit there within a second, or at its
  next launch (`settings_file.rs`).
- App help: the chat model answers questions about the app by
  fetching `https://ccez-llm.invalid/help`, which both engines answer
  from `src/lib/app-help.ts` (its flows, plus the shortcuts registry).
  DeepSeek can't take `fetch_url` beside its own web tools, so its
  chat carries the guide in the system prompt instead (`replyPrompt.ts`).
  After changing the guide or the gestures, `bun scripts/app-help.ts`
  regenerates the Android runner's copy (`app-help.test.ts` fails
  until it does).
- `bun run test` (Vitest), `bun run check` (svelte-check strict),
  `bun run lint`, `bun run build`; CI runs all four. Agent worktrees
  under `.claude/` and `.muse/` are excluded from Vitest and ESLint
  (stale repo copies: they tripled the suite and ran lint out of
  memory).
- `bun run format` (Prettier, then `cargo fmt`) before committing; CI
  runs `format:check`'s two halves. Generated, vendored, and captured
  files are listed in `.prettierignore`.
- Rust: `cd src-tauri && cargo test --lib` (CI runs `cargo check --locked`
  per target plus `cargo test --locked`).
- Dictionaries (word cards): `bun scripts/dict-build.ts all` (or named
  languages) builds one pack per language in the menus into `.dict-cache/out/` (gitignored). Sources download, compressed as
  served, into `~/.cache/ccez-dict/`, which ccez-lang and ccez-tube read too (same file names);
  `bun scripts/dict-publish.ts` uploads them to the `dictionaries`
  release, which the app downloads per language on first use
  (`src-tauri/src/dict.rs`). Packs carry each form's split
  (`scripts/dict-morph.ts`); `bun scripts/dict-probe.ts fr franchi`
  prints what a built pack knows about a word. That release stays a prerelease never
  marked Latest: app updates read `/releases/latest`. The release
  workflow's prune deletes only `v*` releases; it once took this one.
- Licenses (Settings → Licenses): `bun scripts/licenses.ts` regenerates
  `src/lib/licenses.generated.json` from node_modules and `cargo
metadata` after a dependency change (`licenses.test.ts` fails until
  it runs); data and font credits live in `src/lib/licenses.ts`.
- Web: `bun run build:web` → `build/`. Cloudflare Pages project
  `personalized-llm-client` builds `main` on push and serves
  https://llm.ccez.uk (`docs/platforms/web-deploy.md`).

## Verification economy

- Playwright: one invocation per file with combined `-g` patterns, then the
  whole file once; batch files into one invocation. No probe specs, no
  re-runs "just to look", no parallel same-file runs.
- Check the remote test worker for stale dev servers before e2e. Leave
  the owner's local shells alone. Never stop another session's MCP server
  or browser unless its parent is dead.
- Read failures from the run that produced them; don't re-run for details.
- Spec-only changes (`e2e/`, `*.test.ts`) never touch the running app: say
  no restart is needed.
- Device-only paths (Android, Windows, Linux): an honest
  "unverified on device" note, never a pass claim. Android verifies on the
  emulator on f through fleet (`fleet run --emulator`; headless: `-no-window`, SwiftShader graphics;
  the x86_64 image runs the arm64 release APK through its ARM
  translation), never the owner's phone unless they ask that turn.
  Emulator frame rates are emulator numbers, not phone numbers.

## Architecture rules (learned the hard way)

- Chat state is a plain object in `$state` with function updates
  (`chat.ts`). Class instances in `$state` never re-render (a `.svelte.ts`
  controller is a plain `const` whose fields are runes — that's fine).
- Never mutate a message in place: streaming replaces (`map` + local
  accumulator) because proxy signals capture values on first read.
- Reads that must subscribe need a synchronous read inside the effect;
  async-only reads never subscribe.
- Keyboard shortcuts use a capture-phase listener (the editor swallows
  combos); guard on `event.code` (⌥R once produced `®`).
- Three runtimes for every Tauri call: shell, plain browser, jsdom. Guard
  with `tauriBackendAvailable()` (`secrets.ts`) or try/catch with a local
  fallback; dynamic-import plugins so node/jsdom never load them. Never let
  `invoke` throw into UI teardown.
- Secure-storage keys arrive asynchronously after first paint
  (`hydrateSecrets`); anything that judges "no key" must wait for it.
- Two engines, one contract, kept in lockstep: the TS provider
  (`providers/openai-compat.ts`) and `turn.rs` share tool rounds, caps,
  error copy, and the `fetch_url` description. Change one, change both.
- DeepSeek (`providers/deepseek.ts`, three routes in `registry.ts`):
  quick work (`chat()`: notes, titles, summaries, grading) always sends
  `thinking: disabled`; the chat (`stream()`) sends the dial's level
  (low by default) plus DeepSeek's own `deepseek_web_search` and
  `deepseek_read_url` in place of `fetch_url` (they can't be combined).
  Its `server_tool_calls`, thinking and citations are kept on the reply
  (`webCalls`, `reasoning`, `webCited`; `web-sources.ts` reads them for
  the sources row) and go back to DeepSeek in later turns. `turn.rs`
  mirrors all of it (`server_tools`, `quick_extra_body`).
- Voice: `SpeakCallbacks` in `voice.ts` fronts web `speechSynthesis` and
  native engines (`nativeTts.ts` → `tts.rs` AVSpeechSynthesizer on Mac,
  `tts_android.rs` on Android, whose WebView has no `speechSynthesis` at
  all). Progress arrives as `tts-word` / `tts-done` events tagged with an
  utterance id; always check the id so stale cancels can't reset newer
  speech.
- Apple frameworks from Rust go through `objc2` bindings only. No `.m`, no
  Swift sidecar.
- No API downloads Apple voices. The app picks the best installed voice per
  locale and deep-links
  `x-apple.systempreferences:com.apple.preference.universalaccess` from
  Settings → Voice → Add voices; that pill's tooltip names the in-pane
  path (Accessibility → Read & Speak → System Voice → Manage Voices), and
  nothing on screen does (owner, 2026-12-11: no helper text). Never write
  "Spoken Content" (pre-26 name).

## Conventions

- Settings: `settings.ts` (`defaultSettings`, `loadSettings`). Secrets go
  through `secrets.ts` (Keychain / Android Keystore / encrypted
  localStorage on web with a memory-only fallback), never into persisted settings. Never commit
  `src-tauri/.dev-secrets.json`.
- Types are compiler feedback: `strict`, `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`, type-aware lint (`no-floating-promises`:
  `void` your promises), branded ids (`ChatId` / `ChatMsgId` /
  `AnnotationId`). TS stays on v6 until `svelte-check` allows v7.
- `@types/node` is never global (`types: []`); tooling imports `node:*`
  explicitly. The webview has no `process`.
- Tests sit next to code (`foo.test.ts`). Pure logic must import without
  Tauri or DOM. Vitest defaults to node; DOM tests start with
  `// @vitest-environment jsdom`. Two runners only: Vitest and Playwright.
  Test behavior, not source text: a source-string assertion is only for
  what neither jsdom nor Playwright can observe.
- Verification screenshots go in `.screenshots/` (gitignored).
- UI taste: minimalist, animated, quiet. Plain prose, no emojis, no
  unsolicited notifications or badges. Enter sends, Shift+Enter newline.
  Honor `prefers-reduced-motion`. Text size must reach very large scales
  (an owner's relative needs giant type): never narrow the size range.
- Shortcuts menu (registry in `shortcuts.ts`, rendered by
  `ShortcutsModal.svelte`): rows sit in sections, hovered-message keys
  first (their keys drop the "Hover +"); names are sentence case and
  pithy; `·` separates alternatives (each draws as a chip), and a
  sequence reads `, then`. `dd` copy has no parentheses.
  Deliberately removed, do not re-add:
  New line, Stage message, Scroll messages, Export chat, Translate
  selection, and the `· Enter cycles · repeat closes · 1 hit closes bare`,
  `· past newest mints one`, `· again stops` trailers. Phones show no `h2`.
- Rust: keep new code clippy-clean and `rustfmt`-formatted (older modules
  still carry warnings).
- `TODO.md` holds open work only. Delete items when they ship; the commit
  message is the record. Comments describe the code as it is, never which
  plan or audit section produced it.

## Structural debt

`+page.svelte` script is the hotspot. Decompose it two ways: pure
decisions over an explicit facts snapshot in `src/lib/*.ts` (the
`keybindings.ts` way, unit-tested), and domain state plus its effects
into a `src/lib/*.svelte.ts` controller when one domain is mutated from
many places. Markup keeps moving into components. New `onKey` branches
follow that split, never new untested guard soup.

Don't extract for line count. A move doesn't pay when the
controller needs a long callback list to do anything (the removed
FlashcardsMode took 17). No big-bang moves of `onKey` or the touch listeners: pull a
decision out when you change it.

## Source control

Standing authorization: commit and push as you go. Each finished unit of
work gets its own commit once its gates are green, pushed straight to
`origin/main`. Never batch unrelated work. Tag and cut releases via
`scripts/release.ts` without asking, picking the bump from the changes
(features since the last tag → minor, fixes only → patch), gates green
first. Never amend, rebase, or force-push without an explicit ask in that
turn. Name files explicitly, never `git add -A`. One shared local
checkout: a commit is already on the user's disk, so never say "pull".

Never let git or a browser prompt for a password. The remote is HTTPS via
the `gh` token; if a push would prompt, stop and report. Keychain dialogs
during a session almost always come from the dev app, not git: check with
`/usr/bin/log show --last 1h --predicate 'process == "securityd" AND
eventMessage CONTAINS "displaying keychain prompt"'` (zsh shadows `log`).
Playwright Chromium launches with `--use-mock-keychain`
(`playwright.config.ts`; same flag for any ad-hoc browser probe), so a
prompt from a Playwright browser means something launched without it.

## Owner context

- Studies French and German (chats) and Japanese (Ace Attorney via
  BlueStacks, read through the capture-OCR chord). CJK voices are
  installed locally (`say -v '?'`), so multilingual read-aloud is
  verifiable on the Mac.

## Silent tests (owner, 2026-11-05)

Tests and checks never make sound on the owner's machines: it distracts them
while they work, and they've asked many times. Playwright runs with `--mute-audio` and
`e2e/fixtures.ts` stubs `speechSynthesis` and mutes media (macOS speaks past the
flag); keep both, and use the same for one-off scripts. The desktop and Android
apps: never let a check speak or play out loud; mute the device first.
