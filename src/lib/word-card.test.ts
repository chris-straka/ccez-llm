import { describe, expect, it, vi } from "vitest";
import { annotationAnswer } from "./reading";
import type { ChatProvider } from "./providers/types";
import {
	isWordQuote,
	listWord,
	parseWordCard,
	withPieceNotes,
	type WordCard
} from "./word-card";

const franchi = {
	meaning: "crossed",
	parts: [
		{ text: "franch", label: "franchir", kind: "core" },
		{ text: "i", label: "past participle", kind: "tense" }
	],
	facts: [{ text: "passé composé, with a", kind: "tense" }],
	base: "franchir = to cross.",
	here: "With a before it, it is the passé composé.",
	watch: "With avoir it doesn't agree with the subject."
};

function scripted(...replies: string[]): {
	provider: ChatProvider;
	chat: ReturnType<typeof vi.fn>;
} {
	const queue = [...replies];
	const chat = vi.fn(async () => ({
		content: queue.shift() ?? "",
		usage: null
	}));
	return {
		provider: { id: "scripted", chat, stream: chat },
		chat
	};
}

describe("isWordQuote", () => {
	it("takes one word, with its apostrophes and edge punctuation", () => {
		expect(isWordQuote("franchi")).toBe(true);
		expect(isWordQuote("aujourd'hui,")).toBe(true);
		expect(isWordQuote("Donaudampfschifffahrtsgesellschaft")).toBe(true);
		expect(isWordQuote("読まれていた")).toBe(true);
	});
});

describe("parseWordCard", () => {
	it("drops a split that doesn't spell the word, keeping the rest", () => {
		const card = parseWordCard(
			JSON.stringify({
				...franchi,
				parts: [{ text: "franchir", kind: "core" }]
			}),
			"franchi"
		);
		expect(card?.parts).toEqual([]);
		expect(card?.base).toBe("franchir = to cross.");
	});

	it("clips facts, reads unknown kinds as core, and needs a meaning", () => {
		const card = parseWordCard(
			JSON.stringify({
				...franchi,
				parts: [{ text: "franchi", kind: "weird", label: "franchir" }],
				facts: [1, 2, 3, 4].map((n) => ({ text: `f${n}`, kind: "role" }))
			}),
			"franchi"
		);
		expect(card?.parts[0]?.kind).toBe("core");
		expect(card?.facts).toHaveLength(3);
		expect(parseWordCard(JSON.stringify({ parts: [] }), "x")).toBeNull();
		expect(parseWordCard("crossed, as a past participle", "x")).toBeNull();
	});
});

describe("annotationAnswer with one word", () => {
	const q = {
		quote: "franchi",
		question: "",
		context: "le fleuve a franchi ses digues"
	};

	it("asks again in prose when the card's JSON breaks", async () => {
		const { provider, chat } = scripted('{"meaning": "cro', "Crossed.");
		const reply = await annotationAnswer(provider, q);
		expect(chat).toHaveBeenCalledTimes(2);
		expect(reply).toEqual({ answer: "Crossed." });
	});

	it("a typed question always gets prose", async () => {
		const { provider, chat } = scripted("Because avoir.");
		const reply = await annotationAnswer(provider, {
			...q,
			question: "why i?"
		});
		expect(chat).toHaveBeenCalledTimes(1);
		expect(reply.card).toBeUndefined();
	});
});

describe("withPieceNotes", () => {
	const known = [
		{ text: "be", label: "", kind: "voice" as const },
		{ text: "ziehen", label: "ziehen", kind: "core" as const }
	];

	it("keeps the dictionary's split when the pieces don't match", () => {
		expect(
			withPieceNotes(known, [
				{ text: "bezieh", label: "", meaning: "x", kind: "core" },
				{ text: "en", label: "infinitive", kind: "tense" }
			])
		).toEqual(known);
		expect(withPieceNotes(known, [])).toBe(known);
	});
});

describe("listWord", () => {
	const card = (
		parts: {
			text: string;
			label: string;
			kind: WordCard["parts"][number]["kind"];
		}[]
	): WordCard => ({ meaning: "", parts, facts: [] });

	it("saves an inflected word as its base form", () => {
		expect(
			listWord(
				card([
					{ text: "franch", label: "franchir", kind: "core" },
					{ text: "i", label: "past participle", kind: "tense" }
				]),
				"franchi"
			)
		).toBe("franchir");
	});

	it("saves a derived word as itself, not its stem", () => {
		expect(
			listWord(
				card([
					{ text: "Frei", label: "frei", kind: "core" },
					{ text: "heit", label: "makes a noun", kind: "derive" }
				]),
				"Freiheit"
			)
		).toBe("Freiheit");
	});
});
