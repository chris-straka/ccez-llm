# Open work

Use the [architecture guide](docs/architecture.md) to find the relevant
code and regression tests. Remove an item when it ships.

## Reliability

- Verify recovery when a browser closes before the first reply token or
  while a phrase has only a preliminary answer.
- Check that a delayed search index restore cannot replace a newer index.
- Check rapid star toggles, inflected forms, and saving a raw phrase when a
  lookup fails. Align the phrase length limit with the practice service.
- Check that interrupting Mac speech delivers cancellation to the original
  utterance. Compare voice quality across regions when the system has no
  preferred voice.
- Test a stalled annotation request through the desktop command socket
  and confirm the timeout releases the caller.

## Platform support

- Exercise the installed Windows and Linux builds on hardware.
- Verify multiplexed listening clips in the Android emulator. Add word
  timing outside macOS, starting with Android. Other platforms currently
  use pauses between phrases.
- Test an entire conversation through the local Apple model. Check
  dictionary preview timing and the fallback when the model is offline.
- Investigate OpenCode Zen support beyond Android. Account for browser
  origin restrictions and the different [provider request formats](src/lib/providers/zen.ts).
  The desktop transport and any proxy for the web need a design decision.
- Review the shell content security policy, endpoint changes in the
  desktop settings file, and network boundaries for fetches and updates.

## Reading and interaction

- Verify single-character drags and double-click word selection for Chinese
  text on macOS. Check highlight contrast under kanji readings against
  the [original example](docs/feedback/2026-10-13/right-click-kanji-furigana-overlap.jpg).
- Check keyboard focus when the dictionary manager or capture overlay
  opens in an inactive window. Investigate any recurrence of the
  [browser pane redraw issue](docs/feedback/2026-11-10/browser-scroll-afterimage.jpg).
- Verify the star on completed word cards and the display of previously
  learned words. Evaluate layered phrase translations and contextual
  meanings against the [word card design](docs/design/word-cards.md).

The [2026 product notes](docs/archive/product-notes-2026.md) and
[November review](docs/archive/review-2026-11-13.md) preserve the original
reports, design choices and deferred ideas.
