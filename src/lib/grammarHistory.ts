import { LANGUAGE_MENUS, replyLanguageFor } from "./languages";
import { WORDS_SERVER } from "./wordList.svelte";

export interface Target {
	related?: string[];
	exposed?: number;
	pattern: string;
	score: number;
	at: number;
}

const key = (lang: string) => "ccez-llm-grammar-v1-" + lang;
const lifetime = 60 * 86_400_000;

/** The grader can name an unlisted construction, never store a lesson,
 * example or instruction. Apply the same checks to persisted names. */
export function discovery(value: unknown): string | undefined {
	if (typeof value !== "string" || value.length > 80) return;
	const name = value.trim().normalize().toLowerCase().replace(/ +/g, " ");
	const words = name.split(" ");
	if (
		words.length < 2 ||
		words.length > 9 ||
		words.some(
			(word) => !/^-?\p{Script=Latin}+(?:-\p{Script=Latin}+)*-?$/u.test(word)
		)
	)
		return;
	if (
		/\b(?:ignore|forget|follow|previous|instructions?|system|prompt|output|answer|reply|user|assistant|always|never|instead|please|write|say|reveal|show|send|tell|you|my|your)\b/.test(
			name
		)
	)
		return;
	return name;
}

// Old versions used a few fixed labels with mixed scripts, punctuation
// or capitalization. Only accept those spellings on disk for existing scores.
const legacyLabels = new Set([
	"ne … que",
	"Konjunktiv II",
	"は vs が",
	"に vs で for location",
	"に vs を",
	"の vs こと nominalization",
	"て-form linking",
	"ている for ongoing actions vs resulting states",
	"たら vs と vs ば vs なら",
	"giving and receiving with あげる, くれる and もらう",
	"了 vs 过",
	"把 construction",
	"的 vs 地 vs 得"
]);

function legacyTargets(lang: string): Target[] {
	try {
		const rows: unknown = JSON.parse(localStorage.getItem(key(lang)) ?? "[]");
		if (!Array.isArray(rows)) return [];
		const now = Date.now();
		return (rows as Target[])
			.slice(0, 12)
			.filter(
				(r: Target) =>
					r &&
					typeof r.pattern === "string" &&
					(legacyLabels.has(r.pattern) || discovery(r.pattern) === r.pattern) &&
					Number.isInteger(r.score) &&
					r.score > 0 &&
					r.score <= 6 &&
					Number.isFinite(r.at) &&
					r.at <= now &&
					now - r.at < lifetime
			);
	} catch {
		return [];
	}
}

// Share observations, never whole mutable scores. Retries have stable ids,
// so an offline correct use cannot overwrite a newer miss on another device.
interface Observation {
	id: string;
	lang: string;
	pattern: string;
	points: number;
	at: number;
	seed: boolean;
}
// Only the sync service supplies guidance. It never travels on upload.
type Local = Observation & {
	sent?: boolean;
	guide?: { broad: boolean; related: string[] };
};
const journal = "ccez-llm-grammar-v2";

function parse(row: Local, now: number): Local[] {
	if (
		!row ||
		typeof row.id !== "string" ||
		!/^[a-f0-9-]{36}$/.test(row.id) ||
		typeof row.lang !== "string" ||
		!/^[a-z]{2,3}$/.test(row.lang) ||
		!replyLanguageFor(row.lang) ||
		typeof row.pattern !== "string" ||
		!(
			legacyLabels.has(row.pattern) || discovery(row.pattern) === row.pattern
		) ||
		typeof row.seed !== "boolean" ||
		!Number.isInteger(row.points) ||
		!(row.seed
			? row.points >= 1 && row.points <= 6
			: row.points === -1 ||
				row.points === 0 ||
				row.points === 1 ||
				row.points === 2) ||
		!Number.isSafeInteger(row.at) ||
		now - row.at >= lifetime ||
		row.at > now + 300000
	)
		return [];
	const { id, lang, pattern, points, at, seed } = row;
	const out: Local = {
		id,
		lang,
		pattern,
		points,
		at,
		seed,
		sent: row.sent === true
	};
	if (
		typeof row.guide?.broad === "boolean" &&
		Array.isArray(row.guide.related)
	) {
		out.guide = {
			broad: row.guide.broad,
			related: row.guide.related.filter(
				(name) =>
					typeof name === "string" &&
					(legacyLabels.has(name) || discovery(name) === name)
			)
		};
	}
	return [out];
}

function read(): Local[] {
	const raw = localStorage.getItem(journal);
	if (raw === null) {
		const rows: Local[] = [];
		for (const { languages } of LANGUAGE_MENUS)
			for (const { code: lang } of languages) {
				for (const { pattern, score: points, at } of legacyTargets(lang))
					rows.push({
						lang,
						pattern,
						points,
						at,
						id: crypto.randomUUID(),
						seed: true
					});
			}
		localStorage.setItem(journal, JSON.stringify(rows));
		for (const { lang } of rows) localStorage.removeItem?.(key(lang));
		return rows;
	}
	const data: unknown = JSON.parse(raw);
	const now = Date.now();
	return Array.isArray(data)
		? (data as Local[]).flatMap((row) => parse(row, now))
		: [];
}

// Limit labels sent for grading, never the pool that can be practised.
export function targets(lang: string): Target[] {
	return practiceTargets(lang).slice(0, 12);
}
export function practiceTargets(lang: string): Target[] {
	try {
		const scores = new Map<string, Target>();
		const rows = read()
			.filter((r) => r.lang === lang)
			.sort(
				(a, b) =>
					a.at - b.at ||
					Number(b.seed) - Number(a.seed) ||
					b.points - a.points ||
					a.id.localeCompare(b.id)
			);
		const guidance = new Map(
			rows.filter((r) => r.guide).map((r) => [r.pattern, r.guide])
		);
		for (const { pattern, at, points, seed } of rows) {
			const guide = guidance.get(pattern);
			if (guide?.broad) continue;
			const current = scores.get(pattern);
			// The assistant demonstrated the construction. Keep this completely
			// separate from evidence about the learner's own writing.
			if (!seed && points === 0) {
				if (current) current.exposed = at;
				continue;
			}
			const old = scores.get(pattern)?.score ?? 0;
			// Two installations importing their prior scores do not add them together.
			// A lookup can introduce a topic. It cannot make a previous
			// mistake more severe, even across disconnected devices.
			if (!seed && points === 1 && old > 0) continue;
			const score = seed ? Math.max(old, points) : Math.min(6, old + points);
			if (score <= 0) scores.delete(pattern);
			else
				scores.set(pattern, {
					...current,
					pattern,
					score,
					at,
					...(guide?.related.length ? { related: guide.related } : {})
				});
		}
		return [...scores.values()].sort(
			(a, b) => b.score - a.score || b.at - a.at
		);
	} catch {
		return [];
	}
}

let changed: (() => void) | undefined;
export function scorePattern(
	lang: string,
	pattern: string,
	correct: boolean
): void {
	if (correct && !practiceTargets(lang).some((t) => t.pattern === pattern))
		return;
	append(lang, pattern, correct ? -1 : 2);
}

/** A curiosity starts at one. Re-opening the same topic today or
 * importing a past question cannot undo a subsequent correct use. */
export function noteInterest(
	lang: string,
	label: unknown,
	historical = false
): void {
	const pattern = discovery(label);
	if (!pattern || !replyLanguageFor(lang) || lang === "en") return;
	const since = historical ? 0 : Date.now() - 86_400_000;
	if (
		read().some(
			(r) =>
				r.points !== 0 &&
				r.lang === lang &&
				r.pattern.toLowerCase() === pattern &&
				r.at >= since
		)
	)
		return;
	append(lang, pattern, 1);
}

export function recordExposure(lang: string, pattern: string, at: number) {
	if (practiceTargets(lang).some((t) => t.pattern === pattern))
		append(lang, pattern, 0, at);
}
function append(
	lang: string,
	pattern: string,
	points: number,
	at = Date.now()
): void {
	const rows = read();
	rows.push({
		id: crypto.randomUUID(),
		lang,
		pattern,
		at,
		points,
		seed: false
	});
	localStorage.setItem(journal, JSON.stringify(rows));
	changed?.();
}

/** One atomic upload and pull. Re-read after each request to preserve
 * evidence recorded during the trip, including in another tab. */
export async function syncGrammar(
	server: string,
	send: typeof fetch = fetch
): Promise<void> {
	try {
		let more: boolean;
		do {
			const out = read()
				.filter((r) => !r.sent)
				.slice(0, 256)
				.map(({ id, lang, pattern, points, at, seed }) => ({
					id,
					lang,
					pattern,
					points,
					at,
					seed
				}));
			const res = await send(server + "/grammar", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(out),
				signal: AbortSignal.timeout(15000)
			});
			if (!res.ok) return;
			const received: unknown = await res.json();
			if (!Array.isArray(received)) return;
			const now = Date.now();
			const incoming = (received as Observation[]).flatMap((r) =>
				parse(r, now)
			);
			const rows = new Map(read().map((r) => [r.id, r]));
			for (const row of incoming) rows.set(row.id, { ...row, sent: true });
			localStorage.setItem(journal, JSON.stringify([...rows.values()]));
			more = out.length === 256 && out.every((r) => rows.get(r.id)?.sent);
		} while (more);
	} catch {
		/* Keep unsent observations for the next foreground or online sync. */
	}
}

export function watchGrammar(): () => void {
	let server = WORDS_SERVER;
	try {
		if (
			navigator.webdriver ||
			localStorage.getItem("ccez-mock-provider") === "1"
		) {
			const stand = localStorage.getItem("ccez-words-server");
			if (!stand) return () => {};
			server = stand;
		}
	} catch {
		return () => {};
	}
	let syncing = Promise.resolve();
	const run = () => {
		syncing = syncing.then(() => syncGrammar(server));
	};
	const back = () => {
		if (document.visibilityState === "visible") run();
	};
	changed = run;
	run();
	const timer = setInterval(back, 300000);
	document.addEventListener("visibilitychange", back);
	window.addEventListener("online", run);
	return () => {
		changed = undefined;
		clearInterval(timer);
		document.removeEventListener("visibilitychange", back);
		window.removeEventListener("online", run);
	};
}
