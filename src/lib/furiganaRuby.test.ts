import { describe, it, expect } from "vitest";
import { toHiragana } from "wanakana";
import { rubyHtmlForText, type RubyToken } from "./furiganaRuby";

const ruby = (tokens: RubyToken[]): string =>
	rubyHtmlForText(tokens.map((t) => t.surface).join(""), tokens, toHiragana);
const aligned = (text: string, tokens: RubyToken[]): string =>
	rubyHtmlForText(text, tokens, toHiragana);

/**
 * Kuroshiro's tokenization (captured from kuroshiro 1.2.0 + kuromoji
 * before the lindera swap), rendered as positioned spans instead of
 * kuroshiro's native ruby (see furiganaRuby: same segmentation and
 * reading splits, zero layout footprint). Token streams mirror the
 * analyzer's segmentation; the builder must reproduce the HTML verbatim.
 */
describe("rubyHtmlForText with complete token coverage", () => {
	it("splits coarse tokens on interior kana", () => {
		// Lindera segments 感じ取れ as one token where kuromoji gave
		// 感じ|取れ: the interior じ must still pin the split.
		expect(ruby([{ surface: "感じ取れ", reading: "カンジトレ" }])).toBe(
			'<span class="frb">感<span class="frt">かん</span></span>じ<span class="frb">取<span class="frt">と</span></span>れ'
		);
	});
});

describe("rubyHtmlForText", () => {
	it("annotates kanji runs while keeping surrounding spaces", () => {
		expect(
			aligned("Hello 漢字 today", [
				{ surface: "Hello", reading: "*" },
				{ surface: "漢字", reading: "カンジ" },
				{ surface: "today", reading: "*" }
			])
		).toBe(
			'Hello <span class="frb">漢字<span class="frt">かんじ</span></span> today'
		);
	});
});
