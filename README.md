# [Ccez LLM](https://github.com/chris-straka/ccez-llm)

A private BYOK chatbot for everyday questions, with built-in language-learner aids — Tauri 2 on macOS/Windows/Linux with a touch-first Android UI, Svelte 5
runes + TypeScript frontend, and a thin Rust backend (Keychain, updater,
native TTS). No accounts, no cloud sync, no agents: keys stay on-device,
chats stay local.

## What it does

- **Chat, minus the clutter.** Multiple chats in a sidebar with
  timestamp labels, branch-from-here, rerun, message fold/delete/edit,
  collapsible pastes, image + text attachments with token estimates,
  and a waypoint strip for long threads.
- **Language-learner aids.** Auto-detected Chinese pinyin, Japanese
  furigana, and Arabic tashkeel (hover + A toggles, M shows pinyin, N
  shows furigana, hover peeks); highlight anything to annotate it, and
  the note folds into the next query. The selection menu reads the
  highlight aloud with a readings popup.
- **Grammar practice in chat.** After a new message in a study language,
  the same provider can make one extra, short grammar check on the writing,
  even with Correct off. The check skips attachments, folded pastes and
  reruns. The check can identify a new construction and reuse it in later
  checks. Only construction names, scores and dates enter the local
  practice history. Repeated mistakes raise priority, correct uses lower it,
  and evidence expires after 60 days. Ordinary replies and news discussions
  can model a relevant construction alongside due vocabulary when it fits.
- **Speech throughout.** Voice readback with word tracking, per-sentence
  voice matching (Latin reads Italian, Sanskrit Hindi until dedicated
  voices exist; highlights keep one voice across sentence fragments),
  word-level reads, dictation, and macOS system voices
  with downloadable-voice inventory.
- **Touch UI (Android).** Chat list drawer on a swipe right (or two
  fingers), a quick switcher on a two-finger hold, three-finger swipe
  to step chats, tap a word for its meaning above the text. Connected words
  share the underline. Tap the meaning to open the card. Double-tap
  to select a word or long-press for a longer
  selection with an in-app Annotate/Copy bar and Speak/Inspect dock —
  the OS text menu stays out of the way except inside the main prompt,
  which keeps its native Copy/Cut/Paste. Back closes what is open (a
  note, Settings, the chat list, the News or Listen panel) before the
  app. Tap-to-reveal message modes and light/dark/system themes.
- **Image text.** The OCR button reads pasted or attached images into
  selectable text: native Vision/WinRT recognition on desktop, an
  offline-cached fallback elsewhere that detects the image's own script
  (Japanese, Chinese, Russian, Arabic, Hindi, …) instead of assuming
  the reply language.
- **Study sheets.** Export or print the visible chat as a study sheet.
- **Providers.** DeepSeek (`deepseek-flash`, V4.1 Flash) three ways: with
  a key (on Android, from ccez-keys), keyless through the Mac's ccez-words
  (the desktop default), and keyless through llm.ccez.uk's login (the web
  default). Its own web search and page reading answer the chat, and each
  answer lists what it looked up (its searches and pages). Also OpenCode
  Zen (its /chat/completions models, free ones marked; Android app only
  for now, since Zen's API refuses browsers and webviews), custom
  OpenAI-compatible endpoints, per-key models, thinking-level control.

## Engineering

- Frontend owns UI/state (plain `$state` objects, never classes);
  streaming replaces message objects instead of mutating them.
- Every Tauri call degrades cleanly across three runtimes: Tauri shell,
  plain browser, jsdom tests.
- Colocated Vitest unit tests plus a Playwright e2e suite
  (seeded, desktop + mobile viewports); `svelte-check` strict and
  type-aware lint gate the tree.

`TODO.md` is the working checklist; `docs/README.md` indexes the rest.

Known-good revert points: gap parking `18dab6e` (Sep 2026) — annotation
badges park in word gaps; fade re-fire `5437c7c`.
