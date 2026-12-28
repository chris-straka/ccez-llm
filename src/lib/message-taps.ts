import type { ChatMsgId } from "./chat";
import {
	isMessageTap,
	multiTapOwnsRelease,
	nextTapCount,
	WORD_TAP_SETTLE_MS,
	type TapSequence
} from "./platform";
import {
	selectWordAtPoint,
	selectSentenceAtPoint,
	selectParagraphAtPoint
} from "./tap-selection";
import { wordRangeAtPoint } from "./word-at-point";

interface TapContext {
	readonly scrollTop: number;
	canAnnotate(id: ChatMsgId): boolean;
	messageAt(node: Node): ChatMsgId | undefined;
	annotate(): void;
}

type Press = Parameters<typeof isMessageTap>[0] & {
	msgId: ChatMsgId | null;
	rowSwipe: boolean;
	canAnnotate: boolean;
};

const selections = {
	word: (x: number, y: number) => wordRangeAtPoint(x, y, false),
	fallback: selectWordAtPoint,
	sentence: selectSentenceAtPoint,
	paragraph: selectParagraphAtPoint
};

/** A single tap files a note only after the double-tap window has closed.
 * Further taps on the same message select a word, sentence or paragraph. */
export function createMessageTaps(context: TapContext, select = selections) {
	let run: TapSequence | null = null;
	let owner: ChatMsgId | null = null;
	let pin: { id: ChatMsgId; at: number } | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;

	function cancelPending() {
		clearTimeout(timer);
		timer = undefined;
	}

	function reset() {
		cancelPending();
		owner = null;
		run = null;
		pin = null;
	}

	/** Capture the glyph before the keyboard or a stream moves the text.
	 * Revalidate both ends of the wait before replacing a native selection. */
	function queueWord(tap: TapSequence, id: ChatMsgId) {
		const range = select.word(tap.x, tap.y);
		if (!range || range.collapsed) return;
		const quote = range.toString();
		const top = context.scrollTop;
		timer = setTimeout(() => {
			timer = undefined;
			const pick = window.getSelection();
			if (
				run !== tap ||
				!pick?.isCollapsed ||
				!range.startContainer.isConnected ||
				range.toString() !== quote ||
				Math.abs(context.scrollTop - top) > 10 ||
				!context.canAnnotate(id) ||
				context.messageAt(range.startContainer) !== id
			)
				return;
			pick.removeAllRanges();
			pick.addRange(range);
			context.annotate();
		}, WORD_TAP_SETTLE_MS);
	}

	function release(
		start: Press,
		end: Pick<Touch, "clientX" | "clientY">,
		event: Event
	) {
		const now = Date.now();
		const id = start.msgId;
		if (
			!id ||
			start.rowSwipe ||
			!isMessageTap(start, end, now, context.scrollTop)
		)
			return;
		const { clientX: x, clientY: y } = end;
		run = nextTapCount(
			owner === id ? run : null,
			now,
			x,
			y,
			WORD_TAP_SETTLE_MS
		);
		owner = id;
		if (run.count === 1 && start.canAnnotate) queueWord(run, id);
		else if (run.count === 2) {
			// Keep the action row open through the compatibility click.
			pin = { id, at: now };
			const word = select.word(x, y);
			const pick = window.getSelection();
			if (word && pick) {
				pick.removeAllRanges();
				pick.addRange(word);
				if (event.cancelable) event.preventDefault();
			} else select.fallback(x, y);
		} else if (run.count === 3) select.sentence(x, y);
		else if (run.count === 4) select.paragraph(x, y);
	}

	return {
		cancelPending,
		reset,
		release,
		ownsMouseRelease: () => multiTapOwnsRelease(run, Date.now()),
		keepsRowOpen: (id: ChatMsgId) => pin?.id === id && Date.now() - pin.at < 500
	};
}
