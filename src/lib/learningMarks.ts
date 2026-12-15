/**
 * Learning words underlined in replies, and reading as review (owner,
 * 2026-11-13: weak spots, step 2). A finished reply's words are matched
 * to their headwords (the words server's POST /headwords, the one
 * headword every app saves under) and the ones the owner is learning are
 * underlined in their own colour, as in his other apps. Each one in a
 * reply counts as seen once (POST /review/seen, a pass when the word is
 * due: the server decides); a tap on one counts as a miss, and no pass
 * follows for it in that reply. Offline the saved spellings still match.
 */

import { wordLanguage } from "./wordList.svelte";
import { wordSource } from "./weakSpots";

/** Learning spellings in this reply, reported under their saved headword. */
export async function learningIn(
	text: string,
	lang: string
): Promise<Map<string, string>> {
	const out = new Map<string, string>();
	if (!wordSource) return out;
	for (const { word, head, status } of await wordSource.replyForms(
		text,
		lang,
		true
	))
		if (status === "learning") out.set(word, head);
	return out;
}

/**
 * Replies seen streaming this session (message id): only these count as
 * read when they settle. Old replies redrawn on opening the app don't
 * (they'd flood the schedule), and the body that streamed isn't always
 * the one that shows the settled reply.
 */
const streamed = new Set<string>();

export function markStreaming(messageId: string): void {
	streamed.add(messageId);
}

export function wasStreamed(messageId: string): boolean {
	return streamed.has(messageId);
}

/** Replies already counted (message id), and words tapped in each. */
const counted = new Set<string>();
const tapped = new Set<string>();

/** A reply's Learning words went by: a pass for each not tapped, once per reply. */
export function readThrough(
	messageId: string,
	lang: string,
	headsSeen: Iterable<string>
): void {
	if (counted.has(messageId)) return;
	counted.add(messageId);
	const words = [...new Set(headsSeen)].filter(
		(h) => !tapped.has(`${messageId}|${h.toLowerCase()}`)
	);
	wordSource?.report(lang, words, false);
}

/** A Learning word in a reply was tapped: a miss, and no pass for it in that reply. */
export function tappedWord(
	messageId: string,
	lang: string,
	head: string
): void {
	const k = `${messageId}|${head.toLowerCase()}`;
	if (tapped.has(k)) return;
	tapped.add(k);
	wordSource?.report(lang, [head], true);
}

/**
 * Wraps the Learning words in `root`'s text in `<span class="ccez-learning">`
 * (code, ruby readings and links left alone). Idempotent: already wrapped
 * text is skipped.
 */
export function stampLearning(
	root: HTMLElement,
	forms: Map<string, string>,
	lang: string
): void {
	// A new sync can move a Learning word to Known while its reply is open.
	const heads = new Set(forms.values());
	for (const span of root.querySelectorAll(".ccez-learning[data-head]")) {
		if (!heads.has(span.getAttribute("data-head")!))
			span.replaceWith(...span.childNodes);
	}
	if (!forms.size) return;
	const cjk = /^(zh|ja|ko)/.test(wordLanguage(lang));
	const list = [...forms.keys()]
		.sort((a, b) => b.length - a.length)
		.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
	const pattern = cjk
		? `(${list.join("|")})`
		: `(?<![\\p{L}\\p{M}])(${list.join("|")})(?![\\p{L}\\p{M}])`;
	const re = new RegExp(pattern, "giu");
	const walker = root.ownerDocument.createTreeWalker(
		root,
		NodeFilter.SHOW_TEXT,
		{
			acceptNode: (n) =>
				n.parentElement?.closest(
					"pre, code, rt, rp, a, button, .ccez-code, .ccez-learning, textarea"
				)
					? NodeFilter.FILTER_REJECT
					: NodeFilter.FILTER_ACCEPT
		}
	);
	const nodes: Text[] = [];
	for (let n = walker.nextNode(); n; n = walker.nextNode())
		nodes.push(n as Text);
	const lower = new Map([...forms].map(([k, v]) => [k.toLowerCase(), v]));
	for (const node of nodes) {
		const text = node.data;
		re.lastIndex = 0;
		if (!re.test(text)) continue;
		re.lastIndex = 0;
		const frag = root.ownerDocument.createDocumentFragment();
		let at = 0;
		for (const m of text.matchAll(re)) {
			const i = m.index ?? 0;
			if (i > at) frag.append(text.slice(at, i));
			const span = root.ownerDocument.createElement("span");
			span.className = "ccez-learning";
			span.dataset.head = lower.get(m[0].toLowerCase()) ?? m[0];
			span.textContent = m[0];
			frag.append(span);
			at = i + m[0].length;
		}
		if (at < text.length) frag.append(text.slice(at));
		node.replaceWith(frag);
	}
}
