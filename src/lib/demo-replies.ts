import type { WordCard } from "./word-card";

/** The web walkthrough and the loopback server use the same café script. */
export const order = {
	question: "How do I order a coffee politely in French?",
	lead: "At the counter, try",
	french: "« Bonjour, je voudrais un café, s’il vous plaît. »"
};

export const followUps = [
	{
		question: "What if I’d like a croissant too?",
		lead: "Add « et un croissant » after « un café ».",
		french: "Bonjour, je voudrais un café et un croissant, s’il vous plaît."
	},
	{
		question: "How do I ask for the bill?",
		lead: "You can keep it short and still be polite.",
		french: "L’addition, s’il vous plaît."
	}
] as const;

const cards = new Map<string, WordCard>([
	[
		"billet",
		{
			lang: "fr",
			meaning: "ticket",
			pos: "noun",
			parts: [],
			facts: [{ text: "masculine", kind: "agree" }],
			phrase: { words: "un billet pour Lyon", meaning: "a ticket to Lyon" },
			here: "A billet can also be a banknote. At the station, it means a ticket."
		}
	],
	[
		"quai",
		{
			lang: "fr",
			meaning: "platform",
			pos: "noun",
			parts: [],
			facts: [{ text: "masculine", kind: "agree" }],
			phrase: { words: "de quel quai", meaning: "from which platform" }
		}
	],
	[
		"train",
		{
			lang: "fr",
			meaning: "train",
			pos: "noun",
			parts: [],
			facts: [{ text: "masculine", kind: "agree" }],
			phrase: { words: "le train pour Lyon", meaning: "the train to Lyon" }
		}
	],
	[
		"heure",
		{
			lang: "fr",
			meaning: "hour",
			pos: "noun",
			parts: [],
			facts: [{ text: "feminine", kind: "agree" }],
			phrase: { words: "à quelle heure", meaning: "at what time" }
		}
	],
	[
		"voudrais",
		{
			lang: "fr",
			meaning: "would like",
			pos: "verb",
			parts: [
				{ text: "voudr", label: "vouloir", kind: "core" },
				{ text: "ais", label: "conditional", kind: "tense" }
			],
			facts: [],
			phrase: { words: "je voudrais un café", meaning: "I’d like a coffee" }
		}
	],
	[
		"café",
		{
			lang: "fr",
			meaning: "coffee",
			pos: "noun",
			parts: [],
			facts: [{ text: "masculine", kind: "agree" }],
			phrase: { words: "un café", meaning: "a coffee" },
			here: "Café can also mean the place. Here you’re ordering a drink."
		}
	],
	[
		"croissant",
		{
			lang: "fr",
			meaning: "croissant",
			pos: "noun",
			parts: [],
			facts: [{ text: "masculine", kind: "agree" }],
			phrase: { words: "et un croissant", meaning: "and a croissant" },
			here: "The pastry takes its name from its crescent shape."
		}
	],
	[
		"addition",
		{
			lang: "fr",
			meaning: "bill",
			pos: "noun",
			parts: [],
			facts: [{ text: "feminine", kind: "agree" }],
			phrase: { words: "l’addition", meaning: "the bill" },
			here: "La becomes l’ before a vowel."
		}
	]
]);

export function demoCard(word: string): WordCard | undefined {
	return cards.get(word);
}

/** Answer the full app's chat, title, quick meaning and word card requests. */
export function demoReply(
	messages: { content: unknown }[],
	stream: boolean
): string {
	const last = messages.at(-1)?.content;
	const text = typeof last === "string" ? last.trim() : "";
	if (stream) {
		const turn = /croissant/i.test(text)
			? followUps[0]
			: /\bbill\b/i.test(text)
				? followUps[1]
				: order;
		return (
			turn.lead + (turn === order ? " " : "\n\n") + "**" + turn.french + "**"
		);
	}
	if (String(messages[0]?.content).startsWith("Title this conversation"))
		return "Ordering coffee in French";
	for (const [word, card] of cards) {
		if (text.endsWith("Quote: " + word)) return card.meaning;
		if (text.endsWith('Highlighted: "' + word + '"'))
			return JSON.stringify(card);
	}
	return "Try a word from the café demo, such as “voudrais”.";
}
