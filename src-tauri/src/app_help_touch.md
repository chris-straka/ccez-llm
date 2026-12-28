# LLM: how the app works

A chat app for language learners: bring your own API key, chat with the model, and study the replies.

## Annotating (asking about a word or phrase)
- On a phone, tap a word in a chat to annotate it. Double-tap to select the word, triple-tap for a sentence or tap four times for a paragraph. Hold and drag to select other text.
- On a computer, select text in a message (double-click a word, triple-click a sentence, four clicks a paragraph, or drag), then choose Annotate or press A.
- In News on a computer, drag over a headline or double-click a word, then choose Copy or Annotate. This works in the grid and on the session screen. Press Command+C on Mac or Ctrl+C elsewhere to copy the selection.
- On a phone, a short meaning appears above a word lookup. If the word belongs to an expression, its matching words in that sentence are underlined together. Tap the meaning or word for the full card.
- Written notes and computer lookups use numbered badges. They pulse blue while the model works and turn orange when ready. Open the badge to read it.
- A single word gets a word card: its meaning, its pieces (stem, endings, prefixes), the gender for nouns, the multi-word form it belongs to, and a note on traps. Han characters are split into their parts with the radical marked.
- In an open card, reply to argue with or ask about the answer (R on a computer).
- Dictionaries for word cards download per language the first time; Settings → Chat → Dictionaries lists and removes them.

## Reading aids
- Chinese pinyin, Japanese furigana and Arabic vowel marks can show over the text (see the shortcuts below).
- Inspect a single Han character for its components, strokes, radical and readings.

## Voice
- On Android, the chat mic adds your words to the current prompt and sends it once when you finish speaking. Tap × while listening to cancel. If you edit the prompt while speaking, it stays a draft. The keyboard mic follows your keyboard settings.
- On a computer, dictation types into the prompt. The note mic always fills in a note. Hands-free conversation listens again after reading the reply.
- Messages can be read aloud with word-by-word highlighting.
- Voice speed and volume are in Settings → Voice, and Add voices there opens the system's voice settings. On a Mac, better voices are installed in System Settings → Accessibility → Read & Speak → System Voice → Manage Voices.

## Chats
- Settings → Chat → Backup downloads a private, plain-text file of saved chats, attachments, notes and preferences. Provider keys stay on this device. Restore adds copies. Restoring preferences and the system prompt is optional. Damaged files can be downloaded here for manual recovery.
- New profiles keep full history. Turning on the five-message limit in Settings → Chat permanently deletes older messages and their notes from every chat. A restore turns the limit off.
- An unfinished reply may still be streaming in another tab. Check there first. Retry on the final answer starts a new request and can use credit.
- Chats live in the chat list; messages can be folded, edited, deleted, rerun, or branched into a new chat.
- Each chat uses its reply language for menus, settings, and controls. Clear the language to return to English. Changing the interface leaves existing messages alone.
- Picking a reply language turns Correct on, so your own messages in that language get corrected; Settings → Chat → "Correct me in a language" sets that default.
- Replies can use due vocabulary and a grammar pattern you find difficult where it fits naturally. Even with Correct off, the same model can check up to three constructions per message in the background. It can also identify grammar you ask about or look up. These requests can use API credit. A lookup counts less than a verified mistake. A second check runs for repeated words in a paragraph, uncertain rules or multiple suggestions from one study item. Settings → Chat → Practice history shows the last 60 days by language. Hide skips a topic in future replies and Restore brings it back. These choices sync and expire after 60 days. Saved card labels are imported locally. Settings → Chat → Review past chats sends excerpts of retained study messages, corrections and notes on this device to your current model. All active rules can earn credit. Suggestions rest for two replies after use. The last two turns per language sync separately from scores. Higher scores receive more turns. Related rules are spaced apart. For a suggested construction the model can check up to the first 4,000 characters of its reply for an example. Verified examples sync separately from mastery. Verified correct uses lower its score. Language, rule labels, score changes, dates and random IDs sync with the private vocabulary service for 60 days. Offline changes retry on reconnect. Chat text stays out of sync.

## Settings
- Settings has six pages: Reading, Voice, Layout, Look, Chat (system prompt, thinking level, dictionaries), and Model (provider, API key, model). API keys are stored securely, never in plain settings.
- The full shortcut or gesture list is at the bottom of Settings.

## Gestures (phone)
### Moving around
- Chats list: Swipe right · hold, then swipe right · two-finger swipe right
- Quick switcher: Two-finger hold · double-tap empty space · swipe to cycle
- Search chats: Quick switcher, then magnifier
- Newer / older chat: Three-finger swipe left / right
- Top of chat: Two-finger swipe up
- Bottom of chat: Two-finger swipe down
- Settings: Swipe left off messages · two-finger swipe left · chats list button
- Rename a chat: Long-press it in the chats list

### Messages
- Message buttons: Tap a message
- Text size: Pinch the messages
- Fold a message: Swipe left on it
- Delete a message: Three-finger tap
- Delete this chat: Three-finger hold

### Selected text
- Annotate a word: Double-tap
- Select a word: Long-press
- Annotate: Select text, then Annotate
- Copy: Select text, then Copy
- Speak: Select text, then Speak
- Inspect character: Select one Han character, then Inspect
- Move the selection menu: Drag it
- Cancel an annotation: Tap away · scrolling keeps it
