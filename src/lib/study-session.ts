import type { Chat } from "./chat";
import { watchGrammar } from "./grammarHistory";
import { importCardNames } from "./grammarReview";
import { offerReview } from "./grammarReview.svelte";
import type { ChatProvider } from "./providers/types";
import { onSaveFailure } from "./save-failure";

interface StudySession {
	words: { watch(): () => void };
	chats(): Chat[];
	provider(): Promise<ChatProvider | null>;
	mock: boolean;
	warn(message: string): void;
}

/** Follow the live chat list for both manual review and the deferred
 * import of grammar names from older cards. Neither belongs to a single chat. */
export function watchStudySession(signal: AbortSignal, session: StudySession) {
	const stopWords = session.words.watch();
	const stopGrammar = watchGrammar();
	const stopReview = offerReview(
		() => session.chats(),
		() => session.provider()
	);
	const timer = session.mock
		? undefined
		: setTimeout(() => importCardNames(session.chats()), 2500);
	signal.addEventListener(
		"abort",
		() => {
			stopWords();
			stopGrammar();
			stopReview();
			clearTimeout(timer);
		},
		{ once: true }
	);

	// Persistence is optional. When a write fails, warn once per kind of
	// data at risk even if successive autosaves hit the same limit.
	void navigator.storage?.persist?.().catch(() => {});
	const warned = new Set<string>();
	onSaveFailure((message) => {
		if (warned.has(message)) return;
		warned.add(message);
		session.warn(message);
	}, signal);
}
