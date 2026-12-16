import { paragraphForQuote } from "./quote-match";
import { describe, expect, it } from "vitest";

import { NotePrefetch, noteKey, wordsToPrefetch } from "./note-prefetch";
import { WordList } from "./wordList.svelte";
import type { AnnotationReply } from "./reading";

const reply = (answer: string): AnnotationReply => ({ answer });

describe("cards asked before the note", () => {
	it("A takes over a running answer, replaying what landed", async () => {
		const p = new NotePrefetch();
		let finish!: (r: AnnotationReply) => void;
		p.start("k", (_s, onPartial) => {
			onPartial(reply("dictionary"));
			return new Promise((resolve) => (finish = resolve));
		});
		const seen: string[] = [];
		const taken = p.take("k", (r) => seen.push(r.answer))!;
		expect(seen).toEqual(["dictionary"]);
		finish(reply("full"));
		expect((await taken).answer).toBe("full");
		expect(p.take("k")).toBeNull();
	});

	it("the taker's stop ends the early ask and the wait", async () => {
		const p = new NotePrefetch();
		let aborted = false;
		// An ask that never settles: a request the system suspended.
		p.start("k", (signal) => {
			signal.addEventListener("abort", () => (aborted = true));
			return new Promise(() => undefined);
		});
		const taker = new AbortController();
		const seen: string[] = [];
		const taken = p.take("k", (r) => seen.push(r.answer), taker.signal)!;
		taker.abort();
		await expect(taken).rejects.toMatchObject({ name: "AbortError" });
		expect(aborted).toBe(true);
		// Already stopped when it takes one: the same.
		p.start("k2", () => new Promise(() => undefined));
		await expect(p.take("k2", undefined, taker.signal)).rejects.toMatchObject({
			name: "AbortError"
		});
	});

	it("a taken answer still lands with a signal that never fires", async () => {
		const p = new NotePrefetch();
		p.start("k", () => Promise.resolve(reply("réponse")));
		const taken = p.take("k", undefined, new AbortController().signal)!;
		expect((await taken).answer).toBe("réponse");
	});

	it("starts a word once, and nothing when not asked early", () => {
		const p = new NotePrefetch();
		let runs = 0;
		const run = () => {
			runs++;
			return new Promise<AnnotationReply>(() => undefined);
		};
		p.start("k", run);
		p.start("k", run);
		expect(runs).toBe(1);
		expect(p.take("other")).toBeNull();
	});

	it("gives up old ones", () => {
		let t = 0;
		const p = new NotePrefetch(() => t);
		let aborted = false;
		p.start("old", (signal) => {
			signal.addEventListener("abort", () => (aborted = true));
			return new Promise(() => undefined);
		});
		t = 11 * 60 * 1000;
		expect(p.take("old")).toBeNull();
		expect(aborted).toBe(true);
	});

	it("a background answer cannot claim another occurrence in the same paragraph", async () => {
		const quote = "que";
		const text = "Je crois que oui.\n\nIl dit que tout ce que tu fais compte.";
		const query = (occurrence: number) => ({
			quote,
			lang: "fr",
			context: paragraphForQuote(text, quote, occurrence, "prompt")
		});
		expect(query(1).context).toContain("dit 【que】 tout ce que");
		expect(query(2).context).toContain("dit que tout ce 【que】");
		expect(paragraphForQuote(text, quote, 2)).toBe(
			"Il dit que tout ce que tu fais compte."
		);
		const p = new NotePrefetch();
		p.start(noteKey(query(1)), async () => reply("that"));
		expect(p.take(noteKey(query(2)))).toBeNull();
		expect(await p.take(noteKey(query(1)))).toEqual(reply("that"));
	});
	it("keys by language, word, paragraph and question", () => {
		expect(
			noteKey({
				quote: " Reculer ",
				context: "Le parti recule.",
				lang: "fr-FR"
			})
		).toBe("fr|reculer|Le parti recule.|");
		// A card started on hover (no question) isn't a typed question's answer.
		const plain = noteKey({
			quote: "reculer",
			context: "Le parti recule.",
			lang: "fr",
			question: ""
		});
		const asked = noteKey({
			quote: "reculer",
			context: "Le parti recule.",
			lang: "fr",
			question: "pourquoi pas reculé ?"
		});
		expect(asked).not.toBe(plain);
	});
	it("prepares one card per learning headword, skips known forms and keeps other languages separate", async () => {
		const list = new WordList("https://words.test", async () =>
			Response.json({
				freinent: "freiner",
				freinaient: "freiner",
				choisissent: "choisir",
				choisissaient: "choisir"
			})
		);
		list.statuses = {
			"fr:freiner": "known",
			"fr:choisir": "learning",
			"fr:sinistre": "known",
			"de:ambiance": "known"
		};
		const text =
			"Une ambiance sinistre. Ils freinent, freinaient, choisissent, choisissaient, vraiment absolument.";
		expect(wordsToPrefetch(await list.replyForms(text, "fr-CA"), "fr")).toEqual(
			["choisissent", "ambiance", "vraiment", "absolument"]
		);
		expect(list.status("fr", "Freinent")).toBe("known");
		expect(
			wordsToPrefetch(await list.replyForms("駅はどこですか", "ja"), "ja")
		).toEqual([]);
	});
});
