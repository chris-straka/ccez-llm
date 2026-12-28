/** Measure the live selection or find its original text again after focus moves. */
import type { ChatMsg, ChatMsgId } from "./chat";
import {
	readingPanelPlacement,
	clampPanelCenterX,
	spreadPanelCenters,
	panelCenterMoved
} from "./sel-geometry";
import {
	shrinkPanelToContent,
	selectionSlices,
	spanRect,
	scopePlainOffset,
	scopePlainText
} from "./selTint";
import { locateQuote } from "./quote-match";
import { quoteTextNodes } from "./annotations-stamp";
import { quoteStartForContext } from "./reading";

/**
 * Center the readings panel on its highlight. CSS handles the first
 * placement before the width is known. On subsequent frames, use
 * the measured width to keep panels near either edge on screen.
 * Index 0 is the single panel or the first of the furigana groups.
 */
export function panelXY(
	rect: {
		left: number;
		top: number;
		bottom: number;
		width: number;
		height: number;
	},
	index?: number
): {
	x: number;
	y: number;
	above: boolean;
} {
	const placed = readingPanelPlacement({
		rect,
		viewportWidth: window.innerWidth,
		viewportHeight: window.innerHeight
	});
	if (index === undefined) return placed;
	const node = document.querySelectorAll(".sel-pinyin")[index];
	const w = node instanceof HTMLElement ? node.offsetWidth : 0;
	if (w === 0) return placed;
	return { ...placed, x: clampPanelCenterX(placed.x, w, window.innerWidth) };
}

/** Nudge every readings panel back inside by its true width
(the placement pass only knows the highlight center): same
correction the controller runs for the flat panel, mapped by
order — at settle the nodes ARE the panels in order (the flat
panel is null while groups are up, and vice versa). A
mismatch skips instead of shuffling panels. */
export function correctPanelWidths(
	current: { x: number; y: number }[],
	apply: (xs: number[]) => void
): void {
	requestAnimationFrame(() => {
		const nodes = [...document.querySelectorAll(".sel-pinyin")];
		if (nodes.length !== current.length) return;
		const sized = current.map((panel, i) => {
			const node = nodes[i];
			if (!(node instanceof HTMLElement)) return { ...panel, w: 0 };
			// Narrow scrunched glass to its longest line first:
			// the clamp below then guards text, not empty slab.
			const w = shrinkPanelToContent(node);
			if (w === 0) return { ...panel, w: 0 };
			return {
				x: clampPanelCenterX(panel.x, w, window.innerWidth),
				y: panel.y,
				w
			};
		});
		// Neighbouring kanji groups on one line centre their
		// panels a glyph apart: spread the row so the readings
		// sit side by side instead of over each other.
		const spread = spreadPanelCenters(sized, window.innerWidth);
		let moved = false;
		const xs = current.map((panel, i) => {
			const x = sized[i]?.w ? (spread[i] ?? panel.x) : panel.x;
			if (panelCenterMoved(x, panel.x)) moved = true;
			return x;
		});
		if (moved) apply(xs);
	});
}

/**
 * Live Range for a quote re-located in its rendered message: panel
 * placement and scroll re-anchoring measure per-group spans off
 * this when the highlight itself is gone (focus collapse, DOM
 * surgery) — every group keeps its own screen span instead of
 * stacking on one rect. Null when the quote is gone.
 */
export function rangeForQuote(
	messages: readonly Pick<ChatMsg, "id">[],
	messageId: ChatMsgId,
	quote: string,
	at = 0
): Range | null {
	const index = messages.findIndex((m) => m.id === messageId);
	if (index === -1) return null;
	const root = document.querySelector(`article#msg-${index} .rendered`);
	if (!(root instanceof HTMLElement)) return null;
	const nodes = quoteTextNodes(root);
	const loc = locateQuote(
		nodes.map((n) => n.textContent ?? ""),
		quote,
		at
	);
	if (!loc) return null;
	const startNode = nodes[loc.startNode];
	const endNode = nodes[loc.endNode];
	if (!startNode || !endNode) return null;
	try {
		const range = document.createRange();
		range.setStart(startNode, Math.min(loc.startOffset, startNode.length));
		range.setEnd(endNode, Math.min(loc.endOffset, endNode.length));
		return range;
	} catch {
		return null;
	}
}

/**
 * Screen rect for a quote-relative span (a furigana group's slice
 * of its quote): scroll re-anchoring keeps every panel on its own
 * kanji instead of stacking the quote's single rect. First match
 * when the span resolves nowhere (the historical repeat rule).
 */
export function rectForQuoteSpan(
	messages: readonly Pick<ChatMsg, "id">[],
	messageId: ChatMsgId,
	quote: string,
	at: number,
	start = 0,
	end = quote.length
): DOMRect | null {
	const range = rangeForQuote(messages, messageId, quote, at);
	if (!range) return null;
	try {
		const slices = selectionSlices(range);
		const rect = slices ? spanRect(slices, start, end) : null;
		range.detach();
		return rect;
	} catch {
		return null;
	}
}

export function selectedQuoteStart(
	plain: string,
	quote: string
): number | null {
	// Slice the selected instance, not the first: a repeated word
	// (夜 picked from 夜間…夜) reads its own span's tokens, like
	// speech does. Unresolvable keeps the historical first match.
	let qStart: number | null = null;
	try {
		const liveSel = window.getSelection();
		const anchor =
			liveSel?.anchorNode instanceof Element
				? liveSel.anchorNode
				: liveSel?.anchorNode?.parentElement;
		const block = anchor?.closest("p, li");
		if (block && liveSel && liveSel.rangeCount > 0) {
			const range = liveSel.getRangeAt(0);
			// Chrome-free text and offset (badge digits, ruby): the
			// left context must match the converted sentence.
			const at = scopePlainOffset(
				block,
				range.startContainer,
				range.startOffset
			);
			const blockText = scopePlainText(block);
			if (at >= 0)
				qStart = quoteStartForContext(
					plain,
					quote,
					blockText.slice(Math.max(0, at - 24), at)
				);
		}
	} catch {
		// Document moved under the highlight: first match below.
	}

	return qStart;
}
