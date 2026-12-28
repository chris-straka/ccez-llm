// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import {
	annotationAnswer,
	buildQuickMeaningMessages
} from "../src/lib/reading";
import { watchGrammar } from "../src/lib/grammarHistory";
import { WordList } from "../src/lib/wordList.svelte";
import { demoReply } from "./demo-replies";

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

it("keeps demo vocabulary and grammar off the shared service", async () => {
	vi.stubEnv("MODE", "demo");
	const send = vi.fn();
	vi.stubGlobal("fetch", send);
	const stop = watchGrammar();
	try {
		const list = new WordList();
		await list.toggleLearning("fr", "vouloir");
		expect(list.status("fr", "vouloir")).toBe("learning");
		expect(send).not.toHaveBeenCalled();
	} finally {
		stop();
		vi.unstubAllGlobals();
		vi.unstubAllEnvs();
		localStorage.clear();
	}
});
