/**
 * The owner's word list, shared by every app and device (ccez-words on
 * the Mac mini, on the tailnet): a starred word card is "learning"
 * there, as ccez-tube's 🌱 and ccez-lang's learning are (owner,
 * 2026-11-04). The statuses are kept here too, so the star shows at once
 * and survives a server out of reach; changes that couldn't be sent go
 * on the next try.
 */

export const WORDS_SERVER = "https://z.tailfe37c2.ts.net:8448";

import type { ReviewCard } from "./weakSpots";

export type WordStatus = "known" | "learning" | "new";

interface Change {
	lang: string;
	word: string;
	status: WordStatus;
	at: number;
	from: string;
	context?: { term: string; sentence: string };
}

const KEY = "ccez-llm-word-list-v1";

export const wordLanguage = (lang: string) =>
	lang.split(/[-_]/)[0]!.toLowerCase();

// Match ccez-words' key. Accents inside a word distinguish different words.
const MARKS =
	"\\s!-/:-@\\[-`{-~“”‘’«»„‚‹›…–—、。，．！？：；（）「」『』【】〈〉《》·¿¡";
const EDGE = new RegExp(`^[${MARKS}]+|[${MARKS}]+$`, "gu");
export function wordKey(lang: string, word: string): string {
	return `${wordLanguage(lang)}:${word.normalize().replace(EDGE, "").toLowerCase()}`;
}

export interface ReplyForm {
	word: string;
	head: string;
	status: WordStatus;
}

/** Distinct words in reading order. A long reply never becomes an unlimited lookup. */
function replyWords(text: string, lang: string): string[] {
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- local to this one scan
	const words = new Map<string, string>();
	const add = (word: string) => {
		const key = word.normalize().toLowerCase();
		if (key && !/^\p{N}+$/u.test(key) && !words.has(key)) words.set(key, word);
		return words.size >= 400;
	};
	try {
		const seg = new Intl.Segmenter(lang, { granularity: "word" });
		for (const s of seg.segment(text))
			if (s.isWordLike && add(s.segment)) break;
	} catch {
		for (const w of text.split(/[^\p{L}\p{M}'’-]+/u)) if (add(w)) break;
	}
	return [...words.values()];
}

interface Stored {
	statuses: Record<string, WordStatus>;
	pending: Change[];
	seq: number;
}

function read(): Stored {
	try {
		const raw = JSON.parse(
			localStorage.getItem(KEY) ?? "null"
		) as Partial<Stored> | null;
		return {
			statuses: raw?.statuses ?? {},
			pending: raw?.pending ?? [],
			seq: raw?.seq ?? 0
		};
	} catch {
		return { statuses: {}, pending: [], seq: 0 };
	}
}

const changeId = (c: Change) => `${c.lang}:${c.word}:${c.status}:${c.at}`;

/** How often an open app asks for other apps' changes. */
const WATCH_MS = 5 * 60_000;

export class WordList {
	statuses = $state<Record<string, WordStatus>>({});
	/** The review schedule's cards ("lang\tword" → card), for weak spots in replies (weakSpots.ts). */
	review: Record<string, ReviewCard> = {};
	private pending: Change[] = [];
	private seq = 0;

	constructor(
		private server = WORDS_SERVER,
		private send: typeof fetch = (...a) => fetch(...a)
	) {
		if (typeof localStorage === "undefined") return;
		// Demo stars stay in the demo profile. Browser tests can name
		// a stand-in server, but never reach the shared word list.
		if (import.meta.env.MODE === "demo") {
			this.send = () => Promise.reject(new Error("offline demo"));
		} else if (localStorage.getItem("ccez-mock-provider") === "1") {
			const stand = localStorage.getItem("ccez-words-server");
			if (stand) this.server = stand;
			else this.send = () => Promise.reject(new Error("no word list in tests"));
		}
		const s = read();
		this.statuses = s.statuses;
		this.pending = s.pending;
		this.seq = s.seq;
	}

	/**
	 * Headwords the server answered this session ("lang:word" → its
	 * headword, or null: nothing to save). Unanswered asks aren't kept:
	 * off the tailnet says nothing about the word.
	 */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a plain cache; `headsSeq` tells readers when it grows.
	private heads = new Map<string, string | null>();
	/** Bumped when a headword arrives, so a star drawn before it redraws. */
	private headsSeq = $state(0);
	/** Asks under way, and when a failed one may be tried again. */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, never rendered.
	private asking = new Map<string, number>();
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- pending lookups, never rendered.
	private pendingHeads = new Map<string, Promise<void>>();

	/**
	 * A card is open on this word: its headword is asked for now, so its
	 * star shows the status of the form every app saves it under
	 * ("freinent" lit when "freiner" is Learning). Before, the headword
	 * was only asked on a tap, the star showed empty, and that tap then
	 * cleared the word in every app. Safe to call while rendering.
	 */
	want(lang: string, word: string): void {
		const key = wordKey(lang, word);
		if (this.heads.has(key) || (this.asking.get(key) ?? 0) > Date.now()) return;
		// Off the tailnet: asked again in a minute, not on every redraw.
		this.asking.set(key, Date.now() + 60_000);
		void this.resolveHeads(lang, [word]);
	}

	private form(lang: string, word: string): ReplyForm {
		const key = wordKey(lang, word);
		const head = this.heads.get(key);
		const saved = head && this.statuses[wordKey(lang, head)];
		if (head && saved) return { word, head, status: saved };
		return {
			word,
			head: key.slice(key.indexOf(":") + 1),
			status: this.statuses[key] ?? "new"
		};
	}

	status(lang: string, word: string): WordStatus {
		void this.headsSeq;
		return this.form(lang, word).status;
	}

	/** Reply underlines, automatic cards and manual stars use the same
	dictionary answers. Overlapping calls wait on the same batch. */
	private async resolveHeads(lang: string, words: string[]): Promise<void> {
		const ask: string[] = [];
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- local to this one batch
		const waits = new Set<Promise<void>>();
		for (const word of words) {
			const key = wordKey(lang, word);
			if (this.heads.has(key)) continue;
			const pending = this.pendingHeads.get(key);
			if (pending) waits.add(pending);
			else ask.push(word);
		}
		if (ask.length) {
			const batch = this.fetchHeads(wordLanguage(lang), ask).finally(() => {
				for (const word of ask) this.pendingHeads.delete(wordKey(lang, word));
			});
			for (const word of ask) this.pendingHeads.set(wordKey(lang, word), batch);
			waits.add(batch);
		}
		await Promise.all(waits);
	}

	private async fetchHeads(lang: string, words: string[]): Promise<void> {
		try {
			const res = await this.send(`${this.server}/headwords`, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ lang, words }),
				signal: AbortSignal.timeout(words.length === 1 ? 4_000 : 8_000)
			});
			if (!res.ok) return;
			const got = (await res.json()) as Record<string, unknown>;
			for (const word of words) {
				const head = got[word];
				// Only explicit null means no entry. Partial responses retry.
				if (head === null || (typeof head === "string" && head.trim()))
					this.heads.set(wordKey(lang, word), head);
			}
			this.headsSeq++;
		} catch {
			// Offline, match the spelling as written. Leave the cache open to retry.
		}
	}

	async replyForms(
		text: string,
		lang: string,
		learningOnly = false
	): Promise<ReplyForm[]> {
		const b = wordLanguage(lang);
		const tracked = Object.entries(this.statuses).some(
			([key, st]) =>
				key.startsWith(b + ":") &&
				(st === "learning" || (!learningOnly && st === "known"))
		);
		if (learningOnly && !tracked) return [];
		const words = replyWords(text, b);
		if (tracked) await this.resolveHeads(b, words);
		return words.map((word) => this.form(b, word));
	}

	/** Learning, or back to new: the star. */
	async toggleLearning(
		lang: string,
		word: string,
		context?: Change["context"]
	): Promise<void> {
		// Saved under its headword, the same form in every app; a word
		// with none saves nothing (unstarring one kept from before the
		// move still works, by the form it was kept in). A phrase with
		// none ("avoir 20 ans") goes in as it is.
		// The direction is what the star showed when it was tapped: a star
		// drawn empty before the headword was known must never clear the
		// word once the headword turns out to be Learning.
		const shown = this.status(lang, word);
		await this.resolveHeads(lang, [word]);
		const asked = this.heads.get(wordKey(lang, word));
		const phrase = /\s/u.test(word.trim());
		if (asked === null && shown !== "learning" && !phrase) return;
		const w = asked ?? word.trim();
		const next: WordStatus = shown === "learning" ? "new" : "learning";
		const key = wordKey(lang, w);
		this.statuses = { ...this.statuses, [key]: next };
		this.pending.push({
			lang: key.slice(0, key.indexOf(":")),
			// As written, not lowercased here: a German noun keeps its
			// capital ("Wasser"); the server folds case for its key.
			word: w,
			status: next,
			...(next === "learning" && context ? { context } : {}),
			at: Date.now(),
			from: "ccez-llm"
		});
		this.save();
		await this.sync();
	}

	/**
	 * Keeps the list current while the app stays open: a round every few
	 * minutes and whenever the window comes back into view, so a star
	 * added on the phone shows here without a restart. Returns the stop.
	 */
	watch(everyMs = WATCH_MS): () => void {
		void this.sync();
		const timer = setInterval(() => void this.sync(), everyMs);
		const back = () => {
			if (document.visibilityState === "visible") void this.sync();
		};
		document.addEventListener("visibilitychange", back);
		return () => {
			clearInterval(timer);
			document.removeEventListener("visibilitychange", back);
		};
	}

	report(lang: string, words: string[], wasTapped: boolean): void {
		if (!words.length) return;
		const at = Date.now();
		void this.send(`${this.server}/review/seen`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(
				words.map((word) => ({
					lang: wordLanguage(lang),
					word,
					tapped: wasTapped,
					at,
					from: "ccez-llm"
				}))
			),
			signal: AbortSignal.timeout(15_000)
		}).catch(() => undefined);
	}

	private syncing: Promise<void> = Promise.resolve();

	/**
	 * Sends what's waiting and takes in what other apps changed, one round
	 * at a time (two at once sent changes twice and dropped a quick
	 * unstar). Quiet when the server is out of reach.
	 */
	sync(): Promise<void> {
		this.syncing = this.syncing.then(() => this.round());
		return this.syncing;
	}

	private async round(): Promise<void> {
		// Another tab's stars still waiting (each tab saves the whole list,
		// so one tab's save dropped the other's): taken along. One sent
		// twice changes nothing on the server.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, never rendered.
		const seen = new Set(this.pending.map(changeId));
		for (const c of read().pending)
			if (!seen.has(changeId(c))) this.pending.push(c);
		try {
			if (this.pending.length) {
				const out = [...this.pending];
				const res = await this.send(`${this.server}/words`, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(out),
					// One hung call held every later round behind it.
					signal: AbortSignal.timeout(15_000)
				});
				if (!res.ok) throw new Error(`words server answered ${res.status}`);
				this.pending = this.pending.slice(out.length);
			}
			const res = await this.send(`${this.server}/words?since=${this.seq}`, {
				signal: AbortSignal.timeout(15_000)
			});
			if (!res.ok) throw new Error(`words server answered ${res.status}`);
			const got = (await res.json()) as {
				words: Array<{ lang: string; word: string; status: WordStatus }>;
				seq: number;
			};
			if (got.words.length) {
				const next = { ...this.statuses };
				for (const c of got.words) next[wordKey(c.lang, c.word)] = c.status;
				// What's still waiting to go out wins over what came in.
				for (const p of this.pending) next[wordKey(p.lang, p.word)] = p.status;
				this.statuses = next;
			}
			this.seq = got.seq;
			// The review schedule, for what to practise in replies.
			const rev = await this.send(`${this.server}/review`, {
				signal: AbortSignal.timeout(15_000)
			});
			if (rev.ok)
				this.review =
					((await rev.json()) as { cards?: Record<string, ReviewCard> })
						.cards ?? {};
		} catch {
			// Off the tailnet: tried again next time.
		}
		this.save();
	}

	private save(): void {
		try {
			localStorage.setItem(
				KEY,
				JSON.stringify({
					statuses: this.statuses,
					pending: this.pending,
					seq: this.seq
				} satisfies Stored)
			);
		} catch {
			// Storage full or blocked: the server still has it.
		}
	}
}
