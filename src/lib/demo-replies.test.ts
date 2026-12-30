// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { annotationAnswer, buildQuickMeaningMessages } from "./reading";
import { watchGrammar } from "./grammarHistory";
import { WordList } from "./wordList.svelte";
import { demoCard, demoReply, followUps, order } from "./demo-replies";

it("opens the café demo's word card through the app's annotation flow", async () => {
	const context = demoReply(
		[{ content: "How do I order a coffee politely in French?" }],
		true
	);
	expect(context).toContain("je voudrais un café");
	const question = { context, quote: "voudrais", question: "" };
	expect(demoReply(buildQuickMeaningMessages(question), false)).toBe(
		"would like"
	);
	const { card } = await annotationAnswer(
		{
			id: "demo",
			chat: async (messages) => ({
				content: demoReply(messages, false),
				usage: null
			}),
			stream: vi.fn()
		},
		question
	);
	expect(card).toMatchObject({
		meaning: "would like",
		lang: "fr",
		parts: [{ text: "voudr" }, { text: "ais", label: "conditional" }],
		phrase: { meaning: "I’d like a coffee" }
	});
	expect(demoReply([{ content: "And a croissant?" }], true)).toContain(
		"un café et un croissant"
	);
});

it("offers the same questions and definitions in the browser and local app", () => {
	for (const turn of [order, ...followUps]) {
		const answer = demoReply([{ content: turn.question }], true);
		expect(answer).toContain(turn.french);
	}
	for (const word of ["voudrais", "café", "croissant", "addition"]) {
		const card = demoCard(word);
		expect(card?.meaning).toBeTruthy();
		expect(demoReply([{ content: "Quote: " + word }], false)).toBe(
			card?.meaning
		);
		expect(demoReply([{ content: `Highlighted: "${word}"` }], false)).toBe(
			JSON.stringify(card)
		);
	}
	expect(demoCard("un")).toBeUndefined();
});

it("keeps demo vocabulary and grammar off the shared service", async () => {
	vi.stubEnv("MODE", "demo");
	const send = vi.fn();
	vi.stubGlobal("fetch", send);
	const stop = watchGrammar();
	try {
		const list = new WordList();
		await list.toggleLearning("1", "fr", {
			term: "vouloir",
			sentence: "vouloir",
			start: 0
		});
		expect(list.starred("1", "fr")).toBe(true);
		expect(send).not.toHaveBeenCalled();
	} finally {
		stop();
		vi.unstubAllGlobals();
		vi.unstubAllEnvs();
		localStorage.clear();
	}
});
