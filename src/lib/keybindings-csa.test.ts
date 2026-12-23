// @vitest-environment jsdom
/**
 * Canadian Multilingual Standard (CSA) layout: the physical [ key is a
 * dead circumflex (^, ¨ shifted) and ] a dead cedilla, Shift+, types
 * "'", and "?" sits on Shift+6. Real KeyboardEvents shaped the way
 * WebKit and Chromium deliver them with a focused prompt must still
 * reach their chords.
 */
import { describe, expect, it } from "vitest";
import {
	chromeChord,
	imeOwnsKey,
	keyFacts,
	zoomNarrows,
	type ChromeChordFacts
} from "./keybindings";

function csa(init: KeyboardEventInit & { keyCode?: number }): KeyboardEvent {
	return new KeyboardEvent("keydown", {
		bubbles: true,
		cancelable: true,
		...init
	});
}

function imeFacts(event: KeyboardEvent) {
	return {
		...keyFacts(event),
		isComposing: event.isComposing,
		keyCode: event.keyCode
	};
}

function chord(
	event: KeyboardEvent,
	extra: Partial<ChromeChordFacts> = {}
): ReturnType<typeof chromeChord> {
	return chromeChord({
		...keyFacts(event),
		inEditor: true,
		hovered: false,
		inField: false,
		inShell: true,
		...extra
	});
}

describe("CSA dead-key brackets", () => {
	it("still lets an IME own its own keys", () => {
		// Kanji pick: Enter mid-composition, and WebKit's 229 Enter.
		expect(
			imeOwnsKey(
				imeFacts(csa({ key: "Enter", code: "Enter", isComposing: true }))
			)
		).toBe(true);
		expect(
			imeOwnsKey(imeFacts(csa({ key: "Enter", code: "Enter", keyCode: 229 })))
		).toBe(true);
		// A bare dead key types its accent.
		expect(
			imeOwnsKey(
				imeFacts(csa({ key: "Dead", code: "BracketLeft", keyCode: 229 }))
			)
		).toBe(true);
		// Plain keys are nobody's IME business.
		expect(imeOwnsKey(imeFacts(csa({ key: "a", code: "KeyA" })))).toBe(false);
	});
});

describe("CSA punctuation chords", () => {
	it("zoom reads the physical plus and minus keys", () => {
		const minus = csa({ key: "Unidentified", code: "Minus", metaKey: true });
		expect(chord(minus)).toBe("zoom");
		expect(zoomNarrows(minus)).toBe(true);
		const plus = csa({ key: "Unidentified", code: "Equal", metaKey: true });
		expect(chord(plus)).toBe("zoom");
		expect(zoomNarrows(plus)).toBe(false);
		expect(zoomNarrows(csa({ key: "_", code: "Minus" }))).toBe(true);
		expect(zoomNarrows(csa({ key: "+", code: "Equal" }))).toBe(false);
	});
});
