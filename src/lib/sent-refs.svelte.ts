import {
	commitRefsEdit,
	planClearSentRefs,
	type AnnotationRef
} from "./annotation-block";
import { startBlink } from "./blink";
import type { ChatMsg, ChatMsgId } from "./chat";

interface SentRefsHost {
	readonly messages: readonly Pick<ChatMsg, "id" | "role" | "content">[];
	update(id: ChatMsgId, content: string): void;
	remove(index: number): void;
	copy(quote: string, comment: string): void;
	jump(id: ChatMsgId, quote: string): void;
	toast(message: string): void;
	error(message: string): void;
}

// Annotation numbers start at one in every sent message.
interface Row {
	messageId: ChatMsgId;
	n: number;
}

/** Sent notes are part of message history. Saving rewrites the original
 * prompt locally, without starting a new completion. */
export function createSentRefsCard(host: SentRefsHost) {
	let openId = $state<ChatMsgId | null>(null);
	let editing = $state<Row | null>(null);
	let draft = $state("");
	let blink = $state<Row | null>(null);
	let stopBlink: (() => void) | null = null;

	function close() {
		// A click outside hides the card. Reopening it should restore the
		// unfinished draft until the user explicitly saves or cancels.
		openId = null;
		stopBlink?.();
		stopBlink = null;
		blink = null;
	}

	function toggle(id: ChatMsgId) {
		const wasOpen = openId === id;
		close();
		if (!wasOpen) openId = id;
	}

	function startEdit(
		messageId: ChatMsgId,
		ref: Pick<AnnotationRef, "n" | "comment">
	) {
		editing = { messageId, n: ref.n };
		draft = ref.comment;
	}

	function cancel() {
		editing = null;
		draft = "";
	}

	function save() {
		if (!editing) return;
		const { messageId, n } = editing;
		const msg = host.messages.find((m) => m.id === messageId);
		const commit = commitRefsEdit(msg?.content ?? null, n, draft);
		cancel();
		if (commit.kind === "gone") host.error("Annotation no longer exists");
		else if (commit.kind === "rewrote") host.update(messageId, commit.content);
	}

	function clearAll(id: ChatMsgId) {
		const index = host.messages.findIndex((m) => m.id === id);
		const msg = host.messages[index];
		if (!msg) return;
		const plan = planClearSentRefs(msg.role, msg.content);
		if (plan.kind === "skip") return;
		if (plan.kind === "gone") return host.error("Annotation no longer exists");
		if (editing?.messageId === id) cancel();
		close();
		// A message containing only references would become an empty bubble.
		if (plan.kind === "delete") host.remove(index);
		else host.update(id, plan.bare);
		host.toast("Sent annotations cleared");
	}

	function quoteClick(
		messageId: ChatMsgId,
		ref: Pick<AnnotationRef, "n" | "quote">
	) {
		// Dragging a selection and editing a note both own the caret.
		if (editing?.messageId === messageId || !window.getSelection()?.isCollapsed)
			return;
		stopBlink?.();
		const key = { messageId, n: ref.n };
		blink = key;
		stopBlink = startBlink(
			() => {
				blink = key;
				return true;
			},
			() => {
				blink = null;
			}
		);
		host.jump(messageId, ref.quote);
	}

	return {
		get openId() {
			return openId;
		},
		get editing() {
			return editing;
		},
		get blink() {
			return blink;
		},
		get draft() {
			return draft;
		},
		set draft(value: string) {
			draft = value;
		},
		toggle,
		close,
		startEdit,
		cancel,
		save,
		clearAll,
		quoteClick,
		copy: (quote: string, comment: string) => host.copy(quote, comment),
		escape() {
			if (editing?.messageId === openId) cancel();
			else close();
		}
	};
}
export type SentRefsCard = ReturnType<typeof createSentRefsCard>;
