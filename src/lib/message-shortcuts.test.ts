// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { messageShortcut, annotateShortcut } from "./message-shortcuts";

const context = {
	inEditor: false,
	hoveredIdx: 0,
	escDownAt: 0,
	news: false,
	pointer: { x: 5, y: 4 }
};
function setup() {
	document.body.innerHTML =
		'<section class="messages"><p class="rendered">Bonjour Paris</p></section>';
	const node = document.querySelector(".rendered")!.firstChild as Text;
	const hit = vi.fn(() => ({ node, word: "Paris", start: 8, end: 13 }));
	const mode = { placeSelMenu: vi.fn(), annotate: vi.fn(), selMenu: null };
	return { node, hit, mode };
}

afterEach(() => {
	window.getSelection()?.removeAllRanges();
	document.body.replaceChildren();
});

it("prefers the existing highlight even when the pointer has left the message", () => {
	const { node, hit, mode } = setup();
	window.getSelection()?.setBaseAndExtent(node, 0, node, 7);
	const key = new KeyboardEvent("keydown", { key: "a", cancelable: true });
	const result = messageShortcut(key, { ...context, hoveredIdx: -1 }, hit);
	expect(annotateShortcut(key, result, mode)).toBe(true);
	expect(window.getSelection()?.toString()).toBe("Bonjour");
	expect(hit).not.toHaveBeenCalled();
	expect(mode.annotate).toHaveBeenCalledWith("", true);
});

it.each([
	["a", true],
	["A", false]
] as const)("selects the hovered word for %s", (key, instant) => {
	const { hit, mode } = setup();
	const event = new KeyboardEvent("keydown", {
		key,
		shiftKey: !instant,
		cancelable: true
	});
	const result = messageShortcut(event, context, hit);
	expect(annotateShortcut(event, result, mode)).toBe(true);
	expect(event.defaultPrevented).toBe(true);
	expect(window.getSelection()?.toString()).toBe("Paris");
	expect(mode.annotate).toHaveBeenCalledWith("", instant);
});

it("avoids a word lookup on unrelated keys and leaves typing alone", () => {
	const { hit, mode } = setup();
	const copy = new KeyboardEvent("keydown", { key: "c" });
	expect(messageShortcut(copy, context, hit).action).toBe("copy-hovered");
	expect(hit).not.toHaveBeenCalled();
	const input = document.createElement("textarea");
	input.addEventListener("keydown", (event) => {
		const result = messageShortcut(event, { ...context, inEditor: true }, hit);
		annotateShortcut(event, result, mode);
	});
	const key = new KeyboardEvent("keydown", { key: "a", cancelable: true });
	input.dispatchEvent(key);
	expect(key.defaultPrevented).toBe(false);
	expect(mode.annotate).not.toHaveBeenCalled();
});
