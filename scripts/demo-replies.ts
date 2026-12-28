/** Scripted responses for the README walkthrough. The browser still
 * makes its normal chat, title, quick meaning and word card requests. */
export function demoReply(
	messages: { content: unknown }[],
	stream: boolean
): string {
	const last = messages.at(-1)?.content;
	const text = typeof last === "string" ? last.trim() : "";
	if (stream) {
		return /croissant/i.test(text)
			? "Add **et un croissant** before *s’il vous plaît*.\n\n**Bonjour, je voudrais un café et un croissant, s’il vous plaît.**"
			: "At the counter, try **« Bonjour, je voudrais un café, s’il vous plaît. »**";
	}
	if (String(messages[0]?.content).startsWith("Title this conversation"))
		return "Ordering coffee in French";
	if (text.endsWith("Quote: voudrais")) return "would like";
	if (text.endsWith('Highlighted: "voudrais"'))
		return JSON.stringify({
			lang: "fr",
			meaning: "would like",
			pos: "verb",
			parts: [
				{ text: "voudr", label: "vouloir", kind: "core" },
				{ text: "ais", label: "conditional", kind: "tense" }
			],
			phrase: { words: "je voudrais un café", meaning: "I’d like a coffee" }
		});
	return "This demo has one word card. Select “voudrais” to open it.";
}
