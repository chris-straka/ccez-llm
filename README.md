# Ccez LLM

An AI chat app for language learners on **desktop, Android, and the web**.
Select a word in a reply to see how it’s formed and what it means in
that sentence. Ask a follow-up on the word card without losing the
message you were writing.

**[Try the demo](https://llm.ccez.uk/demo)** · [Web app](https://llm.ccez.uk/) · [Downloads](https://github.com/chris-straka/ccez-llm/releases/latest) · [Architecture](docs/architecture.md) · [User guide](docs/README.md)

Open the [French café conversation](https://llm.ccez.uk/demo), choose
**voudrais** and star it to add a note. Ask for a croissant and switch
to **Station** as the answer streams. Type a draft, then switch back.
The scripted demo runs in your browser without a download, login, or API key.

<p align="center">
  <a href="https://llm.ccez.uk/demo">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/cafe-dark.png">
    <img src="docs/images/cafe-light.png" width="680" alt="A French café conversation. The card for voudrais shows the stem voudr, the conditional ending ais, and the phrase je voudrais un café. A follow-up about a croissant is still in the composer.">
  </picture>
  </a>
</p>

## How it works

The web app and the macOS, Windows, Linux, and Android builds share a
**Svelte 5, SvelteKit, and TypeScript** interface. **Tauri 2 and Rust**
connect it to native speech, text recognition, and background services.

| Design question                                  | Implementation                                                                                                                                               |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| What if the user switches chats mid-reply?       | [Track each stream by chat and message ID](docs/architecture.md#following-a-reply) and recover Android replies from disk.                                    |
| Which meaning fits a word with several readings? | [Combine dictionary entries with sentence context](docs/architecture.md#looking-up-a-word) and withhold ambiguous previews.                                  |
| How does a note survive a change of focus?       | [Keep the question anchored to the selected word](docs/architecture.md#following-a-note-through-focus-changes) while a reading loads or the keyboard closes. |
| When should a correction count toward practice?  | [Match the proposed edit to its clause](docs/design/grammar-practice.md) and track examples separately from the learner’s own writing.                       |
| How does the interface adapt to the reader?      | [Load one of 51 translations](src/lib/ui.svelte.ts) as chats change and [test layouts at 2,000% text size](e2e/giant-text.e2e.ts).                           |

## Testing

The [demo tests](e2e/public-demo.e2e.ts) switch between concurrent replies,
restore unsent drafts, and verify that saved chats and settings stay untouched. You can
[run them against the live site](docs/platforms/web-deploy.md#public-demo)
in Chromium and WebKit.

The [browser tests](e2e/streaming-integrity.e2e.ts) switch chats while a
reply streams and check that the new chat keeps its draft and scroll position.
The [recovery tests](src/lib/native-turns.test.ts) simulate an interrupted
Android reply and check that a late completion prevents a duplicate request.
[Browser recovery tests](e2e/interrupted-reply.e2e.ts) reload before and
during the reply, then check that only an explicit retry sends a request.
The [installed package checks](docs/platforms/installed-checks.md) exercise
Windows and Linux installers and an Android emulator.

[Run the checks locally](docs/architecture.md#running-the-checks) or
[see the latest CI results](https://github.com/chris-straka/ccez-llm/actions/workflows/check.yml).

In a [local Chromium benchmark](docs/performance.md), isolating the scrollbar
animation cut the median time to display a simulated 80-word reply in a
300-message thread from 6.45 seconds to 1.35 seconds.

The [contribution guide](CONTRIBUTING.md) covers local setup and pull requests.
Use the [security policy](SECURITY.md) for sensitive reports.

## Use your own model

Open the [web app](https://llm.ccez.uk/) or run `bun run dev` at
[127.0.0.1:1420](http://127.0.0.1:1420/). In **Settings → Model**, choose
**DeepSeek** with your own key or add an OpenAI-compatible provider.
**DeepSeek (logged in)** and **DeepSeek (Mac)** require private access.

New profiles keep full chat history locally. In **Settings → Chat** you
can [back up and restore chats](docs/README.md#back-up-and-restore-chats)
or opt into a five-message limit. Remote providers receive the prompt and relevant context.
Word lookups and background grammar checks can also use API credit.
See [setup and data handling](docs/README.md#connect-a-model).

## Try the local demo

To try text selection, keyboard shortcuts, and saved chats with the same
[café script](src/lib/demo-replies.ts), run the full app locally with
**Node.js 24** and **Bun**. No API key or Rust toolchain is needed.

```sh
git clone https://github.com/chris-straka/ccez-llm.git
cd ccez-llm
bun install --frozen-lockfile
bun run demo
```

1. Open [the demo](http://127.0.0.1:1422/) and send **How do I order a coffee politely in French?**
2. Select **voudrais** in the reply, press **A**, then click the numbered badge to open the card.
3. Press **Esc** to close the card and **I** to bring back the prompt. Ask **What if I’d like a croissant too?**
4. Reload the page and click the badge again. The card is still attached to the original sentence.

The [local server](scripts/mock-llm.ts) supplies the replies and four word cards.
The app handles streaming, selection, and saving the conversation. Stop it with **Ctrl+C**.

[Development and testing](docs/architecture.md#running-the-checks) · [MIT license](LICENSE)
