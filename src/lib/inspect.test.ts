import { describe, expect, it } from "vitest";
import { hanBreakdown, getInspectData } from "./inspect";
import { extractStrokePaths } from "./kanjivg";

describe("getInspectData", () => {
	it("falls back honestly outside the subset table", () => {
		// 鬰 (U+9B30) is Han with Unihan coverage but no subset split:
		// components stay empty while everything else enriches.
		const out = getInspectData("鬰");
		expect(out).toEqual({
			char: "鬰",
			components: [],
			strokeCount: 27,
			radical: "鬯",
			radicalRest: 17,
			definition: "luxuriant; dense, thick; moody",
			mandarin: "yù",
			japaneseOn: "UTSU",
			japaneseKun: "SHIGERU MURAGARI",
			hasStrokePaths: false
		});
	});
});

describe("kanjivg", () => {
	it("extracts stroke paths in -sN order", () => {
		const svg =
			`<svg><g id="kvg:123"><path id="kvg:123-s2" d="M20 0C30 0 40 0"/><path id="kvg:123-s1" d="M10 0C10 10 10 20"/>` +
			`<path id="kvg:123-g1" d="M0 0h5"/></g></svg>`;
		expect(extractStrokePaths(svg)).toEqual([
			"M10 0C10 10 10 20",
			"M20 0C30 0 40 0"
		]);
	});
});

describe("hanBreakdown", () => {
	it("splits each character with meanings and its radical marked", () => {
		expect(hanBreakdown("河")).toEqual([
			{
				char: "河",
				parts: [
					{ char: "氵", meaning: "water", radical: true },
					{ char: "可", meaning: "may", radical: false }
				]
			}
		]);
		expect(hanBreakdown("語")[0]?.parts).toEqual([
			{ char: "言", meaning: "words", radical: true },
			{ char: "吾", meaning: "I", radical: false }
		]);
	});
});
