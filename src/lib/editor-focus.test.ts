// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { watchEditorFocus } from "./editor-focus";

function setup(touch = false, alwaysHidden = false) {
	vi.useFakeTimers();
	const editor = { focus: vi.fn(), remeasure: vi.fn() };
	const host = {
		editor,
		touch,
		alwaysHidden,
		note: null as HTMLElement | null
	};
	const page = new AbortController();
	watchEditorFocus(page.signal, host);
	return { editor, host, page };
}
afterEach(() => {
	document.body.replaceChildren();
	vi.useRealTimers();
});

it("retries lost desktop focus on the next frame and measures after paint", () => {
	const { editor, page } = setup();
	expect(editor.focus).toHaveBeenCalledOnce();
	vi.advanceTimersToNextFrame();
	expect(editor.focus).toHaveBeenCalledTimes(2);
	expect(editor.remeasure).not.toHaveBeenCalled();
	vi.advanceTimersToNextFrame();
	expect(editor.remeasure).toHaveBeenCalledOnce();
	page.abort();
});

it("leaves the keyboard closed at startup on touch devices and with a hidden prompt", () => {
	for (const [touch, hidden] of [
		[true, false],
		[false, true]
	] as const) {
		const { editor, page } = setup(touch, hidden);
		vi.runAllTimers();
		expect(editor.focus).not.toHaveBeenCalled();
		expect(editor.remeasure).toHaveBeenCalledOnce();
		page.abort();
	}
});

it("keeps the focused field, then prefers a note over the composer on return", () => {
	const { editor, host, page } = setup();
	const field = document.body.appendChild(document.createElement("input"));
	field.focus();
	vi.advanceTimersToNextFrame();
	window.dispatchEvent(new Event("focus"));
	expect(editor.focus).toHaveBeenCalledOnce();
	field.blur();
	host.note = document.body.appendChild(document.createElement("textarea"));
	window.dispatchEvent(new Event("focus"));
	expect(document.activeElement).toBe(host.note);
	host.note.remove();
	host.note = null;
	host.alwaysHidden = true;
	window.dispatchEvent(new Event("focus"));
	expect(editor.focus).toHaveBeenCalledOnce();
	host.alwaysHidden = false;
	window.dispatchEvent(new Event("focus"));
	expect(editor.focus).toHaveBeenCalledTimes(2);
	expect(editor.remeasure.mock.invocationCallOrder[0]).toBeLessThan(
		editor.focus.mock.invocationCallOrder[1]!
	);
	page.abort();
});

it("cancels pending layout work and window listeners when unmounted", () => {
	const { editor, page } = setup();
	vi.advanceTimersToNextFrame();
	page.abort();
	vi.runAllTimers();
	window.dispatchEvent(new Event("focus"));
	expect(editor.remeasure).not.toHaveBeenCalled();
	expect(editor.focus).toHaveBeenCalledTimes(2);
});
