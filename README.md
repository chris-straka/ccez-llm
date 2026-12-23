# [Ccez LLM](https://github.com/chris-straka/ccez-llm)

A private BYOK chatbot for everyday questions, with built-in language-learner aids — Tauri 2 on macOS/Windows/Linux with a touch-first Android UI, Svelte 5
runes + TypeScript frontend, and a thin Rust backend (Keychain, updater,
native TTS). Keys and chats stay on-device. Vocabulary and grammar practice
can sync over the owner’s private network.

## What it does

- **The interface follows each chat.** Choose a reply language to switch
  the menus, study tools, and settings. Clear it to return to English.
  The app loads one bundled translation at a time. Switching languages
  makes no translation request and leaves saved messages and titles alone.
  The machine-assisted labels for historical languages are approximate.
  English is the fallback for missing labels.

- **News, Listen and Music.** After choosing a language, pick a headline
  in News and choose a conversation or summary, level and length. Back
  returns to your place in the headlines. In the app, Listen finds
  videos and channels with audio in that language. On desktop, Music
  accepts a song or YouTube link and can keep playing across chats.
  Both players share Video volume. Only Listen can boost it above 100%.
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
  the same provider checks your writing in the background. It skips
  attachments, folded pastes and reruns. An English question can still
  teach a study interest when it asks about the language. The subject
  can differ from the reply language. Short follow-ups use the previous
  answer for a local language hint. Ambiguous keywords alone in ordinary
  English conversation don't qualify. Each proposed edit must match its
  location in a visible correction or a separate proofread. Correct uses get checked
  for evidence of the whole rule. Up to three constructions can count per
  message. Proposed edits share one independent proofread. Explicit card
  lookups and questions can add a low-priority interest, including from
  Tube. For a lookup the model identifies the fixed parts of the construction
  before naming the rule. This temporary template stays out of practice history.
  Settings → Chat → Practice history shows the most recent study
  interest, correction, correct use and example in a reply for each rule.
  Hide and Restore sync across devices for 60 days without changing the
  evidence. When a word repeats in a paragraph or a study item suggests several
  rules or competing readings, the current provider checks the evidence
  against the original excerpt in the background.
  Previewing a card does nothing. Repeated lookups cannot build up
  the score. Background requests can use API credit.
  Old cards contribute saved construction names locally. Settings → Chat →
  Review past chats uses the current provider for excerpts from retained
  study messages, corrections and answered annotations on this device,
  five at a time. Lookups retain the selected occurrence in context.
  Review skips completed items and deliberate abstentions. Malformed
  results stay eligible for retry. Undated items show their import date.
  Review never awards mastery.
  Ordinary replies and news discussions can model a relevant construction
  alongside due vocabulary. Higher scores receive more turns, with
  a two-reply rest shared after sync. The service keeps the two most
  recent suggestions or rests per language, separate from scores.
  All active rules are eligible for credit when used correctly. The shared service flags broad topics and related
  rules so only concrete targets rotate and related rules are spaced
  apart. After a successful fresh reply the answering provider may check
  up to 4,000 characters of its prose for a verbatim example. An example
  records exposure, never mastery. Rotation continues even if a check
  fails or the construction didn't fit.
  Grammar scores sync over the same private network as the vocabulary.
  Only labels, their practice guidance, timestamps, score changes, hide and restore choices,
  exposure events, import flags and random event and lookup IDs sync.
  On Android a fresh reply can resume its practice step after the chat
  reloads. It keeps the original language and suggested rule. Recovery
  skips grading if the provider, server origin or model changed.
  Offline changes retry on reconnect. The last 60 days of evidence feed
  practice across active targets in each language. Chats and corrections stay out
  of the practice history.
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
