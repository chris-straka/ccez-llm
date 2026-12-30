/**
 * Quote matching: locating a quote in rendered text nodes, occurrence
 * counting, and quote-to-message routing. Split out of annotations.ts
 * (section C); matching folds case, typographic punctuation, and
 * tashkeel/bidi marks so rendered text matches stored quotes.
 */
import type { ChatMsgId } from "./chat";
import type { AnnotationId } from "./annotations";
import { isWordChar } from "./sel-geometry";

/**
 * Single-character typographic folds so quotes match across markdown
 * reshaping (straight quotes typed by the user vs curly quotes rendered).
 * Same-length replacements keep node offsets aligned.
 */
const TYPO_FOLD: Record<string, string> = {
	"“": '"',
	"”": '"',
	"‘": "'",
	"’": "'",
	"–": "-",
	"—": "-",
	"…": "."
};

function foldChar(ch: string): string {
	return TYPO_FOLD[ch] ?? ch;
}

/**
 * Arabic vocalization marks (tashkeel/harakat): FATHATAN..SUKUN, superscript
 * ALEF, and the extended Arabic diacritic blocks. A quote taken while the
 * aid is pinned carries them; the bare body (or vice versa) does not.
 */
const TASHKEEL_RE =
	/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7-\u06E8\u06EA-\u06ED]/;

/** Strip ALL whitespace for matching: selections and DOM text nodes routinely
 * disagree on newlines/indentation (full-paragraph and multi-line quotes).
 * Tashkeel strips too, so markers anchor to the base text and survive the
 * aid toggle either way (annotated vocalized, viewed bare, or the reverse).
 * Same-length typo folds keep node offsets aligned; stripped marks simply
 * map both sides onto the same base offsets. */
function stripForMatch(text: string): { stripped: string; offsets: number[] } {
	let stripped = "";
	const offsets: number[] = [];
	for (let i = 0; i < text.length; i++) {
		const ch = foldChar(text[i] ?? "");
		if (/\s/.test(ch) || TASHKEEL_RE.test(ch)) continue;
		offsets.push(i);
		stripped += ch;
	}
	return { stripped, offsets };
}

export interface QuoteLocation {
	startNode: number;
	startOffset: number;
	endNode: number;
	/** Exclusive end offset within endNode. */
	endOffset: number;
}

/**
 * Locate a quote across rendered text nodes (pure: takes node texts, no DOM).
 * Whitespace-insensitive on both sides, so quotes spanning element
 * boundaries, block breaks, or reshaped punctuation still match. Returns null
 * when the quote isn't contained in these nodes (e.g. cross-message
 * selections stay review-only). `occurrence` picks among repeats: the
 * nth full, non-overlapping match (0-based). Annotating the last "c" in
 * "ccc" stores occurrence 2 at creation, so the badge lands where the
 * selection was instead of always the first "c". Missing occurrences
 * fall back to the first match — same as before.
 */
export function locateQuote(
	nodeTexts: string[],
	quote: string,
	occurrence = 0
): QuoteLocation | null {
	const q = stripForMatch(quote);
	if (!q.stripped) return null;
	let hay = "";
	const map: { node: number; offset: number }[] = [];
	nodeTexts.forEach((text, node) => {
		const s = stripForMatch(text);
		for (let i = 0; i < s.stripped.length; i++) {
			const offset = s.offsets[i];
			const ch = s.stripped[i];
			if (offset === undefined || ch === undefined) continue;
			map.push({ node, offset });
			hay += ch;
		}
	});
	let at = -1;
	let from = 0;
	for (let seen = 0; seen <= occurrence; seen++) {
		at = hay.indexOf(q.stripped, from);
		if (at === -1) break;
		from = at + q.stripped.length;
	}
	if (at === -1) {
		// Asked past the end (edited text): first match, like before.
		at = hay.indexOf(q.stripped);
		if (at === -1) return null;
	}
	const first = map[at];
	const last = map[at + q.stripped.length - 1];
	if (!first || !last) return null;
	return {
		startNode: first.node,
		startOffset: first.offset,
		endNode: last.node,
		endOffset: last.offset + 1
	};
}

/**
 * Every place an annotated quote repeats, for repeat ink: the matches
 * at or after the annotated one (`from`, an occurrence index counted
 * like locateQuote's, so the annotation itself is the first hit), plus
 * case-folded matches past it (Haus after haus). Spaced scripts repeat
 * as whole words only (art never inks start), spaceless ones anywhere.
 * Non-overlapping, in document order. Pure: node texts in.
 */
export function locateQuoteRepeats(
	nodeTexts: string[],
	quote: string,
	from = 0
): QuoteLocation[] {
	const q = stripForMatch(quote).stripped;
	if (!q || !/[\p{L}\p{N}]/u.test(q)) return [];
	let hay = "";
	const map: { node: number; offset: number }[] = [];
	nodeTexts.forEach((text, node) => {
		const s = stripForMatch(text);
		for (let i = 0; i < s.stripped.length; i++) {
			const offset = s.offsets[i];
			const ch = s.stripped[i];
			if (offset === undefined || ch === undefined) continue;
			map.push({ node, offset });
			hay += ch;
		}
	});
	// The annotated match anchors the run; an overrun anchors at the
	// first match, like locateQuote.
	let start = -1;
	for (let seen = 0, at = 0; seen <= from; seen++) {
		const hit = hay.indexOf(q, at);
		if (hit === -1) break;
		start = hit;
		at = hit + q.length;
	}
	if (start === -1) start = hay.indexOf(q);
	// Case folding only where it keeps offsets (İ grows when lowered).
	const lower = hay.toLowerCase();
	const lq = q.toLowerCase();
	const folded = lower.length === hay.length && lq.length === q.length;
	const search = folded ? lower : hay;
	const needle = folded ? lq : q;
	if (start === -1 && folded) start = search.indexOf(needle);
	if (start === -1) return [];
	const charAt = (node: number, offset: number): string =>
		nodeTexts[node]?.[offset] ?? "";
	const wordEdge = (inside: string, outside: string): boolean =>
		!isWordChar(inside) || !isWordChar(outside);
	const out: QuoteLocation[] = [];
	for (let at = search.indexOf(needle, start); at !== -1;) {
		const first = map[at];
		const last = map[at + needle.length - 1];
		if (!first || !last) break;
		// The annotated match itself always counts (art picked inside
		// start); repeats need whole words.
		const whole =
			at === start ||
			(wordEdge(
				charAt(first.node, first.offset),
				charAt(first.node, first.offset - 1)
			) &&
				wordEdge(
					charAt(last.node, last.offset),
					charAt(last.node, last.offset + 1)
				));
		if (whole) {
			out.push({
				startNode: first.node,
				startOffset: first.offset,
				endNode: last.node,
				endOffset: last.offset + 1
			});
			at = search.indexOf(needle, at + needle.length);
		} else at = search.indexOf(needle, at + 1);
	}
	return out;
}

const selectionNotice =
	"The selected occurrence is inside 【】. Omit the markers in your answer.\n";

function selectedContext(text: string, start: number, end: number): string {
	// Reserve the selection delimiters for this occurrence in the prompt.
	// Headings and examples in the original can contain the same brackets.
	const surrounding = (s: string) =>
		s.replaceAll("【", "〔").replaceAll("】", "〕");
	return (
		selectionNotice +
		(
			surrounding(text.slice(0, start)) +
			"【" +
			text.slice(start, end) +
			"】" +
			surrounding(text.slice(end))
		).trim()
	);
}

/** A star sends at most one sentence, clipped around the tapped occurrence. */
export function learningContext(context: string, quote: string) {
	const marked = context.startsWith(selectionNotice);
	const raw = marked ? context.slice(selectionNotice.length) : context;
	const term = quote.trim();
	const at = marked ? raw.indexOf("【") : raw.indexOf(term);
	if (!term || at < 0) return;
	if (!marked && raw.indexOf(term, at + term.length) !== -1) return;
	const text = marked ? raw.replace("【", "").replace("】", "") : raw;
	if (marked && raw.slice(at + 1, raw.indexOf("】")) !== term) return;
	if (!text.startsWith(term, at) || Array.from(term).length > 100) return;
	const limit = 360;
	const room = limit - term.length;
	const stop = /[.!?。！？…\r\n؟।]/u;
	const end = at + term.length;
	let left = at;
	let right = end;
	while (left > 0 && at - left < room && !stop.test(text[left - 1]!)) left--;
	while (right < text.length && right - end < room) {
		const c = text[right++]!;
		if (stop.test(c)) break;
	}
	// Share the budget, borrowing unused space from a short side. Keep
	// offsets in UTF-16 and never split a surrogate pair at either edge.
	const keepLeft = Math.max(Math.floor(room / 2), room - (right - end));
	left = Math.max(left, at - keepLeft);
	right = Math.min(right, left + limit);
	if (/[\uDC00-\uDFFF]/u.test(text[left]!)) left++;
	if (/[\uD800-\uDBFF]/u.test(text[right - 1]!)) right--;
	const prefix = text.slice(left, at).trimStart();
	return {
		term,
		sentence: prefix + term + text.slice(end, right).trimEnd(),
		start: prefix.length
	};
}

/** Preserve the occurrence chosen by paragraphForQuote even when a long
 * paragraph must be shortened for the grammar request. */
export function studyContext(context: string, quote: string) {
	const marked = context.startsWith(selectionNotice);
	const text = marked ? context.slice(selectionNotice.length) : context;
	const at = marked
		? text.indexOf("【")
		: locateQuote([text], quote)?.startOffset;
	if (at === undefined || at < 0) return "";
	const start = Math.max(0, at - 125);
	return text.slice(start, start + 400);
}

/**
 * Paragraph holding a quote: the annotation answer's original
 * context. Blank-line paragraphs split prose; a quote spanning the
 * split (or missing) falls back to the quote itself, never the whole
 * message — the request stays small either way.
 */
export function paragraphForQuote(
	text: string,
	quote: string,
	occurrence = 0,
	mode: "plain" | "prompt" = "plain"
): string {
	const clean = quote.trim();
	if (!clean) return "";
	// Occurrence-aware like locateQuote: a quote living in two
	// paragraphs (Japanese 旅行 and Chinese 旅行 in one reply)
	// resolves to the paragraph holding its nth match, so speech
	// and readings inherit the right language. Counting uses the
	// same stripped matching, and an overrun falls back to the
	// first match — the old behavior.
	const q = stripForMatch(clean).stripped;
	if (!q) return "";
	let seen = 0;
	let first = "";
	for (const para of text.split(/\n\s*\n/)) {
		const { stripped: hay, offsets } = stripForMatch(para);
		if (!hay.includes(q)) continue;
		if (!first) first = para.trim();
		let from = 0;
		for (;;) {
			const at = hay.indexOf(q, from);
			if (at === -1) break;
			if (seen === occurrence) {
				// Keep display and speech clean. Prompts and their prefetch keys
				// must distinguish two taps within the same paragraph.
				if (mode === "prompt" && (from > 0 || hay.includes(q, at + q.length))) {
					const start = offsets[at]!;
					let end = offsets[at + q.length - 1]! + 1;
					while (TASHKEEL_RE.test(para[end] ?? "")) end++;
					return selectedContext(para, start, end);
				}
				return para.trim();
			}
			seen++;
			from = at + q.length;
		}
	}
	return first || clean;
}

/**
 * Owner of a baked quote: first message (not the sender — its baked
 * block quotes it too, so including it lands every jump on the sender)
 * whose content holds the quote, badge-matching rules included.
 * Null when the quote was edited away everywhere: the caller falls
 * back to the sending message.
 */
export function findQuotedMessage(
	messages: { id: ChatMsgId; content: string }[],
	senderId: ChatMsgId,
	quote: string
): ChatMsgId | null {
	const hit = messages.find(
		(m) => m.id !== senderId && locateQuote([m.content], quote) !== null
	);
	return hit?.id ?? null;
}

/**
 * Sent-annotation landing target: a still-live annotation jumps to
 * the badge, a quote surviving in its owner's text jumps there, an
 * everywhere-edited quote falls back to the sending message, and a
 * sender edited away too reports gone. Pure (lists in, target out)
 * so the component shell only performs the landing.
 */
export type SentRefTarget =
	| { kind: "live"; id: AnnotationId; messageId: ChatMsgId }
	| { kind: "quoted"; messageId: ChatMsgId }
	| { kind: "sender"; index: number }
	| { kind: "gone" };

export function resolveSentRefTarget(
	live: { id: AnnotationId; messageId?: ChatMsgId; quote: string }[],
	messages: { id: ChatMsgId; content: string }[],
	messageId: ChatMsgId,
	quote: string
): SentRefTarget {
	const hit = live.find((a) => a.messageId === messageId && a.quote === quote);
	if (hit) return { kind: "live", id: hit.id, messageId };
	const quotedId = findQuotedMessage(messages, messageId, quote);
	if (quotedId) return { kind: "quoted", messageId: quotedId };
	const index = messages.findIndex((m) => m.id === messageId);
	return index < 0 ? { kind: "gone" } : { kind: "sender", index };
}

/**
 * Which occurrence of a quote holds a node position: counts full,
 * non-overlapping occurrences of the stripped quote in the stripped
 * haystack and returns the index of the one containing the stripped
 * offset of (`nodeIndex`, `nodeOffset`). Positions between matches —
 * or anything unresolvable — return 0, the historical behavior.
 * Pure (strings in, index out) so it unit-tests without a DOM.
 */
export function occurrenceAtPosition(
	nodeTexts: string[],
	quote: string,
	nodeIndex: number,
	nodeOffset: number
): number {
	const q = stripForMatch(quote);
	if (!q.stripped) return 0;
	let hay = "";
	let pos = -1;
	nodeTexts.forEach((text, node) => {
		const s = stripForMatch(text);
		for (let i = 0; i < s.stripped.length; i++) {
			const offset = s.offsets[i];
			if (offset === undefined) continue;
			if (node === nodeIndex && offset >= nodeOffset && pos === -1) {
				pos = hay.length;
			}
			hay += s.stripped[i];
		}
		if (node === nodeIndex && pos === -1) {
			// Offset past the node's last kept char (end of text):
			// the position sits at whatever the haystack holds now.
			pos = hay.length;
		}
	});
	if (pos === -1) return 0;
	const starts: number[] = [];
	let from = 0;
	for (;;) {
		const at = hay.indexOf(q.stripped, from);
		if (at === -1) break;
		starts.push(at);
		from = at + q.stripped.length;
	}
	for (let i = 0; i < starts.length; i++) {
		const at = starts[i];
		if (at !== undefined && at <= pos && pos < at + q.stripped.length) return i;
	}
	return 0;
}
