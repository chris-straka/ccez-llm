// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watchMultiTouch, type MultiTouchAction } from "./multi-touch";

const finger = (identifier: number, clientX: number, clientY = 100) => ({
	identifier,
	clientX,
	clientY
});
const pair = [finger(1, 100), finger(2, 150)];
const trio = [...pair, finger(3, 200)];
function touch(
	type: string,
	touches: typeof pair,
	changed = touches,
	target: Element = document.body
) {
	const event = Object.assign(
		new Event(type, { bubbles: true, cancelable: true }),
		{ touches, changedTouches: changed }
	);
	target.dispatchEvent(event);
	return event;
}

let dispose: () => void;
function setup() {
	const actions: MultiTouchAction[] = [];
	const env = {
		phone: true,
		ios: false,
		settingsOpen: false,
		switcherOpen: false,
		reading: false,
		modalOpen: false,
		dispatch: (action: MultiTouchAction) => {
			actions.push(action);
		}
	};
	dispose = watchMultiTouch(env);
	return { actions, env };
}
beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	dispose();
	vi.useRealTimers();
	window.getSelection()?.removeAllRanges();
	document.body.replaceChildren();
});

describe("multiple fingers in a chat", () => {
	it("replaces a pair with a trio and consumes the hold without a second deletion", () => {
		const { actions } = setup();
		touch("touchstart", pair);
		vi.advanceTimersByTime(400);
		touch("touchstart", trio);
		vi.advanceTimersByTime(599);
		expect(actions).toEqual([]);
		vi.advanceTimersByTime(1);
		touch("touchend", [], trio);
		expect(actions).toEqual([{ type: "delete-chat" }]);
	});

	it("uses the lead finger's lift coordinates even if the touch list changes order", () => {
		const { actions } = setup();
		touch("touchstart", trio);
		touch("touchend", [], [finger(3, 200), finger(2, 150), finger(1, 108, 99)]);
		expect(actions).toEqual([{ type: "delete-message", x: 108, y: 99 }]);
	});

	it("cancels deletion after a partial lift, a selection, or a drag that returns to its origin", () => {
		const { actions } = setup();
		touch("touchstart", trio);
		touch("touchend", pair, [finger(3, 200)]);
		vi.advanceTimersByTime(650);
		touch("touchend", [], pair);
		touch("touchstart", trio);
		touch("touchmove", [finger(1, 120), finger(2, 150), finger(3, 200)]);
		touch("touchmove", trio);
		vi.advanceTimersByTime(650);
		touch("touchend", [], trio);
		document.body.textContent = "selection";
		window.getSelection()?.selectAllChildren(document.body);
		touch("touchstart", trio);
		touch("touchend", [], trio);
		expect(actions).toEqual([]);
	});

	it("allows a drawer swipe from a control without arming a hold or tap", () => {
		const { actions } = setup();
		const button = document.createElement("button");
		document.body.append(button);
		touch("touchstart", pair, pair, button);
		vi.advanceTimersByTime(700);
		touch("touchend", [], [finger(2, 82), finger(1, 32)]);
		touch("touchstart", trio, trio, button);
		vi.advanceTimersByTime(700);
		touch("touchend", [], trio);
		expect(actions).toEqual([{ type: "settings" }]);
	});

	it("keeps the pinch after the fingers return to their initial spread", () => {
		const { actions } = setup();
		touch("touchstart", pair);
		const move = touch("touchmove", [finger(2, 210), finger(1, 100)]);
		expect(move.defaultPrevented).toBe(true);
		touch("touchmove", [finger(1, 200), finger(2, 250)]);
		touch("touchend", [], [finger(1, 200), finger(2, 250)]);
		expect(actions).toEqual([
			{ type: "scale", step: 1 },
			{ type: "scale", step: -1 },
			{ type: "show-size" }
		]);
	});

	it("pairs quick taps on iOS and ignores the release of an open switcher", () => {
		const { actions, env } = setup();
		env.ios = true;
		for (let i = 0; i < 2; i++) {
			touch("touchstart", pair);
			touch("touchend", [], pair);
			vi.advanceTimersByTime(100);
		}
		touch("touchstart", pair);
		vi.advanceTimersByTime(500);
		touch("touchend", [], [finger(1, 0), finger(2, 50)]);
		expect(actions).toEqual([{ type: "toggle-sidebar" }, { type: "switcher" }]);
	});

	it("removes zoom prevention on cancellation and every listener and timer on teardown", () => {
		const { actions } = setup();
		touch("touchstart", pair);
		touch("touchcancel", []);
		expect(touch("touchmove", pair).defaultPrevented).toBe(false);
		touch("touchstart", trio);
		dispose();
		vi.advanceTimersByTime(900);
		touch("touchstart", trio);
		touch("touchend", [], trio);
		expect(actions).toEqual([]);
	});
});
