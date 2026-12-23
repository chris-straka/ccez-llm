import { describe, expect, it } from "vitest";
import { pinyinRuby } from "./pinyin";

describe("pinyinRuby", () => {
	it("never annotates Japanese segments: any kana run passes through bare", () => {
		// pinyin-pro returns Chinese readings for Japanese kanji
		// (dú for 読む's 読) — wrong readings — so the engine bails
		// on kana-bearing input no matter who calls it.
		expect(pinyinRuby("漢字を読む")).toBe("漢字を読む");
		expect(pinyinRuby("テストtest测试")).toBe("テストtest测试");
		expect(pinyinRuby("今日はとてもいい天気です")).toBe(
			"今日はとてもいい天気です"
		);
	});

	it("passes non-Han text through escaped", () => {
		expect(pinyinRuby("hello")).toBe("hello");
		expect(pinyinRuby("a & b")).toBe("a &amp; b");
		expect(pinyinRuby("")).toBe("");
	});
});
