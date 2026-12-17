/**
 * The Mac's quick Ask (owner, 2026-11-19: "click and ask a quick question
 * and then have it answer back to me in a notification"), on ⌃⌥Space
 * (`quick_ask.rs`). The small window (`/quick-ask`) shows the thread; the
 * main window answers, the way the game line leaves model calls to it:
 * the chosen provider and key, the reply streamed back over events, the
 * thread filed as chat `quick-<id>`. An answer the owner isn't looking at
 * comes as a notification.
 *
 * Events: the window sends `quick-ask` `{id, chat, messages}` (the whole
 * thread, the new question last) and `quick-ask-open` `{chat}`; the main
 * window answers with `quick-ask-delta` `{id, text}` (the next piece),
 * `quick-ask-retract` `{id}` (a tool round's text withdrawn), then
 * `quick-ask-done` `{id, text, cited}` or `quick-ask-failed` `{id, text}`.
 */
import { learnInterest, questionInterest } from "./grammarInterests";
import { learnGrammar } from "./grammarPractice";
import { planPractice, practiceForHistory } from "./weakSpots";
import type { ChatMessage, ChatProvider } from "./providers/types";
import { tauriBackendAvailable } from "./secrets";

export const QUICK_ASK_LABEL = "quick-ask";
export const QUICK_ASK_EVENT = "quick-ask";
export const QUICK_ASK_OPEN_EVENT = "quick-ask-open";
export const QUICK_ASK_DELTA_EVENT = "quick-ask-delta";
export const QUICK_ASK_RETRACT_EVENT = "quick-ask-retract";
export const QUICK_ASK_DONE_EVENT = "quick-ask-done";
export const QUICK_ASK_FAILED_EVENT = "quick-ask-failed";
/** The shell put the window up (quick_ask.rs): the field takes the keys. */
export const QUICK_ASK_SHOWN_EVENT = "quick-ask-shown";
/** Chats asked from the quick Ask (`importHomeAsks` with this prefix). */
export const QUICK_ASK_PREFIX = "quick-";
/** A thread left this long starts over the next time the window opens. */
export const QUICK_ASK_RESET_MS = 5 * 60_000;

const SYSTEM =
	"The owner asks a quick question on the Mac: a few short sentences, plain text without markdown, in the language they ask in.";

export interface AskTurn {
	role: "user" | "assistant";
	content: string;
	/** An answer's sources, kept when the thread is filed again. */
	cited?: string[];
}

export interface QuickAsk {
	id: number;
	chat: string;
	messages: AskTurn[];
}

/** The window's request, checked: null when anything is off. */
export function readAsk(payload: unknown): QuickAsk | null {
	const p = payload as {
		id?: unknown;
		chat?: unknown;
		messages?: unknown;
	} | null;
	if (!p || typeof p.id !== "number" || !Number.isFinite(p.id)) return null;
	if (typeof p.chat !== "string" || !/^[A-Za-z0-9-]{1,64}$/.test(p.chat))
		return null;
	if (!Array.isArray(p.messages)) return null;
	const messages: AskTurn[] = [];
	for (const m of p.messages) {
		const mm = m as { role?: unknown; content?: unknown } | null;
		if (!mm || (mm.role !== "user" && mm.role !== "assistant")) continue;
		if (typeof mm.content !== "string" || mm.content.trim() === "") continue;
		const cited = (mm as { cited?: unknown }).cited;
		const urls = Array.isArray(cited)
			? cited.filter((u): u is string => typeof u === "string").slice(0, 20)
			: [];
		messages.push(
			mm.role === "assistant" && urls.length > 0
				? { role: mm.role, content: mm.content, cited: urls }
				: { role: mm.role, content: mm.content }
		);
	}
	if (messages.at(-1)?.role !== "user") return null;
	return { id: p.id, chat: p.chat, messages };
}

/** What the provider gets: a line on where it was asked, then the thread. */
export function askMessages(
	thread: AskTurn[],
	practice = practiceForHistory(null, thread)
): ChatMessage[] {
	return [
		{ role: "system", content: [SYSTEM, practice].filter(Boolean).join("\n") },
		...thread.map((m) => ({ role: m.role, content: m.content }))
	];
}

/** The thread as the window holds it, for the next question. */
export function threadFor(
	turns: {
		q: string;
		a: string;
		cited?: string[];
		failed: string;
		done: boolean;
	}[]
): AskTurn[] {
	const out: AskTurn[] = [];
	turns.forEach((t, i) => {
		out.push({ role: "user", content: t.q });
		const last = i === turns.length - 1;
		if (!last && t.done && !t.failed && t.a.trim())
			out.push(
				t.cited?.length
					? { role: "assistant", content: t.a, cited: t.cited }
					: { role: "assistant", content: t.a }
			);
	});
	// A question whose answer failed or never came is asked again, not twice.
	return out.filter(
		(m, i) => !(m.role === "user" && out[i + 1]?.role === "user")
	);
}

/** A source as a short name: its site, without www (and a long host's
 * last three parts). */
export function siteName(url: string): string {
	try {
		const parts = new URL(url).hostname.replace(/^www\./, "").split(".");
		return parts.slice(-3).join(".");
	} catch {
		return url;
	}
}

/** One address per site, in order (answers cite a site's pages twice). */
export function oneASite(urls: string[]): string[] {
	const seen: string[] = [];
	return urls.filter((u) => {
		const site = siteName(u);
		if (seen.includes(site)) return false;
		seen.push(site);
		return true;
	});
}

/** One line for a notification: no markdown marks, cut at a word. */
export function notificationText(text: string, max = 180): string {
	const plain = text
		.replace(/[*_`#>]+/g, "")
		.replace(/\s+/g, " ")
		.trim();
	if (plain.length <= max) return plain;
	const cut = plain.slice(0, max);
	const space = cut.lastIndexOf(" ");
	return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** A failure in words for the window. */
export function failureText(error: unknown): string {
	const name = (error as { name?: unknown } | null)?.name;
	const message = error instanceof Error ? error.message : String(error);
	if (name === "AbortError" || /abort/i.test(message)) return "Stopped.";
	return message.trim() || "No answer came.";
}

/** A new thread's id (the chat becomes `quick-<id>`). */
export function newAskChatId(): string {
	return (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}`).slice(0, 36);
}

export interface QuickAskDeps {
	/** The chosen provider with its key; null without one. */
	resolve: () => ChatProvider | null;
	/** File the whole thread (answer last) as chat `quick-<chat>`. */
	save: (chat: string, thread: AskTurn[], cited: string[]) => void;
	/** Open chat `quick-<chat>` in this window. */
	open: (chatId: string) => void;
}

/** Answers one request; `to` sends an event to the Ask window. */
export async function answerAsk(
	ask: QuickAsk,
	deps: Pick<QuickAskDeps, "resolve" | "save">,
	to: (event: string, payload: unknown) => void,
	signal?: AbortSignal
): Promise<{ answer: string } | { failed: string }> {
	const provider = deps.resolve();
	if (!provider) {
		const failed = "No key for the chosen provider: add one in Settings.";
		to(QUICK_ASK_FAILED_EVENT, { id: ask.id, text: failed });
		return { failed };
	}
	const practiced = planPractice(
		null,
		ask.messages.at(-1)?.content ?? "",
		ask.messages.at(-2)?.content
	);
	let streamed = "";
	try {
		const result = await provider.stream(
			askMessages(ask.messages, practiced.note),
			{
				onToken: (text) => {
					streamed += text;
					to(QUICK_ASK_DELTA_EVENT, { id: ask.id, text });
				},
				onRoundRetract: () => {
					streamed = "";
					to(QUICK_ASK_RETRACT_EVENT, { id: ask.id });
				}
			},
			{ signal }
		);
		const answer = (result.content || streamed).trim();
		if (!answer) throw new Error("No answer came.");
		const cited = result.cited ?? [];
		to(QUICK_ASK_DONE_EVENT, { id: ask.id, text: answer, cited });
		deps.save(
			ask.chat,
			[...ask.messages, { role: "assistant", content: answer }],
			cited
		);
		void practiced.answered?.(provider, answer);
		const question = ask.messages.at(-1)?.content ?? "";
		void learnGrammar(provider, null, question);
		learnInterest(
			provider,
			questionInterest(null, question, answer, ask.messages.at(-2)?.content)
		);
		return { answer };
	} catch (error) {
		const failed = failureText(error);
		to(QUICK_ASK_FAILED_EVENT, { id: ask.id, text: failed });
		return { failed };
	}
}

/** Serves the quick Ask's questions (the Mac shell's main window only). */
export async function serveQuickAsk(deps: QuickAskDeps): Promise<void> {
	if (!tauriBackendAvailable()) return;
	try {
		const { listen, emitTo } = await import("@tauri-apps/api/event");
		const { invoke } = await import("@tauri-apps/api/core");
		const to = (event: string, payload: unknown): void => {
			void emitTo(QUICK_ASK_LABEL, event, payload).catch(() => undefined);
		};
		await listen(QUICK_ASK_EVENT, (event) => {
			const ask = readAsk(event.payload);
			if (!ask) return;
			void answerAsk(ask, deps, to).then(async (outcome) => {
				// Looked at already: nothing more. Otherwise a notification
				// says it (and ⌃⌥Space or the Dock shows it, quick_ask.rs).
				const seen = await invoke<boolean>("quick_ask_answered").catch(
					() => true
				);
				if (seen) return;
				const question = ask.messages.at(-1)?.content ?? "";
				await notify(
					notificationText(question, 60),
					"answer" in outcome
						? notificationText(outcome.answer)
						: outcome.failed
				);
			});
		});
		await listen<{ chat?: unknown }>(QUICK_ASK_OPEN_EVENT, (event) => {
			const chat = event.payload?.chat;
			if (typeof chat !== "string" || !/^[A-Za-z0-9-]{1,64}$/.test(chat))
				return;
			deps.open(`${QUICK_ASK_PREFIX}${chat}`);
			void invoke("quick_ask_open_main").catch(() => undefined);
		});
	} catch {
		// No shell events here (web, tests): nothing to serve.
	}
}

async function notify(title: string, body: string): Promise<void> {
	try {
		const { invoke } = await import("@tauri-apps/api/core");
		// Debug builds (drive scripts) keep it for the script to read
		// instead: no permission prompt on the owner's screen.
		if (
			await invoke("drive_ready").then(
				() => true,
				() => false
			)
		) {
			(
				globalThis as unknown as { __ccezLastNotification?: unknown }
			).__ccezLastNotification = { title, body };
			return;
		}
		const n = await import("@tauri-apps/plugin-notification");
		let granted = await n.isPermissionGranted();
		if (!granted) granted = (await n.requestPermission()) === "granted";
		if (granted) n.sendNotification({ title, body });
	} catch {
		// No notifications: ⌃⌥Space still shows it.
	}
}
