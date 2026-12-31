import { invoke } from "@tauri-apps/api/core";
import {
	apiContent,
	apiMessage,
	drillContextBlock,
	persistChats,
	renderFoldText,
	requestTurns,
	replyExtras,
	selectHistoryWindow,
	summaryBlock,
	type Chat,
	type ChatId,
	type ChatMsgId,
	type ChatMsg,
	type ChatState
} from "./chat";
import { messageText } from "./providers/types";
import { practiceForHistory } from "./weakSpots";
import type { Attachment } from "./attachments";
import type { NativeGrader } from "./listen-mode.svelte";
import {
	activeThinkingId,
	type AppSettings,
	type KeyValueStore
} from "./settings";
import { getProviderDef } from "./providers/registry";
import { resolveThinkingId, thinkingFor } from "./providers/thinking";
import {
	DEEPSEEK_WEB_TOOLS,
	isDeepSeekProvider,
	requestModel
} from "./providers/deepseek";

/**
 * Native-turn bridge: the TypeScript side of the Rust turn runner
 * (`src-tauri/src/turn.rs`). The page owns placeholders, flags, and
 * reconciliation; Rust owns bytes, backoff, and files. Every invoke
 * below is promise-typed so tests mock one seam
 * (`@tauri-apps/api/core`).
 */

export interface NativeTurnUsage {
	prompt: number;
	completion: number;
	total: number;
}

/** Branded turn id: a chat id must never pass as a turn id. */
export type TurnId = string & { readonly kind: "turn" };

/** Finished (or streaming) turn file: mirrors the Rust `TurnFile`. */
export interface NativeTurnFile {
	turn_id: TurnId;
	chat_id: ChatId;
	message_id: ChatMsgId;
	status: string;
	content: string;
	error?: string | undefined;
	usage?: NativeTurnUsage | undefined;
	/** Refreshed rolling summary (present only when this turn folded). */
	summary?: string | undefined;
	/** Watermark id the refreshed summary covers. */
	summary_through?: string | undefined;
	/** DeepSeek: the reply's thinking, web-tool steps and cited addresses. */
	reasoning?: string | undefined;
	server_tool_calls?: unknown[] | undefined;
	cited?: string[] | undefined;
	finished_at: number;
}

/** Event payloads from the runner (`turn-token`, `turn-fetch`, `turn-done`). */
export interface TurnTokenEvent {
	turn_id: TurnId;
	token: string;
}

export interface TurnFetchEvent {
	turn_id: TurnId;
	phase: string;
	url: string;
	/** DeepSeek: the `server_tool_event` behind this phase (a call
	 * starting or done), passed through as it streamed. */
	event?: unknown;
}

export interface TurnDoneEvent {
	turn_id: TurnId;
	chat_id: ChatId;
	status: string;
}

/**
 * Only Android shell requests with a network provider and text-only
 * history can run in the background. The TypeScript path handles images,
 * on-device inference, test providers and every other platform.
 */
export function nativeTurnAvailable(opts: {
	androidUI: boolean;
	shell: boolean;
	mock: boolean;
	onDevice: boolean;
	hasImages: boolean;
}): boolean {
	return (
		opts.androidUI &&
		opts.shell &&
		!opts.mock &&
		!opts.onDevice &&
		!opts.hasImages
	);
}

/** Provider half of one native turn (system+history join at send time). */
export interface NativeTurnConfig {
	baseUrl: string;
	apiKey: string;
	/** Keep recovery tied to the saved choice across changes to provider IDs. */
	savedModel: string;
	requestModel: string;
	/** The chat's thinking fields. */
	extraBody: unknown;
	/** Quick work's thinking fields (the summary fold, grading):
	 * DeepSeek's thinking off. */
	quickExtraBody: unknown;
	/** DeepSeek's own web tools, sent in place of `fetch_url` (null:
	 * the runner offers fetch_url as before). */
	serverTools: ReadonlyArray<{ type: string }> | null;
}

/**
 * Provider config for one native turn, or null when there is no key
 * (the page raises its missing-key banner instead). Mirrors the
 * `resolveProvider` guards; thinking fields come from the same tables
 * the TypeScript engine sends, so both engines offer identical levels.
 */
export function nativeTurnConfig(
	settings: AppSettings
): NativeTurnConfig | null {
	const conf = settings.providers[settings.activeProviderId];
	if (!conf) return null;
	// Unknown ids (typos, retired customs) throw in the registry — a
	// native turn for one could never run, so refuse it like a blank key.
	let keyless: boolean;
	try {
		keyless =
			getProviderDef(settings.activeProviderId, settings.customProviders)
				?.keyless === true;
	} catch {
		return null;
	}
	if (!keyless && !conf.apiKey.trim()) return null;
	const support = thinkingFor(settings.activeProviderId, conf.model);
	const chatLevel = resolveThinkingId(support, activeThinkingId(settings));
	return {
		baseUrl: conf.baseUrl,
		apiKey: conf.apiKey,
		savedModel: conf.model,
		requestModel: requestModel(
			settings.activeProviderId,
			conf.baseUrl,
			conf.model
		),
		extraBody: support.wireFields(chatLevel),
		quickExtraBody: support.wireFields(support.quickId ?? chatLevel),
		serverTools: isDeepSeekProvider(settings.activeProviderId)
			? DEEPSEEK_WEB_TOOLS
			: null
	};
}

/** Listen grades use the same resolved model as the Android chat runner,
 * with quick work's thinking fields. */
export function nativeListenGrader(config: NativeTurnConfig): NativeGrader {
	return {
		start: (chatId, items) =>
			invoke<void>("listen_grade_start", {
				req: {
					chat_id: chatId,
					base_url: config.baseUrl,
					api_key: config.apiKey,
					model: config.requestModel,
					extra_body: config.quickExtraBody,
					items
				}
			}),
		results: (chatId) => invoke("listen_grade_results", { chatId })
	};
}

/**
 * Text-only history for the runner, minus failed replies (same shape
 * as `buildApiMessages` without the system lead — Rust adds that).
 * Image parts flatten to their text siblings; true multimodal turns
 * never reach here (see `nativeTurnAvailable`).
 */
export function turnHistory(messages: ChatMsg[]): NativeWireMessage[] {
	const out: NativeWireMessage[] = [];
	for (const message of messages) {
		if (message.role === "assistant" && message.error) continue;
		const wire: NativeWireMessage = {
			role: message.role,
			content: messageText(apiContent(message))
		};
		// DeepSeek's extras ride along; the runner sends them to
		// DeepSeek only (same rule as the TypeScript client).
		const { reasoning_content, server_tool_calls } = apiMessage(message);
		if (reasoning_content) wire.reasoning_content = reasoning_content;
		if (server_tool_calls) wire.server_tool_calls = server_tool_calls;
		out.push(wire);
	}
	return out;
}

/** One history message for the runner (`TurnWireMessage` in turn.rs). */
export interface NativeWireMessage {
	role: string;
	content: string;
	reasoning_content?: string;
	server_tool_calls?: unknown[];
}

/**
 * One native turn's history: windowed turns (summary block first when
 * a prior summary stands and no fold is pending) plus the fold inputs
 * the Rust runner resolves before its first POST. Pure over the chat.
 */
export interface NativeHistoryInput {
	messages: NativeWireMessage[];
	priorSummary: string;
	foldText: string;
	foldThrough: string;
}

/**
 * History for one native turn: the shared window rule (failed replies
 * and the live placeholder never send), the prior summary as a system
 * block when no fold is pending, and the fold text plus watermark for
 * the runner to refresh first. When a fold IS pending the messages
 * carry no summary block — Rust inserts the freshly resolved one
 * (prior on refresh failure), so the history never holds two.
 */
export function nativeHistoryInput(
	chat: Chat | undefined,
	excludeId: ChatMsgId | null,
	planned?: string
): NativeHistoryInput {
	const empty: NativeHistoryInput = {
		messages: [],
		priorSummary: "",
		foldText: "",
		foldThrough: ""
	};
	if (!chat) return empty;
	const { summary, turns, fold } = selectHistoryWindow(
		chat,
		excludeId ?? undefined
	);
	const messages = turnHistory(requestTurns(chat, turns));
	const drill = drillContextBlock(chat);
	if (drill) messages.unshift({ role: "system", content: drill });
	const practice = planned ?? practiceForHistory(chat.replyLang, turns);
	if (practice) messages.unshift({ role: "system", content: practice });
	if (summary && fold.length === 0)
		messages.unshift({ role: "system", content: summaryBlock(summary) });
	const newest = fold.length > 0 ? fold[fold.length - 1] : undefined;
	return {
		messages,
		priorSummary: summary ?? "",
		foldText: fold.length > 0 ? renderFoldText(fold) : "",
		foldThrough: newest ? newest.id : ""
	};
}

/** Copy for turns a dead process left behind (boot/return scan). */
export const INTERRUPTED_COPY =
	"Reply interrupted — the app closed before it finished.";

/**
 * Render one scanned turn file onto its placeholder. Done fills
 * content+usage, error fills the error (existing Retry UI applies),
 * streaming files mean a live turn elsewhere — hands off. Returns
 * what happened so the page can settle, toast, or dismiss.
 */
export function applyTurnFile(
	state: ChatState,
	file: NativeTurnFile,
	store?: KeyValueStore
): "applied" | "missing" | "streaming" {
	if (file.status === "streaming") return "streaming";
	const chat = state.chats.find((c) => c.id === file.chat_id);
	const message = chat?.messages.find((m) => m.id === file.message_id);
	if (!chat || !message) return "missing";
	if (file.status === "done") {
		chat.messages = chat.messages.map((m) =>
			m.id === file.message_id
				? {
						...m,
						pendingPractice: undefined,
						content: file.content,
						usage: file.usage
							? {
									prompt: file.usage.prompt,
									completion: file.usage.completion,
									total: file.usage.total
								}
							: null,
						error: null,
						...replyExtras({
							reasoning: file.reasoning,
							serverToolCalls: file.server_tool_calls,
							cited: file.cited
						})
					}
				: m
		);
	} else {
		chat.messages = chat.messages.map((m) =>
			m.id === file.message_id
				? {
						...m,
						pendingPractice: undefined,
						error: file.error ?? "Reply failed."
					}
				: m
		);
	}
	// A refreshed summary rides along even on errors — the fold work
	// stands — and persists with the chat.
	if (
		typeof file.summary === "string" &&
		file.summary.length > 0 &&
		typeof file.summary_through === "string" &&
		file.summary_through.length > 0
	) {
		chat.summary = file.summary;
		chat.summaryThrough = file.summary_through as ChatMsgId;
	}
	persistChats(state, store);
	return "applied";
}

/**
 * Mark one scanned turn interrupted: the placeholder fills with the
 * interrupted copy (Retry UI applies, like any failed turn). False
 * when the placeholder is gone (deleted mid-flight) — the page then
 * just dismisses the file.
 */
export function markTurnInterrupted(
	state: ChatState,
	file: NativeTurnFile,
	store?: KeyValueStore
): boolean {
	const chat = state.chats.find((c) => c.id === file.chat_id);
	const message = chat?.messages.find((m) => m.id === file.message_id);
	if (!chat || !message) return false;
	chat.messages = chat.messages.map((m) =>
		m.id === file.message_id
			? { ...m, pendingPractice: undefined, error: INTERRUPTED_COPY }
			: m
	);
	persistChats(state, store);
	return true;
}

/**
 * Resume shape for a turn whose process died mid-flight: the file's
 * chat exists and is idle, and the placeholder is still the last
 * message — a clean assistant message with no error (an errored one
 * belongs to an explicit Retry the user already owns). True means
 * the page may re-send onto that placeholder; anything else falls
 * back to the interrupted copy. Pure.
 */
export function resumableKilledTurn(
	state: ChatState,
	file: NativeTurnFile
): boolean {
	const chat = state.chats.find((c) => c.id === file.chat_id);
	if (!chat) return false;
	if (state.sendingChatIds.includes(chat.id)) return false;
	const last = chat.messages[chat.messages.length - 1];
	if (
		!last ||
		last.id !== file.message_id ||
		last.role !== "assistant" ||
		last.error
	)
		return false;
	const prev = chat.messages[chat.messages.length - 2];
	return !!prev && prev.role === "user";
}

export async function startNativeTurn(req: {
	turn_id: TurnId;
	chat_id: ChatId;
	message_id: ChatMsgId;
	baseUrl: string;
	apiKey: string;
	model: string;
	extraBody: unknown;
	quickExtraBody: unknown;
	serverTools: ReadonlyArray<{ type: string }> | null;
	system: string;
	messages: NativeWireMessage[];
	/** Prior rolling summary ("" when none): stands unless a fold refreshes it. */
	priorSummary: string;
	/** Rendered overflow for the runner to fold ("" when no fold pending). */
	foldText: string;
	/** Watermark id the fold covers ("" when no fold pending). */
	foldThrough: string;
}): Promise<string> {
	return invoke<string>("turn_start", {
		req: {
			turn_id: req.turn_id,
			chat_id: req.chat_id,
			message_id: req.message_id,
			base_url: req.baseUrl,
			api_key: req.apiKey,
			model: req.model,
			extra_body: req.extraBody,
			quick_extra_body: req.quickExtraBody,
			server_tools: req.serverTools,
			system: req.system,
			messages: req.messages,
			prior_summary: req.priorSummary,
			fold_text: req.foldText,
			fold_through: req.foldThrough
		}
	});
}

export async function pollNativeTurn(turnId: TurnId): Promise<NativeTurnFile> {
	return invoke<NativeTurnFile>("turn_poll", { turnId });
}

export async function scanNativeTurns(): Promise<NativeTurnFile[]> {
	return invoke<NativeTurnFile[]>("turn_scan");
}

export async function stopNativeTurn(turnId: TurnId): Promise<boolean> {
	return invoke<boolean>("turn_stop", { turnId });
}

/** Whether the turn's runner still runs in this process. */
export async function aliveNativeTurn(turnId: TurnId): Promise<boolean> {
	return invoke<boolean>("turn_alive", { turnId });
}

export async function seenNativeTurn(turnId: TurnId): Promise<boolean> {
	return invoke<boolean>("turn_seen", { turnId });
}

export async function dismissNativeTurn(turnId: TurnId): Promise<boolean> {
	return invoke<boolean>("turn_dismiss", { turnId });
}

/**
 * Native route decision: the provider config for the
 * native runner, or null when the TypeScript engine stays on
 * (including keyless: the provider resolution raises missing-key
 * with the draft intact, same as any TypeScript send).
 */
/**
 * Who pings a finished turn: native completions are pinged by Rust
 * (seen-grace plus foreground veto); the frontend ping re-posts the
 * same id ~5s later and double-buzzes. TypeScript-engine turns have
 * no Rust side, so only they keep the frontend ping.
 */
export function frontendPingOnDone(nativeTurn: boolean): boolean {
	return !nativeTurn;
}

export function nativeRouteFor(
	facts: {
		androidUI: boolean;
		shell: boolean;
		mock: boolean;
		onDevice: boolean;
	},
	outgoing: Attachment[],
	settings: AppSettings
): NativeTurnConfig | null {
	const available = nativeTurnAvailable({
		...facts,
		hasImages: outgoing.some((a) => a.kind === "image")
	});
	if (!available) return null;
	return nativeTurnConfig(settings);
}

/**
 * Error file for an unpollable turn: a completion
 * whose file never materialized still settles as a failed reply —
 * the shared tail raises Retry on the chat instead of hanging.
 */
export function errorTurnFile(
	turnId: TurnId,
	chatId: ChatId,
	replyId: ChatMsgId
): NativeTurnFile {
	return {
		turn_id: turnId,
		chat_id: chatId,
		message_id: replyId,
		status: "error",
		content: "",
		error: "Reply failed.",
		finished_at: Math.floor(Date.now() / 1000)
	};
}

/**
 * Ids of one chat's live turns, oldest first. Pure: chat delete
 * stops exactly these, so the runners settle and the shade notice
 * dismisses with the chat.
 */
export function ownedNativeTurnIds(
	turns: ReadonlyMap<TurnId, { chatId: ChatId }>,
	chatId: ChatId
): TurnId[] {
	const ids: TurnId[] = [];
	for (const [turnId, owned] of turns) {
		if (owned.chatId === chatId) ids.push(turnId);
	}
	return ids;
}

/** Live ownership one turn holds: its accumulator, fetch flag, and liveness. */
export interface NativeTurnOwnership {
	turns: Map<TurnId, { chatId: ChatId; replyId: ChatMsgId }>;
	texts: Map<TurnId, string>;
	fetching: Set<ChatId>;
	live: Set<ChatId>;
}

/**
 * Release one turn's live ownership: drop its accumulator and fetch
 * flag, and stand down the chat's liveness once no turn owns it
 * anymore. The page passes its SvelteMaps (same identity, so the
 * deletes stay reactive); tests use plain Maps.
 */
export function releaseNativeTurn(
	own: NativeTurnOwnership,
	turnId: TurnId,
	chatId: ChatId
): void {
	own.turns.delete(turnId);
	own.texts.delete(turnId);
	own.fetching.delete(chatId);
	if (![...own.turns.values()].some((t) => t.chatId === chatId))
		own.live.delete(chatId);
}
