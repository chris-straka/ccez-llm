import { listenOnPage } from "./shell-events";
import { ensureGameChat, appendAssistantMessage } from "./chat";
import { emit } from "@tauri-apps/api/event";
import { tauriBackendAvailable } from "./secrets";
import { addAnnotation, attachAnnotationAnswer } from "./annotations";
import {
	loadDraftAnnotations,
	saveDraftAnnotations
} from "./annotation-drafts-store";
import {
	GAME_LINE_CLOSED_EVENT,
	GAME_LINE_EVENT,
	GAME_LINE_FILE_EVENT,
	GAME_LINE_OPEN_EVENT,
	closeGameLine,
	openGameLine,
	translateGameLine,
	type GameLineFile
} from "./gameLine";
import { annotationAnswer } from "./reading";
import { learnInterest, lookupInterest } from "./grammarInterests";

import type { AppSettings } from "./settings";
import type { ChatState } from "./chat";
import type { ChatProvider } from "./providers/types";
import type { WordLookup } from "./reading";

interface GameHost {
	readonly settings: Pick<
		AppSettings,
		"gameLine" | "annotationAnswersInPassageLang"
	>;
	readonly chatState: ChatState;
	readonly mock: boolean;
	lookup: WordLookup;
	provider(): Promise<ChatProvider | null>;
	persist(): void;
	toast(message: string): void;
	error(message: string): void;
}

/** The desktop overlay can open after capture and request the last line.
 * It has its own chat for filed notes and never changes the active thread. */
export function createGameLineSession(host: GameHost) {
	const { chatState } = host;
	let latest: string | null = null;
	let generation = 0;

	function captured(line: string) {
		latest = line;
		return publish();
	}

	// The checkbox flips before the native window changes. Roll it back if
	// the shell cannot open or close the window.
	async function toggle(): Promise<void> {
		const on = host.settings.gameLine;
		try {
			if (on) await openGameLine();
			else await closeGameLine();
		} catch {
			host.settings.gameLine = !on;
			host.persist();
			host.error("The game line needs the desktop app.");
			return;
		}
		host.persist();
		if (on) void publish();
	}

	async function publish() {
		const request = ++generation;
		const line = latest?.trim();
		if (!line || !host.settings.gameLine || !tauriBackendAvailable()) return;
		let translation: string | null = null;
		try {
			const provider = await host.provider();
			if (provider) translation = await translateGameLine(provider, line);
		} catch {
			translation = null;
		}

		// Translation can finish out of order when captures follow one another.
		if (request !== generation || !host.settings.gameLine) return;
		const theme =
			typeof document === "undefined"
				? "light"
				: (document.documentElement.dataset.theme ?? "light");
		try {
			await emit(GAME_LINE_EVENT, { line, translation, theme });
		} catch {
			// Overlay closed mid-push: the next open re-requests.
		}
	}

	async function file(request: GameLineFile) {
		if (
			typeof request?.quote !== "string" ||
			typeof request.comment !== "string"
		)
			return;
		const quote = request.quote.trim();
		if (!quote) return;
		const question = request.comment.trim();
		const line = latest?.trim() || quote;
		const game = ensureGameChat(chatState);
		const lineId = appendAssistantMessage(chatState, game.id, line);
		if (!lineId) return;
		let pending = addAnnotation([], lineId, quote, question);
		let failed = false;
		try {
			const provider = await host.provider();
			if (provider) {
				const query = { quote, question, context: line };
				const { answer, card } = await annotationAnswer(
					provider,
					query,
					undefined,
					{
						inPassageLang: host.settings.annotationAnswersInPassageLang,
						lang: game.replyLang,
						lookup: host.lookup
					}
				);
				if (!host.mock)
					learnInterest(
						provider,
						lookupInterest({ ...query, lang: game.replyLang }, answer, card)
					);
				const note = pending[0];
				if (note)
					pending = attachAnnotationAnswer(pending, note.id, answer, card);
			}
		} catch {
			failed = true;
		}
		// Load after the await. A second selection can finish while the first
		// answer is in flight, and each write must keep the other's note.
		const knownIds = chatState.chats.map((c) => c.id);
		if (!knownIds.includes(game.id)) return;
		saveDraftAnnotations(
			game.id,
			[...loadDraftAnnotations(game.id), ...pending],
			knownIds
		);
		if (failed) host.error("Filed to Game chat, but the answer failed.");
		else host.toast("Filed to Game chat.");
	}
	async function watch(signal: AbortSignal): Promise<void> {
		signal.addEventListener(
			"abort",
			() => {
				generation++;
			},
			{ once: true }
		);
		if (!tauriBackendAvailable()) return;
		try {
			await listenOnPage(signal, GAME_LINE_OPEN_EVENT, () => void publish());
			await listenOnPage<GameLineFile>(
				signal,
				GAME_LINE_FILE_EVENT,
				(event) => void file(event.payload)
			);
			await listenOnPage(signal, GAME_LINE_CLOSED_EVENT, () => {
				generation++;
				if (!host.settings.gameLine) return;
				host.settings.gameLine = false;
				host.persist();
			});
		} catch (error) {
			console.warn(
				"Game-line events unavailable:",
				error instanceof Error ? error.message : String(error)
			);
		}
	}

	return { captured, toggle, file, watch };
}
