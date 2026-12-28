import { describe, expect, it } from "vitest";
import { backLayer, type BackFacts } from "./androidBack";
import { escapeTarget } from "./escape-key";

const desktop = { phone: false, inEditor: false };
const composer = { ...desktop, inEditor: true };

describe("Escape in the chat", () => {
	it("resolves dialogs before search and find even when the composer is focused", () => {
		const open: BackFacts = {
			"settings-sub": true,
			inspect: true,
			"chat-switcher": true,
			palette: true,
			find: true,
			rename: true
		};
		for (const layer of [
			"settings-sub",
			"inspect",
			"chat-switcher",
			"palette",
			"find",
			"rename"
		] as const) {
			expect(escapeTarget(open, composer)).toBe(layer);
			open[layer] = false;
		}
		expect(escapeTarget(open, composer)).toBe("composer");
	});

	it("lets desktop Escape dismiss the chat list while the phone retains its drawer", () => {
		const open = { chats: true, capture: true, "capture-menu": true };
		expect(escapeTarget(open, desktop)).toBe("chats");
		expect(escapeTarget(open, { ...desktop, phone: true })).toBe("capture");
		expect(backLayer(open)).toBe("capture");
	});

	it("gives review priority over cards while Android Back dismisses the answer first", () => {
		const open = { review: true, refs: true, tags: true, answer: true };
		expect(escapeTarget(open, desktop)).toBe("review");
		expect(backLayer(open)).toBe("answer");
		open.review = false;
		expect(escapeTarget(open, desktop)).toBe("refs");
		open.refs = false;
		expect(escapeTarget(open, desktop)).toBe("tags");
		open.tags = false;
		expect(escapeTarget(open, desktop)).toBe("answer");
	});

	it("keeps a story open while its highlight or note is dismissed", () => {
		const story = { "news-pick": true };
		expect(escapeTarget(story, desktop)).toBe("news-pick");
		expect(escapeTarget({ ...story, note: true }, desktop)).toBe("background");
		expect(escapeTarget({ ...story, selection: true }, composer)).toBe(
			"composer"
		);
	});

	it("cancels message edits before blurring and leaves a bare Escape to the page", () => {
		expect(escapeTarget({ edit: true }, composer)).toBe("edit");
		expect(escapeTarget({}, composer)).toBe("composer");
		expect(escapeTarget({}, desktop)).toBe("background");
	});
});
