// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPointerSelection } from "./pointer-selection";
import { createSelectionMenu } from "./selection-menu.svelte";
import type { SelMenuState } from "./annotate-mode.svelte";
import { newChatMsgId } from "./chat";

function setup() {
	document.body.innerHTML =
		'<main><article><p class="rendered">Bonjour Paris</p></article></main>';
	const text = document.querySelector("p")!.firstChild!;
	const range = document.createRange();
	range.setStart(text, 0);
	range.setEnd(text, 7);
	const pick: SelMenuState = {
		quote: "Bonjour",
		context: "Bonjour Paris",
		messageId: newChatMsgId(),
		range,
		x: 90,
		y: 120,
		w: 40,
		left: 0,
		hlTop: 0,
		hlBottom: 12
	};
	const mode = {
		selMenu: pick as SelMenuState | null,
		selMenuHover: false,
		answerPop: null,
		answerClosing: false,
		articleOf: () => document.querySelector("article"),
		headlineOf: () => null,
		placeSelMenu: vi.fn()
	};
	const env = {
		mode,
		phone: false,
		ios: false,
		lastInputAt: 0,
		readingsAbove: false,
		pressed: vi.fn()
	};
	const menu = createSelectionMenu(env);
	const pointer = createPointerSelection(mode, {
		phone: false,
		editing: false,
		readings: { dismiss: vi.fn(), selectionChanged: vi.fn() },
		touchReleased: () => false,
		tapReleased: () => false,
		dismissMenu: vi.fn()
	});
	const select = () => window.getSelection()!.addRange(range);
	const release = (detail: number) => {
		const event = new MouseEvent("mouseup", {
			clientX: 90,
			clientY: 120,
			detail
		});
		text.parentElement!.dispatchEvent(event);
		pointer.onMouseUp(event);
	};
	return { menu, mode, pointer, env, select, release };
}
beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
	window.getSelection()?.removeAllRanges();
	document.body.replaceChildren();
});

it("holds the menu while an Android reader adjusts a selection", () => {
	const { menu, mode, env, select } = setup();
	env.phone = true;
	select();
	const stop = menu.watchIdle();
	vi.advanceTimersByTime(4500);
	expect(mode.selMenu).not.toBeNull();
	window.getSelection()?.removeAllRanges();
	vi.advanceTimersByTime(4500);
	expect(mode.selMenu).toBeNull();
	stop?.();
});
it("checks current activity on timeout and cancels the next check on cleanup", () => {
	const { menu, mode, env } = setup();
	const stop = menu.watchIdle();
	vi.advanceTimersByTime(5500);
	env.lastInputAt = Date.now();
	vi.advanceTimersByTime(500);
	expect(mode.selMenu).not.toBeNull();
	stop?.();
	vi.advanceTimersByTime(12000);
	expect(mode.selMenu).not.toBeNull();
});
it("delays a multi-click menu until the last press settles", () => {
	const { pointer, mode, select, release } = setup();
	select();
	release(2);
	vi.advanceTimersByTime(250);
	pointer.snapSelection();
	release(2);
	vi.advanceTimersByTime(290);
	expect(mode.placeSelMenu).not.toHaveBeenCalled();
	vi.advanceTimersByTime(10);
	expect(mode.placeSelMenu).toHaveBeenCalledExactlyOnceWith(90, 120);
	pointer.destroy();
});
it("cannot reopen an old menu once the page is gone", () => {
	const { pointer, mode, select, release } = setup();
	select();
	release(2);
	pointer.destroy();
	vi.advanceTimersByTime(350);
	expect(mode.placeSelMenu).not.toHaveBeenCalled();
});
it("removes a stale selection on click but places a fresh one immediately", () => {
	const { pointer, mode, select, release } = setup();
	pointer.snapSelection();
	select();
	release(1);
	expect(mode.placeSelMenu).toHaveBeenCalledOnce();
	pointer.snapSelection();
	release(1);
	expect(mode.selMenu).toBeNull();
	expect(window.getSelection()?.toString()).toBe("");
	pointer.destroy();
});
