import { describe, expect, it } from "vitest";
import {
	buildSearchDocs,
	collectSearchAnnotations,
	plainSearchText,
	querySearch,
	type IndexableAnnotation,
	type SearchDoc
} from "./chatSearch";

describe("querySearch", () => {
	const docs: SearchDoc[] = [
		{ chatId: "a", msgId: "m1", kind: "message", text: "The quick brown fox" },
		{ chatId: "a", msgId: "m2", kind: "message", text: "Slow green turtle" },
		{ chatId: "b", msgId: null, kind: "annotation", text: "fox den notes" }
	];

	it("ranks exact matches and uses AND semantics", () => {
		const hits = querySearch(docs, "fox");
		expect(hits.map((h) => h.doc.msgId ?? h.doc.kind)).toContain("m1");
		expect(querySearch(docs, "fox turtle")).toEqual([]);
	});
});

describe("querySearch (folding, phrases, filters, pinyin)", () => {
	const docs: SearchDoc[] = [
		{
			chatId: "de",
			msgId: "m1",
			kind: "message",
			role: "user",
			text: "Was heißt über auf Englisch?",
			at: 1
		},
		{
			chatId: "de",
			msgId: "m2",
			kind: "message",
			role: "assistant",
			text: "Über means over or about.",
			at: 1
		},
		{
			chatId: "fr",
			msgId: "m3",
			kind: "message",
			role: "assistant",
			text: "Un café, s'il vous plaît.",
			at: 2
		},
		{
			chatId: "zh",
			msgId: "m4",
			kind: "message",
			role: "assistant",
			text: "我们一起学习中文吧",
			at: 3
		},
		{
			chatId: "fr",
			msgId: "m5",
			kind: "annotation",
			text: "café\nask for coffee",
			at: 2
		}
	];
	const ids = (q: string) => querySearch(docs, q).map((h) => h.doc.msgId);

	it("filters by author and by notes", () => {
		expect(ids("uber from:me")).toEqual(["m1"]);
		expect(ids("uber from:ai")).toEqual(["m2"]);
		expect(ids("cafe in:notes")).toEqual(["m5"]);
		expect(ids("from:me")).toEqual([]);
	});

	it("matches quoted phrases whole", () => {
		expect(ids('"means over"')).toEqual(["m2"]);
		expect(ids('"over means"')).toEqual([]);
	});

	it("finds Han text by toneless pinyin, partial last syllable included", () => {
		expect(ids("xuexi")).toEqual(["m4"]);
		expect(ids("xuex")).toEqual(["m4"]);
		expect(ids("zhongwen")).toEqual(["m4"]);
		expect(ids("xuewen")).toEqual([]);
	});
});

describe("buildSearchDocs", () => {
	it("indexes messages as they read on screen, not their Markdown", () => {
		const content =
			"## Repères\n\nL'État d'**Israël a été fondé le 14 mai 1948**, _en bref_.\n\n" +
			"- **15 mai 1948** : début\n> cité\n\n[la source](https://ex.test/a_b)\n\n" +
			"```js\nlet snake_case = a * b;\n```\nUse `npm_i` and *vite*.";
		expect(plainSearchText(content)).toBe(
			"Repères\n\nL'État d'Israël a été fondé le 14 mai 1948, en bref.\n\n" +
				"15 mai 1948 : début\ncité\n\nla source\n\n" +
				" \nlet snake_case = a * b;\n \nUse npm_i and vite."
		);
		const [hit] = querySearch(
			buildSearchDocs(
				[{ id: "c", createdAt: 1, messages: [{ id: "m", content }] }],
				[]
			),
			"fonde le 14"
		);
		expect(hit?.snippet).not.toContain("*");
		expect(hit?.snippet).toContain("fondé le 14 mai 1948");
	});
});

describe("collectSearchAnnotations", () => {
	const live: IndexableAnnotation[] = [
		{ id: "a1", messageId: "m1", quote: "q", comment: "c" }
	];
	const stored: IndexableAnnotation[] = [
		{ id: "b1", messageId: "m2", quote: "qq", comment: "cc" }
	];
	const chats = [{ id: "open" }, { id: "other" }];

	it("takes live drafts for the open chat, stored for the rest", () => {
		const anns = collectSearchAnnotations(chats, "open", live, (id) =>
			id === "other" ? stored : []
		);
		expect(anns).toEqual([
			{ chatId: "open", messageId: "m1", quote: "q", comment: "c" },
			{ chatId: "other", messageId: "m2", quote: "qq", comment: "cc" }
		]);
	});
});
