import { describe, expect, it } from "vitest";
import { partialReading, splitCompoundReading } from "./kanjiSplit";

describe("splitCompoundReading", () => {
	it("keeps jukujikun whole", () => {
		expect(splitCompoundReading("今日", "きょう")).toBeNull();
		expect(splitCompoundReading("大人", "おとな")).toBeNull();
		expect(splitCompoundReading("一人", "ひとり")).toBeNull();
	});
});

describe("partialReading", () => {
	it("reads a kanji picked out of a compound by its share", () => {
		expect(partialReading("露軍", "ろぐん", 0, 1)).toBe("ろ");
		expect(partialReading("露軍", "ろぐん", 1, 2)).toBe("ぐん");
		expect(partialReading("接尾辞", "せつびじ", 1, 3)).toBe("びじ");
	});
});
