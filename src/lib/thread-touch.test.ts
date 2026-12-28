// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createThreadTouch } from "./thread-touch";
import type { ChatMsgId } from "./chat";

function setup() {
	document.body.innerHTML =
		'<main><div class="messages"><article id="msg-0"><p class="rendered">words<code class="ccez-code"></code></p></article></div><div class="chat-switcher"></div></main>';
	const env = {
		scrollTop: 0,
		phone: true,
		switcher: false,
		blocked: false,
		foldOnSwipe: true,
		messageAt: (index: number) =>
			index === 0 ? ("first" as ChatMsgId) : undefined,
		articleOf: (el: Element) => el.closest("article"),
		canAnnotate: () => true
	};
	const show = vi.fn();
	const touch = createThreadTouch(env, show);
	const event = (x = 20, target = "p", ids = [1]) => {
		const fingers = ids.map((identifier) => ({
			identifier,
			clientX: x,
			clientY: 90
		}));
		const event = new TouchEvent("touchstart");
		Object.defineProperties(event, {
			touches: { value: fingers },
			changedTouches: { value: fingers }
		});
		document.querySelector(target)!.dispatchEvent(event);
		return event;
	};
	return { touch, env, show, event };
}

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
	window.getSelection()?.removeAllRanges();
	document.body.replaceChildren();
});

it("opens the switcher only for a stationary empty-space hold", () => {
	const { touch, env, event, show } = setup();
	touch.begin(event(20, "main"));
	env.scrollTop++;
	vi.advanceTimersByTime(500);
	expect(show).not.toHaveBeenCalled();
	touch.begin(event(20, "main"));
	vi.advanceTimersByTime(500);
	expect(show).toHaveBeenCalledOnce();
});

it("gives a second finger the whole sequence and cancels the pending hold", () => {
	const { touch, event, show } = setup();
	touch.begin(event(20, "main"));
	touch.begin(event(20, "main", [1, 2]));
	vi.advanceTimersByTime(600);
	expect(show).not.toHaveBeenCalled();
	expect(touch.end(event())).toBeNull();
});
it("does not deliver an already consumed hold swipe again on lift", () => {
	const { touch, event } = setup();
	touch.begin(event());
	vi.advanceTimersByTime(400);
	expect(touch.opensChats(event(108))).toBe(true);
	expect(touch.end(event(108))).toBeNull();
});

it("records first movement even when the finger returns to the original word", () => {
	const { touch, event } = setup();
	touch.begin(event());
	vi.advanceTimersByTime(20);
	expect(touch.opensChats(event(42))).toBe(false);
	const result = touch.end(event());
	expect(result).toMatchObject({
		kind: "release",
		start: { leftAt: Date.now(), canAnnotate: true, msgId: "first" }
	});
});

it("gives switcher swipes priority and ignores releases from unrelated fingers", () => {
	const { touch, event } = setup();
	touch.begin(event(20, ".chat-switcher"));
	expect(touch.end(event(104))).toEqual({ kind: "switcher", step: -1 });
	touch.begin(event());
	expect(touch.end(event(104, "p", [2]))).toBeNull();
});

it("folds the row from the press, while preserving code pans and text selections", () => {
	const { touch, event } = setup();
	touch.begin(event());
	expect(touch.end(event(104))).toEqual({ kind: "fold", id: "first" });
	touch.begin(event(20, "code"));
	expect(touch.end(event(104))).toMatchObject({
		kind: "release",
		start: { codeSwipe: true, canAnnotate: false }
	});
	touch.begin(event());
	window.getSelection()?.selectAllChildren(document.querySelector("p")!);
	expect(touch.end(event(104))?.kind).toBe("release");
});
