import { describe, it, expect } from "vitest";
import {
	resolveSentRefTarget,
	locateQuote,
	locateQuoteRepeats,
	occurrenceAtPosition,
	paragraphForQuote
} from "./quote-match";
import type { ChatMsgId } from "./chat";

describe("locateQuote", () => {
	it("spans element boundaries (inline markup splits nodes)", () => {
		expect(locateQuote(["hello ", "world"], "hello world")).toEqual({
			startNode: 0,
			startOffset: 0,
			endNode: 1,
			endOffset: 5
		});
	});

	it("picks the requested repeat of a repeated quote", () => {
		expect(locateQuote(["ccc"], "c", 0)).toEqual({
			startNode: 0,
			startOffset: 0,
			endNode: 0,
			endOffset: 1
		});
		expect(locateQuote(["ccc"], "c", 2)).toEqual({
			startNode: 0,
			startOffset: 2,
			endNode: 0,
			endOffset: 3
		});
		// Multi-char repeats across nodes: the second "bc".
		expect(locateQuote(["ab", "cbc"], "bc", 1)).toEqual({
			startNode: 1,
			startOffset: 1,
			endNode: 1,
			endOffset: 3
		});
	});
});
describe("occurrenceAtPosition", () => {
	it("maps multi-node positions through whitespace", () => {
		// "a b c", selecting "b c" from raw offset 2.
		expect(occurrenceAtPosition(["a b ", "c"], "b c", 0, 2)).toBe(0);
		// Second "bc" in "abcbc", range starting at raw offset 3.
		expect(occurrenceAtPosition(["abcbc"], "bc", 0, 3)).toBe(1);
	});
});
describe("resolveSentRefTarget", () => {
	const m1 = "m1" as ChatMsgId;
	const m2 = "m2" as ChatMsgId;
	const messages = [
		{ id: m1, content: "Kyoto in spring is lovely" },
		{
			id: m2,
			content: 'explain this\n\nAnnotated selections:\n1. "spring" — ?'
		}
	];

	it("jumps to the quote owner when the badge is gone", () => {
		expect(resolveSentRefTarget([], messages, m2, "spring")).toEqual({
			kind: "quoted",
			messageId: m1
		});
	});
});
describe("paragraphForQuote", () => {
	it("resolves a repeated quote to its occurrence paragraph", () => {
		const two = "日本語の旅行は楽しいです。\n\n北京旅行很好。";
		expect(paragraphForQuote(two, "旅行")).toBe("日本語の旅行は楽しいです。");
		expect(paragraphForQuote(two, "旅行", 1)).toBe("北京旅行很好。");
		// An overrun falls back to the first match, the old behavior.
		expect(paragraphForQuote(two, "旅行", 7)).toBe(
			"日本語の旅行は楽しいです。"
		);
	});
});

describe("locateQuoteRepeats", () => {
	const spans = (texts: string[], quote: string, from = 0): string[] =>
		locateQuoteRepeats(texts, quote, from).map((loc) =>
			loc.startNode === loc.endNode
				? `${loc.startNode}:${texts[loc.startNode]?.slice(loc.startOffset, loc.endOffset)}`
				: `${loc.startNode}-${loc.endNode}`
		);

	it("repeats whole words in spaced scripts only", () => {
		expect(spans(["art, start, art"], "art")).toEqual(["0:art", "0:art"]);
		// The annotated match itself counts even inside a word.
		expect(spans(["start art"], "art")).toEqual(["0:art", "0:art"]);
	});

	it("repeats anywhere in spaceless scripts", () => {
		expect(spans(["露軍の攻撃。露の国"], "露")).toEqual(["0:露", "0:露"]);
	});
});
