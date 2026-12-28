# Contributing to Ccez LLM

Start with the [architecture guide](docs/architecture.md) and [open work](TODO.md).
For a bug, include the platform, build or commit, steps to reproduce with
sample data, and the expected and observed behavior. Use the
[security reporting process](SECURITY.md) for sensitive findings.

## Project scope

Keep the client free and local-first. People bring their own model access.
Use operating system services for speech and OCR. Aim for feature parity
across platforms and document gaps. Paid accounts, hosted chat sync,
sharing, plugins and autonomous coding tools are outside this project.
Search uses IndexedDB. Include a [measurement](docs/performance.md) if
proposing a different storage engine such as SQLite FTS5.

## Run locally

Use Node.js 24 and Bun. Run these commands from the repository root.

```sh
bun install --frozen-lockfile
bun run demo
```

Open [the local café](http://127.0.0.1:1422/) and follow the
[walkthrough](README.md#try-the-local-demo). It runs the full chat UI
with a local scripted provider. Stop the server with Ctrl+C. For hot
reload, use `bun run dev` and open [the development server](http://127.0.0.1:1420/).
The browser workflow needs no signing identity.

## Submit a change

1. Keep a pull request focused on one behavior. Describe the user-visible
   result, trade-offs, and platforms you actually tried.
2. Put a Vitest regression test beside the code. For a browser interaction,
   use Playwright with [the shared fixtures](e2e/fixtures.ts), synthetic
   messages and a mock provider. Keep speech and media silent.
3. Run the checks below. Stop any development server before Playwright.

```sh
bun run test
bun run check
bun run lint
bun run build
bunx playwright install chromium webkit
bun run test:e2e
```

Use Prettier on edited frontend files. For Rust changes, run
`cargo fmt --all --check` and `cargo test --locked` in [src-tauri](src-tauri/).
See [platform notes](docs/README.md#choose-a-version) for native dependencies.
Changes to streamed replies must keep the TypeScript and Rust engines
consistent. For interface changes, include screenshots with sample data
and check both keyboard and touch interaction.
