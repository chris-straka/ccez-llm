// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
	AnnotationDrafts,
	type AnnotationDraftsDeps
} from "./annotation-drafts.svelte";
import { type Annotation, type AnnotationId } from "./annotations";
import {
	loadDraftAnnotations,
	saveDraftAnnotations
} from "./annotation-drafts-store";
import type { ChatId, ChatMsgId } from "./chat";
import type { ChatProvider } from "./providers/types";
import type { AnnotationQuestion, AnnotationReply } from "./reading";
import type { WordCard } from "./word-card";

function note(over: Partial<Annotation> = {}): Annotation {
	return {
		id: "ann-1" as AnnotationId,
		messageId: "m1" as ChatMsgId,
		quote: "quote",
		comment: "",
		at: 0,
		...over
	};
}

const PROVIDER = {} as ChatProvider;

function harness(
	opts: {
		active?: string;
		chats?: string[];
		phone?: boolean;
		storyOpen?: boolean;
		provider?: ChatProvider | null;
		answer?: (
			q: AnnotationQuestion,
			signal: AbortSignal
		) => Promise<string | AnnotationReply>;
		lang?: string;
		partial?: AnnotationReply;
		followUp?: (reply: string) => Promise<string>;
	} = {}
): {
	drafts: AnnotationDrafts;
	calls: {
		answers: AnnotationQuestion[];
		banners: string[];
		cleared: number;
		errors: string[];
		badges: string[];
		followUps: {
			answer: string;
			thread: { q: string; a?: string }[];
			reply: string;
		}[];
	};
	setActive: (id: string) => void;
	setChats: (ids: string[]) => void;
} {
	const calls = {
		answers: [] as AnnotationQuestion[],
		banners: [] as string[],
		cleared: 0,
		errors: [] as string[],
		badges: [] as string[],
		followUps: [] as {
			answer: string;
			thread: { q: string; a?: string }[];
			reply: string;
		}[]
	};
	let active = (opts.active ?? "c1") as ChatId;
	let chats = (opts.chats ?? ["c1"]).map((c) => c as ChatId);
	const answer = opts.answer ?? (async () => "réponse");
	const deps: AnnotationDraftsDeps = {
		getActiveChatId: () => active,
		getChatIds: () => chats,
		resolveProvider: async () =>
			opts.provider === undefined ? PROVIDER : opts.provider,
		answerQuestion: (provider, q, signal, onPartial) => {
			void provider;
			calls.answers.push(q);
			if (opts.partial) onPartial?.(opts.partial);
			return answer(q, signal);
		},
		answerContextFor: () => "ctx",
		langFor: () => opts.lang ?? null,
		answerFollowUp: (provider, q, answer, thread, reply) => {
			void provider;
			calls.followUps.push({ answer, thread: [...thread], reply });
			return (opts.followUp ?? (async () => "suite"))(reply);
		},
		notifyBanner: (message) => {
			calls.banners.push(message);
		},
		clearBanner: () => {
			calls.cleared++;
		},
		toastError: (message) => {
			calls.errors.push(message);
		},
		isPhone: () => opts.phone ?? false,
		isNewsStoryOpen: () => opts.storyOpen ?? false,
		openBadge: (id) => {
			calls.badges.push(id);
		}
	};
	return {
		drafts: new AnnotationDrafts(deps),
		calls,
		setActive: (id) => {
			active = id as ChatId;
		},
		setChats: (ids) => {
			chats = ids.map((c) => c as ChatId);
		}
	};
}

beforeEach(() => {
	localStorage.clear();
});

describe("per-chat file and restore", () => {
	it("switching chats files the leaving chat and restores the entering one", () => {
		saveDraftAnnotations(
			"c2",
			[note({ id: "b" as AnnotationId })],
			["c1", "c2"]
		);
		const { drafts, setActive } = harness({
			active: "c1",
			chats: ["c1", "c2"]
		});
		drafts.setList([note({ id: "a" as AnnotationId })]);
		drafts.fileChat("c1" as ChatId);
		setActive("c2");
		drafts.restoreChat("c2");
		expect(loadDraftAnnotations("c1").map((a) => a.id)).toEqual(["a"]);
		expect(drafts.list.map((a) => a.id)).toEqual(["b"]);
	});

	it("autosave writes the filed list, never mid-edit seeds", () => {
		const { drafts } = harness({ active: "c1" });
		drafts.setList([note({ id: "filed" as AnnotationId })]);
		drafts.beginOwnEdit("c1" as ChatId, [note({ id: "seed" as AnnotationId })]);
		drafts.autosave();
		expect(loadDraftAnnotations("c1").map((a) => a.id)).toEqual(["filed"]);
	});
});

describe("own-message edits", () => {
	it("an edit opened in another chat keeps the live extras only", () => {
		const { drafts } = harness({ active: "c1" });
		drafts.setList([note({ id: "f" as AnnotationId })]);
		drafts.beginOwnEdit("c1" as ChatId, [note({ id: "s" as AnnotationId })]);
		drafts.setList([
			note({ id: "s" as AnnotationId }),
			note({ id: "x" as AnnotationId })
		]);
		drafts.endOwnEdit("c2" as ChatId);
		expect(drafts.list.map((a) => a.id)).toEqual(["x"]);
	});
});

describe("ask flow", () => {
	it("ask failure banners, stays blue, and skips later resumes", async () => {
		const { drafts, calls } = harness({
			answer: async () => {
				throw new Error("boom");
			}
		});
		const q = note();
		drafts.setList([q]);
		await drafts.ask(q);
		expect(drafts.list[0]?.answer).toBeUndefined();
		expect(calls.banners).toEqual(["boom"]);
		expect(calls.answers).toHaveLength(1);
		drafts.resumeUnanswered();
		await vi.waitFor(() => expect(calls.answers).toHaveLength(1));
		await new Promise((r) => setTimeout(r, 10));
		expect(calls.answers).toHaveLength(1);
	});

	it("an answer landing after a chat switch files into its own chat", async () => {
		let release: (() => void) | null = null;
		const { drafts, setActive, setChats } = harness({
			chats: ["c1", "c2"],
			answer: () =>
				new Promise<string>((resolve) => {
					release = () => resolve("late");
				})
		});
		setChats(["c1", "c2"]);
		const q = note();
		drafts.setList([q]);
		const asked = drafts.ask(q);
		await vi.waitFor(() => expect(release).not.toBeNull());
		// Leave for c2 the way the page does: file, switch, restore.
		drafts.fileChat("c1" as ChatId);
		setActive("c2");
		drafts.restoreChat("c2");
		expect(drafts.list).toEqual([]);
		release!();
		await asked;
		// c2's live list stays clean; c1's stored draft carries the answer.
		expect(drafts.list).toEqual([]);
		expect(loadDraftAnnotations("c1")[0]?.answer).toBe("late");
		setActive("c1");
		drafts.restoreChat("c1");
		expect(drafts.list[0]?.answer).toBe("late");
		// Nothing left to resume: the answer landed.
		drafts.resumeUnanswered();
		await new Promise((r) => setTimeout(r, 10));
		expect(drafts.list[0]?.answer).toBe("late");
	});

	it("a late answer for a dropped chat is discarded", async () => {
		let release: (() => void) | null = null;
		const { drafts, setActive, setChats } = harness({
			chats: ["c1", "c2"],
			answer: () =>
				new Promise<string>((resolve) => {
					release = () => resolve("late");
				})
		});
		const q = note();
		drafts.setList([q]);
		const asked = drafts.ask(q);
		await vi.waitFor(() => expect(release).not.toBeNull());
		setChats(["c2"]);
		drafts.discardChat("c1" as ChatId, ["c2" as ChatId]);
		setActive("c2");
		drafts.restoreChat("c2");
		release!();
		await asked;
		expect(loadDraftAnnotations("c1")).toEqual([]);
		expect(drafts.list).toEqual([]);
	});

	it("a restart resumes last session's failures", async () => {
		saveDraftAnnotations("c1", [note({ id: "b" as AnnotationId })], ["c1"]);
		const first = harness({
			active: "c1",
			answer: async () => {
				throw new Error("boom");
			}
		});
		await first.drafts.ask(first.drafts.list[0] as Annotation);
		expect(first.calls.answers).toHaveLength(1);
		// Fresh sets after a restart: the failure refires.
		const second = harness({ active: "c1" });
		expect(second.drafts.list.map((a) => a.id)).toEqual(["b"]);
		second.drafts.resumeUnanswered();
		await vi.waitFor(() => expect(second.calls.answers).toHaveLength(1));
	});
});

describe("background interruptions", () => {
	/** A request the test settles by hand. */
	function deferred(): {
		answer: (q: AnnotationQuestion, signal: AbortSignal) => Promise<string>;
		settle: { resolve: (v: string) => void; reject: (e: Error) => void }[];
		signals: AbortSignal[];
	} {
		const settle: {
			resolve: (v: string) => void;
			reject: (e: Error) => void;
		}[] = [];
		const signals: AbortSignal[] = [];
		return {
			settle,
			signals,
			answer: (_q, signal) =>
				new Promise<string>((resolve, reject) => {
					settle.push({ resolve, reject });
					signals.push(signal);
					signal.addEventListener("abort", () => reject(new Error("aborted")));
				})
		};
	}

	it("a request cut while away re-asks on return, silently", async () => {
		const d = deferred();
		const { drafts, calls } = harness({ phone: true, answer: d.answer });
		const q = note({ comment: "why?" });
		drafts.setList([q]);
		const asked = drafts.ask(q);
		await vi.waitFor(() => expect(d.settle).toHaveLength(1));
		drafts.suspend();
		d.settle[0]?.reject(new Error("DeepSeek: network error"));
		await asked;
		expect(calls.banners).toEqual([]);
		expect(calls.errors).toEqual([]);
		expect(calls.answers).toHaveLength(1);
		drafts.resume();
		await vi.waitFor(() => expect(d.settle).toHaveLength(2));
		d.settle[1]?.resolve("réponse");
		await vi.waitFor(() => expect(drafts.list[0]?.answer).toBe("réponse"));
		expect(calls.errors).toEqual([]);
	});

	it("a request hung across the trip restarts after the grace", async () => {
		vi.useFakeTimers();
		try {
			const d = deferred();
			const { drafts, calls } = harness({ answer: d.answer });
			const q = note();
			drafts.setList([q]);
			void drafts.ask(q);
			await vi.waitFor(() => expect(d.settle).toHaveLength(1));
			drafts.suspend();
			drafts.resume(1000);
			await vi.advanceTimersByTimeAsync(999);
			expect(d.signals[0]?.aborted).toBe(false);
			await vi.advanceTimersByTimeAsync(1);
			expect(d.signals[0]?.aborted).toBe(true);
			await vi.waitFor(() => expect(d.settle).toHaveLength(2));
			expect(calls.banners).toEqual([]);
		} finally {
			vi.useRealTimers();
		}
	});

	it("a request that lands within the grace is kept", async () => {
		vi.useFakeTimers();
		try {
			const d = deferred();
			const { drafts } = harness({ answer: d.answer });
			const q = note();
			drafts.setList([q]);
			const asked = drafts.ask(q);
			await vi.waitFor(() => expect(d.settle).toHaveLength(1));
			drafts.suspend();
			drafts.resume(1000);
			d.settle[0]?.resolve("réponse");
			await asked;
			await vi.advanceTimersByTimeAsync(2000);
			expect(d.signals[0]?.aborted).toBe(false);
			expect(d.settle).toHaveLength(1);
			expect(drafts.list[0]?.answer).toBe("réponse");
		} finally {
			vi.useRealTimers();
		}
	});

	it("a note deleted while away is never re-asked", async () => {
		const d = deferred();
		const { drafts } = harness({ answer: d.answer });
		const q = note();
		drafts.setList([q]);
		const asked = drafts.ask(q);
		await vi.waitFor(() => expect(d.settle).toHaveLength(1));
		drafts.suspend();
		d.settle[0]?.reject(new Error("network error"));
		await asked;
		drafts.deleteById(q.id);
		drafts.resume();
		await new Promise((r) => setTimeout(r, 10));
		expect(d.settle).toHaveLength(1);
	});
});

describe("word cards", () => {
	const card: WordCard = {
		meaning: "crossed",
		parts: [
			{ text: "franch", label: "franchir", kind: "core" },
			{ text: "i", label: "past participle", kind: "tense" }
		],
		facts: [],
		lang: "fr"
	};

	it("a card lands beside its answer and survives a reload", async () => {
		const { drafts, calls } = harness({
			lang: "fr",
			answer: async () => ({ answer: "crossed", card })
		});
		const q = note({ quote: "franchi" });
		drafts.setList([q]);
		await drafts.ask(q);
		expect(calls.answers[0]?.lang).toBe("fr");
		expect(drafts.list[0]?.answer).toBe("crossed");
		expect(drafts.list[0]?.card).toEqual(card);
		drafts.fileChat("c1" as ChatId);
		expect(loadDraftAnnotations("c1")[0]?.card).toEqual(card);
	});

	it("a pending request never borrows a card from another occurrence", async () => {
		let finish: (reply: AnnotationReply) => void = () => undefined;
		const { drafts, calls } = harness({
			answer: () =>
				new Promise<AnnotationReply>((resolve) => {
					finish = resolve;
				})
		});
		const before = note({
			id: "old" as AnnotationId,
			quote: "Franchi",
			answer: "crossed",
			card
		});
		const fresh = note({ id: "new" as AnnotationId, quote: "franchi" });
		drafts.setList([before, fresh]);
		const asked = drafts.ask(fresh);
		await vi.waitFor(() => expect(calls.answers).toHaveLength(1));
		expect(drafts.list[1]?.card).toBeUndefined();
		finish({ answer: "got over", card: { ...card, meaning: "got over" } });
		await asked;
		expect(drafts.list[1]?.card?.meaning).toBe("got over");
		expect(drafts.list[1]?.card?.partial).toBeUndefined();
	});

	it("an edit while the card finishes asks the new question", async () => {
		const instant: WordCard = { ...card, partial: true };
		let finishOld: (reply: AnnotationReply) => void = () => undefined;
		const { drafts, calls } = harness({
			partial: { answer: instant.meaning, card: instant },
			answer: (q) =>
				q.question
					? Promise.resolve("about the edit")
					: new Promise<AnnotationReply>((resolve) => {
							finishOld = resolve;
						})
		});
		const q = note({ quote: "franchi" });
		drafts.setList([q]);
		const asked = drafts.ask(q);
		await vi.waitFor(() => expect(drafts.isAsking(q.id)).toBe(true));
		await vi.waitFor(() => expect(drafts.list[0]?.card).toEqual(instant));
		expect(drafts.commitCommentEdit(q.id, "why the i?")).toBe(true);
		await vi.waitFor(() =>
			expect(drafts.list[0]?.answer).toBe("about the edit")
		);
		expect(calls.answers.map((a) => a.question)).toEqual(["", "why the i?"]);
		// The first request's late reply lands nowhere.
		finishOld({ answer: "crossed", card });
		await asked;
		expect(drafts.list[0]?.answer).toBe("about the edit");
		expect(calls.banners).toEqual([]);
		expect(drafts.isAsking(q.id)).toBe(false);
	});

	it("a note left with only the dictionary's card is asked again", async () => {
		const { drafts, calls } = harness();
		drafts.setList([
			note({
				quote: "franchi",
				answer: "past participle of franchir",
				card: { ...card, partial: true }
			})
		]);
		drafts.resumeUnanswered();
		await vi.waitFor(() => expect(calls.answers).toHaveLength(1));
	});
});

describe("follow-up thread", () => {
	const answeredAt: unknown = expect.any(Number);

	it("a reply answered after a chat switch is kept with its chat", async () => {
		let finish: (a: string) => void = () => undefined;
		const { drafts, setActive, calls } = harness({
			active: "c1",
			chats: ["c1", "c2"],
			followUp: () =>
				new Promise<string>((resolve) => {
					finish = resolve;
				})
		});
		const q = note({ answer: "first", thread: [{ q: "earlier", a: "yes" }] });
		drafts.setList([q]);
		const sent = drafts.askFollowUp(q.id, "and then?");
		drafts.fileChat("c1" as ChatId);
		setActive("c2");
		drafts.restoreChat("c2");
		await vi.waitFor(() => expect(calls.followUps).toHaveLength(1));
		finish("this");
		expect(await sent).toBe(true);
		expect(loadDraftAnnotations("c1")[0]?.thread).toEqual([
			{ q: "earlier", a: "yes" },
			{ q: "and then?", a: "this", answeredAt }
		]);
		expect(drafts.list).toEqual([]);
	});

	it("later replies carry the earlier turns", async () => {
		const { drafts, calls } = harness();
		const q = note({ answer: "first", thread: [{ q: "why?", a: "because" }] });
		drafts.setList([q]);
		await drafts.askFollowUp(q.id, "and then?");
		expect(calls.followUps[0]?.thread).toEqual([{ q: "why?", a: "because" }]);
		expect(drafts.list[0]?.thread).toHaveLength(2);
	});

	it("a reply the background cut off sends again on return", async () => {
		let tries = 0;
		let fail: (e: Error) => void = () => undefined;
		const { drafts, calls } = harness({
			phone: true,
			followUp: () => {
				tries++;
				if (tries > 1) return Promise.resolve("back");
				return new Promise<string>((_, reject) => {
					fail = reject;
				});
			}
		});
		const q = note({ answer: "first" });
		drafts.setList([q]);
		const sent = drafts.askFollowUp(q.id, "and?");
		await vi.waitFor(() => expect(tries).toBe(1));
		drafts.suspend();
		fail(new Error("socket closed"));
		await Promise.resolve();
		// Still away: the reply waits in the thread, nothing reported.
		expect(drafts.list[0]?.thread).toEqual([{ q: "and?" }]);
		drafts.resume();
		expect(await sent).toBe(true);
		expect(tries).toBe(2);
		expect(drafts.list[0]?.thread).toEqual([
			{ q: "and?", a: "back", answeredAt }
		]);
		expect(calls.errors).toEqual([]);
	});

	it("a failed reply leaves the thread and reports", async () => {
		const { drafts, calls } = harness({
			phone: true,
			followUp: async () => {
				throw new Error("boom");
			}
		});
		const q = note({ answer: "first" });
		drafts.setList([q]);
		expect(await drafts.askFollowUp(q.id, "hm")).toBe(false);
		expect(drafts.list[0]?.thread ?? []).toEqual([]);
		expect(calls.errors).toEqual(["boom"]);
	});

	it("rewording the question drops the old thread", () => {
		const { drafts } = harness();
		drafts.setList([note({ answer: "a", thread: [{ q: "x", a: "y" }] })]);
		drafts.commitCommentEdit("ann-1", "new question");
		expect(drafts.list[0]?.thread).toBeUndefined();
	});
});

describe("sharing a chat between tabs", () => {
	it("merges independent notes and preserves unseen additions on clear and switch", () => {
		const a = harness().drafts,
			b = harness().drafts;
		a.setList([note({ id: "a" as AnnotationId })]);
		a.autosave();
		b.setList([note({ id: "b" as AnnotationId })]);
		b.autosave();
		expect(loadDraftAnnotations("c1").map((n) => n.id)).toEqual(["a", "b"]);
		a.setList([]);
		a.fileChat("c1" as ChatId);
		b.autosave();
		expect(loadDraftAnnotations("c1").map((n) => n.id)).toEqual(["b"]);
	});
	it("does not revive a note deleted in another tab", () => {
		saveDraftAnnotations("c1", [note()], ["c1"]);
		const a = harness().drafts,
			b = harness().drafts;
		a.setList([]);
		a.autosave();
		b.fileChat("c1" as ChatId);
		expect(loadDraftAnnotations("c1")).toEqual([]);
	});
	it("keeps a recoverable copy of unreadable annotations", () => {
		const damaged = '{"c1":[{"id":"kept"';
		localStorage.setItem("ccez-llm-annotations-v1", damaged);
		const { drafts } = harness();
		drafts.setList([note()]);
		drafts.autosave();
		expect(Object.values(localStorage)).toContain(damaged);
		expect(loadDraftAnnotations("c1")).toHaveLength(1);
	});
});
