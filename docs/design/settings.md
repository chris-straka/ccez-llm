# Settings panel

Decided 2026-10-15, after the owner's report that the sliders were too
easy to misclick and the sidebar was small and hard to read
(`docs/owner-shots/2026-10-15-settings-sidebar.png`).

## Form: a window over the chat, a sheet on phones

On desktop Settings is a window centred over the dimmed chat (owner,
2026-10-24; it began as a panel docked on the right), up to 52rem wide,
with the groups listed down its left side. A click on the chat closes
it. Most settings change how the chat looks (text size, spacing,
widths, theme, message color) and the chat around the window shows
each change as it happens, so the window has no sample of its own.

On phones it is a full-screen sheet that covers the chat, so the
Reading group opens with a live sample (message size, spacing, gap,
and message color as currently set).

## Groups

One scroll, six groups, with a bar that jumps between them and marks
the current one (a sticky row of tabs on the sheet, the list down the
window's left): Reading, Voice, Layout, Look, Chat, Model, and Updates
where the app can update itself. Everything stays in one scroll so you
can still find a setting by scrolling. An opening whose provider needs
an API key and has none lands on Model, because nothing sends without
one; a keyless provider (DeepSeek through the Mac or the site's login)
opens on Reading.

## Controls

- **Steppers** (− value +) for sizes and spacing, where you want a
  repeatable number: text size, prompt text size, annotation popup
  size, line spacing, gap between messages, voice speed, interface
  size, and the prompt's idle hide (Always, 2 to 10 s, Never). Each
  press moves one rung of a ladder (`src/lib/settingSteps.ts`): fine
  steps near 100%, coarse steps toward 2000%, so giant type stays a
  few presses away. A stray click changes the value by one visible
  step at most.
- **Sliders** only for continuous values judged by ear or eye: voice
  volume, video volume, chat width, and prompt width. Only a press on
  the thumb moves them. A click or tap elsewhere on the track does
  nothing, the wheel is never read (scrolling past leaves them alone),
  and vertical strokes on a phone scroll the sheet.
- **Segmented choices** for small sets: theme, style tiles, message
  color, thinking level, the big-word reader's ways, and the provider
  row.
- **Checkboxes** for every on/off, the big-word reader included (owner,
  2026-12-11: it was the one switch). No switches.
- **Actions** (Refresh, Paste, Replace, Add provider, Play sample,
  Manage dictionaries, …) are the same pill as an unselected choice:
  the class `set-action` in `panels.css`, one rule shared with the
  choices. A new button in Settings takes that class, never a look of
  its own. Gestures, Updates and Licenses are whole rows with a
  chevron.

No helper text (owner, 2026-12-11). A sentence that only carried a
button is that button: Voice has one pill, Add voices, which opens the
system's voice settings (text-to-speech on Android, Speech on Windows,
Accessibility on the Mac, where the pill's tooltip names the way on to
Manage Voices, since no link reaches deeper). What stays is status
and errors, in a few words: "No fr-FR voices installed." (beside the
re-check and the pill), "Couldn't open settings.", a failed voice
list. The browser preview, which can open nothing, says "Web voices
only in the browser preview."

The value is shown once, inside the stepper or at the right of the
slider's name. Reset is a small link beside the name that only
appears when the value is off its default. The old drag-up-to-reset
gesture is gone: it was a misclick source.

Interface size steps rather than slides because the panel zooms with
it; a slider thumb would move out from under the pointer mid-drag.

Phones get thumb-sized targets: pills 2.5rem (40px) tall, stepper
buttons 2.9rem (about 46px). The desktop window is compact: pills
1.95rem, stepper buttons 2.1rem.
