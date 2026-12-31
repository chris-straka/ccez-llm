/**
 * Direct API access, the authenticated web proxy and the private Mac
 * gateway share the same DeepSeek tools and errors. Keep the Android
 * background implementation in `turn.rs` in sync with these definitions.
 */

/** Built-in ids that reach DeepSeek's API (see registry.ts). */
export const DEEPSEEK_PROVIDER_IDS = [
	"deepseek",
	"deepseek-login",
	"deepseek-mac"
] as const;

export function isDeepSeekProvider(id: string): boolean {
	return (DEEPSEEK_PROVIDER_IDS as readonly string[]).includes(id);
}

/** The saved default and the alias understood by the Mac gateway. */
export const DEEPSEEK_MODEL = "deepseek-flash";
export const DEEPSEEK_API = "https://api.deepseek.com";
export const DEEPSEEK_LOGIN = "/api/ai/deepseek";

// Keep older installs' unlabelled value as the fallback. A verified Words
// response always outranks a potentially stale copy in the Android keyring.
const FLASH_KEYS = {
	words: "ccez-llm-words-flash-v1",
	keyring: "ccez-llm-deepseek-flash-v1"
};
type Source = keyof typeof FLASH_KEYS;
const valid = (name: unknown): name is string =>
	typeof name === "string" && /^deepseek-[A-Za-z0-9._-]{1,87}$/.test(name);

const activeFlash: Partial<Record<Source, string>> = {};

function flashFrom(source: Source): string | undefined {
	if (activeFlash[source]) return activeFlash[source];
	try {
		const saved = localStorage.getItem(FLASH_KEYS[source]);
		if (valid(saved)) return saved;
	} catch {
		// No storage on this platform.
	}
	return undefined;
}

/** Normal Words sync is authoritative. Android's existing key read can
 * supply the name before sync or off the tailnet. Keep only a model ID. */
export function rememberDeepSeekDefaults(value: unknown, source: Source): void {
	if (!value || typeof value !== "object") return;
	const { flash, pro } = value as { flash?: unknown; pro?: unknown };
	if (!valid(flash) || !valid(pro) || flash === pro) return;
	activeFlash[source] = flash;
	try {
		localStorage.setItem(FLASH_KEYS[source], flash);
	} catch {
		// Session only.
	}
}

/** The Pages proxy forwards the body unchanged. The Mac gateway resolves
 * its own aliases. Every other model (including a manually picked Pro)
 * and every custom endpoint keeps the user's choice. */
export function requestModel(
	id: string,
	baseUrl: string,
	model: string
): string {
	if (model !== DEEPSEEK_MODEL) return model;
	const base = baseUrl.replace(/\/+$/, "");
	const direct =
		id === "deepseek" &&
		(base === DEEPSEEK_API || base === DEEPSEEK_API + "/v1");
	const login = id === "deepseek-login" && base === DEEPSEEK_LOGIN;
	if (!direct && !login) return model;
	return flashFrom("words") ?? flashFrom("keyring") ?? model;
}

/**
 * DeepSeek's own web search and page reading, run on its side: the
 * client executes nothing. They can't be combined with function tools
 * (a 400), so with DeepSeek they replace the app's `fetch_url`, and
 * `tool_choice` must never name them.
 */
export const DEEPSEEK_WEB_TOOLS: ReadonlyArray<{ type: string }> = [
	{ type: "deepseek_web_search" },
	{ type: "deepseek_read_url" }
];

/**
 * Translate known API and proxy errors into actionable messages while
 * preserving the HTTP status. Return null to keep the server’s own text.
 */
export function deepseekErrorCopy(status: number, body: string): string | null {
	const said = body.trim().slice(0, 200);
	if (status === 401 && /needs-login/.test(body))
		return "Log in to llm.ccez.uk again: reload the page (HTTP 401).";
	if (status === 503 && /no key on the server/.test(body))
		return "llm.ccez.uk has no DeepSeek key yet (its DEEPSEEK_API_KEY): use DeepSeek with a key, or DeepSeek (Mac), until it's set (HTTP 503).";
	switch (status) {
		case 401:
			return "DeepSeek didn't accept the API key: check it in Settings → Model (HTTP 401).";
		case 402:
			return "DeepSeek's balance is used up: top up at platform.deepseek.com (HTTP 402).";
		case 429:
			return "DeepSeek is getting too many requests at once: wait a moment and retry (HTTP 429).";
		case 500:
		case 503:
		case 504:
			return `DeepSeek's servers are busy or down: retry in a moment (HTTP ${status}).`;
		case 400:
		case 422:
			return said
				? `DeepSeek refused the request (HTTP ${status}): ${said}`
				: null;
		default:
			return null;
	}
}

/** A failure sent inside a stream (DeepSeek's last chunk carries
`error` with empty `choices`, and no [DONE] follows), in words; null
when the chunk has none. `name` says whose (another provider's id). */
export function streamErrorCopy(
	chunk: unknown,
	name = "DeepSeek"
): string | null {
	if (chunk === null || typeof chunk !== "object") return null;
	const error = (chunk as { error?: unknown }).error;
	if (error === undefined || error === null) return null;
	const message =
		typeof error === "string"
			? error
			: typeof (error as { message?: unknown }).message === "string"
				? (error as { message: string }).message
				: "";
	return `${name} stopped partway through the reply: ${message || "it failed to finish"}. Retry to ask again.`;
}
