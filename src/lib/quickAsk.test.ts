import { describe, it, expect } from "vitest";
import {
	answerAsk,
	QUICK_ASK_DELTA_EVENT,
	QUICK_ASK_DONE_EVENT,
	QUICK_ASK_FAILED_EVENT,
	QUICK_ASK_RETRACT_EVENT,
	readAsk,
	threadFor,
	type AskTurn
} from "./quickAsk";
import type { ChatProvider, StreamCallbacks } from "./providers/types";

const ask = (q: string) => ({
	id: 7,
	chat: "a1b2",
	messages: [{ role: "user", content: q }]
});

describe("the Ask window's request", () => {
	it("refuses a bad id, a bad chat, or a thread not ending in a question", () => {
		expect(readAsk({ ...ask("Hallo"), id: "7" })).toBeNull();
		expect(readAsk({ ...ask("Hallo"), chat: "../x" })).toBeNull();
		expect(
			readAsk({
				id: 1,
				chat: "c",
				messages: [{ role: "assistant", content: "Guten Tag" }]
			})
		).toBeNull();
		expect(readAsk(null)).toBeNull();
	});
});

describe("the thread the window sends", () => {
	it("leaves out a question whose answer failed", () => {
		expect(
			threadFor([
				{ q: "Bonjour ?", a: "", failed: "Stopped.", done: true },
				{ q: "Bonsoir ?", a: "", failed: "", done: false }
			])
		).toEqual([{ role: "user", content: "Bonsoir ?" }]);
	});
});

function provider(
	run: (cb: StreamCallbacks) => Promise<string>,
	cited?: string[]
): ChatProvider {
	return {
		id: "deepseek",
		chat: () => Promise.reject(new Error("unused")),
		stream: async (_m, cb) => ({ content: await run(cb), usage: null, cited })
	};
}

describe("answering", () => {
	it("streams pieces, says done, and files the thread with its sources", async () => {
		const sent: [string, unknown][] = [];
		const saved: [string, AskTurn[], string[]][] = [];
		const out = await answerAsk(
			readAsk(ask("Capitale du Japon ?"))!,
			{
				resolve: () =>
					provider(
						async (cb) => {
							cb.onToken("Tokyo");
							cb.onToken(".");
							return "Tokyo.";
						},
						["https://fr.wikipedia.org/wiki/Tokyo"]
					),
				save: (chat, thread, cited) => saved.push([chat, thread, cited])
			},
			(e, p) => sent.push([e, p])
		);
		expect(out).toEqual({ answer: "Tokyo." });
		expect(sent.map(([e]) => e)).toEqual([
			QUICK_ASK_DELTA_EVENT,
			QUICK_ASK_DELTA_EVENT,
			QUICK_ASK_DONE_EVENT
		]);
		expect(sent.at(-1)?.[1]).toEqual({
			id: 7,
			text: "Tokyo.",
			cited: ["https://fr.wikipedia.org/wiki/Tokyo"]
		});
		expect(saved).toEqual([
			[
				"a1b2",
				[
					{ role: "user", content: "Capitale du Japon ?" },
					{ role: "assistant", content: "Tokyo." }
				],
				["https://fr.wikipedia.org/wiki/Tokyo"]
			]
		]);
	});
	it("passes a tool round's retract on", async () => {
		const sent: string[] = [];
		await answerAsk(
			readAsk(ask("Météo ?"))!,
			{
				resolve: () =>
					provider(async (cb) => {
						cb.onToken("Je cherche");
						cb.onRoundRetract?.();
						cb.onToken("Il pleut.");
						return "Il pleut.";
					}),
				save: () => undefined
			},
			(e) => sent.push(e)
		);
		expect(sent).toContain(QUICK_ASK_RETRACT_EVENT);
	});
	it("says so without a key, and saves nothing", async () => {
		const sent: [string, unknown][] = [];
		let saved = false;
		const out = await answerAsk(
			readAsk(ask("Hallo"))!,
			{ resolve: () => null, save: () => (saved = true) },
			(e, p) => sent.push([e, p])
		);
		expect("failed" in out).toBe(true);
		expect(sent[0]?.[0]).toBe(QUICK_ASK_FAILED_EVENT);
		expect(saved).toBe(false);
	});
});
