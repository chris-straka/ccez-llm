/**
 * The owner's word list, shared by every app and device (ccez-words on
 * the Mac mini, on the tailnet): a starred word card is "learning"
 * there, as ccez-tube's 🌱 and ccez-lang's learning are (owner,
 * 2026-11-04). The statuses are kept here too, so the star shows at once
 * and survives a server out of reach; changes that couldn't be sent go
 * on the next try.
 */

export const WORDS_SERVER = "https://z.tailfe37c2.ts.net:8448";

import {
	WordsClient,
	SelectionError,
	selectionKey,
	type ExpectedReading,
	type Reading,
	type Cue,
	type Selection,
	type WordStatus
} from "@ccez/words-client";
import type { ReviewCard } from "./weakSpots";
import { watchWordChanges } from "./wordChanges";
import { rejectShared, syncShared } from "./shared-words";
import { rememberDeepSeekDefaults } from "./providers/deepseek";

export type { WordStatus };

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

interface Star extends Selection {
	status: WordStatus;
	at: number;
	expected?: ExpectedReading;
}

interface Stored {
	// Annotation IDs stay local. Keep the sentence only until Words answers.
	stars: Record<string, Star>;
	forms: Record<string, string>;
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
			stars: raw?.stars ?? {},
			forms: raw?.forms ?? {},
			statuses: raw?.statuses ?? {},
			pending: raw?.pending ?? [],
			seq: raw?.seq ?? 0
		};
	} catch {
		return { stars: {}, forms: {}, statuses: {}, pending: [], seq: 0 };
	}
}

const changeId = (c: Change) => `${c.lang}:${c.word}:${c.status}:${c.at}`;

export class WordList {
	statuses = $state<Record<string, WordStatus>>({});
	/** The review schedule's cards ("lang\tword" → card), for weak spots in replies (weakSpots.ts). */
	review: Record<string, ReviewCard> = {};
	// Drain edits from older versions through their original sync endpoint.
	private pending: Change[] = [];
	private stars = $state<Record<string, Star>>({});
	private forms = $state<Record<string, string>>({});
	private seq = 0;
	/** Mock-only profiles use their scripted answers and never contact Words. */
	enabled = true;
	private get client() {
		return new WordsClient(this.server, this.send);
	}
	/** Kept only for handing an answer to its opening popup. */
	private recent: { key: string; reading?: Reading; at: number } | undefined;
	confirmed = $state<{ id: string; at: number } | null>(null);
	invalidated = $state<{ id: string; at: number } | null>(null);

	async preview(
		selection: Selection,
		signal?: AbortSignal
	): Promise<Reading | undefined> {
		const key = selectionKey(selection);
		if (this.recent?.key === key && Date.now() - this.recent.at < 10000)
			return this.recent.reading;
		try {
			const reading = await this.client.preview(selection, signal);
			signal?.throwIfAborted();
			this.recent = { key, reading, at: Date.now() };
			this.statuses[wordKey(selection.lang, reading.word)] = reading.status;
			return reading;
		} catch (e) {
			if (signal?.aborted || (e instanceof SelectionError && !e.retryable))
				throw e;
			// The popup follows the deliberate tap. Hand off a failed preview
			// too so a single tap never starts two remote requests.
			this.recent = { key, at: Date.now() };
			return undefined;
		}
	}

	constructor(
		private server = WORDS_SERVER,
		private send: typeof fetch = (...a) => fetch(...a)
	) {
		if (typeof localStorage === "undefined") return;
		// Demo stars stay in the demo profile. Browser tests can name
		// a stand-in server, but never reach the shared word list.
		if (import.meta.env.MODE === "demo") {
			this.enabled = false;
			this.send = () => Promise.reject(new Error("offline demo"));
		} else if (localStorage.getItem("ccez-mock-provider") === "1") {
			const stand = localStorage.getItem("ccez-words-server");
			if (stand) this.server = stand;
			else {
				this.enabled = false;
				this.send = () => Promise.reject(new Error("no word list in tests"));
			}
		}
		const s = read();
		this.stars = s.stars;
		this.forms = s.forms;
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
	/** Bumped when a headword arrives so reply hints redraw. */
	private headsSeq = $state(0);
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- pending lookups, never rendered.
	private pendingHeads = new Map<string, Promise<void>>();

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

	/** Only reply hints use dictionary forms. Overlapping calls wait on the same batch. */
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

	/** Never infer a star from a dictionary match for another use of the spelling. */
	starred(id: string, lang: string, previousForm?: string): boolean {
		const queued = this.stars[id];
		if (queued) return queued.status === "learning";
		const form = previousForm ?? this.forms[id];
		return !!form && this.statuses[wordKey(lang, form)] === "learning";
	}

	async toggleLearning(
		id: string,
		lang: string,
		selection: Cue,
		previousForm?: string,
		expected?: ExpectedReading
	): Promise<boolean> {
		const status = this.starred(id, lang, expected?.word ?? previousForm)
			? "new"
			: "learning";
		this.mergeStars();
		const at = Math.max(Date.now(), (this.stars[id]?.at ?? 0) + 1);
		this.stars[id] = {
			...selection,
			lang: wordLanguage(lang),
			status,
			at,
			...(expected
				? { expected: { word: expected.word, meaning: expected.meaning } }
				: {})
		};
		const queued = this.save();
		await this.sync();
		// A confirmed tap leaves the queue even if the following pull failed.
		// If it is still waiting, sync may have retried the local write.
		if (!queued && this.stars[id]?.at === at) {
			const stored = read().stars[id];
			if (!stored || stored.at < at) {
				if (stored) this.stars[id] = stored;
				else delete this.stars[id];
				return false;
			}
		}
		// A second tap while this one was in flight supersedes it.
		return (
			(this.stars[id]?.at ?? 0) > at ||
			((this.invalidated?.id !== id || this.invalidated.at !== at) &&
				this.starred(id, lang, expected?.word ?? previousForm) ===
					(status === "learning"))
		);
	}

	private mergeStars(): void {
		const stored = read();
		for (const [id, star] of Object.entries(stored.stars))
			if ((this.stars[id]?.at ?? 0) < star.at) this.stars[id] = star;
		this.forms = { ...stored.forms, ...this.forms };
	}

	private async sendStars(): Promise<void> {
		for (const [id, star] of Object.entries(this.stars)) {
			try {
				// Offline taps with no preview yet acquire one before the first
				// attempt. A retry must keep that reading, even across restarts.
				if (!star.expected) {
					if (this.server === WORDS_SERVER) await syncShared(star);
					const { word, meaning } = await this.client.preview(star);
					star.expected = { word, meaning };
					this.save();
				}
				const reading = await this.client.save(
					star,
					star.expected,
					star.status,
					{ at: star.at }
				);
				this.statuses[wordKey(star.lang, reading.word)] = reading.status;
				this.forms[id] = reading.word;
				this.recent = { key: selectionKey(star), reading, at: Date.now() };
				if (this.stars[id]?.at === star.at)
					this.confirmed = { id, at: star.at };
			} catch (e) {
				if (!(e instanceof SelectionError) || e.retryable) throw e;
				this.recent = undefined;
				if (e.status === 409 && star.expected && this.server === WORDS_SERVER)
					await rejectShared(star, star.expected);
				if (this.stars[id]?.at === star.at)
					this.invalidated = { id, at: star.at };
			}
			// A conflict or rejection needs a new decision. Never replay a
			// superseding edit under the old reading.
			if (this.stars[id]?.at === star.at) delete this.stars[id];
			this.save();
		}
	}

	/** Keep one change request open while visible. Saves have their own lifetime. */
	watch(): () => void {
		let stopFeed: (() => void) | undefined;
		let scheduled = false;
		let stopped = false;
		const pause = () => {
			stopFeed?.();
			stopFeed = undefined;
		};
		const resume = () => {
			if (stopped || document.visibilityState === "hidden") return;
			if (!this.recent?.reading) this.recent = undefined;
			void this.sync();
			if (this.enabled && navigator.onLine)
				stopFeed ??= watchWordChanges(this.server, this.send, () =>
					this.sync()
				);
		};
		const back = () => {
			if (document.visibilityState === "hidden") return pause();
			if (scheduled) return;
			scheduled = true;
			queueMicrotask(() => {
				scheduled = false;
				resume();
			});
		};
		resume();
		document.addEventListener("visibilitychange", back);
		window.addEventListener("online", back);
		window.addEventListener("offline", pause);
		window.addEventListener("focus", back);
		return () => {
			stopped = true;
			pause();
			document.removeEventListener("visibilitychange", back);
			window.removeEventListener("online", back);
			window.removeEventListener("offline", pause);
			window.removeEventListener("focus", back);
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

	private syncing = Promise.resolve(true);

	/**
	 * Sends what's waiting and takes in what other apps changed, one round
	 * at a time (two at once sent changes twice and dropped a quick
	 * unstar). Quiet when the server is out of reach.
	 */
	sync(): Promise<boolean> {
		this.syncing = this.syncing.then(() => this.round());
		return this.syncing;
	}

	private async round(): Promise<boolean> {
		// Another tab's stars still waiting (each tab saves the whole list,
		// so one tab's save dropped the other's): taken along. One sent
		// twice changes nothing on the server.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, never rendered.
		const seen = new Set(this.pending.map(changeId));
		for (const c of read().pending)
			if (!seen.has(changeId(c))) this.pending.push(c);
		try {
			this.mergeStars();
			await this.sendStars();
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
				modelDefaults?: unknown;
			};
			if (this.server === WORDS_SERVER && !res.redirected)
				rememberDeepSeekDefaults(got.modelDefaults, "words");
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
			return rev.ok;
		} catch {
			// Off the tailnet: tried again next time.
			return false;
		} finally {
			this.save();
		}
	}

	private save(): boolean {
		try {
			localStorage.setItem(
				KEY,
				JSON.stringify({
					stars: this.stars,
					forms: this.forms,
					statuses: this.statuses,
					pending: this.pending,
					seq: this.seq
				} satisfies Stored)
			);
			return true;
		} catch {
			return false;
		}
	}
}
