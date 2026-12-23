// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import {
	classifyAidLine,
	offeredLocalAids,
	runModelAid,
	annotationAnswer,
	buildAnnotationAnswerMessages,
	annotationGlossWords,
	ANNOTATION_QUESTION_WORDS,
	spliceAidResult,
	readingsOnly,
	annotatedRunsWithOffsets,
	sliceRunsForQuote,
	speechKanaForQuote,
	wordBoundsAt
} from "./reading";
import type { ChatProvider } from "./providers/types";

describe("script detection", () => {
	it("lets the chat language own kanji-only lines", () => {
		// A kanji-only line is genuinely ambiguous — same script in
		// both languages — so the reply-language pill breaks the tie.
		expect(
			classifyAidLine("「警察官、交通規則違反者検挙中」", "furigana")
		).toBe("furigana");
		expect(classifyAidLine("「警察官、交通規則違反者検挙中」", "pinyin")).toBe(
			"pinyin"
		);
		expect(classifyAidLine("「警察官、交通規則違反者検挙中」")).toBe("pinyin");
		expect(classifyAidLine("你好！测试。", "furigana")).toBe("furigana");
		// Kana is unambiguous: the pill never overrides it.
		expect(classifyAidLine("漢字を読む", "pinyin")).toBe("furigana");
		expect(classifyAidLine("Hello world", "furigana")).toBeNull();
	});
});

describe("model-assisted reading aids", () => {
	it("caches by aid + exact input", async () => {
		const chat = vi.fn(async () => ({ content: "مَرْحَبًا", usage: null }));
		const provider = {
			id: "scripted",
			chat,
			stream: chat
		} as unknown as ChatProvider;
		await expect(runModelAid(provider, "tashkeel", "مرحبا")).resolves.toBe(
			"مَرْحَبًا"
		);
		await expect(runModelAid(provider, "tashkeel", "مرحبا")).resolves.toBe(
			"مَرْحَبًا"
		);
		expect(chat).toHaveBeenCalledTimes(1);
		await expect(runModelAid(provider, "tashkeel", "  ")).rejects.toThrow(
			"Nothing to vocalize"
		);
	});
});

describe("multilingual model aids", () => {
	it("splices vocalized lines back, keeping other scripts identical", () => {
		const original = "日本語の文です\nمرحبا بالعالم\nEnglish text";
		expect(spliceAidResult(original, [1], "مَرْحَبًا بِالْعَالَم")).toBe(
			"日本語の文です\nمَرْحَبًا بِالْعَالَم\nEnglish text"
		);
	});

	it("falls back to null when the model reshapes lines", () => {
		const original = "日本語\nمرحبا\nبالعالم";
		// Two lines back for two sent: fits.
		expect(
			spliceAidResult(original, [1, 2], "مَرْحَبًا\nبِالْعَالَم")
		).toContain("日本語");
		// One line back for two sent: no safe splice.
		expect(
			spliceAidResult(original, [1, 2], "مَرْحَبًا بِالْعَالَم")
		).toBeNull();
	});
});

describe("offeredLocalAids", () => {
	it("code never summons reading aids", () => {
		expect(offeredLocalAids("```py\nprint('日本語')\n```", null)).toEqual([]);
	});
});

describe("readingsOnly", () => {
	it("output is inert: markup in readings is escaped, never live", () => {
		// A hostile reading cannot smuggle elements into the overlay.
		const html = "<p><rt>&lt;img src=x onerror=alert(1)&gt;</rt></p>";
		const out = readingsOnly(html, "", "rt");
		expect(out).not.toBe(null);
		expect(out).not.toContain("<img");
		expect(out).toContain("&lt;img");
	});
});

describe("annotatedRunsWithOffsets", () => {
	it("keeps hostile markup inert: only span text is read out", () => {
		// The parse yields strings, never elements: the Svelte
		// renderer escapes them again, so no tag survives as markup.
		const runs = annotatedRunsWithOffsets(
			'<span class="frb">&lt;img src=x onerror=alert(1)&gt;<span class="frt">さ</span></span>'
		);
		expect(runs).toMatchObject([
			{ text: "<img src=x onerror=alert(1)>", reading: "さ" }
		]);
	});
});

describe("sliceRunsForQuote", () => {
	it("gives a kanji cut out of a compound its share of the word", () => {
		const sentenceRuns = annotatedRunsWithOffsets(
			'<span class="frb">露軍<span class="frt">ろぐん</span></span>の<span class="frb">露<span class="frt">つゆ</span></span>'
		)!;
		const sentencePlain = sentenceRuns.map((r) => r.text).join("");
		expect(sliceRunsForQuote(sentenceRuns, sentencePlain, "露")).toEqual([
			{ text: "露", reading: "ろ" }
		]);
		// A standalone 露 outside the compound keeps its own reading.
		expect(sliceRunsForQuote(sentenceRuns, sentencePlain, "露", 3)).toEqual([
			{ text: "露", reading: "つゆ" }
		]);
		expect(sliceRunsForQuote(sentenceRuns, sentencePlain, "露軍")).toEqual([
			{ text: "露軍", reading: "ろぐん" }
		]);
	});
});

describe("quoteStartForContext", () => {
	it("slices the selected instance, not the first", () => {
		const runs = annotatedRunsWithOffsets(
			'<span class="frb">夜間<span class="frt">やかん</span></span>に<span class="frb">夜<span class="frt">よる</span></span>が来る'
		)!;
		const p = runs.map((r) => r.text).join("");
		expect(p).toBe("夜間に夜が来る");
		expect(sliceRunsForQuote(runs, p, "夜", 3)).toEqual([
			{ text: "夜", reading: "よる" }
		]);
		// A genuinely partial pick clips to the quote and reads its
		// share of the word; only the occurrence moves.
		expect(sliceRunsForQuote(runs, p, "夜", 0)).toEqual([
			{ text: "夜", reading: "や" }
		]);
		// Default stays first-match (quote-bounded like the rest).
		expect(sliceRunsForQuote(runs, p, "夜")).toEqual([
			{ text: "夜", reading: "や" }
		]);
	});
});

describe("speechKanaForQuote", () => {
	it("never lets a particle ride along", () => {
		const mikakuRuns = annotatedRunsWithOffsets(
			'<span class="frb">味覚<span class="frt">みかく</span></span>が並び'
		)!;
		const mikakuPlain = mikakuRuns.map((r) => r.text).join("");
		expect(speechKanaForQuote(mikakuRuns, mikakuPlain, "味覚")).toBe("みかく");
	});

	it("keeps the sentence's reading for the selected kanji", () => {
		// The context lock: 生 inside 生まれる speaks う (the
		// sentence token's reading), never the せい/なま an
		// isolated lookup would guess. Readings always flow from
		// the sentence tokenization; only the tail is exact.
		const umareru = annotatedRunsWithOffsets(
			'<span class="frb">生まれる<span class="frt">うまれる</span></span>と'
		)!;
		const umareruPlain = umareru.map((r) => r.text).join("");
		expect(speechKanaForQuote(umareru, umareruPlain, "生")).toBe("う");
	});
});

describe("wordBoundsAt", () => {
	it("keeps astral Han whole in the single-char fallback", () => {
		vi.stubGlobal("Intl", {});
		try {
			// U+2000B is Han astral: the span covers both units.
			expect(wordBoundsAt("a\u{2000B}b", 1)).toEqual([1, 3]);
		} finally {
			vi.unstubAllGlobals();
		}
	});
});

describe("annotationAnswer", () => {
	const q = {
		quote: "la neige",
		question: "why feminine?",
		context: "Regarde la neige. Elle tombe."
	};

	const teach = { ...q, question: "" };

	it("sends the quote and passage and defaults to an English gloss", () => {
		for (const ask of [teach, q]) {
			const [system, user] = buildAnnotationAnswerMessages(ask);
			expect(system!.content).toContain("Write in English");
			expect(system!.content).toContain("the English equivalent of the quote");
			expect(user!.content).toContain('Quoted: "la neige"');
			expect(user!.content).toContain(q.context);
		}
	});

	it("a typed question gets answered instead of the note", () => {
		const [system, user] = buildAnnotationAnswerMessages(q);
		expect(system!.content).toContain(
			`${annotationGlossWords(q.quote) + ANNOTATION_QUESTION_WORDS} words`
		);
		expect(system!.content).toContain("answer the question directly");
		expect(system!.content).not.toContain("at most one short note");
		expect(user!.content).toContain("Question: why feminine?");
	});

	it("asks once per filing, rejecting blanks and empties", async () => {
		const chat = vi.fn(async () => ({
			content: "  short answer  ",
			usage: null
		}));
		const provider = {
			id: "scripted",
			chat,
			stream: chat
		} as unknown as ChatProvider;
		await expect(annotationAnswer(provider, q)).resolves.toEqual({
			answer: "short answer"
		});
		await expect(
			annotationAnswer(provider, { ...q, quote: "  " })
		).rejects.toThrow("Nothing to answer about");
		const empty = vi.fn(async () => ({ content: "  ", usage: null }));
		const emptyProvider = {
			id: "empty",
			chat: empty,
			stream: empty
		} as unknown as ChatProvider;
		await expect(annotationAnswer(emptyProvider, q)).rejects.toThrow(
			"Empty annotation answer"
		);
	});
});
