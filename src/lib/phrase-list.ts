import { isWordQuote } from "./word-card";

/** At most this many words: past it the quote is a clause, not a phrase. */
const MAX_WORDS = 6;

/**
 * A short phrase the star can save, two to six words with no
 * sentence punctuation inside.
 */
export function canStarQuote(quote: string): boolean {
	const q = quote.trim();
	if (isWordQuote(q)) return true;
	if (!q || q.length > 80) return false;
	const inner = q.replace(/^\p{P}+|\p{P}+$/gu, "");
	if (/[.!?;:。！？；：]/u.test(inner)) return false;
	const words = inner.split(/\s+/u).filter(Boolean);
	return words.length >= 2 && words.length <= MAX_WORDS;
}
