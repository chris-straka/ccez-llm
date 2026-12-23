import { describe, expect, it, vi } from "vitest";
import {
	cardFromDictionary,
	dictionaryPromptLines,
	japaneseHead,
	japaneseParts,
	knownFacts,
	lookupForms,
	type DictHit,
	type JaPiece
} from "./dict-card";
import { annotationAnswer, LOOKUP_WAIT_MS } from "./reading";
import type { ChatProvider } from "./providers/types";

const franchir = {
	w: "franchir",
	p: "verb",
	s: [
		"to clear, to cross (a line); to get over (a fence)",
		"to cover (a distance)"
	]
};

describe("cardFromDictionary with several readings", () => {
	it("shows only what they share, marked for the model to settle", () => {
		const cristalliser = {
			w: "cristalliser",
			p: "verb",
			s: ["to crystallize"]
		};
		expect(
			cardFromDictionary(
				"cristallise",
				[
					{
						tags: "first-person indicative present singular",
						entry: cristalliser
					},
					{
						tags: "indicative present singular third-person",
						entry: cristalliser
					},
					{
						tags: "first-person present singular subjunctive",
						entry: cristalliser
					}
				],
				"fr"
			)!.parts
		).toEqual([
			{ text: "cristallis", label: "cristalliser", kind: "core" },
			{ text: "e", label: "present, singular", kind: "tense", unsettled: true }
		]);
	});
});

describe("cardFromDictionary", () => {
	it("keeps homographs apart", () => {
		const hits = [
			{
				tags: "",
				entry: { w: "Leiter", p: "noun", g: "feminine", s: ["ladder"] }
			},
			{
				tags: "",
				entry: { w: "Leiter", p: "noun", g: "masculine", s: ["leader"] }
			}
		];
		const lines = dictionaryPromptLines("Leiter", hits);
		expect(lines).toContain("ladder");
		expect(lines).toContain("leader");
	});
});

const yomareteita: JaPiece[] = [
	{ surface: "読ま", pos: "動詞", sub: "自立", base: "読む", reading: "よま" },
	{ surface: "れ", pos: "動詞", sub: "接尾", base: "れる", reading: "れ" },
	{ surface: "て", pos: "助詞", sub: "接続助詞", base: "て", reading: "て" },
	{ surface: "い", pos: "動詞", sub: "非自立", base: "いる", reading: "い" },
	{ surface: "た", pos: "助動詞", sub: "", base: "た", reading: "た" }
];

describe("Japanese pieces", () => {
	it("label the content word by its dictionary form and the rest by name", () => {
		expect(japaneseParts(yomareteita)).toEqual([
			{ text: "読ま", label: "読む", kind: "core", reading: "よま" },
			{ text: "れ", label: "passive", kind: "voice" },
			{ text: "て", label: "te-form", kind: "tense" },
			{ text: "い", label: "ongoing", kind: "tense" },
			{ text: "た", label: "past", kind: "tense" }
		]);
		expect(japaneseHead(yomareteita)).toBe("読む");
	});
});

describe("lookups", () => {
	it("try a marked word without its marks", () => {
		expect(lookupForms("говорю́,", "ru")).toEqual(["говорю́", "говорю"]);
	});

	it("try the bare word last, inside clitics, prefixes and particles", () => {
		expect(lookupForms("avez-vous", "fr")).toEqual(["avez-vous", "avez"]);
		expect(lookupForms("deixa-me", "pt")).toEqual(["deixa-me", "deixa"]);
		expect(lookupForms("nechci", "cs")).toEqual(["nechci", "chci"]);
		// Too short to be a negated word: není is not ní.
		expect(lookupForms("není", "cs")).toEqual(["není"]);
		expect(lookupForms("ואני", "he")).toEqual(["ואני", "אני"]);
		expect(lookupForms("بالطبع", "ar")).toEqual(["بالطبع", "الطبع", "طبع"]);
		expect(lookupForms("우리가", "ko")).toEqual(["우리가", "우리"]);
		expect(lookupForms("제가", "ko")).toEqual(["제가", "저"]);
		expect(lookupForms("padaku", "id")).toEqual(["padaku", "pada"]);
		expect(lookupForms("akong", "tl")).toEqual(["akong", "ako", "akon"]);
		// Other languages keep the word whole.
		expect(lookupForms("E-Mail", "de")).toEqual(["E-Mail"]);
	});
});

describe("annotationAnswer with a dictionary", () => {
	const q = {
		quote: "franchi",
		question: "",
		context: "le fleuve a franchi ses digues"
	};
	const model = JSON.stringify({
		meaning: "crossed",
		parts: [
			{ text: "franch", label: "franchir", kind: "core" },
			{ text: "i", label: "past participle", kind: "tense" }
		],
		facts: []
	});

	it("shows the dictionary's card first, then the model's", async () => {
		const chat = vi.fn(async () => ({ content: model, usage: null }));
		const provider = { id: "s", chat, stream: chat } as unknown as ChatProvider;
		const partials: unknown[] = [];
		const reply = await annotationAnswer(provider, q, undefined, {
			lang: "fr",
			lookup: async () => ({
				hits: [{ tags: "participle past", entry: franchir }],
				japanese: []
			}),
			onPartial: (r) => partials.push(r.card)
		});
		expect(partials).toHaveLength(1);
		expect(partials[0]).toMatchObject({
			meaning: "to clear, to cross (a line)",
			partial: true
		});
		expect(reply.card?.meaning).toBe("crossed");
		expect(reply.card?.partial).toBeUndefined();
		// The dictionary's part of speech, on the instant card and kept on the model's (a tag).
		expect(partials[0]).toMatchObject({ pos: "verb" });
		expect(reply.card?.pos).toBe("verb");
		const system = (
			chat.mock.calls[0] as unknown as [Array<{ content: string }>]
		)[0][0]!.content;
		expect(system).toContain("Dictionary entries for the word");
		expect(system).toContain("past participle of franchir");
	});

	it("waits for the model when the form belongs to two base words", async () => {
		// parent: the noun, or parer's "they adorn". An instant card from
		// the top reading could show the wrong word.
		const chat = vi.fn(async () => ({
			content: JSON.stringify({
				meaning: "adorn",
				parts: [
					{ text: "par", label: "parer", kind: "core" },
					{ text: "ent", label: "present indicative", kind: "tense" }
				],
				facts: []
			}),
			usage: null
		}));
		const provider = { id: "s", chat, stream: chat } as unknown as ChatProvider;
		const onPartial = vi.fn();
		const reply = await annotationAnswer(
			provider,
			{
				quote: "parent",
				question: "",
				context: "les rues se parent de lumières"
			},
			undefined,
			{
				lang: "fr",
				lookup: async () => ({
					hits: [
						{
							tags: "",
							entry: { w: "parent", p: "noun", g: "masculine", s: ["parent"] }
						},
						{
							tags: "indicative plural present third-person",
							entry: { w: "parer", p: "verb", s: ["to adorn"] },
							split: [0, 3, 0]
						}
					],
					japanese: []
				}),
				onPartial
			}
		);
		expect(onPartial).not.toHaveBeenCalled();
		expect(reply.card?.meaning).toBe("adorn");
		expect(reply.card?.facts).toEqual([]);
	});

	it("never holds the model on a slow lookup, yet shows its card when it lands", async () => {
		vi.useFakeTimers();
		try {
			let land: (v: { hits: DictHit[]; japanese: [] }) => void = () =>
				undefined;
			let answer: (v: { content: string; usage: null }) => void = () =>
				undefined;
			const chat = vi.fn(
				() =>
					new Promise<{ content: string; usage: null }>((resolve) => {
						answer = resolve;
					})
			);
			const provider = {
				id: "s",
				chat,
				stream: chat
			} as unknown as ChatProvider;
			const partials: unknown[] = [];
			const replied = annotationAnswer(provider, q, undefined, {
				lang: "fr",
				lookup: () =>
					new Promise((resolve) => {
						land = resolve;
					}),
				onPartial: (r) => partials.push(r.card)
			});
			await vi.advanceTimersByTimeAsync(LOOKUP_WAIT_MS);
			expect(chat).toHaveBeenCalledOnce();
			land({
				hits: [{ tags: "participle past", entry: franchir }],
				japanese: []
			});
			await vi.advanceTimersByTimeAsync(0);
			expect(partials).toHaveLength(1);
			answer({ content: model, usage: null });
			expect((await replied).card?.meaning).toBe("crossed");
		} finally {
			vi.useRealTimers();
		}
	});

	it("asks the model alone when the lookup has nothing or fails", async () => {
		const chat = vi.fn(async () => ({ content: model, usage: null }));
		const provider = { id: "s", chat, stream: chat } as unknown as ChatProvider;
		const onPartial = vi.fn();
		await annotationAnswer(provider, q, undefined, {
			lang: "fr",
			lookup: () => Promise.reject(new Error("no pack")),
			onPartial
		});
		expect(onPartial).not.toHaveBeenCalled();
		const system = (
			chat.mock.calls[0] as unknown as [Array<{ content: string }>]
		)[0][0]!.content;
		expect(system).not.toContain("Dictionary entries");
	});
});

describe("knownFacts", () => {
	const parentNoun: DictHit = {
		tags: "",
		entry: { w: "parent", p: "noun", g: "masculine", s: ["parent"] }
	};
	const parerForm: DictHit = {
		tags: "indicative plural present third-person",
		entry: { w: "parer", p: "verb", s: ["to adorn"] },
		split: [0, 3, 0]
	};
	it("keeps it off a word the model read as another word's inflection", () => {
		// "les rues se parent": parer's "they adorn", not the noun.
		const split = [
			{ text: "par", label: "parer", kind: "core" as const },
			{ text: "ent", label: "present indicative", kind: "tense" as const }
		];
		expect(knownFacts("parent", [parentNoun, parerForm], "fr", split)).toEqual(
			[]
		);
	});
});
