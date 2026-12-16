import { describe, expect, it } from "vitest";

import {
	messageText,
	type ChatMessage,
	type ChatProvider,
	type ChatOptions
} from "./providers/types";
import {
	annotationAnswer,
	cleanQuickMeaning,
	type AnnotationReply
} from "./reading";

/** A provider answering the quick question fast and the card slowly. */
function provider(
	card: string,
	cardMs = 50
): ChatProvider & { aborted: boolean } {
	const p = {
		id: "deepseek",
		aborted: false,
		chat(messages: ChatMessage[], opts: ChatOptions = {}) {
			const quick = messageText(messages[0]?.content ?? "").startsWith(
				"Say what the quoted words mean"
			);
			return new Promise((resolve, reject) => {
				const t = setTimeout(
					() => resolve({ content: quick ? "to retreat" : card }),
					quick ? 5 : cardMs
				);
				opts.signal?.addEventListener("abort", () => {
					clearTimeout(t);
					if (!quick) p.aborted = true;
					reject(new DOMException("aborted", "AbortError"));
				});
			});
		},
		stream() {
			throw new Error("not used");
		}
	};
	return p as never;
}

const card = JSON.stringify({
	meaning: "to move back, to retreat",
	parts: [],
	facts: []
});
const q = {
	quote: "reculer",
	question: "",
	context: "Le parti a vu ses voix reculer.",
	lang: "fr"
};

describe("faster notes", () => {
	it("shows the quick meaning first, then the card, which keeps the sense", async () => {
		const partials: AnnotationReply[] = [];
		const reply = await annotationAnswer(provider(card), q, undefined, {
			lang: "fr",
			quickThinking: "minimal",
			onPartial: (r) => partials.push(r)
		});
		expect(partials.at(-1)?.card?.meaning).toBe("to retreat");
		expect(partials.at(-1)?.card?.partial).toBe(true);
		expect(reply.card?.meaning).toBe("to move back, to retreat");
		expect(reply.card?.sense).toBe("to retreat");
	});

	it("keeps the full expression when the fast gloss only covers the verb", async () => {
		const phrase = { words: "fait reculer", meaning: "pushes back" };
		const reply = await annotationAnswer(
			provider(
				JSON.stringify({ meaning: "move back", phrase, parts: [], facts: [] })
			),
			{ ...q, context: "La pluie fait reculer la foule." },
			undefined,
			{ lang: "fr", quickThinking: "minimal" }
		);
		expect(reply.card?.phrase).toEqual(phrase);
	});
	it("keeps a quick answer to one short line", () => {
		expect(cleanQuickMeaning('"lose ground."\nmore')).toBe("lose ground");
		expect(cleanQuickMeaning("   ")).toBeNull();
		expect(cleanQuickMeaning('{"meaning":"students"}')).toBeNull();
	});
});

describe("a word in a passage of no known language", () => {
	it("takes the model's language so the card can be starred", async () => {
		const reply = await annotationAnswer(
			provider(
				'{"meaning": "gloomy", "parts": [], "facts": [], "lang": "FR-fr"}',
				5
			),
			{
				quote: "lugubre",
				question: "",
				context: "Other translations: inquiétant, lugubre.",
				lang: null
			}
		);
		expect(reply.card?.lang).toBe("fr");
	});
});
