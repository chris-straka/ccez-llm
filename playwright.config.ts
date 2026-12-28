import { defineConfig } from "@playwright/test";
// Explicit import (never global `process`): see vite.config.js.
import process from "node:process";

// E2E_PORT isolates parallel checkouts/agents: each suite gets its own dev
// server instead of sharing (and killing) port 5213 via reuseExistingServer.
const PORT = Number(process.env.E2E_PORT ?? 5213);

const config = defineConfig({
	testDir: "e2e",
	// Vitest's default include would also grab *.spec.ts, so e2e specs
	// use *.e2e.ts and are invisible to `bun run test`.
	testMatch: "**/*.e2e.ts",
	timeout: 60_000,
	expect: { timeout: 10_000 },
	// Every spec file is independent (seedChat seeds per-test via
	// addInitScript; no spec reads another's localStorage), so files run
	// in parallel. Tests within one file stay serial (one page at a time).
	fullyParallel: true,
	// Half the cores: the suite boots one dev server per shard, and
	// workers beyond ~50% only contend on cold Vite compile (seen as
	// flakes, never signal). A percentage tracks any machine (local
	// 8-core, CI 4-core) without per-host tuning.
	workers: "50%",
	// Sharding across machines/runners: give EVERY shard its own port so
	// two shards never share (and kill) one dev server, e.g.
	//   E2E_PORT=5221 bunx playwright test --shard=1/2
	//   E2E_PORT=5222 bunx playwright test --shard=2/2
	// Parallel checkouts on one box follow the same rule (one E2E_PORT
	// per agent/suite; 5213 stays the default for a lone run).
	// Surface intermittent failures on the first attempt locally and in CI.
	retries: 0,
	use: {
		baseURL: `http://127.0.0.1:${PORT}`,
		trace: "retain-on-failure"
	},
	projects: [
		{
			name: "chromium",
			use: {
				browserName: "chromium",
				// macOS: each fresh browser profile touches the login
				// keychain ("Safe Storage") and pops a password prompt
				// per launch — dozens per session. The mock keychain
				// silences it; automation never stores real secrets.
				// --mute-audio: clips and media play, but silently.
				launchOptions: { args: ["--use-mock-keychain", "--mute-audio"] }
			},
			// Margin presses start no selection in Chromium at all: the
			// margin-drag rules are the shell engine's (WebKit only).
			testIgnore: ["**/margin-drag.e2e.ts"]
		},
		// Shell-engine coverage: the Tauri app is WebKit (WKWebView),
		// which fires selectionchange on body swaps where Chromium stays
		// silent — the Annotate menu strand only reproduced there.
		// Scoped to the selection spec (no clipboard perms, which are
		// Chromium-only); everything else stays Chromium-only.
		{
			name: "webkit",
			use: { browserName: "webkit" },
			// Cover selection, field typing, and composer layout in the
			// Mac shell's engine as well as Chromium.
			testMatch: [
				"**/sel-menu.e2e.ts",
				// The Mac app's keys and media: ⌘1 language chords, and
				// songs (WebKit misread fragmented mp4 audio lengths).
				"**/quick-lang.e2e.ts",
				"**/music.e2e.ts",
				"**/scroll-field.e2e.ts",
				// The Mac's quick Ask window (⌃⌥Space).
				"**/quick-ask.e2e.ts",
				"**/public-demo.e2e.ts",
				"**/history-backup.e2e.ts",
				"**/interrupted-reply.e2e.ts",
				"**/web-credentials.e2e.ts",
				"**/annotations-ux.e2e.ts",
				"**/annotation-furigana.e2e.ts",
				"**/news-headline-ask.e2e.ts",
				"**/note-editor.e2e.ts",
				"**/composer-tools.e2e.ts",
				"**/paste-preview.e2e.ts",
				"**/message-edit.e2e.ts",
				"**/prompt-focus.e2e.ts",
				"**/margin-drag.e2e.ts",
				"**/badge-open.e2e.ts",
				// Settings rows: WebKit lays fieldset legends out unlike
				// Chromium, so the row layout is pinned in both.
				"**/settings-layout.e2e.ts",
				// Drill playback: the shell's media element seeks unlike
				// Chromium's (listen-mode's freshElement).
				"**/listen.e2e.ts"
			]
		}
	],
	webServer: {
		command: `bun run dev -- --port ${PORT} --strictPort`,
		url: `http://127.0.0.1:${PORT}`,
		reuseExistingServer: !process.env.CI,
		timeout: 120_000
	}
});

// A single worker measures the built app on loopback, away from the
// correctness suite. Keep Chromium's keychain and audio guards.
if (process.env.CCEZ_BENCHMARK === "1") {
	config.testMatch = "**/*.bench.ts";
	config.projects =
		config.projects?.filter((project) => project.name === "chromium") ?? [];
	config.workers = 1;
	config.timeout = 180_000;
	config.use = {
		...config.use,
		trace: "off",
		viewport: { width: 1280, height: 800 }
	};
	config.webServer = {
		command: `bun run preview -- --host 127.0.0.1 --port ${PORT} --strictPort`,
		url: `http://127.0.0.1:${PORT}`,
		reuseExistingServer: false
	};
}

// Restrict the public target to the credential-free demo checks, even
// when the environment variable is inherited by a full test invocation.
if (process.env.CCEZ_LIVE_DEMO === "1") {
	delete config.webServer;
	config.use = { ...config.use, baseURL: "https://llm.ccez.uk" };
	config.workers = 1;
	for (const project of config.projects ?? []) {
		project.testMatch = "**/public-demo.e2e.ts";
	}
}

export default config;
