import type { Chat, ChatId, ChatMsgId } from "./chat";
import { flushHistoryWrites } from "./history-storage";

export const INTERRUPTED_REPLY =
	"Reply unfinished. Check other tabs before retrying.";

/** Only the stored snapshot carries a retryable error. A second tab
 * reading it must never mark the live reply failed or restart a request.
 * Native background turns have their own durable queue. */
export function createReplyRecovery() {
	const active = new Map<ChatId, { id: ChatMsgId; text: () => string }>();
	function snapshot(chats: Chat[]) {
		if (!active.size) return chats;
		return chats.map((chat) => {
			const pending = active.get(chat.id);
			if (!pending) return chat;
			return {
				...chat,
				messages: chat.messages.map((m) =>
					m.id === pending.id
						? { ...m, content: pending.text(), error: INTERRUPTED_REPLY }
						: m
				)
			};
		});
	}
	function watch(
		chat: ChatId,
		id: ChatMsgId,
		text: () => string,
		save: () => void
	) {
		active.set(chat, { id, text });
		let timer: ReturnType<typeof setTimeout> | undefined;
		let saved = "";
		function checkpoint() {
			clearTimeout(timer);
			timer = undefined;
			if (saved === text()) return;
			saved = text();
			save();
		}
		function hide() {
			checkpoint();
			// A lock callback queued from pagehide may never run.
			flushHistoryWrites();
		}
		function visibility() {
			if (document.visibilityState === "hidden") checkpoint();
		}
		if (typeof window !== "undefined") {
			window.addEventListener("pagehide", hide);
			document.addEventListener("visibilitychange", visibility);
		}
		// Persist the question and its empty reply in one write.
		save();
		return {
			changed() {
				if (!saved || !text()) checkpoint();
				else timer ??= setTimeout(checkpoint, 1500);
			},
			finish() {
				active.delete(chat);
				clearTimeout(timer);
				if (typeof window !== "undefined") {
					window.removeEventListener("pagehide", hide);
					document.removeEventListener("visibilitychange", visibility);
				}
			}
		};
	}
	return { watch, snapshot };
}
