import type { Page } from "@playwright/test";

/**
 * Mock Tauri shell bridge for e2e: installs `__TAURI_INTERNALS__`
 * before the app boots, so shell-gated news transport runs past
 * `needs-shell` in headless chromium. `fetch_page` (mock RSS +
 * bare article HTML), `news_decode_url`, and `fetch_og_image`
 * carry fixtures; every other command fails loud, except the
 * launch-time calls the app already tolerates failing (keychain,
 * event listen).
 */

/** First mock headline (ships a feed image, renders an <img>). */
export const MOCK_TITLE_IMG = "Tour Eiffel sparrows learn the Marseillaise";
/** Second mock headline (imageless: the miss settles to a tile). */
export const MOCK_TITLE_MISS =
	"Bakeries declare a croissant emergency across Lyon";
export const MOCK_SOURCE_MISS = "Gazette de Lyon";
/** Third mock headline (direct walls: the hidden leg finds it). */
export const MOCK_TITLE_WALL =
	"Ramparts declare a ladder emergency across Carcassonne";
export const MOCK_SOURCE_WALL = "Gazette du Midi";

/** Three-item Google-shaped feed: titles read "Headline - Outlet". */
export const MOCK_NEWS_RSS =
	`<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">` +
	`<channel><title>mock feed</title>` +
	`<item><title>${MOCK_TITLE_IMG} - Le Moqueur</title>` +
	`<link>https://news.google.com/rss/articles/mock-sparrows?oc=1</link>` +
	`<description>A feathered choir takes the tower.</description>` +
	`<media:thumbnail url="data:image/gif;base64,R0lGODlhAQABAIAAAP///////yH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" width="16"/>` +
	`</item>` +
	`<item><title>${MOCK_TITLE_MISS} - ${MOCK_SOURCE_MISS}</title>` +
	`<link>https://news.google.com/rss/articles/mock-croissant?oc=1</link>` +
	`<description>Butter stocks run low as queues grow.</description>` +
	`</item>` +
	`<item><title>${MOCK_TITLE_WALL} - ${MOCK_SOURCE_WALL}</title>` +
	`<link>https://news.google.com/rss/articles/mock-walled?oc=1</link>` +
	`<description>Stones hold firm as ladders gather.</description>` +
	`</item></channel></rss>`;

/** Eight imageless headlines, enough to scroll past a phone screen. */
export const MOCK_NEWS_RSS_LONG =
	`<rss version="2.0"><channel><title>mock feed</title>` +
	Array.from(
		{ length: 8 },
		(_, i) =>
			`<item><title>Headline number ${i + 1} about the harbour - Desk ${i + 1}</title>` +
			`<link>https://news.google.com/rss/articles/mock-long-${i + 1}?oc=1</link>` +
			`<description>Story ${i + 1}.</description></item>`
	).join("") +
	`</channel></rss>`;

/** Decoded article page: prose but no og:image (miss path). */
const MOCK_ARTICLE_HTML =
	`<html><head><title>mock article</title></head>` +
	`<body><article><h1>Mock article</h1>` +
	`<p>Butter stocks run low as queues grow around every corner bakery in the old town.</p>` +
	`<p>Bakers blame the sparrows, who blame the tourists, who keep buying croissants.</p>` +
	`</article></body></html>`;

/** OpenCode Zen `/models` ids (a slice of the 2026-10-07 list): chat
models free and paid, plus /responses, /messages, and Gemini models
the picker must leave out. */
export const MOCK_ZEN_MODEL_IDS = [
	"gpt-6-sol",
	"claude-opus-5-5",
	"gemini-3.8-flash",
	"qwen3.8-flash",
	"glm-5.3",
	"deepseek-v4-pro",
	"big-pickle",
	"nemotron-3-ultra-free"
];

export async function seedMockShell(
	page: Page,
	rss = MOCK_NEWS_RSS
): Promise<void> {
	await page.addInitScript(
		(seed: { rss: string; article: string; zen: string[] }) => {
			const decode = (link: string): string => {
				const slug = link.split("/").pop()?.split("?")[0]?.trim() || "story";
				return `https://example.com/articles/${slug}`;
			};
			const callbacks: Array<(payload: unknown) => void> = [];
			const listeners: Record<string, number[]> = {};
			const pluginListeners: Record<string, number[]> = {};
			const channelIndex: Record<number, number> = {};
			const shell = {
				invoke: async (
					cmd: string,
					args: Record<string, unknown>
				): Promise<unknown> => {
					if (cmd === "fetch_page") {
						const url = String(args["url"] ?? "");
						if (url.includes("news.google.com/rss")) return seed.rss;
						// Reader leg always walls: the miss settles, never retries.
						if (url.startsWith("https://r.jina.ai/"))
							throw new Error("bad-status:404");
						// The walled story 403s direct: only the hidden
						// leg can picture it.
						if (url.endsWith("/mock-walled")) throw new Error("bad-status:403");
						if (url.startsWith("https://example.com/articles/"))
							return seed.article;
						throw new Error("bad-status:404");
					}
					if (cmd === "list_models") {
						const calls = ((
							window as unknown as Record<string, unknown>
						).__listModelsCalls ??= []) as unknown[];
						calls.push(args);
						return {
							status: 200,
							body: JSON.stringify({
								object: "list",
								data: seed.zen.map((id) => ({ id, object: "model" }))
							})
						};
					}
					if (cmd === "news_decode_url")
						return decode(String(args["link"] ?? ""));
					if (cmd === "fetch_og_image") {
						const url = String(args["url"] ?? "");
						if (url.endsWith("/mock-walled"))
							return "data:image/gif;base64,R0lGODlhAQABAIAAAP///////yH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
						return null;
					}
					// The browser pane: every call kept for the specs to read;
					// a page reports itself as where it was sent.
					if (cmd.startsWith("browser_")) {
						const w = window as unknown as Record<string, unknown>;
						const calls = (w.__browserCalls ??= []) as Array<{
							cmd: string;
							args: Record<string, unknown>;
						}>;
						calls.push({ cmd, args });
						const urls = (w.__browserUrls ??= {}) as Record<string, string>;
						const id = String(args["id"] ?? "");
						if (cmd === "browser_open" || cmd === "browser_navigate")
							urls[id] = String(args["url"] ?? "");
						if (cmd === "browser_state")
							return {
								url: urls[id] ?? "about:blank",
								title: "",
								back: false,
								forward: false,
								icon: "",
								loading: false
							};
						if (cmd === "browser_snapshot") return new ArrayBuffer(0);
						if (cmd === "browser_find") return true;
						return null;
					}
					if (cmd === "plugin:opener|open_url") return null;
					// Launch-time calls the app tolerates failing.
					if (cmd === "keychain_get") return null;
					if (cmd === "keychain_set" || cmd === "keychain_delete") return null;
					if (cmd === "plugin:event|listen") {
						const name = String(args["event"] ?? "");
						(listeners[name] ??= []).push(Number(args["handler"]));
						return listeners[name].length;
					}
					if (cmd === "plugin:event|unlisten") return null;
					// Plugin listeners (Android's back button): the channel's
					// callback id, kept while registered.
					if (cmd === "plugin:app|register_listener") {
						const name = String(args["event"] ?? "");
						const handler = args["handler"] as { id: number };
						(pluginListeners[name] ??= []).push(handler.id);
						return null;
					}
					if (cmd === "plugin:app|remove_listener") {
						const name = String(args["event"] ?? "");
						pluginListeners[name] = (pluginListeners[name] ?? []).filter(
							(id) => id !== Number(args["channelId"])
						);
						return null;
					}
					throw new Error(`mock-shell: unhandled ${cmd}`);
				},
				transformCallback: (fn?: (payload: unknown) => void): number => {
					callbacks.push(fn ?? (() => undefined));
					return callbacks.length - 1;
				},
				unregisterCallback: (): void => {}
			};
			// The shell's events, sent by a spec (`emitShellEvent`): a menu
			// item, say, as macOS's menu bar would send it.
			(window as unknown as Record<string, unknown>).__emitShellEvent = (
				event: string,
				payload: unknown
			): void => {
				for (const id of listeners[event] ?? [])
					callbacks[id]?.({ event, id, payload });
			};
			// Android's back, as Tauri's app plugin sends it: to the app's
			// listener when one is held, else the system's (the app closes).
			(window as unknown as Record<string, unknown>).__pressBack =
				(): boolean => {
					const held = pluginListeners["back-button"] ?? [];
					if (held.length === 0) return false;
					for (const id of held) {
						const index = channelIndex[id] ?? 0;
						channelIndex[id] = index + 1;
						callbacks[id]?.({ index, message: { canGoBack: false } });
					}
					return true;
				};
			(window as unknown as Record<string, unknown>).__ccezMockShell = true;
			(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ =
				shell;
		},
		{ rss, article: MOCK_ARTICLE_HTML, zen: MOCK_ZEN_MODEL_IDS }
	);
}

/** A system voice as the shell's `tts_voices` lists it. */
export interface MockVoice {
	id: string;
	name: string;
	lang: string;
	quality: number;
}

/**
 * The system's voice engine on top of `seedMockShell` (call it after):
 * `tts_supported` and `tts_voices` answer, speech is accepted in
 * silence, and `open_voice_settings` counts its calls in
 * `window.__voiceSetupOpened` (or fails, with `openFails`).
 */
export async function seedMockVoices(
	page: Page,
	voices: MockVoice[],
	options: { openFails?: boolean } = {}
): Promise<void> {
	await page.addInitScript(
		(seed: { voices: MockVoice[]; openFails: boolean }) => {
			const w = window as unknown as {
				__voiceSetupOpened: number;
				__TAURI_INTERNALS__: {
					invoke: (
						cmd: string,
						args: Record<string, unknown>
					) => Promise<unknown>;
				};
			};
			w.__voiceSetupOpened = 0;
			const shell = w.__TAURI_INTERNALS__;
			const inner = shell.invoke;
			shell.invoke = async (cmd, args) => {
				if (cmd === "tts_supported") return true;
				if (cmd === "tts_voices") return seed.voices;
				if (cmd === "open_voice_settings") {
					if (seed.openFails) throw new Error("settings did not open");
					w.__voiceSetupOpened++;
					return null;
				}
				if (cmd === "tts_speak") return 1;
				if (cmd.startsWith("tts_")) return null;
				return inner(cmd, args);
			};
		},
		{ voices, openFails: options.openFails === true }
	);
}

/** Sends the shell's `event` to the page, as the desktop shell would. */
export async function emitShellEvent(
	page: Page,
	event: string,
	payload: unknown
): Promise<void> {
	await page.evaluate(
		([e, p]) =>
			(
				window as unknown as {
					__emitShellEvent: (event: string, payload: unknown) => void;
				}
			).__emitShellEvent(e as string, p),
		[event, payload] as const
	);
}

/** Android's back press: true when the app took it, false when the
system's back ran (the app would close). */
export async function pressAndroidBack(page: Page): Promise<boolean> {
	return page.evaluate(() =>
		(window as unknown as { __pressBack: () => boolean }).__pressBack()
	);
}
