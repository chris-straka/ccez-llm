// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { isImeKey } from "./editContext";

describe("isImeKey", () => {
	it("flags composing keys, including WebKit's keyCode 229 confirm", () => {
		expect(isImeKey({ isComposing: true, keyCode: 13 })).toBe(true);
		expect(isImeKey({ isComposing: false, keyCode: 229 })).toBe(true);
		expect(isImeKey({ isComposing: false, keyCode: 13 })).toBe(false);
		expect(isImeKey({})).toBe(false);
	});
});
