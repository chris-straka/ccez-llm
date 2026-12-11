import { describe, expect, it } from "vitest";
import { backLayer } from "./androidBack";

describe("backLayer", () => {
	it("lets the system back run when nothing is open", () => {
		expect(backLayer({})).toBeNull();
		expect(backLayer({ answer: false, settings: false })).toBeNull();
	});
	it("closes an open note's card before the app", () => {
		expect(backLayer({ answer: true })).toBe("answer");
	});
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
