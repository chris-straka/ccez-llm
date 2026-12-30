# Using Ccez LLM

[Project overview](../README.md) · [Interactive demo](https://llm.ccez.uk/demo) · [Architecture and tests](architecture.md)

## Choose a version

[Try a French café conversation](https://llm.ccez.uk/demo) without a login
or API key. Star an underlined word to add a note. Ask for a croissant,
switch to **Station** during the reply, and ask which platform your
train leaves from. The replies follow a script. Reloading resets chats,
stars and notes. Unsent text stays in this tab when storage is available.
Choose **Start over** to clear both conversations and drafts.

The [local demo](../README.md#try-the-local-demo) lets you try the full
chat interface with the same example. For open-ended chat, use the
[web app](https://llm.ccez.uk/) or download a build from
[GitHub Releases](https://github.com/chris-straka/ccez-llm/releases/latest).

| Platform | What to open                        | Platform notes                                              |
| -------- | ----------------------------------- | ----------------------------------------------------------- |
| Web      | [llm.ccez.uk](https://llm.ccez.uk/) | [Static build and hosted services](platforms/web-deploy.md) |
| macOS    | Apple Silicon or Intel `.dmg`       | [Installation and signing](platforms/mac.md)                |
| Windows  | x64 or ARM64 `setup.exe`            | [Installer and shortcuts](platforms/windows.md)             |
| Linux    | x64 `.deb` or AppImage              | [Packages and dependencies](platforms/linux.md)             |
| Android  | ARM64 `.apk`                        | [Touch controls](#touch-controls)                           |

iOS has a [Simulator build](platforms/ios.md). There is no public iOS release.

## Connect a model

Open **Settings → Model**. On a computer, press **Cmd+,** on macOS or
**Ctrl+,** on Windows and Linux. On a phone, swipe left with two fingers.

- **DeepSeek** accepts your API key. The default **DeepSeek (logged in)**
  on the web needs a private login. **DeepSeek (Mac)** on desktop needs
  a gateway on a private network. Choose plain **DeepSeek** to use your own key.
- **Add a custom provider…** lets you name an OpenAI-compatible service.
  Enter its base URL (often ending in `/v1`) and model ID. Select
  **Add provider**, then enter the API key. The client appends
  `/chat/completions` to the base URL. The endpoint must allow requests
  from the browser or desktop WebView.
- **OpenCode Zen** supports chat completions in the Android app. Its
  endpoint blocks direct requests from browsers and desktop WebViews.
  **ML Kit (on-device)** depends on Android device support.
  **Apple (on-device)** needs a separate model server on a Mac.

For longer conversations, turn off **Settings → Chat → Keep only the last
5 messages** before you start. With the default on, older messages and the
notes attached to them are deleted.

## Study a conversation

1. **Choose a reply language.** In a new chat, pick a language from a
   regional menu. The menus and settings follow the active chat. Clear
   the language to return to English. Switching uses bundled translations
   and leaves existing titles and messages intact. Historical language
   translations are approximate. Missing labels fall back to English.
2. **Start writing.** Enter sends and Shift+Enter adds a line. If the
   prompt is hidden, press **I**. You can attach text or images, extract
   selectable text with OCR, or branch from an earlier message to try
   another answer.
3. **Ask about a word.** Select it and press **A**. Open its numbered
   badge to see the [word card](design/word-cards.md). Press **R** in
   the card to ask a follow-up. For a question about a longer passage,
   select it and press **Shift+A**. Each note has its own conversation.
4. **Read and listen.** Hover over a message and press **M** for Chinese
   pinyin or **N** for Japanese furigana. Arabic vowel marks and Han
   character inspection are also available. **Shift+R** reads a message
   aloud with word tracking. Adjust speed and volume in **Settings → Voice**.
5. **Revisit difficult patterns.** Choosing a language turns corrections
   on by default. **Settings → Chat → Practice history** shows what
   prompted each [grammar practice](design/grammar-practice.md) topic.
   You can hide or restore a topic there.

For a different starting point, pick a **News** headline, then choose a
discussion or summary, reading level, and length. In the installed app,
[Listen](design/listening.md) turns short video clips into transcription
exercises. On desktop, **Music** accepts a song title or YouTube link and
can keep playing across chats. You can also print or export the visible
conversation as a study sheet.

### Touch controls

Tap a word to see its meaning above the text. Related words in an
expression share an underline. Tap the meaning for the full card.
Hold and drag to select a longer passage, then choose **Annotate**.
Pinch to resize text. Swipe right for chats, hold two fingers for the
switcher, or swipe with three fingers to step between chats. Android Back
closes the active card, panel, or menu first.

The full [shortcut and gesture list](../src/lib/shortcuts.ts) is available
at the bottom of Settings.

## Back up and restore chats

New profiles keep all messages. Existing profiles keep their saved
setting. Check **Settings → Chat → Chat history** before you continue.
Enabling the five-message limit permanently removes older messages and
their notes from every chat. Disabling it stops future deletion.

In **Settings → Chat → Backup**, choose **Download**. The JSON file
contains saved conversations, attachments, word notes and follow-ups,
display and study preferences, and your system prompt. Keep it private.
It is plain text. Provider keys and endpoint settings stay on the device.
Anything you pasted into a message or prompt will be in the file.

Choose **Restore…**, select a file you trust and check the counts.
**Restore copies** adds separate conversations, even if the originals
are still present. Restore preferences only if you also want the previous
system prompt and appearance. Restoring chats turns off the five-message
limit. Reconnect your provider separately on a new device.

If the app cannot read a history file, download the damaged file from
the same section before clearing any storage. This is a raw copy for
manual recovery. The restore picker accepts a valid backup only. When
restoring into a damaged profile, the app keeps a recovery copy before
replacing unreadable data. If there is no room, free space or restore in
a fresh browser profile.

### Interrupted replies

If a tab closes during a reply, reopen the chat. It shows the last saved
text and an unfinished reply message. Check other tabs for a completed
answer first. **Retry** starts a new request for the last question and
may use credit. Copy any partial text you want to keep before retrying.
Reloading alone does not resend a chat question.

## Data and API usage

When you star a word or phrase, Words uses the selected text and its position
in the sentence to choose which meaning to teach first. For long sentences,
the app shares up to 360 characters around your selection. Its AI writes
fresh examples.

- **On this device.** The app stores chats and annotations locally.
  Installed releases use the platform credential store for provider
  keys. The web app encrypts saved keys. When it cannot store one, the key stays in this tab until you reload or close it.
  [Storage details and fallbacks](architecture.md#storage-and-network-boundaries)
  matter on shared devices.
- **At the provider.** A remote provider receives the prompt, relevant
  conversation context, and any attachments included in the request.
  An annotation sends the selection and its context separately.
  Titles, summaries, card previews, and grammar checks can generate
  additional requests. Background checks may use credit even with
  visible corrections off. **Review past chats** sends retained study
  excerpts to the currently selected provider.
- **Other services.** News and page lookups can request external content.
  The installed apps can download dictionary packs by language. The
  private vocabulary service can receive words, review activity, and
  [grammar events](design/grammar-practice.md#history-and-sync) when
  reachable. It does not synchronize the chat archive.

## Further reading

- [Performance measurements](performance.md) cover startup, search, retained memory and streaming.
- [Contributing](../CONTRIBUTING.md) and [security reporting](../SECURITY.md) explain how to send changes or report a problem.
- [Architecture and tests](architecture.md) follows a reply through the TypeScript and Rust implementations.
- [Word cards](design/word-cards.md), [grammar practice](design/grammar-practice.md), and [listening drills](design/listening.md) explain the learning tools.
- [Settings](design/settings.md), [color and contrast](design/colors.md), and the [browser pane](design/browser-pane.md) cover interface decisions.
- [Tauri plugins](design/plugins.md) and the [CJK component data evaluation](investigations/cjkdecomp-eval.md) record dependency choices.
- The [former Kotlin app](https://github.com/chris-straka/ccez-llm/tree/archive/android-native) predates the shared Tauri interface.
