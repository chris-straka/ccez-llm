import { paragraphForQuote } from "./quote-match";
import { describe, expect, it } from "vitest";

import { NotePrefetch, noteKey } from "./note-prefetch";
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
});
