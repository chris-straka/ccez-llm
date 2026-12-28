import { wordBoundsAt } from "./reading";

/** Resolve words in rendered prose. Hover uses the browser caret alone.
 * A direct press also checks the glyphs at that point, since WebKit can
 * put the caret in a neighboring word or in the pronunciation above it. */
export function hoverWordRange(point: { x: number; y: number }): {
	word: string;
	node: Text;
	start: number;
	end: number;
} | null {
	let range: Range | null;
	try {
		range = document.caretRangeFromPoint(point.x, point.y);
	} catch {
		return null;
	}
	if (!range) return null;
	const node = range.startContainer;
	if (!(node instanceof Text)) return null;
	// Exclude the surrounding actions, menus and other interface text.
	if (!node.parentElement?.closest(".rendered, .news-card-title")) return null;
	const text = node.textContent ?? "";
	const bounds = wordBoundsAt(text, range.startOffset);
	if (!bounds) return null;
	const word = text.slice(bounds[0], bounds[1]);
	if (!word.trim()) return null;
	return { word, node, start: bounds[0], end: bounds[1] };
}

function hitsRect(rect: DOMRect, x: number, y: number): boolean {
	const pad = 2;
	return (
		x >= rect.left - pad &&
		x <= rect.right + pad &&
		y >= rect.top - pad &&
		y <= rect.bottom + pad
	);
}

// Base-text char under a point: aid readings (pinyin ruby,
// furigana .frb/.frt spans) split prose into elements, so the
// caret can land on a wrapper or on the reading itself.
// Readings never speak — resolve to the base char under the
// point instead.
function baseCharAtPoint(
	root: Element,
	x: number,
	y: number
): { node: Text; index: number } | null {
	try {
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		let n: Node | null = null;
		while ((n = walker.nextNode())) {
			const textNode = n as Text;
			if (textNode.parentElement?.closest("rt, rp, .frt")) continue;
			const text = textNode.textContent ?? "";
			if (text.length === 0) continue;
			const nodeRect = document.createRange();
			nodeRect.selectNodeContents(textNode);
			const bounds = nodeRect.getBoundingClientRect();
			if (
				x < bounds.left - 2 ||
				x > bounds.right + 2 ||
				y < bounds.top - 2 ||
				y > bounds.bottom + 2
			)
				continue;
			for (let i = 0; i < text.length; i++) {
				try {
					const char = document.createRange();
					char.setStart(textNode, i);
					char.setEnd(textNode, i + 1);
					const rect = char.getBoundingClientRect();
					if (rect.width === 0 && rect.height === 0) continue;
					if (hitsRect(rect, x, y)) return { node: textNode, index: i };
				} catch {
					continue;
				}
			}
		}
	} catch {
		return null;
	}
	return null;
}
/** CJK scripts whose double-click (and caret) boundaries round
engine-dependently: a click on 塔 can resolve the neighbor や. */
const CJK_WORD_RE =
	/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/** True when the live message selection's on-screen span covers
the point (same pad as rangeContainsPoint below): a right-click
with a highlight reads the highlight only when the click lands
inside it. WebKit word-selects on right-mousedown with its own
breaker (ルーブル beside a 館 click); Chromium leaves no
selection at all — so a highlight the click missed is the
engine's neighbor pick, never the user's, and the word under
the cursor wins instead. */
export function selectionHitsPoint(x: number, y: number): boolean {
	try {
		const live = window.getSelection();
		if (!live || live.rangeCount === 0 || live.isCollapsed) return false;
		return [...live.getRangeAt(0).getClientRects()].some((rect) =>
			hitsRect(rect, x, y)
		);
	} catch {
		return false;
	}
}
/** True when the point lands inside the node's [start, end) screen span. */
function rangeContainsPoint(
	node: Node,
	start: number,
	end: number,
	x: number,
	y: number
): boolean {
	try {
		const span = document.createRange();
		const length = node.textContent?.length ?? 0;
		span.setStart(node, Math.min(start, length));
		span.setEnd(node, Math.min(end, length));
		return [...span.getClientRects()].some((rect) => hitsRect(rect, x, y));
	} catch {
		return false;
	}
}

/**
 * Point-anchored CJK word range: candidate segments around the
 * caret, keeping the first whose on-screen rect actually
 * contains the point — the click, not the rounding, decides.
 * Null for non-CJK points (native selection stands).
 */
export function cjkWordRangeAtPoint(x: number, y: number): Range | null {
	return wordRangeAtPoint(x, y, true);
}

export function wordRangeAtPoint(
	x: number,
	y: number,
	cjkOnly: boolean
): Range | null {
	const at = document.elementFromPoint(x, y);
	const body = at instanceof Element ? at.closest(".messages .rendered") : null;
	if (!(body instanceof HTMLElement)) return null;
	const origins: Array<{ node: Text; offset: number }> = [];
	try {
		if (typeof document.caretRangeFromPoint === "function") {
			const pos = document.caretRangeFromPoint(x, y);
			const container = pos?.startContainer ?? null;
			if (
				container &&
				container.nodeType === Node.TEXT_NODE &&
				body.contains(container) &&
				!container.parentElement?.closest("rt, rp, .frt, [data-ann-badge]")
			) {
				origins.push({
					node: container as Text,
					offset: pos?.startOffset ?? 0
				});
			}
		}
	} catch {
		// Fall through to the per-char scan below.
	}
	const base = cjkOnly || !origins.length ? baseCharAtPoint(body, x, y) : null;
	if (base && base.node !== origins[0]?.node)
		origins.push({ node: base.node, offset: base.index });
	for (const origin of origins) {
		const text = origin.node.textContent ?? "";
		const offsets = [
			origin.offset,
			origin.offset - 1,
			origin.offset + 1
		].filter(
			(off, i, all) => off >= 0 && off <= text.length && all.indexOf(off) === i
		);
		for (const off of offsets) {
			const bounds = wordBoundsAt(text, off);
			if (!bounds) continue;
			const word = text.slice(bounds[0], bounds[1]);
			if (!word || (cjkOnly && !CJK_WORD_RE.test(word))) continue;
			if (rangeContainsPoint(origin.node, bounds[0], bounds[1], x, y)) {
				try {
					const range = document.createRange();
					range.setStart(origin.node, bounds[0]);
					range.setEnd(origin.node, bounds[1]);
					return range;
				} catch {
					continue;
				}
			}
		}
	}
	return null;
}

// Word under the cursor, or "" on open space / non-text.
export function wordUnderCursor(event: MouseEvent, body: Element): string {
	let node: Node | null = null;
	let offset = 0;
	try {
		if (typeof document.caretRangeFromPoint === "function") {
			const range = document.caretRangeFromPoint(event.clientX, event.clientY);
			node = range?.startContainer ?? null;
			offset = range?.startOffset ?? 0;
		}
	} catch {
		node = null;
	}
	// Element landing (ruby/span wrappers, split boundaries)
	// or a reading hit: resolve the base-text char under the
	// point. Readings (rt/rp/.frt) never count as text hits
	// either — the caret path below would speak the kana
	// instead of the kanji.
	if (
		!node ||
		node.nodeType !== Node.TEXT_NODE ||
		!body.contains(node) ||
		(node as Text).parentElement?.closest("rt, rp, .frt") !== null
	) {
		const hit = baseCharAtPoint(body, event.clientX, event.clientY);
		if (!hit) return "";
		node = hit.node;
		offset = hit.index;
	}
	const text = node.textContent ?? "";
	// Caret snapped past the text (open-space click resolving
	// to a node edge): only retry inside the char when the
	// point is actually over the text — far padding is message
	// space, not the edge word.
	if ((offset >= text.length || offset <= 0) && text.length > 0) {
		try {
			const edge = document.createRange();
			if (offset >= text.length) {
				edge.setStart(node, text.length - 1);
				edge.setEnd(node, text.length);
				if (event.clientX > edge.getBoundingClientRect().right + 2) return "";
			} else {
				edge.setStart(node, 0);
				edge.setEnd(node, 1);
				if (event.clientX < edge.getBoundingClientRect().left - 2) return "";
			}
		} catch {
			// Unmeasurable edge: fall through to the word retry.
		}
	}
	// Node-edge landings (a click on a glyph's far edge
	// resolving past it) retry inside the char. Segmented
	// bounds, not maximal-run expansion: an isolated CJK word
	// inside an unspaced run must resolve to itself (没有,
	// not the whole clause) — same segmentation the hover
	// path uses.
	const bounds = wordBoundsAt(text, offset);
	if (!bounds) return "";
	let word = text.slice(bounds[0], bounds[1]);
	// CJK boundary rounding is engine-dependent (a click on 塔
	// can resolve the neighbor や): when the raw pick is CJK
	// but its rect misses the point, retry the adjacent
	// offsets and keep the first pick containing it — other
	// scripts keep the raw pick untouched.
	if (
		word &&
		CJK_WORD_RE.test(word) &&
		!rangeContainsPoint(
			node,
			bounds[0],
			bounds[1],
			event.clientX,
			event.clientY
		)
	) {
		word = "";
		for (const off of [offset - 1, offset + 1]) {
			if (off < 0 || off > text.length) continue;
			const retry = wordBoundsAt(text, off);
			if (!retry) continue;
			const candidate = text.slice(retry[0], retry[1]);
			if (!candidate || !CJK_WORD_RE.test(candidate)) continue;
			if (
				rangeContainsPoint(
					node,
					retry[0],
					retry[1],
					event.clientX,
					event.clientY
				)
			) {
				word = candidate;
				break;
			}
		}
	}
	return word;
}
