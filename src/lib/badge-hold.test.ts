// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BADGE_HOLD_DELETE_MS } from "./annotations";
import { watchBadgeHold } from "./badge-hold";

let controller: AbortController;
beforeEach(() => {
	vi.useFakeTimers();
	controller = new AbortController();
});
afterEach(() => {
	controller.abort();
	vi.useRealTimers();
	document.body.replaceChildren();
});

function setup() {
	const badge = document.body.appendChild(document.createElement("span"));
	badge.dataset.annBadge = "note";
	const env = {
		enabled: true,
		scrollTop: 20,
		canDelete: vi.fn(() => true),
		remove: vi.fn()
	};
	const justRemoved = watchBadgeHold(controller.signal, env);
	const finger = { identifier: 1, clientX: 20, clientY: 20 };
	function dispatch(type: string, touches = [finger]) {
		badge.dispatchEvent(
			Object.assign(new Event(type, { bubbles: true }), { touches })
		);
	}
	dispatch("touchstart");
	return { env, justRemoved, dispatch, finger };
}

describe("hold to remove a note", () => {
	it("removes once and suppresses only the matching compatibility press", () => {
		const { env, justRemoved } = setup();
		vi.advanceTimersByTime(BADGE_HOLD_DELETE_MS - 1);
		expect(env.remove).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(env.remove).toHaveBeenCalledWith("note");
		expect(justRemoved("note")).toBe(true);
		expect(justRemoved("other")).toBe(false);
		vi.advanceTimersByTime(1500);
		expect(justRemoved("note")).toBe(false);
		expect(env.remove).toHaveBeenCalledOnce();
	});

	it.each([
		"touchend",
		"touchcancel",
		"second finger",
		"drag",
		"scroll",
		"missing",
		"teardown"
	])("cancels on %s", (reason) => {
		const { env, dispatch, finger } = setup();
		switch (reason) {
			case "drag":
				dispatch("touchmove", [{ ...finger, clientY: 33 }]);
				break;
			case "second finger":
				dispatch("touchstart", [finger, { ...finger, identifier: 2 }]);
				break;
			case "scroll":
				env.scrollTop++;
				break;
			case "missing":
				env.canDelete.mockReturnValue(false);
				break;
			case "teardown":
				controller.abort();
				break;
			default:
				dispatch(reason, []);
		}
		vi.advanceTimersByTime(BADGE_HOLD_DELETE_MS);
		expect(env.remove).not.toHaveBeenCalled();
	});
});
