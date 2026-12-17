/**
 * Weak spots in replies (owner, 2026-11-13: "it finds what I suck at from
 * other apps and then repeats what I suck at"). In a chat in a language
 * he's learning, the model is asked to use two or three of his due
 * Learning items in that language: the ones he has missed most first
 * (lapses on their review cards, from taps while watching, Again on
 * screen words), then the overdue, then the never reviewed. The cards and
 * statuses are the word list's (wordList.svelte.ts), shared with every
 * app through ccez-words. Grammar targets come from the user's writing
 * across their devices (grammarHistory.ts).
 */

import { LANGUAGE_MENUS } from "./languages";
import { grammarPlan } from "./grammarPractice";
import { identifyLangOffline, identifyLangShort } from "./langId";
import { wordLanguage as base, type WordList } from "./wordList.svelte";

/** A review card as ccez-words keeps it (seconds). */
export interface ReviewCard {
	due?: number;
	lapses?: number;
	state?: number;
}

/** The page shares one word list across both chat engines, cards and review. */
export let wordSource: WordList | null = null;
export function useWordSource(list: WordList | null): void {
	wordSource = list;
}

/** Up to `n` of the Learning words in `lang` most worth practising now. */
export function dueItems(
	lang: string,
	statuses: Record<string, string>,
	review: Record<string, ReviewCard>,
	nowSec: number,
	n = 3
): string[] {
	const b = base(lang);
	const cards = new Map(
		Object.entries(review).map(([k, v]) => [k.toLowerCase(), v])
	);
	const items = Object.entries(statuses)
		.filter(([k, st]) => st === "learning" && k.startsWith(`${b}:`))
		.map(([k]) => k.slice(b.length + 1))
		// A saved line isn't a word to weave in.
		.filter((w) => w && !w.startsWith("line:") && w.length <= 40)
		.map((w) => ({ w, card: cards.get(`${b}\t${w}`.toLowerCase()) }))
		.filter(({ card }) => !card || (card.due ?? 0) <= nowSec);
	items.sort(
		(x, y) =>
			(y.card?.lapses ?? 0) - (x.card?.lapses ?? 0) ||
			// Reviewed and overdue before never reviewed.
			Number(!!y.card) - Number(!!x.card) ||
			(x.card?.due ?? 0) - (y.card?.due ?? 0)
	);
	return items.slice(0, n).map(({ w }) => w);
}

/** The note to the model: the items, used naturally, never pointed out. */
export function practiceNote(lang: string, items: string[]): string {
	if (!items.length) return "";
	let name = base(lang);
	try {
		name = new Intl.DisplayNames(["en"], { type: "language" }).of(name) ?? name;
	} catch {
		// An unknown code stays as it is.
	}
	return (
		`The user is learning ${name}. Where it fits naturally, use these ${name} words or expressions in your reply, in whatever form the sentence needs: ${items.join(", ")}. ` +
		`Don't point them out, list them or explain them unless asked.`
	);
}

/** Infer the language of a question or a finished reply. */
export function chatLanguage(text: string): string | null {
	const t = text.trim();
	if (!t) return null;
	return identifyLangOffline(t) ?? identifyLangShort(t);
}

/** The pill takes priority, including on an English news opener. In
 * auto mode, also pick up "reply in French" and short continuations
 * ("…?") whose only language signal is the preceding answer. */
export function practiceForHistory(
	replyLang: string | null,
	turns: readonly { role: string; content: string }[]
): string {
	const index = turns.findLastIndex((m) => m.role === "user");
	const text = turns[index]?.content ?? "";
	const previous = turns[index - 1];
	return practiceFor(
		replyLang,
		text,
		previous?.role === "assistant" ? previous.content : ""
	);
}

function requestedLanguage(text: string): string | undefined {
	const request =
		/\b(?:reply|answer|respond|write|explain|summari[sz]e|speak)\b[^.!?\n]{0,80}?\bin ([a-z]+)\b/i.exec(
			text
		);
	const name = request?.[1]?.toLowerCase();
	if (!name) return;
	if (name === "english") return "en";
	return LANGUAGE_MENUS.flatMap((menu) => menu.languages).find(
		(l) => l.name.toLowerCase() === name
	)?.code;
}

function practiceLanguage(
	replyLang: string | null,
	lastUser: string,
	previous: string
) {
	const lang =
		replyLang ??
		requestedLanguage(lastUser) ??
		chatLanguage(lastUser) ??
		chatLanguage(previous);
	return lang && base(lang) !== "en" ? base(lang) : null;
}

export interface PracticeSelection {
	lang: string | null;
	pattern: string | null;
}

/** Freeze the actual prompt and its completion callback together. */
export function planPractice(
	replyLang: string | null,
	lastUser: string,
	previous = "",
	saved?: PracticeSelection
) {
	const lang = saved
		? saved.lang
		: practiceLanguage(replyLang, lastUser, previous);
	const grammar = lang ? grammarPlan(lang, saved?.pattern) : null;
	const items =
		lang && wordSource
			? dueItems(
					lang,
					wordSource.statuses,
					wordSource.review,
					Date.now() / 1000
				)
			: [];
	return {
		selection: { lang, pattern: grammar?.pattern ?? null },
		note: [lang ? practiceNote(lang, items) : "", grammar?.note]
			.filter(Boolean)
			.join("\n"),
		answered: grammar?.answered
	};
}
export function practiceFor(
	replyLang: string | null,
	lastUser: string,
	previous = ""
) {
	return planPractice(replyLang, lastUser, previous).note;
}
