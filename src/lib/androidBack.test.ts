import { describe, expect, it } from "vitest";
import { backLayer } from "./androidBack";

describe("backLayer", () => {
	it("closes the topmost layer first, one per press", () => {
		expect(backLayer({ answer: true, chats: true })).toBe("answer");
		expect(backLayer({ inspect: true, answer: true })).toBe("inspect");
		expect(backLayer({ "settings-sub": true, settings: true })).toBe(
			"settings-sub"
		);
		expect(backLayer({ settings: true, chats: true })).toBe("settings");
		expect(backLayer({ selection: true, edit: true })).toBe("selection");
	});
});
