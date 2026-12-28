import { expect, it, vi } from "vitest";
import { createTextSizing } from "./text-sizing";

function setup(phone = false) {
	const settings = {
		fontScale: 1,
		chatWidth: 46,
		promptWidth: 52,
		promptScale: 1
	};
	const toast = vi.fn();
	const persist = vi.fn();
	const sizing = createTextSizing({ settings, toast, persist, phone });
	return { settings, toast, persist, sizing };
}

const left = { code: "BracketLeft", key: "[", shiftKey: false };
it("shrinks the composer from its visible width, without changing chat width", () => {
	const { settings, sizing, persist } = setup();
	sizing.shortcut("prompt-width", { ...left, shiftKey: true });
	expect(settings.promptWidth).toBe(44);
	expect(settings.chatWidth).toBe(46);
	sizing.shortcut("prompt-zoom", left);
	expect(settings.promptScale).toBe(0.9);
	expect(settings.fontScale).toBe(1);
	expect(persist).toHaveBeenCalledTimes(2);
});
it("leaves phone widths alone while permitting large type", () => {
	const { settings, sizing, persist, toast } = setup(true);
	sizing.shortcut("prompt-width", left);
	sizing.shortcut("zoom", { key: "_", code: "Minus", shiftKey: true });
	expect(persist).not.toHaveBeenCalled();
	sizing.adjustFontScale(19, true);
	expect(settings.fontScale).toBe(20);
	expect(toast).not.toHaveBeenCalled();
	sizing.showSize();
	expect(toast).toHaveBeenCalledOnce();
	sizing.adjustFontScale(0.1);
	expect(persist).toHaveBeenCalledOnce();
});
it("routes a shifted minus to the column and an unshifted minus to text", () => {
	const { settings, sizing } = setup();
	sizing.shortcut("zoom", { key: "_", code: "Minus", shiftKey: true });
	sizing.shortcut("zoom", {
		key: "-",
		code: "NumpadSubtract",
		shiftKey: false
	});
	expect(settings.fontScale).toBe(0.9);
	expect(settings.chatWidth).toBe(44);
});
