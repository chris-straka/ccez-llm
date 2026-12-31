# How Ccez LLM handles a conversation

[Project overview](../README.md) · [User guide](README.md) · [Run the checks](#running-the-checks)

A user can send a message, switch to a different chat, and open a word
card while the first reply is still arriving. On Android, the operating
system can also suspend the WebView mid-reply. Two decisions keep these
actions independent. Each reply belongs to a specific message from the
start, and the app can run a network request outside the WebView.

## Following a reply

```mermaid
flowchart TD
    A["Check the draft, chat and provider"] --> B
    B["Reserve a reply in the original chat"] -->|Web, desktop, images or on-device| D["TypeScript provider"]
    B -->|Android text chat with a remote model| E["Rust background task"]
    D -->|Stream callbacks| F["Update and save the matching reply"]
    E -->|Token events| F
    E --> G["Write a turn file"]
    G -->|Completion or recovery| F
```

The [SvelteKit page](../src/routes/+page.svelte) wires together the
[components](../src/lib/components/), chat state, and platform events.
The [routing decision](../src/lib/turns.ts) keeps image requests on the
multimodal TypeScript path. Android’s on-device model uses its own
[provider bridge](../src/lib/ondevice/provider.ts).

[Sending and retrying](../src/lib/send-turn.ts) share the same checks.
Resolving a provider can take long enough for the user to switch chats
or press Send again. Before appending a question, the app checks the
original chat, provider and last message again. The composer clears only
if its text and attachments still match the submission. The
[send tests](../src/lib/send-turn.test.ts) delay provider resolution to
exercise these cases without a network request.

### Switching chats during a stream

[Chat state](../src/lib/chat.ts) captures the chat ID and the new reply
ID before the provider starts. Each chat has its own abort controller.
A token updates the matching reply even if the user has opened another
chat. Deleting the original chat leaves nothing for that callback to update.

The first token appears immediately. While the page is visible, later
tokens accumulate until the next animation frame. This limits how often
the app parses and sanitizes Markdown. Replacing the reply object makes
each change visible to Svelte’s reactive state. Stopping keeps the text
already received and removes a still-empty placeholder.

[Streaming tests](../e2e/streaming-integrity.e2e.ts) switch chats during
a reply and check the second chat’s draft and scroll position. Another
case adds an annotation to the sent message while the answer streams.

### Editing a question while the answer streams

The [inline editor](../src/lib/inline-editor.svelte.ts) opens a separate
draft. It shows the question’s prose and rebuilds the saved annotation
block from surviving references. The [editor tests](../src/lib/inline-editor.test.ts)
check that an unrelated note never enters the saved message.

If the user changes the question currently being answered,
[reply activity](../src/lib/reply-activity.svelte.ts) stops the old
request. After cancellation, it checks the chat and message IDs before
discarding the partial answer and retrying. Editing an older question
leaves later replies intact. The [cancellation tests](../src/lib/reply-activity.test.ts)
cover a chat switch and a replacement reply arriving during that wait.

### Returning to Android

The [Rust runner](../src-tauri/src/turn.rs) reads server-sent events
and emits tokens to the WebView. A [foreground service](../src-tauri/src/turn_service.rs)
helps keep the process alive. The runner also writes a result file with
the turn, chat, and message IDs. The API key stays out of that file.

When the app returns, [NativeTurns](../src/lib/native-turns.svelte.ts)
waits for credentials, scans the files, and checks who still owns each
request. A file marked as streaming can already be stale by the time the
scan reaches it.

| What the scan finds                                 | Action                                                                         |
| --------------------------------------------------- | ------------------------------------------------------------------------------ |
| A completed result with a matching placeholder      | Apply the result to the saved reply.                                           |
| A live runner from an earlier WebView               | Reattach to it so completion and Stop still work.                              |
| A dead runner with an eligible pending reply        | Rebuild the request and send it again. This can incur another provider charge. |
| A missing message or a turn stopped in this session | Discard the obsolete result.                                                   |

Scans run serially. The [recovery tests](../src/lib/native-turns.test.ts)
cover overlapping scans, process death, and a completion that arrives
while a scan is waiting. [Routing tests](../src/lib/turns.test.ts)
cover image handling and the wire format.

### Keeping the two implementations consistent

The [TypeScript client](../src/lib/providers/openai-compat.ts) and Rust
runner both handle streamed replies, tool calls, and follow-up requests.
For example, a model may start writing an answer before requesting a
page. Both engines retract that provisional text, fetch the page, and
continue with the result. They bound the number of tool rounds and
calls per round.

[Shared examples](../fixtures/provider-turns.json) replay identical provider
responses through [TypeScript](../src/lib/providers/provider-contract.test.ts)
and [Rust](../src-tauri/src/turn/tests/provider_contract.rs). Both tests
check the outgoing tool schema, tool results in later requests, the order
of visible tokens and retractions, fetch indicators, final text and usage.
The cases include a fragmented tool call, a follow-up that answers directly,
an empty follow-up, an unknown tool, and a provider rejecting tools with
HTTP 400. The TypeScript transport is stubbed. Rust talks to a loopback
server. Both use the same synthetic page text.

When fixing a discrepancy, add the provider response and expected behavior
to the shared file. Run both clients from the repository root.

```sh
bunx vitest run src/lib/providers/provider-contract.test.ts
cargo test --manifest-path src-tauri/Cargo.toml --locked --lib shared_provider_contract
```

The [provider tests](../src/lib/providers/openai-compat.test.ts) and
[native tests](../src-tauri/src/turn.rs) also exercise engine-specific paths.
[DeepSeek](../src/lib/providers/deepseek.ts) uses its own search and
page-reading tools. The client keeps the returned steps and citations
with the reply so the [sources list](../src/lib/web-sources.ts) reflects
the actual lookup.

The saved DeepSeek default is `deepseek-flash`. The Mac gateway resolves
this alias itself. For direct API requests and the logged-in web proxy,
LLM takes the Flash ID from the existing Words sync and keeps the last
valid ID for offline use. Android also gets the ID with its usual
Keys response, including for Home Ask. A manual model or custom endpoint
keeps its saved value. Model updates require no extra requests.

## Looking up a word

Consider _les rues se parent de lumières_. Looking up _parent_ in
isolation can suggest the noun “parent.” In this sentence it is a form
of _parer_, meaning the streets are decked out in lights.

A deliberate lookup sends the selected text, a short sentence and the
UTF-16 offset of the tap to Words at `/review/selection`. The
[annotation controller](../src/lib/annotation-drafts.svelte.ts) keeps
the lookup attached to its passage. Hovering and receiving a reply do
not request readings. Typed questions and follow-ups still go to the
chat provider.

After a temporary preview failure, [shared hints](../src/lib/shared-words.ts)
can give the open card a provisional meaning. On Android, the signed Words
provider checks its local data first and can resolve the same tap once.
A correction notification rereads local data while the card is open.
On a Mac, the local `~/.local/bin/words-hint` helper receives just the
selected text on stdin and a language code. Existing app packs can still
fill a gap. Provisional text stays out of drafts, the queue and save guards.
On-device chat and detected credentials skip the shared lookup.

[WordList](../src/lib/wordList.svelte.ts) sends the same selection when
starring or removing a word, together with the headword and meaning
shown. If Words reports a changed reading, the popup refreshes and
the learner can decide again. Offline actions keep their original
timestamp and reading in the queue. A tap without a reading gets one
before its first save. The queue drops the sentence after a definitive
answer. Opening, returning to the app and coming back online also drain the
queue. Android asks Words to reconcile a pending direct answer before a
fresh preview and invalidates the exact rejected pair after a conflict.
While visible, LLM waits at `/words/changes` for a revision. A new revision
triggers the same queued sync, so only a regular `/words` pull advances the
saved cursor. Hiding the app cancels the wait and leaves saves alone.
Older servers still sync on the events above. The demo stays local.

[Browser tests](../e2e/word-card.e2e.ts) cover the preview and save
requests, card persistence, Japanese readings and right-to-left Arabic text.
[Grammar practice](design/grammar-practice.md) uses a separate record
of what the learner looked up and demonstrated.

## Where chat interactions live

The [chat page](../src/routes/+page.svelte) connects the visible thread,
composer, and overlays. Each stateful controller belongs to one page
instance. Getters let an event handler read the current chat or DOM
element even after the user switches threads.

To follow an interaction, start with the event in the table. A plain
TypeScript module can decide what a key or gesture means from the facts
at that instant. A Svelte controller keeps state that must survive
several events, such as a partially typed note. The page coordinates
actions that cross boundaries, such as closing an inline editor before changing chats.

| Interaction                          | Where to start                                                                                                                                                                                                              | Regression test                                                             |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Select text                          | [Pointer selection](../src/lib/pointer-selection.ts) coordinates click counts and [drag boundaries](../src/lib/message-drag.ts). The [selection menu](../src/lib/selection-menu.svelte.ts) handles placement and dismissal. | [Dragging and menu timing](../src/lib/selection-menu.test.ts)               |
| Swipe or hold a message              | [Single-touch handling](../src/lib/thread-touch.ts) remembers the original row and finger. A second finger cancels the hold and hands the gesture to multi-touch.                                                           | [Interrupted holds and code scrolling](../src/lib/thread-touch.test.ts)     |
| Reveal message controls              | [Action row](../src/lib/action-row.svelte.ts) pauses dismissal during a press and keeps controls accessible while speech or a reading is in progress.                                                                       | [Holds and idle timeouts](../src/lib/action-row.test.ts)                    |
| Tap a word                           | [Message taps](../src/lib/message-taps.ts) wait briefly for a second tap. A scroll, a new selection or a change to the tapped text can cancel the pending note.                                                             | [Interrupted taps and repeated words](../src/lib/message-taps.test.ts)      |
| Edit a sent note                     | [Sent notes](../src/lib/sent-refs.svelte.ts) track the message and note number. The [card](../src/lib/components/SentRefs.svelte) restores focus to its own edit button after saving or canceling.                          | [Editing and dismissal](../src/lib/sent-refs.test.ts)                       |
| Keep a selection open                | [Selection events](../src/lib/selection-events.ts) preserve the quote while the user presses a menu button or a streamed reply replaces the selected text.                                                                  | [Lost highlights and touch handles](../src/lib/selection-events.test.ts)    |
| Pin a reading to a message           | [Message aids](../src/lib/message-aids.svelte.ts) keep local readings independent and match model results to the source text. Only lines containing Arabic go to the model for tashkeel.                                    | [Pins and cancellation](../src/lib/message-aids.test.ts)                    |
| Display pronunciation                | [Reading panels](../src/lib/reading-panels.svelte.ts) own the pending reading and text tint. [Layout](../src/lib/reading-panel-layout.ts) locates each word in the rendered message.                                        | [Repeated words and delayed readings](../src/lib/reading-panels.test.ts)    |
| Show or hide the composer            | [Prompt visibility](../src/lib/prompt-visibility.svelte.ts) tracks activity and focus. [Composer layout](../src/lib/composer-layout.ts) reserves space for the draft.                                                       | [Focus and idle timers](../src/lib/prompt-visibility.test.ts)               |
| Paste an image                       | The composer and inline editor each have their own [attachment list](../src/lib/editor-attachments.svelte.ts). A file read belongs to the draft that started it.                                                            | [Tag removal and late file reads](../src/lib/editor-attachments.test.ts)    |
| Keep the composer above the keyboard | [Keyboard viewport](../src/lib/keyboard-viewport.ts) measures the visual viewport and applies a height limit when the WebView leaves the layout at full height.                                                             | [Keyboard opening and closing](../e2e/keyboard-pin.e2e.ts)                  |
| Focus the composer on a phone        | [Mobile layout](../src/lib/mobile-layout.ts) records the thread position before focus. It restores the position only if the keyboard leaves the field fully visible.                                                        | [Focus during a resize or another press](../src/lib/mobile-layout.test.ts)  |
| Switch or branch a chat              | The [chat session](../src/lib/chat-session.svelte.ts) saves drafts, attachments, notes and scroll positions for the chat being left. A branch takes only sent messages through the selected row.                            | [Draft isolation and previews](../src/lib/chat-session.test.ts)             |
| Keep a reading position              | [Thread scroll](../src/lib/thread-scroll.svelte.ts) restores a saved message offset or follows a reply at the bottom.                                                                                                       | [Resizing, previews and streaming](../src/lib/thread-scroll.test.ts)        |
| Move between messages                | The [thread cursor](../src/lib/thread-cursor.svelte.ts) remembers where Ctrl+G started and keeps jumps within the visible part of a trimmed chat.                                                                           | [Focus, trimming and delayed highlights](../src/lib/thread-cursor.test.ts)  |
| Jump to a question                   | The [waypoint menu](../src/lib/waypoint-menu.svelte.ts) tracks the active chat while the [rail and touch sheet](../src/lib/components/Waypoints.svelte) handle focus and dismissal.                                         | [Keys](../e2e/waypoints.e2e.ts) and [taps](../e2e/mobile-waypoints.e2e.ts)  |
| Jump to a quote                      | [Quote navigation](../src/lib/quote-navigation.ts) checks the space above the composer and starts the highlight once the destination is visible or scrolling settles.                                                       | [Overlapping jumps](../src/lib/quote-navigation.test.ts)                    |
| Filter the chat list                 | The [sidebar](../src/lib/sidebar-list.svelte.ts) keeps the keyboard cursor in the filtered rows and preserves the target of a rename.                                                                                       | [Focus, search and rename](../src/lib/sidebar-list.test.ts)                 |
| Change type size                     | [Text sizing](../src/lib/text-sizing.ts) separates font scale from composer and message widths.                                                                                                                             | [Width and scale shortcuts](../src/lib/text-sizing.test.ts)                 |
| Scroll with the keyboard             | [Scroll shortcuts](../src/lib/scroll-shortcuts.ts) choose which panel receives a key. [Motion](../src/lib/scroll-motion.ts) handles taps and held keys.                                                                     | [Overlays, focus and key sequences](../src/lib/scroll-shortcuts.test.ts)    |
| Close a panel                        | [Escape](../src/lib/escape-key.ts) and [Android Back](../src/lib/androidBack.ts) choose from the same set of open panels. The page carries out the choice.                                                                  | [Competing panels](../src/lib/escape-key.test.ts)                           |
| Right-click a word                   | [Pointer speech](../src/lib/pointer-speech.ts) checks for a foldable block, an intentional selection or a word under the pointer. A phone long press opens a menu without speech.                                           | [Selection expansion and card languages](../src/lib/pointer-speech.test.ts) |
| Read a phrase aloud                  | In follow mode, the [reader session](../src/lib/reader-session.svelte.ts) ignores speech callbacks from earlier phrases.                                                                                                    | [Pausing and switching phrases](../src/lib/reader-session.test.ts)          |
| Inspect a character                  | The [inspector](../src/lib/character-inspector.svelte.ts) keeps the component history and discards stroke paths that arrive for an earlier view.                                                                            | [Back navigation and held arrows](../src/lib/character-inspector.test.ts)   |
| Open a link in the browser pane      | The [browser host](../src/lib/browser-host.svelte.ts) coordinates focus, menus and overlays with the native webview.                                                                                                        | [Opening tabs and closing the page](../src/lib/browser-host.test.ts)        |
| Drag with the middle button          | [Middle-button handling](../src/lib/middle-button.ts) distinguishes a click from a drag that folds a message or switches chats.                                                                                             | [Drag and release](../src/lib/middle-button.test.ts)                        |
| Open the chat list                   | [Drawer gestures](../src/lib/drawer-gestures.ts) distinguish a swipe from scrolling code or dragging a text selection.                                                                                                      | [Swipes and empty-chat taps](../src/lib/drawer-gestures.test.ts)            |
| Use several fingers                  | [Multi-touch handling](../src/lib/multi-touch.ts) tracks the fingers through lifts, movement and cancellation.                                                                                                              | [Pinches, holds and partial lifts](../src/lib/multi-touch.test.ts)          |
| Remove an annotation                 | A [badge hold](../src/lib/badge-hold.ts) checks the scroll position and the note again before deleting.                                                                                                                     | [Interrupted holds](../src/lib/badge-hold.test.ts)                          |

### Following a note through focus changes

Select the second occurrence of a Japanese word and start a note. The
browser may clear the selection as soon as the textbox takes focus.
The [reading panels](../src/lib/reading-panels.svelte.ts) keep the message
ID and occurrence so a delayed reading can still find that exact word.

The [note editor](../src/lib/note-editor.svelte.ts) keeps a typed question
open when scrolling hides the phone keyboard. A tap elsewhere saves it.
On desktop, Enter files the note and returns focus to the composer. A
short guard prevents that same Enter from sending the chat draft. A fresh
pointer press ends the guard immediately.

The [editor tests](../src/lib/note-editor.test.ts) cover these transitions,
including opening a second note while the first fades. The
[browser tests](../e2e/annotation-repeats.e2e.ts) verify the highlight
against the rendered text.

### How a shortcut reaches the right target

Pressing **A** during a listening drill can reveal a clip, annotate selected text
or just type a letter. Three steps decide who gets the key.

1. [Keyboard capture](../src/lib/shortcut-keys.svelte.ts) checks for browser pane shortcuts first and leaves text composition to the input method. The [language menu](../src/lib/language-menu.svelte.ts) and reader get the next opportunity to handle the key.
2. [Listening shortcuts](../src/lib/listen-shortcuts.ts) pass focus, hover and selection to the [drill rules](../src/lib/listen.ts). A hovered clip can show its transcript. Selected text takes priority over that clip, and a focused composer keeps the letter.
3. [Message shortcuts](../src/lib/message-shortcuts.ts) prefer the selected range. Without a selection, the annotation shortcut can look up the word under the pointer. The [annotation controller](../src/lib/annotate-mode.svelte.ts) opens or files the note.

The [chat page](../src/routes/+page.svelte) checks these handlers in order.
[Prompt shortcuts](../src/lib/prompt-shortcuts.ts) check the hidden prompt,
character inspector and shortcuts filter before deciding whether to dismiss
an empty draft. The [prompt tests](../src/lib/prompt-shortcuts.test.ts)
distinguish blocking a chat shortcut from preventing a keystroke. For
example, the shortcuts filter needs the browser to insert a space.

[Workspace shortcuts](../src/lib/workspace-shortcuts.ts)
share one snapshot of focus, hover and the open answer card. The
[priority tests](../src/lib/workspace-shortcuts.test.ts) cover a few
important distinctions. For example, an answer card can claim **E**
before a hovered message, while a field keeps the letter. Undo reaches
the browser if there is no deleted message to restore.

The [row shortcuts](../src/lib/message-actions.ts) keep edits out of sidebar
previews. [Cut](../src/lib/message-clipboard.ts) waits for a successful copy,
then checks the original chat, message ID and text before deleting anything.
A [browser test](../e2e/row-hide.e2e.ts) removes the row during that wait
and checks that the following message survives.

The [drill tests](../src/lib/listen.test.ts) cover competing actions. The
[browser tests](../e2e/listen.e2e.ts) exercise the same keys in a running drill.

### What runs at startup

[Launch settings](../src/lib/startup-settings.ts) read the saved prompt timeout
before autosave can populate it. An older phone with no saved preference
keeps the prompt visible. The [launch tests](../src/lib/startup-settings.test.ts)
also cover a speech engine check that finishes after the page closes.

[Editor focus](../src/lib/editor-focus.ts) retries desktop focus on the next
frame, then measures the composer after paint. The
[focus tests](../src/lib/editor-focus.test.ts) move the cursor to another
field between frames. The [study session](../src/lib/study-session.ts)
keeps vocabulary and grammar in sync and defers the import of older cards.
Its [tests](../src/lib/study-session.test.ts) cover cancellation and repeated
storage warnings.

### What happens when the page closes

The [page mount](../src/routes/+page.svelte) connects platform services,
incoming drafts and touch handling before attaching the composer.
[Pointer listeners](../src/lib/thread-pointer.ts) handle badge presses before
starting a drag, so clicking a second badge can finish the current note.
The [pointer tests](../src/lib/thread-pointer.test.ts) verify that order and
the release of listeners on teardown.

Each page owns an abort signal. It removes DOM listeners and stops native
subscriptions, including ones that finish registering after the page closes.
[Shell event handling](../src/lib/shell-events.ts) checks the signal again
when an event arrives because native unsubscription can take time.

Ordering matters on startup too. [External input](../src/lib/external-input.ts)
registers the Android share listener before asking the shell to forward a
waiting selection. The [lifecycle tests](../src/lib/shell-events.test.ts)
close the page during registration and check that the selection stays queued.

A [background update](../src/lib/background-updates.ts) can finish after
its window closes. The [update tests](../src/lib/background-updates.test.ts)
cover late downloads and check that a restart waits while a draft or a
reply is in progress.

### From pixels to editable text

[Image input](../src/lib/image-input.svelte.ts) sends attachments and
screen captures through the same [recognizer](../src/lib/image-recognition.ts).
It tries the native engine when the language is supported. If a second
pass fails, the first result remains available.

An attachment inserts text at the cursor. A screen capture files text
directly into the thread without asking the chat model for a reply.
[Low-confidence captures](../src/lib/image-input.test.ts) wait for the
user to review the text first. With Game line enabled, a separate
[overlay session](../src/lib/game-line-session.ts) translates the latest
line. Its [concurrency tests](../src/lib/game-line-session.test.ts) finish
two translations and two annotation requests in reverse order.

### Following a hands-free turn

1. The [microphone](../src/lib/microphone.svelte.ts) serves the composer, notes and hands-free conversation one at a time. A [startup test](../src/lib/microphone.test.ts) delivers a transcript before the operating system returns its stop handle.
2. The [conversation session](../src/lib/hands-free-session.svelte.ts) waits for the composer to accept the transcript, then tracks the reply by chat. [Session tests](../src/lib/hands-free-session.test.ts) cover stopping before the provider is ready and receiving another chat’s answer.
3. [Read-aloud](../src/lib/read-aloud.ts) selects the language. [Speech playback](../src/lib/speech-playback.svelte.ts) tracks the current utterance across native and browser voices. A [late completion](../src/lib/speech-playback.test.ts) from a stopped utterance cannot restart the microphone.

### Following a search result

1. The [search dialog](../src/lib/components/SearchPalette.svelte) sends each edit to the [search controller](../src/lib/search-palette.svelte.ts). The controller waits for a pause in typing, then queries the [index](../src/lib/chatSearchStore.ts). Editing the query or closing the dialog invalidates pending results.
2. Choosing a result switches chats by ID. The page checks the message ID again before highlighting it on the next frame. This prevents a fast chat switch from highlighting the same row in another conversation.
3. On a phone, choosing a message in a chat with multiple matches opens [in-chat find](../src/lib/thread-find.svelte.ts) without raising the keyboard. The cursor counts only matches in the visible part of the thread.

The [search tests](../src/lib/search-palette.test.ts) complete requests out of order. The [find tests](../src/lib/thread-find.test.ts) cover trimmed history and phone navigation. The [browser tests](../e2e/search.e2e.ts) check focus, dismissal and the jump between chats.

## Storage and network boundaries

| Data                 | Where it goes                                                                                                                                                                                                                                             |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chats and notes      | [Chat history](../src/lib/chat.ts) and [annotations](../src/lib/annotation-drafts-store.ts) use local storage. A [search index](../src/lib/chatSearchStore.ts) uses IndexedDB and a worker when available.                                                |
| Settings             | [Settings persistence](../src/lib/settings-persistence.svelte.ts) waits for credential loading and flushes on page hide. The [save tests](../src/lib/settings-persistence.test.ts) cover redacted file copies and temporary offline provider changes.     |
| Provider credentials | [Native releases](../src-tauri/src/lib.rs) use Keychain, Windows Credential Manager, Linux Secret Service, or Android Keystore. Desktop debug builds can cache credentials in a gitignored file.                                                          |
| Browser credentials  | [Web storage](../src/lib/secrets.ts) encrypts credentials with Web Crypto. IndexedDB holds the non-extractable key. If a write fails, the new credential stays in memory. [Browser tests](../e2e/web-credentials.e2e.ts) exercise both failures.          |
| Model requests       | The selected endpoint receives the request context. The hosted login option uses a [Pages function](../functions/api/ai/deepseek/[[path]].ts) with a server-side key. The [provider registry](../src/lib/providers/registry.ts) defines the other routes. |
| Study activity       | [Vocabulary](../src/lib/wordList.svelte.ts) and [grammar events](../src/lib/grammarHistory.ts) use the private practice service when reachable. The local demo disables both sync paths.                                                                  |

### Saving from two tabs

Each tab keeps its last local [chat snapshot](../src/lib/chat-archive.ts).
On save, it applies changes by chat and message ID to the latest stored
history. Web Locks serialize browser saves where available. A tab can
keep streaming without replacing the conversation it has open. Reload
to see another tab’s changes.

Separate appends survive. If two tabs send at once, each answer stays
beside its original question. An unrelated save cannot revive a deleted
chat. When both tabs edit the same message, the stored version wins and
the other tab warns the reader to copy their edits before reloading.
[Merge tests](../src/lib/chat-archive.test.ts) cover conflicts and failed
writes. A [two-tab test](../e2e/persistence-reload.e2e.ts) adds a chat
while an older tab renames a different one.

[Notes](../src/lib/annotation-drafts-store.ts) merge by annotation ID
under the [same lock](../src/lib/history-storage.ts). A failed write
leaves the previous snapshot intact. Before replacing unreadable data,
the app saves and reads back a recovery copy. If that fails, the original
stays in place.

The [reply checkpoint](../src/lib/reply-recovery.ts) saves the question
with its placeholder, then the first text, periodic updates and the latest
text on page hide. Only the stored snapshot marks the reply unfinished.
The normal completion or deliberate stop replaces that snapshot. The
Android background runner uses its own recovery queue.

### Backup and recovery

The [backup importer](../src/lib/history-backup.ts) checks a versioned
file, assigns fresh IDs and reconnects notes and summary markers.
It adds to the latest stored data while holding the history lock.
It rolls back earlier writes if a later storage write fails, then updates
the live chat list only on success. Local storage cannot guarantee an
atomic multi-file write across a process crash. [Failure tests](../src/lib/history-backup.test.ts)
cover each write and [browser tests](../e2e/history-backup.e2e.ts)
exercise the actual file picker and download.

## Running the checks

Use Node.js 24 and Bun. From the repository root, install with
`bun install --frozen-lockfile`. The [local demo](../README.md#try-the-local-demo)
and the frontend checks run without native build tools.

```sh
bun run test
bun run check
bun run lint
bun run build
```

For a focused browser run, stop any running Vite dev server first.
Playwright starts its own. The selection and public demo tests run in
Chromium and WebKit. The [demo test](../e2e/public-demo.e2e.ts) checks
that a visitor can inspect words and send follow-ups without calling a
provider or changing previously stored chats and credentials.

```sh
bunx playwright install chromium webkit
bun run test:e2e e2e/public-demo.e2e.ts e2e/streaming-integrity.e2e.ts e2e/word-card.e2e.ts e2e/sel-menu.e2e.ts
```

With Rust and the platform build dependencies installed, run
`cargo test --locked --lib` from [src-tauri](../src-tauri/). The
[macOS development launcher](../scripts/tauri-dev.sh) depends on a
local signing identity. The browser workflow needs no certificate.

[CI](../.github/workflows/check.yml) runs frontend checks, splits the
Playwright suite into eight shards, and compiles Rust for macOS,
Windows, Linux, Android, and iOS. Browser tests use simulated shell
events for native features. The [release workflow](../.github/workflows/release.yml)
publishes the signed Android APK and checksum as soon as they pass verification.
The same release keeps the previous desktop update available until the Mac,
Windows and Linux downloads and signatures have passed verification. The
desktop job then replaces `latest.json`. Retry failed desktop jobs without
rebuilding Android.
