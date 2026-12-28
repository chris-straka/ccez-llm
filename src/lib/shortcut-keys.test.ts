// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createShortcutKeys } from "./shortcut-keys.svelte";
import { ESCAPE_HOLD_MS } from "./scrollkeys";

let page: AbortController;
beforeEach(() => {
	page = new AbortController();
	vi.useFakeTimers();
});
afterEach(() => {
	page.abort();
	vi.useRealTimers();
	document.body.replaceChildren();
});

function setup() {
	const exit = vi.fn(async () => {});
	const keys = createShortcutKeys(exit);
	const browser = vi.fn(() => false);
	const onKey = vi.fn((event: KeyboardEvent) => keys.noteEscape(event));
	keys.watch(page.signal, browser, onKey);
	return { exit, keys, browser, onKey };
}

function press(
	key: string,
	init: KeyboardEventInit = {},
	type = "keydown",
	target: EventTarget = window
) {
	target.dispatchEvent(
		new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...init })
	);
}

describe("page shortcut listeners", () => {
	it("handles shortcuts before the editor while leaving composition to the IME", () => {
		const { onKey } = setup();
		const input = document.createElement("input");
		document.body.appendChild(input);
		input.addEventListener("keydown", (event) => event.stopPropagation());
		press("Enter", { isComposing: true }, "keydown", input);
		expect(onKey).not.toHaveBeenCalled();
		press("Enter", {}, "keydown", input);
		expect(onKey).toHaveBeenCalledOnce();
	});
	it("undoes an accent when a consumed physical shortcut is also a dead key", () => {
		const { onKey } = setup();
		onKey.mockImplementation((event) => event.preventDefault());
		const field = document.createElement("textarea");
		document.body.appendChild(field);
		field.value = "bonjour";
		field.dispatchEvent(new Event("compositionstart", { bubbles: true }));
		field.value += "^";
		press(
			"Dead",
			{ isComposing: true, code: "BracketLeft", ctrlKey: true, shiftKey: true },
			"keydown",
			field
		);
		expect(field.value).toBe("bonjour");
	});
	it("leaves a browser shortcut to the pane and removes capture on teardown", () => {
		const { browser, onKey } = setup();
		browser.mockReturnValue(true);
		press("t", { ctrlKey: true });
		page.abort();
		press("t", { ctrlKey: true });
		expect(browser).toHaveBeenCalledOnce();
		expect(onKey).not.toHaveBeenCalled();
	});
	it("times Escape from its first keydown and exits once when the chord already fired", () => {
		const { keys, exit } = setup();
		press("Escape");
		vi.advanceTimersByTime(ESCAPE_HOLD_MS);
		press("Escape", { repeat: true });
		press("Escape", {}, "keyup");
		expect(exit).toHaveBeenCalledOnce();
		press("Escape");
		keys.exit();
		vi.advanceTimersByTime(ESCAPE_HOLD_MS);
		press("Escape", {}, "keyup");
		expect(exit).toHaveBeenCalledTimes(2);
	});
	it("discards pending holds on focus loss and teardown", () => {
		const { keys, exit } = setup();
		press("Escape");
		press("Alt");
		expect(keys.altHeld).toBe(true);
		press("Shift", { shiftKey: true, metaKey: true });
		window.dispatchEvent(new Event("blur"));
		vi.advanceTimersByTime(ESCAPE_HOLD_MS);
		press("Escape", {}, "keyup");
		expect(exit).not.toHaveBeenCalled();
		expect(keys.altHeld).toBe(false);
		expect(keys.counterPeek).toBe(false);
		press("Control", { shiftKey: true, ctrlKey: true });
		page.abort();
		vi.advanceTimersByTime(200);
		expect(keys.counterPeek).toBe(false);
	});
	it("shows the chat counter only while the modifier pair stays down", () => {
		const { keys } = setup();
		press("Shift", { shiftKey: true, metaKey: true });
		vi.advanceTimersByTime(119);
		expect(keys.counterPeek).toBe(false);
		vi.advanceTimersByTime(1);
		expect(keys.counterPeek).toBe(true);
		press("j", { shiftKey: true, metaKey: true });
		expect(keys.counterPeek).toBe(true);
		press("Meta", {}, "keyup");
		expect(keys.counterPeek).toBe(false);
	});
});
