import { describe, it, expect } from "vitest";
import { wordContext, inkSpans, repeatInksByMessage } from "./ann-repeats";
import type { Annotation, AnnotationId } from "./annotations";
import type { ChatMsgId } from "./chat";

const m = (id: string): ChatMsgId => id as ChatMsgId;
let n = 0;
const ann = (messageId: string, quote: string, at?: number): Annotation => ({
	id: `a${++n}` as AnnotationId,
	messageId: m(messageId),
	quote,
	comment: "",
	...(at === undefined ? {} : { at })
});

describe("repeatInksByMessage", () => {
	const ids = [m("m1"), m("m2"), m("m3")];

	it("skips stories, other chats, and quotes without letters", () => {
		const story: Annotation = {
			id: "s" as AnnotationId,
			story: { link: "l", title: "t", outlet: "o", lang: "de" },
			quote: "Haus",
			comment: ""
		};
		const out = repeatInksByMessage(ids, [
			story,
			ann("gone", "Haus"),
			ann("m1", "…!")
		]);
		expect(out.size).toBe(0);
	});
});

it("expands only the selected occurrence and keeps separated verbs in order", () => {
	for (const [sentence, quote, words, expected] of [
		[
			"Il joue. Le C1 ne se joue pas là.",
			"joue",
			"ne se joue pas",
			["ne se joue pas"]
		],
		[
			"échouer puis faire échouer les enquêtes",
			"échouer",
			"faire échouer",
			["faire échouer"]
		],
		[
			"gegangen, wir sind früh gegangen",
			"gegangen",
			"sind … gegangen",
			["sind", "gegangen"]
		],
		["il joue, puis il joue", "joue", "ne se joue pas", ["joue"]]
	] as const) {
		const result = inkSpans(
			[sentence],
			[{ quote, ink: 1, from: 1 }],
			[
				{
					quote,
					at: 1,
					gloss: { word: "fallback", phrase: { words, meaning: "meaning" } }
				}
			]
		);
		expect(
			result.map(({ loc }) => sentence.slice(loc.startOffset, loc.endOffset))
		).toEqual(expected);
	}
});

it("glosses the linked construction only where it contains the selected word", () => {
	const words = ["Wir haben gespielt. Wir haben Zeit."];
	const mark = {
		quote: "haben",
		gloss: {
			word: "have",
			construction: { words: "haben gespielt", meaning: "played" }
		}
	};
	const hit = (startOffset: number) => ({
		startNode: 0,
		endNode: 0,
		startOffset,
		endOffset: startOffset + 5
	});
	expect(wordContext(words, mark, hit(4)).meaning).toBe("played");
	expect(wordContext(words, mark, hit(24)).meaning).toBe("have");
});
