import { describe, expect, it } from "vitest";
import { heardTimes, type HeardWord } from "./listenHeard";
import type { Token } from "./listenClips";

/** Caption tokens from words, `gap` seconds apart from `at`. */
function caption(words: string[], at = 0, gap = 0.5): Token[] {
	return words.map((text, k) => ({
		text,
		start: at + k * gap,
		end: at + k * gap + gap * 0.8,
		space: k > 0
	}));
}

/** Heard words from words, each with its own [start, end]. */
function heard(words: [string, number, number][]): HeardWord[] {
	return words.map(([text, start, end]) => ({ text, start, end }));
}

describe("heardTimes", () => {
	it("pairs the recognizer's grouped and split words", () => {
		// Apple groups "il y a" into one word and splits "70%".
		const tokens = caption(["Il", "y", "a", "70%", "de", "gens."]);
		const times = heardTimes(
			tokens,
			heard([
				["il y a", 3, 3.4],
				["70", 3.5, 4],
				["%", 4, 4.2],
				["de", 4.3, 4.4],
				["gens", 4.5, 4.9]
			])
		);
		expect(times?.tokens[0]?.start).toBe(3);
		expect(times?.tokens[3]?.start).toBe(3.5);
		expect(times?.tokens[5]?.end).toBe(4.9);
	});

	it("is null when the recognizer heard something else", () => {
		const tokens = caption(["Parlons", "de", "la", "peste."]);
		expect(
			heardTimes(
				tokens,
				heard([
					["music", 0, 1],
					["playing", 1, 2]
				])
			)
		).toBeNull();
		expect(heardTimes(tokens, [])).toBeNull();
	});

	it("pairs unspaced scripts character by character", () => {
		const tokens: Token[] = [
			{ text: "今日は", start: 0, end: 0.6, space: false },
			{ text: "いい", start: 0.6, end: 1, space: false },
			{ text: "天気。", start: 1, end: 1.6, space: false }
		];
		const times = heardTimes(
			tokens,
			heard([
				["今日", 2, 2.4],
				["は", 2.4, 2.6],
				["いい", 2.6, 3],
				["天気", 3, 3.6]
			])
		);
		expect(times?.tokens.map((t) => t.start)).toEqual([2, 2.6, 3]);
		expect(times?.tokens[2]?.end).toBe(3.6);
	});
});
