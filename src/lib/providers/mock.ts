import type {
	ChatMessage,
	ChatOptions,
	ChatProvider,
	ChatResult,
	StreamCallbacks
} from "./types";
import { messageText } from "./types";

/**
 * Dev/test-only provider: streams a canned reply so the chat UI (streaming
 * display, token meter, retry) can be exercised in a browser without API keys.
 * Enabled in the UI only when localStorage `ccez-mock-provider` is "1" and
 * the page is not inside the Tauri shell (see mockProviderEnabled).
 */
export class MockProvider implements ChatProvider {
	readonly id = "mock";

	async chat(messages: ChatMessage[]): Promise<ChatResult> {
		// Test hook: count one-shot calls so specs can prove an early
		// card is taken over rather than asked for again.
		if (typeof window !== "undefined") {
			const w = window as unknown as { __ccezMockChats?: number };
			w.__ccezMockChats = (w.__ccezMockChats ?? 0) + 1;
		}
		// Test hook: slow the one-shot reply (ms) so specs can catch
		// mid-flight states (annotation answer badges). Unset keeps it
		// instant.
		const ms = mockFlagMs("ccez-mock-chat-ms");
		if (ms !== null) await new Promise((r) => setTimeout(r, ms));
		return {
			content: canned(messages),
			usage: { prompt: 10, completion: 12, total: 22 }
		};
	}

	async stream(
		messages: ChatMessage[],
		callbacks: StreamCallbacks,
		opts?: ChatOptions
	): Promise<ChatResult> {
		const full = canned(messages);
		// Test hook: count stream calls so specs can prove a chat
		// switch never resends.
		if (typeof window !== "undefined") {
			const w = window as unknown as { __ccezMockStreams?: number };
			w.__ccezMockStreams = (w.__ccezMockStreams ?? 0) + 1;
		}
		// Test hook: hold the first token (ms) so specs can act while
		// the reply still reads as thinking. Unset streams at once.
		const firstMs = mockFlagMs("ccez-mock-first-ms");
		if (firstMs !== null) {
			// Abortable like a real request: a stop lands at once.
			await new Promise<void>((resolve, reject) => {
				const signal = opts?.signal;
				const timer = setTimeout(resolve, firstMs);
				signal?.addEventListener(
					"abort",
					() => {
						clearTimeout(timer);
						reject(new DOMException("aborted", "AbortError"));
					},
					{ once: true }
				);
			});
		}
		// Test hook: slow the word cadence (ms) so specs can act
		// mid-stream (new-chat-while-thinking). Dev/test-only provider;
		// unset or invalid keeps the 15ms default.
		let wordMs = 15;
		try {
			const raw =
				typeof localStorage === "undefined"
					? null
					: localStorage.getItem("ccez-mock-word-ms");
			const n = raw === null ? NaN : Number(raw);
			if (Number.isFinite(n) && n >= 0) wordMs = n;
		} catch {
			/* storage unavailable: default cadence */
		}
		// Test hook: simulate a tool-fetch round (ms) so specs can
		// assert the Fetching chip mid-fetch — fetch first like the
		// tool loop, then the answer streams. Unset keeps plain chat.
		let fetchMs = NaN;
		try {
			const raw =
				typeof localStorage === "undefined"
					? null
					: localStorage.getItem("ccez-mock-fetch-ms");
			fetchMs = raw === null ? NaN : Number(raw);
		} catch {
			/* storage unavailable: plain chat */
		}
		if (Number.isFinite(fetchMs) && fetchMs >= 0) {
			// Test hook: stream provisional chatter first (like a real
			// tool round), then retract it before the fetch runs — specs
			// assert the final reply never shows the prefix. Unset
			// keeps the fetch-first simulation.
			let prefetch: string | null = null;
			try {
				prefetch =
					typeof localStorage === "undefined"
						? null
						: localStorage.getItem("ccez-mock-prefetch-text");
			} catch {
				/* storage unavailable: fetch-first simulation */
			}
			if (prefetch !== null && prefetch !== "") {
				callbacks.onToken(prefetch);
				callbacks.onRoundRetract?.();
			}
			callbacks.onFetchStart?.("https://example.com/");
			await new Promise((r) => setTimeout(r, fetchMs));
			opts?.signal?.throwIfAborted();
			callbacks.onFetchEnd?.();
		}
		for (const word of full.split(/(?<=\s)/)) {
			await new Promise((r) => setTimeout(r, wordMs));
			opts?.signal?.throwIfAborted();
			callbacks.onToken(word);
		}
		return { content: full, usage: { prompt: 10, completion: 12, total: 22 } };
	}
}

/** Finite non-negative flag value (ms), or null when unset/invalid. */
function mockFlagMs(key: string): number | null {
	try {
		const raw =
			typeof localStorage === "undefined" ? null : localStorage.getItem(key);
		const n = raw === null ? NaN : Number(raw);
		return Number.isFinite(n) && n >= 0 ? n : null;
	} catch {
		return null;
	}
}

function canned(messages: ChatMessage[]): string {
	// Test hook: fix the whole reply (correction blocks, fetch chatter)
	// so specs can assert on exact model text. Unset keeps the echo.
	try {
		const fixed =
			typeof localStorage === "undefined"
				? null
				: localStorage.getItem("ccez-mock-reply");
		if (fixed !== null && fixed !== "") return fixed;
	} catch {
		/* storage unavailable: echo */
	}
	// Chat-title requests get a short deterministic name from the
	// opening question's first words.
	const system = messages.find((m) => m.role === "system");
	if (
		messageText(system?.content ?? "").startsWith("Title this conversation")
	) {
		const opener = messageText(messages[1]?.content ?? "")
			.replace(/^User:\s*/, "")
			.split(/\s+/)
			.slice(0, 3)
			.join(" ");
		return `Mock title ${opener}`;
	}
	const last = [...messages].reverse().find((m) => m.role === "user");
	// Headline translation (news desks in another language): number
	// for number, each line tagged with the language, so specs can see
	// which headlines went through.
	const asked = messageText(last?.content ?? "");
	const translate = /^Translate these \d+ headlines into (.+?)\. /.exec(asked);
	if (translate)
		return asked
			.split("\n")
			.slice(1)
			.map((line) => line.replace(/^(\d+)\. /, `$1. [${translate[1]}] `))
			.join("\n");
	const excerpt = asked.slice(0, 60);
	return `Mock reply to: ${excerpt || "(empty)"}`;
}

export function mockProviderEnabled(): boolean {
	try {
		// Dev/test-only affordance: never inside the Tauri shell, where
		// a stray persisted flag would stick the real app (phone or
		// desktop) on canned replies under a "Mock provider active"
		// note. Same probe as tauriBackendAvailable in secrets.ts, kept
		// local so this module stays Tauri-import-free; the browser
		// preview and specs keep working.
		// The specs' stand-in shell (e2e/mock-shell.ts) marks itself, so
		// news specs get canned replies instead of a real model.
		if (
			typeof window !== "undefined" &&
			(window.__TAURI_INTERNALS__ !== undefined ||
				window.__TAURI__ !== undefined) &&
			(window as { __ccezMockShell?: boolean }).__ccezMockShell !== true
		) {
			return false;
		}
		return localStorage.getItem("ccez-mock-provider") === "1";
	} catch {
		return false;
	}
}
