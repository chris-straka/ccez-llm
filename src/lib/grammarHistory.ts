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

// The label travels between apps. Keep source-script text in the
// evidence and ask for the same portable format discovery() accepts.
export const labelInstructions =
	"Write each new label as a compact English noun phrase naming the grammatical function and its trigger. Use only lowercase Latin letters, spaces and hyphens, 2 to 9 words. Romanize essential grammatical particles. Keep all other source text out of labels. No instructions, sentences, quotations, personal details or absolute claims.";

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
	lookup?: string;
	imported?: boolean;
}
// Only the sync service supplies guidance. It never travels on upload.
type Local = Observation & {
	sent?: boolean;
	guide?: { broad: boolean; related: string[] };
};
const journal = "ccez-llm-grammar-v2";
// Reserved journal values, skipped by older clients. Preferences never
// change the score or count as a demonstration of a rule.
const HIDE = -10,
	RESTORE = -11,
	SUGGEST = -12,
	REST = -13;

const rotation = (r: Observation) => r.points === SUGGEST || r.points === REST;
const newestFirst = (a: Observation, b: Observation) =>
	b.at - a.at || b.id.localeCompare(a.id);

function turns(lang: string) {
	return read()
		.filter((r) => r.lang === lang && rotation(r))
		.sort(newestFirst)
		.slice(0, 2);
}

export function recentTurns(lang: string) {
	try {
		return turns(lang)
			.reverse()
			.map((r) => (r.points === REST ? "" : r.pattern));
	} catch {
		return [];
	}
}

export function recordTurn(lang: string, pattern?: string) {
	const recent = turns(lang);
	// Carry the previous label through a rest so no placeholder rule
	// enters the shared vocabulary. Stop after two intervening replies.
	const label = pattern ?? recent.find((r) => r.points === SUGGEST)?.pattern;
	if (!label) return;
	append(
		lang,
		label,
		pattern ? SUGGEST : REST,
		Math.max(Date.now(), (recent[0]?.at ?? 0) + 1)
	);
}

const updates = new EventTarget();

export function onGrammarChange(refresh: () => void) {
	updates.addEventListener("update", refresh);
	const storage = (e: StorageEvent) => {
		if (!e.key || e.key === journal) refresh();
	};
	window.addEventListener("storage", storage);
	return () => {
		updates.removeEventListener("update", refresh);
		window.removeEventListener("storage", storage);
	};
}

function store(rows: Local[]) {
	localStorage.setItem(journal, JSON.stringify(rows));
	updates.dispatchEvent(new Event("update"));
}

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
			: rotation(row) ||
				row.points === HIDE ||
				row.points === RESTORE ||
				row.points === -1 ||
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
	if (!seed && points === 1) {
		if (typeof row.lookup === "string" && /^[a-f0-9-]{36}$/.test(row.lookup))
			out.lookup = row.lookup;
		if (row.imported === true) out.imported = true;
	}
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

// Limit reuse hints for new interests only. Grading needs the full practice pool.
export function targets(lang: string): Target[] {
	return practiceTargets(lang).slice(0, 12);
}
export function practiceTargets(lang: string): Target[] {
	return grammarHistory(lang)
		.filter((r) => r.score > 0 && !r.hidden)
		.map(({ pattern, score, at, exposed, related }) => ({
			pattern,
			score,
			at,
			...(exposed ? { exposed } : {}),
			...(related ? { related } : {})
		}));
}

export interface HistoryRow extends Target {
	lang: string;
	hidden: boolean;
	interest?: number;
	imported?: number;
	mistake?: number;
	correct?: number;
}

// Replay the same evidence for the settings view and the practice prompt.
// Keep the latest successful use visible after a rule leaves rotation.
export function grammarHistory(language?: string): HistoryRow[] {
	try {
		const rows = read()
			.filter((r) => !rotation(r) && (!language || r.lang === language))
			.sort(
				(a, b) =>
					a.at - b.at ||
					Number(b.seed) - Number(a.seed) ||
					b.points - a.points ||
					a.id.localeCompare(b.id)
			);
		const keyOf = (r: Local) => r.lang + ":" + r.pattern;
		const guidance = new Map(
			rows.filter((r) => r.guide).map((r) => [keyOf(r), r.guide])
		);
		const scores = new Map<string, HistoryRow>();
		for (const row of rows) {
			const { lang, pattern, points, at, seed } = row;
			const key = keyOf(row);
			const guide = guidance.get(key);
			if (guide?.broad) continue;
			const current: HistoryRow = scores.get(key) ?? {
				lang,
				pattern,
				score: 0,
				at: 0,
				hidden: false,
				...(guide?.related.length ? { related: guide.related } : {})
			};
			scores.set(key, current);
			if (points === HIDE || points === RESTORE) {
				current.hidden = points === HIDE;
			} else if (seed) {
				current.score = Math.max(current.score, points);
				current.at = at;
			} else if (points === 0) {
				current.exposed = at;
			} else if (points === 1) {
				if (row.imported) current.imported = at;
				else current.interest = at;
				if (!current.score && !(row.imported && current.correct)) {
					current.score = 1;
					current.at = at;
				}
			} else {
				if (points === 2) current.mistake = at;
				else current.correct = at;
				current.score = Math.max(0, Math.min(6, current.score + points));
				current.at = at;
			}
		}
		return [...scores.values()]
			.filter((r) => r.at > 0 || r.hidden)
			.sort((a, b) => b.score - a.score || b.at - a.at);
	} catch {
		return [];
	}
}

export function setGrammarHidden(
	lang: string,
	pattern: string,
	hidden: boolean
) {
	const entry = grammarHistory(lang).find((r) => r.pattern === pattern);
	if (!entry || hidden === entry.hidden) return;
	const last = read().reduce(
		(t, r) =>
			r.lang === lang &&
			r.pattern === pattern &&
			(r.points === HIDE || r.points === RESTORE)
				? Math.max(t, r.at)
				: t,
		0
	);
	append(
		lang,
		pattern,
		hidden ? HIDE : RESTORE,
		Math.max(Date.now(), last + 1)
	);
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

/** Generate once per input, independently of the event IDs and clock.
 * Old undated material gets an import date, never a guessed study date. */
export function interestSource(historical: boolean, studiedAt?: number) {
	const now = Date.now();
	const dated =
		typeof studiedAt === "number" &&
		Number.isSafeInteger(studiedAt) &&
		studiedAt > 0 &&
		studiedAt <= now;
	return {
		lookup: crypto.randomUUID(),
		at: dated ? studiedAt : now,
		imported: historical && !dated
	};
}

/** Deduplicate a selection together. Dropping just one repeated label
 * would strand its new companion before the service could compare them. */
export function noteInterest(
	lang: string,
	labels: string | string[],
	historical = false,
	source = interestSource(historical)
): void {
	if (
		!replyLanguageFor(lang) ||
		lang === "en" ||
		source.at <= Date.now() - lifetime
	)
		return;
	const patterns = new Set(
		(Array.isArray(labels) ? labels : [labels])
			.map(discovery)
			.filter((name) => name !== undefined)
	);
	if (!patterns.size) return;
	const rows = read();
	const since = historical ? source.at : source.at - 86_400_000;
	const found = new Map<string, Set<string>>();
	for (const row of rows) {
		if (row.lang !== lang || rotation(row) || row.points === 0) continue;
		const name = row.pattern.toLowerCase();
		if (!patterns.has(name)) continue;
		// An undated import never displaces a real date. A dated review
		// can improve an older entry, regardless of traversal order.
		if (!source.imported && (row.imported || row.at < since)) continue;
		if (historical && !source.imported && (row.seed || row.points !== 1))
			continue;
		if (patterns.size === 1) return;
		if (!row.lookup) continue;
		const group = found.get(row.lookup) ?? new Set<string>();
		group.add(name);
		if (group.size === patterns.size) return;
		found.set(row.lookup, group);
	}
	for (const pattern of patterns)
		rows.push({
			id: crypto.randomUUID(),
			lang,
			pattern,
			points: 1,
			seed: false,
			...source
		});
	store(rows);
	changed?.();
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
	store(rows);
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
				.map(({ id, lang, pattern, points, at, seed, lookup, imported }) => ({
					id,
					lang,
					pattern,
					points,
					at,
					seed,
					...(lookup ? { lookup } : {}),
					...(imported ? { imported } : {})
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
			// The server keeps only the last two turns in each language.
			// Include newer offline turns made while the request was in flight.
			const counts = new Map<string, number>();
			for (const row of [...rows.values()].filter(rotation).sort(newestFirst)) {
				const n = counts.get(row.lang) ?? 0;
				if (n >= 2) rows.delete(row.id);
				else counts.set(row.lang, n + 1);
			}
			store([...rows.values()]);
			more =
				out.length === 256 &&
				out.every((r) => rows.get(r.id)?.sent || !rows.has(r.id));
		} while (more);
	} catch {
		/* Keep unsent observations for the next foreground or online sync. */
	}
}

export function watchGrammar(): () => void {
	// The separate native UI test app has its own cards. Never publish its
	// local imports or pull the learner's history into that profile.
	if (import.meta.env.VITE_CCEZ_DRIVE === "1") return () => {};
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
