// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SelMenuState } from "./annotate-mode.svelte";
import { newChatMsgId } from "./chat";
import { watchNativeTextMenu } from "./promptmenu";
import { createSelectionEvents } from "./selection-events";

const cleanups: Array<() => void> = [];
afterEach(() => {
	for (const stop of cleanups.splice(0)) stop();
	window.getSelection()?.removeAllRanges();
	document.body.replaceChildren();
	vi.restoreAllMocks();
	vi.useRealTimers();
});

function setup(phone = false) {
	vi.useFakeTimers();
	document.body.innerHTML =
		'<section class="messages"><p class="rendered">Bonjour Paris</p></section>';
	const body = document.querySelector(".rendered")!;
	const range = document.createRange();
	range.setStart(body.firstChild!, 0);
	range.setEnd(body.firstChild!, 7);
	const quote = {
		quote: "Bonjour",
		context: "Bonjour Paris",
		messageId: newChatMsgId()
	};
	const stored: SelMenuState = {
		x: 10,
		y: 20,
		w: 60,
		left: 0,
		hlTop: 0,
		hlBottom: 14,
		...quote,
		range
	};
	const mode = {
		selMenu: stored as SelMenuState | null,
		selMenuOpenedAt: Date.now(),
		lastProgrammaticClearAt: 0,
		selMenuHover: false,
		placeSelMenu: vi.fn(),
		currentQuote: () => ({
			...quote,
			quote: window.getSelection()?.toString() ?? ""
		})
	};
	const context = { phone, blocked: false, hasMessage: () => true };
	const events = createSelectionEvents();
	const page = new AbortController();
	cleanups.push(events.watchPresses(), () => page.abort());
	events.watch(page.signal, mode, context);
	const select = () => window.getSelection()!.addRange(range.cloneRange());
	const change = () => document.dispatchEvent(new Event("selectionchange"));
	const touch = (type: string, count: number) => {
		const point = { clientX: 14, clientY: 20 };
		window.dispatchEvent(
			Object.assign(new Event(type), {
				touches: Array.from({ length: count }, () => point),
				changedTouches: [point]
			})
		);
	};
	const original = Object.getOwnPropertyDescriptor(
		document,
		"elementFromPoint"
	);
	Object.defineProperty(document, "elementFromPoint", {
		configurable: true,
		value: () => body
	});
	cleanups.push(() => {
		if (original) Object.defineProperty(document, "elementFromPoint", original);
		else Reflect.deleteProperty(document, "elementFromPoint");
	});
	return { body, mode, events, select, change, touch, page };
}

describe("the annotation menu", () => {
	it("restores a desktop highlight lost without a press and honors a deliberate clear", () => {
		const { mode, change } = setup();
		change();
		expect(window.getSelection()?.toString()).toBe("Bonjour");
		vi.advanceTimersByTime(10);
		window.dispatchEvent(new Event("pointerdown"));
		window.getSelection()?.removeAllRanges();
		change();
		expect(mode.selMenu).toBeNull();
	});

	it("keeps the stored quote long enough for a menu button to use it", () => {
		const { events, mode, change } = setup(true);
		events.pressedMenu();
		change();
		expect(mode.selMenu?.quote).toBe("Bonjour");
		expect(window.getSelection()?.isCollapsed).toBe(true);
		vi.advanceTimersByTime(1000);
		change();
		expect(mode.selMenu).toBeNull();
	});

	it("holds through an HTML replacement until the next press", async () => {
		const { body, mode, change } = setup(true);
		vi.advanceTimersByTime(5);
		body.textContent = "Bonjour tout le monde";
		await Promise.resolve();
		window.getSelection()?.collapse(body, 0);
		change();
		expect(mode.selMenu?.quote).toBe("Bonjour");
		vi.advanceTimersByTime(5);
		window.dispatchEvent(new Event("keydown"));
		change();
		expect(mode.selMenu).toBeNull();
	});

	it("refreshes a changed range without moving the selection handles", () => {
		const { body, mode, change } = setup(true);
		window.getSelection()?.selectAllChildren(body);
		change();
		expect(mode.selMenu?.range?.toString()).toBe("Bonjour Paris");
		expect(mode.selMenu?.quote).toBe("Bonjour Paris");
	});

	it("shows once for a fresh touch pick and ignores a handle nudge", () => {
		const { events, mode, touch, select } = setup(true);
		touch("touchstart", 1);
		select();
		touch("touchend", 0);
		expect(events.ownsMouseRelease()).toBe(true);
		vi.advanceTimersByTime(800);
		expect(events.ownsMouseRelease()).toBe(false);
		touch("touchstart", 1);
		touch("touchend", 0);
		expect(mode.placeSelMenu).toHaveBeenCalledExactlyOnceWith(14, 20);
	});

	it.each(["touchcancel", "second finger", "teardown"])(
		"ignores a lift following %s",
		(reason) => {
			const { mode, select, touch, page } = setup(true);
			touch("touchstart", 1);
			if (reason === "second finger") {
				touch("touchstart", 2);
				touch("touchend", 1);
			} else if (reason === "touchcancel") touch("touchcancel", 0);
			else page.abort();
			select();
			touch("touchend", 0);
			expect(mode.placeSelMenu).not.toHaveBeenCalled();
		}
	);
});

it("reports a native paste target once and revokes it on the next chat press", () => {
	const page = new AbortController();
	const report = vi.fn();
	watchNativeTextMenu(page.signal, () => [], report);
	const input = document.createElement("textarea");
	document.body.appendChild(input);
	input.dispatchEvent(new Event("touchstart"));
	input.focus();
	input.dispatchEvent(new Event("select"));
	document.body.dispatchEvent(new Event("touchstart"));
	page.abort();
	input.dispatchEvent(new Event("select"));
	expect(report.mock.calls).toEqual([[true], [false]]);
});
