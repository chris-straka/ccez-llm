// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { newChatMsgId } from "./chat";
import { WORD_TAP_SETTLE_MS } from "./platform";
import { createMessageTaps } from "./message-taps";

function setup() {
	vi.useFakeTimers();
	const id = newChatMsgId();
	const text = document.createTextNode("bonjour");
	document.body.appendChild(text);
	const word = document.createRange();
	word.selectNodeContents(text);
	const context = {
		scrollTop: 0,
		canAnnotate: vi.fn(() => true),
		messageAt: vi.fn(() => id),
		annotate: vi.fn()
	};
	const select = {
		word: vi.fn(() => word),
		fallback: vi.fn(() => true),
		sentence: vi.fn(() => true),
		paragraph: vi.fn(() => true)
	};
	const taps = createMessageTaps(context, select);
	function tap(msgId = id) {
		taps.cancelPending();
		const event = new Event("touchend", { cancelable: true });
		taps.release(
			{
				x: 8,
				y: 12,
				at: Date.now() - 25,
				leftAt: null,
				scrollTop: 0,
				zone: "message",
				msgId,
				rowSwipe: false,
				canAnnotate: true
			},
			{ clientX: 8, clientY: 12 },
			event
		);
		return event;
	}
	return { text, id, taps, tap, context, select };
}

afterEach(() => {
	vi.useRealTimers();
	window.getSelection()?.removeAllRanges();
	document.body.replaceChildren();
});

it("waits for a second tap before filing the word under the first", () => {
	const { tap, context } = setup();
	tap();
	expect(context.annotate).not.toHaveBeenCalled();
	vi.advanceTimersByTime(WORD_TAP_SETTLE_MS);
	expect(window.getSelection()?.toString()).toBe("bonjour");
	expect(context.annotate).toHaveBeenCalledOnce();
});

it.each([
	"scroll",
	"replaced",
	"selected",
	"closed",
	"folded",
	"different message"
])("discards a delayed word after the target changes (%s)", (reason) => {
	const { tap, taps, text, context } = setup();
	tap();
	switch (reason) {
		case "scroll":
			context.scrollTop = 11;
			break;
		case "replaced":
			text.replaceWith("autre");
			break;
		case "selected":
			window.getSelection()?.setBaseAndExtent(text, 0, text, 3);
			break;
		case "closed":
			taps.reset();
			break;
		case "folded":
			context.canAnnotate.mockReturnValue(false);
			break;
		case "different message":
			context.messageAt.mockReturnValue(newChatMsgId());
			break;
	}
	vi.advanceTimersByTime(WORD_TAP_SETTLE_MS);
	expect(context.annotate).not.toHaveBeenCalled();
});

it("selects a word, sentence and paragraph without filing or closing the action row", () => {
	const { tap, taps, context, select, id } = setup();
	tap();
	expect(tap().defaultPrevented).toBe(true);
	expect(window.getSelection()?.toString()).toBe("bonjour");
	expect(taps.keepsRowOpen(id)).toBe(true);
	expect(taps.ownsMouseRelease()).toBe(true);
	tap();
	tap();
	expect(select.sentence).toHaveBeenCalledOnce();
	expect(select.paragraph).toHaveBeenCalledOnce();
	vi.advanceTimersByTime(800);
	expect(taps.keepsRowOpen(id)).toBe(false);
	expect(taps.ownsMouseRelease()).toBe(false);
	expect(context.annotate).not.toHaveBeenCalled();
});

it("starts a new sequence at the same coordinates in another message", () => {
	const { tap, taps, context } = setup();
	tap();
	const next = newChatMsgId();
	context.messageAt.mockReturnValue(next);
	expect(tap(next).defaultPrevented).toBe(false);
	expect(taps.ownsMouseRelease()).toBe(false);
	vi.advanceTimersByTime(WORD_TAP_SETTLE_MS);
	expect(context.annotate).toHaveBeenCalledOnce();
});
