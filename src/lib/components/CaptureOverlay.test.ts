import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";

/**
 * Weak-capture overlay contract: the staged read is editable in place,
 * Enter files it to chat (never mid-IME-composition), Esc stays on
 * the page ladder (which also returns focus). Layout is invisible to
 * jsdom, so this asserts on source like the other component contracts.
 */
function overlaySource(): string {
	return readFileSync(
		new URL("./CaptureOverlay.svelte", import.meta.url),
		"utf8"
	);
}

describe("capture overlay", () => {
	it("files on Enter but never mid-composition", () => {
		const source = overlaySource();
		expect(source).toContain('event.key === "Enter"');
		expect(source).toContain("!event.isComposing");
		expect(source).toContain("actions.confirm(draft)");
		// Whitespace-blind: the formatter may wrap the hint copy.
		expect(source.replace(/\s+/g, " ")).toContain("file it to chat");
	});
});
