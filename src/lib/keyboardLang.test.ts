import { describe, it, expect } from "vitest";
import { voiceLocaleForInputSource } from "./keyboardLang";

describe("voiceLocaleForInputSource", () => {
	it("keeps Simplified and Traditional Chinese apart", () => {
		expect(voiceLocaleForInputSource("com.apple.inputmethod.SCIM.WBX")).toBe(
			"zh-CN"
		);
		expect(voiceLocaleForInputSource("com.apple.inputmethod.TCIM.Pinyin")).toBe(
			"zh-TW"
		);
		expect(voiceLocaleForInputSource("com.apple.inputmethod.TCIM.Zhuyin")).toBe(
			"zh-TW"
		);
		expect(
			voiceLocaleForInputSource("com.apple.inputmethod.TCIM.Cangjie")
		).toBe("zh-TW");
	});
});
