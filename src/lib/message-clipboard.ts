import type { Chat, ChatMsg } from "./chat";

interface ClipboardHost {
	readonly chat: Pick<Chat, "id" | "messages">;
	remove(index: number): void;
	confirm(message: string): void;
	fail(message: string): void;
}

/** Clipboard access can wait for permission. The visible chat and its
 * message indices can both change while the browser handles the write. */
export function createMessageClipboard(host: ClipboardHost) {
	let closed = false;
	async function write(text: string, cut?: ChatMsg) {
		const origin = cut && {
			chatId: host.chat.id,
			id: cut.id,
			content: cut.content
		};
		try {
			if (!navigator.clipboard) throw new Error("Clipboard unavailable");
			await navigator.clipboard.writeText(text);
		} catch {
			if (!closed) host.fail("Couldn't copy to the clipboard.");
			return;
		}
		if (closed) return;
		if (origin && origin.chatId === host.chat.id) {
			const index = host.chat.messages.findIndex(
				(m) => m.id === origin.id && m.content === origin.content
			);
			if (index >= 0) {
				host.remove(index);
				host.confirm("Cut to clipboard");
				return;
			}
		}
		// The copy still succeeded if the original changed or disappeared.
		host.confirm("Copied");
	}
	return {
		copy: (text: string) => write(text),
		cut: (message: ChatMsg, text: string) => write(text, message),
		destroy() {
			closed = true;
		}
	};
}
