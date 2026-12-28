# Chat performance

Run the [benchmark](../e2e/chat.bench.ts) on an idle machine with Node.js 24 and Bun.
The command builds the production app and starts a temporary server on loopback.
It uses a fresh headless Chromium profile, blocks off-origin requests and seeds
synthetic conversations. It needs no provider key.

```sh
bun install --frozen-lockfile
bunx playwright install chromium
bun run benchmark
```

The command prints medians and the path to a JSON file containing all five
samples per workload. Copy that file before running Playwright again.
Use `CCEZ_PROFILE=1 bun run benchmark` to capture a CPU profile alongside
the report for the first long thread. Compare runs on the same hardware and
browser version with the same profiling option.

## What the numbers mean

- Startup runs from navigation to the first animation frame with a rendered
  message and an enabled composer. The archive is already in local storage.
- Heap is retained main-thread JavaScript memory after a 1.2 second pause
  and garbage collection. It excludes the search worker, native allocations
  and the rest of the browser.
- Search measures a new query after warming the search worker. It includes
  the 120 ms debounce and ends at the first frame with a matching hit.
- Streaming measures Enter to the first word and to the last word of an
  80-word reply. The simulated provider waits 15 ms between words. The
  longest gap measures the worst pause between visible text updates in a
  run. The input, frame and result clocks all run inside the page.

## A long conversation

On an Apple M4 running macOS 27.3.1, Chromium 153.0.8010.12 at 1280 × 800,
Node.js 24.20.0 and Bun 1.3.14, the [previous build](https://github.com/chris-straka/ccez-llm/commit/f96c4dc6)
spent much of each streamed update recalculating styles. The thread animates
its scrollbar while scrolling. Because `scrollbar-color` inherits, that
animation also reached the contents of every earlier message.
[MessageArticle](../src/lib/components/MessageArticle.svelte) now sets the
row's own scrollbar color, so the thread can still fade its scrollbar.

| 300-message thread |   Before | With the CSS change |
| ------------------ | -------: | ------------------: |
| First word         |  44.8 ms |             39.8 ms |
| Complete reply     | 6,447 ms |          1,354.9 ms |
| Longest gap        | 293.6 ms |             32.1 ms |
| Visible updates    |       79 |                  79 |

| Archive                 | Startup after change |     Heap | Warm search |
| ----------------------- | -------------------: | -------: | ----------: |
| 1 chat × 20 messages    |             170.6 ms | 16.7 MiB |    128.6 ms |
| 500 chats × 20 messages |             273.3 ms | 37.1 MiB |    130.8 ms |
| 1 chat × 300 messages   |               509 ms | 34.5 MiB |           — |

Both runs used the same benchmark with profiling enabled. These are local
medians on short, synthetic messages. Large attachments, complex equations,
network latency, other engines and slower devices can change the result.
These figures are for local comparisons. CI checks behavior separately.
