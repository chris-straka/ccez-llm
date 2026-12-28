# Web deployment

[User guide](../README.md) · [Web app](https://llm.ccez.uk/) · [Storage and network boundaries](../architecture.md#storage-and-network-boundaries)

The web build uses the same SvelteKit interface as the installed app.
The browser checks for the Tauri bridge at runtime. Cloudflare Pages
serves the static files and runs [functions](../../functions/api/) for
news, page fetching, and the private login provider.

## Public demo

The [demo](https://llm.ccez.uk/demo) is a separate [SvelteKit route](../../src/routes/demo/+page.svelte).
A [scripted provider](../../src/lib/demo-workspace.ts) feeds the app’s
[chat and streaming logic](../../src/lib/chat.ts). Try **Café** and
**Station** together to see how simultaneous replies stay in their
original chats. The [word cards](../../src/lib/components/AnnAnswer.svelte)
use [built-in definitions](../../src/lib/demo-replies.ts).

The route uses a separate in-memory store for replies, stars and notes.
Only unsent drafts use session storage, one entry per lesson. Sending a
draft clears its entry. **Start over** cancels pending replies and removes
both entries. The demo also works with storage blocked. It never calls
a model or the practice service.

The [browser tests](../../e2e/public-demo.e2e.ts) cover direct visits,
navigation from the app, and isolation from stored chats and credentials.

After a Pages deployment, run the same checks against the public site from
fresh Chromium and WebKit profiles.

```sh
bunx playwright install chromium webkit
bun run test:demo:live
```

The live run blocks the analytics script that Cloudflare injects. The
direct-visit test rejects API requests, writes to the network and outside
origins. It also checks that the demo leaves existing local storage intact.
If a module fails to load during a rollout, check the entry scripts named
in the HTML. A missing script can return the site's HTML fallback with a
successful HTTP status.

## Build

```sh
bun install --frozen-lockfile
bun run build:web
bun run preview
```

[adapter-static](../../svelte.config.js) writes `build/` with an
`index.html` fallback. [The layout](../../src/routes/+layout.ts)
disables server-side rendering. The preview serves the static build
without Pages functions. To exercise chat locally without credentials,
use the [scripted demo](../../README.md#try-the-local-demo).

## Browser behavior

- [Credential storage](../../src/lib/secrets.ts) uses Web Crypto and
  IndexedDB when available. See the [fallback behavior](../architecture.md#storage-and-network-boundaries).
- [Read-aloud](../../src/lib/voice.ts) uses the browser’s speech synthesis
  and available voices.
- The browser receives updates with the site. Native window commands,
  the desktop updater, and dictionary downloads are unavailable.

## Cloudflare Pages setup

1. Connect the repository to Pages using the SvelteKit preset.
2. Set the build command to `bun run build:web` and the output directory to `build`.
3. Open `/` and `/manifest.webmanifest`, then load `/demo` directly in a
   fresh browser. Select **voudrais** and check that its card opens.
   A successful HTTP status alone only confirms the SPA fallback loaded.

Users can [connect their own provider](../README.md#connect-a-model).
**DeepSeek (logged in)** depends on the project’s private Cloudflare
Access configuration. The [proxy](../../functions/api/ai/deepseek/)
checks access and adds the Pages secret `DEEPSEEK_API_KEY` on the
server. An authorized request without a server key returns HTTP 503.
The maintainer provisions that secret with `keys ai-key` in ccez-keys.

## Production deployment

The Pages project `personalized-llm-client` deploys `main` to
[llm.ccez.uk](https://llm.ccez.uk/). Cloudflare manages the proxied
CNAME and HTTPS settings. After a domain change, verify the app and
[web manifest](https://llm.ccez.uk/manifest.webmanifest) on the new host.

The zone’s rate limit for `llm.ccez.uk/api/*` blocks a visitor for
10 seconds after 100 requests in 10 seconds. The limit also counts
cached responses. A single News view can make 50–60 requests as it
resolves article pictures, so keep that burst in mind when adjusting
the rule. The [request checks](../../functions/api/_shared.ts) run
separately.

The [manifest](../../static/manifest.webmanifest) and
[page metadata](../../src/app.html) use the existing favicon assets.
The site has no service worker for offline startup.
