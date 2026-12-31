// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { learningContext, paragraphForQuote } from "./quote-match";
import { WordList, WORDS_SERVER } from "./wordList.svelte";
import { requestModel } from "./providers/deepseek";

const path = (url: RequestInfo | URL) =>
	new URL(url instanceof Request ? url.url : url).pathname;

const reply = (body: unknown, status = 200) =>
	({ ok: status === 200, status, json: async () => body }) as Response;

const selection = { term: "sens", sentence: "Je me sens bien.", start: 6 };

function service() {
	const sent: Array<{
		lang: string;
		term: string;
		sentence: string;
		start: number;
		status: string;
		at: number;
	}> = [];
	const send = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
		if (path(url) === "/headwords") return reply({ sens: "sens", vole: null });
		if (init?.method === "POST") {
			if (path(url) !== "/review/selection") throw new Error("Unexpected POST");
			const star = JSON.parse(init.body as string) as (typeof sent)[number];
			if (star.status) sent.push(star);
			return reply({
				word: star.term === "sens" ? "se sentir" : "voler",
				meaning: "feel",
				status: star.status ?? "new"
			});
		}
		return reply({
			words: [{ lang: "fr", word: "marre", status: "known" }],
			seq: 7
		});
	});
	return { send, sent, list: new WordList("https://words.test", send) };
}

describe("the shared word list", () => {
	beforeEach(() => localStorage.clear());

	it("accepts Flash defaults only from an unredirected sync with Words on z", async () => {
		const direct = () =>
			requestModel("deepseek", "https://api.deepseek.com", "deepseek-flash");
		const send = vi.fn<typeof fetch>().mockImplementation(async () =>
			reply({
				words: [],
				seq: 0,
				modelDefaults: { flash: "deepseek-new", pro: "deepseek-pro" }
			})
		);
		await new WordList("https://words.test", send).sync();
		expect(direct()).toBe("deepseek-flash");
		send.mockResolvedValueOnce(
			Object.assign(
				reply({
					words: [],
					seq: 0,
					modelDefaults: { flash: "deepseek-redirected", pro: "deepseek-pro" }
				}),
				{ redirected: true }
			)
		);
		const list = new WordList(WORDS_SERVER, send);
		await list.sync();
		expect(direct()).toBe("deepseek-flash");
		await list.sync();
		expect(direct()).toBe("deepseek-new");
		send.mockRejectedValueOnce(new Error("offline"));
		await list.sync();
		expect(direct()).toBe("deepseek-new");
	});

	it("checks on start and return, coalesces network and focus, and never polls", async () => {
		const { list } = service();
		const sync = vi.spyOn(list, "sync").mockResolvedValue(undefined);
		const interval = vi.spyOn(globalThis, "setInterval");
		const stop = list.watch();
		try {
			expect(sync).toHaveBeenCalledTimes(1);
			expect(interval).not.toHaveBeenCalled();
			window.dispatchEvent(new Event("online"));
			window.dispatchEvent(new Event("focus"));
			await Promise.resolve();
			expect(sync).toHaveBeenCalledTimes(2);
		} finally {
			interval.mockRestore();
			stop();
		}
		window.dispatchEvent(new Event("online"));
		await Promise.resolve();
		expect(sync).toHaveBeenCalledTimes(2);
	});

	it("hands off one temporary failure and never downgrades a rejection to a hint", async () => {
		const send = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(reply({}, 503))
			.mockResolvedValue(reply({}, 422));
		const list = new WordList("https://words.test", send);
		const tap = { lang: "fr", ...selection };
		expect(await list.preview(tap)).toBeUndefined();
		expect(await list.preview(tap)).toBeUndefined();
		expect(send).toHaveBeenCalledTimes(1);
		await expect(
			list.preview({ ...tap, sentence: "Je me sens mal." })
		).rejects.toMatchObject({ status: 422 });
	});

	it("shares only the selected sentence and the tapped UTF-16 occurrence", async () => {
		const source = "Avant. 🙂 Le sens que je sens. Fin.";
		const context = learningContext(
			paragraphForQuote(source, "sens", 1, "prompt"),
			"sens"
		);
		expect(context).toEqual({
			term: "sens",
			sentence: "🙂 Le sens que je sens.",
			start: 18
		});
		const { send, sent, list } = service();
		await list.toggleLearning("a", "fr-CA", context!);
		expect(path(send.mock.calls[0]![0])).toBe("/review/selection");
		expect(sent[0]?.at).toBeGreaterThan(0);
		expect(sent).toEqual([
			{
				...context,
				lang: "fr",
				status: "learning",
				at: sent[0]?.at,
				expectedWord: "se sentir",
				expectedMeaning: "feel"
			}
		]);
		expect(list.status("fr", "se sentir")).toBe("learning");
		expect(list.status("fr", "sens")).toBe("new");
		expect(list.status("fr", "marre")).toBe("known");
		expect(list.starred("a", "fr")).toBe(true);
		expect(list.starred("b", "fr")).toBe(false);
		expect(JSON.stringify(localStorage)).not.toContain("Le sens");
		const again = new WordList("https://words.test", send);
		await again.toggleLearning("a", "fr", context!);
		expect(sent[1]).toMatchObject({ ...context, status: "new" });
		expect(again.status("fr", "se sentir")).toBe("new");
	});

	it("does not replay a conflict and refreshes before the next action", async () => {
		let changed = false;
		let saves = 0;
		const list = new WordList("https://words.test", async (url, init) => {
			if (path(url) !== "/review/selection")
				return reply({ words: [], seq: 1 });
			const req = JSON.parse(init!.body as string) as {
				status?: string;
				expectedWord?: string;
				expectedMeaning?: string;
			};
			if (!req.status)
				return reply({
					word: changed ? "sentir" : "se sentir",
					meaning: changed ? "smell" : "feel",
					status: "new"
				});
			expect(req).toMatchObject({
				expectedWord: "se sentir",
				expectedMeaning: "feel"
			});
			saves++;
			changed = true;
			return reply({}, 409);
		});
		const selected = { ...selection, lang: "fr" };
		const preview = await list.preview(selected);
		expect(
			await list.toggleLearning("a", "fr", selection, undefined, preview)
		).toBe(false);
		await list.sync();
		expect(saves).toBe(1);
		expect((await list.preview(selected))?.meaning).toBe("smell");
	});

	it("clips long sentences around the chosen occurrence, including near either edge", () => {
		const side = "🌿".repeat(300);
		const source = `Avant. ${side} Le sens que je sens ${side}. Fin.`;
		const tap = learningContext(
			paragraphForQuote(source, "sens", 1, "prompt"),
			"sens"
		)!;
		expect(tap.sentence.length).toBeLessThanOrEqual(360);
		expect(tap.sentence).toContain("Le sens que je sens");
		expect(tap.start).toBe(tap.sentence.lastIndexOf("sens"));
		expect(
			Array.from(tap.sentence).every((c) => !/[\uD800-\uDFFF]/u.test(c))
		).toBe(true);
		expect(learningContext("sens " + side, "sens")?.sentence).toBe(
			"sens " + "🌿".repeat(177)
		);
		expect(learningContext(side + " sens", "sens")?.start).toBe(355);
	});

	it("never guesses which unmarked occurrence to send", () => {
		expect(learningContext("sens et sens", "sens")).toBeUndefined();
		expect(learningContext("Wetter", "Wetter")).toEqual({
			term: "Wetter",
			sentence: "Wetter",
			start: 0
		});
	});

	it("ignores both a conflicting reply hint and a missing dictionary entry", async () => {
		const { list, sent } = service();
		list.statuses = { "fr:sens": "learning" };
		await list.replyForms("sens vole", "fr");
		await list.toggleLearning("a", "fr", selection);
		await list.toggleLearning("b", "fr", {
			term: "vole",
			sentence: "Il vole mon sac.",
			start: 3
		});
		expect(sent.map(({ term, status }) => ({ term, status }))).toEqual([
			{ term: "sens", status: "learning" },
			{ term: "vole", status: "learning" }
		]);
		expect(list.status("fr", "voler")).toBe("learning");
		expect(list.status("fr", "sens")).toBe("learning");
	});

	it("doesn't retry ambiguity as a dictionary or bare-word save", async () => {
		const send = vi.fn(async (url: RequestInfo | URL) =>
			path(url) === "/review/selection"
				? reply(null, 422)
				: reply({ words: [], seq: 0 })
		);
		const list = new WordList("https://words.test", send);
		expect(await list.toggleLearning("a", "fr", selection)).toBe(false);
		expect(list.starred("a", "fr")).toBe(false);
		await list.sync();
		expect(
			send.mock.calls.filter(([u]) => path(u) === "/review/selection")
		).toHaveLength(1);
	});

	it("sends a quick star and unstar once each in order", async () => {
		const { send, sent } = service();
		let release!: () => void;
		const wait = new Promise<void>((r) => (release = r));
		const list = new WordList("https://words.test", async (u, i) => {
			const res = await send(u, i);
			if (sent.length === 1) await wait;
			return res;
		});
		const first = list.toggleLearning("a", "fr", selection);
		while (!sent.length) await Promise.resolve();
		const second = list.toggleLearning("a", "fr", selection);
		release();
		await Promise.all([first, second]);
		expect(sent.map((p) => p.status)).toEqual(["learning", "new"]);
		expect(list.starred("a", "fr")).toBe(false);
	});

	it("retries a queued selection across tabs without changing its timestamp or losing its sentence", async () => {
		const down = async () => {
			throw new Error("offline");
		};
		const a = new WordList("https://words.test", down);
		const b = new WordList("https://words.test", down);
		await a.toggleLearning("a", "fr", selection);
		const at = Date.now();
		await b.sync();
		const { sent, list } = service();
		expect(list.starred("a", "fr")).toBe(true);
		await list.sync();
		expect(sent).toMatchObject([{ ...selection, status: "learning" }]);
		expect(sent[0]!.at).toBeLessThanOrEqual(at);
		expect(list.status("fr", "se sentir")).toBe("learning");
		expect(list.status("fr", "sens")).toBe("new");
	});
});
