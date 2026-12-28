import { lockSelectionToMessage } from "./annotations-stamp";
import { lineStartOffset, offChatDragLineY } from "./sel-geometry";

type Point = { x: number; y: number };

/** The caret at a screen point (WebKit and Chromium spell it
 * differently); null off text. */
const caretAt = (
	x: number,
	y: number
): { node: Node; offset: number } | null => {
	const doc = document as Document & {
		caretPositionFromPoint?: (
			x: number,
			y: number
		) => { offsetNode: Node; offset: number } | null;
	};
	if (typeof doc.caretPositionFromPoint === "function") {
		const pos = doc.caretPositionFromPoint(x, y);
		return pos ? { node: pos.offsetNode, offset: pos.offset } : null;
	}
	const range = document.caretRangeFromPoint?.(x, y);
	return range
		? { node: range.startContainer, offset: range.startOffset }
		: null;
};
/** The screen box of the line holding a caret (a collapsed
 * range has no box at some positions: measure a character). */
const caretLineBox = (node: Node, offset: number): DOMRect | null => {
	const range = document.createRange();
	try {
		range.setStart(node, offset);
		range.collapse(true);
		const box = range.getClientRects()[0];
		if (box && box.height > 0) return box;
		const len = node instanceof Text ? node.length : node.childNodes.length;
		if (offset < len) range.setEnd(node, offset + 1);
		else if (offset > 0) range.setStart(node, offset - 1);
		const near = range.getClientRects();
		const pick = offset < len ? near[0] : near[near.length - 1];
		return pick && pick.height > 0 ? pick : null;
	} catch {
		return null;
	}
};

/** Document order of two carets: negative when `a` is first. */
const caretOrder = (
	a: { node: Node; offset: number },
	b: { node: Node; offset: number }
): number => {
	const ra = document.createRange();
	ra.setStart(a.node, a.offset);
	const rb = document.createRange();
	rb.setStart(b.node, b.offset);
	return ra.compareBoundaryPoints(Range.START_TO_START, rb);
};

/** Each mounted workspace owns one mouse selection. A drag that begins
 * in prose stays in its original message. A drag from the margin starts
 * at the visible line it enters. Pointer travel needs no UI updates. */
export function createMessageDrag(
	articleOf: (node: Node | null) => Element | null
) {
	let downClient: Point | null = null;
	let lastMoveClient: Point | null = null;
	let origin: "message" | "margin" | null = null;
	// WebKit can silently re-anchor a drag in a neighboring message.
	// Once the pointer moves, temporarily disable selection outside
	// the starting article. A stationary click must leave it alone.
	let dragAnchorArticle: Element | null = null;
	/** The message a press in message text landed in. */
	let pressedArticle: Element | null = null;
	/** The message the drag belongs to, contained yet or not. */
	const dragArticle = (): Element | null => dragAnchorArticle ?? pressedArticle;
	const containDragTo = (article: Element | null): void => {
		if (dragAnchorArticle === article) return;
		for (const el of document.querySelectorAll("[data-drag-none]")) {
			if (el instanceof HTMLElement) {
				el.style.userSelect = "";
				el.style.removeProperty("-webkit-user-select");
			}
			el.removeAttribute("data-drag-none");
		}
		dragAnchorArticle?.removeAttribute("data-drag-anchor");
		dragAnchorArticle = article;
		if (!article) return;
		article.setAttribute("data-drag-anchor", "1");
		const scope = article.closest(".messages") ?? document;
		for (const prose of scope.querySelectorAll(
			'article[id^="msg-"]:not([data-drag-anchor]) .rendered'
		)) {
			if (prose instanceof HTMLElement) {
				prose.setAttribute("data-drag-none", "1");
				prose.style.userSelect = "none";
				prose.style.setProperty("-webkit-user-select", "none");
			}
		}
	};
	// Last in-article drag selection (nodes + offsets): WebKit folds
	// the whole drag when the focus crosses into unselectable
	// content (gaps, contained articles), collapsing mid-gesture.
	// While the button stays down and moving, that collapse is
	// never intent — put the last good selection back before paint
	// so the highlight freezes at the anchor article's edge instead
	// of vanishing. Clicks never move (>4px, the onMouseUp line),
	// so click-deselect still clears. Nodes are re-checked on every
	// restore (stream swaps detach them).
	let lastGoodDragRange: {
		an: Node;
		ao: number;
		fn: Node;
		fo: number;
	} | null = null;

	function moved(point: Point | null): boolean {
		return (
			!!downClient &&
			!!point &&
			Math.hypot(point.x - downClient.x, point.y - downClient.y) > 4
		);
	}
	const trackDragSelection = (live: Selection): void => {
		if (live.isCollapsed || live.rangeCount === 0) return;
		const anchorNode = live.anchorNode;
		const focusNode = live.focusNode;
		if (!anchorNode || !focusNode) return;
		const anchorArticle = articleOf(anchorNode);
		if (anchorArticle && anchorArticle === dragArticle()) {
			lastGoodDragRange = {
				an: anchorNode,
				ao: live.anchorOffset,
				fn: focusNode,
				fo: live.focusOffset
			};
		}
	};
	const restoreDragSelection = (live: Selection): boolean => {
		if (!live.isCollapsed) return false;
		if (!moved(lastMoveClient) || !lastGoodDragRange) return false;
		// Dragging home to the anchor point cancels: only resurrect
		// collapses stranded outside the anchor article.
		if (articleOf(live.anchorNode) === dragArticle()) return false;
		// Collapses inside the prompt or a control are that
		// gesture's business (editor selections), never the
		// message drag's.
		const collapsedEl =
			live.anchorNode instanceof Element
				? live.anchorNode
				: live.anchorNode?.parentElement;
		if (collapsedEl?.closest("input, textarea")) return false;
		const { an, ao, fn, fo } = lastGoodDragRange;
		if (!document.contains(an) || !document.contains(fn)) {
			lastGoodDragRange = null;
			return false;
		}
		try {
			live.setBaseAndExtent(an, ao, fn, fo);
			return true;
		} catch {
			return false;
		}
	};
	/**
	 * Where an off-chat drag over this message's text starts: the
	 * start of the visual line under the press (beside the text),
	 * else of the cursor's own line. Measured from layout: wrapped
	 * lines carry no newline. Null when layout can't say.
	 */
	const offChatLineStart = (
		focusNode: Node,
		focusOffset: number
	): { node: Node; offset: number } | null => {
		const focusEl =
			focusNode instanceof Element ? focusNode : focusNode.parentElement;
		const rendered = focusEl?.closest(".messages .rendered");
		if (!rendered) return null;
		const line = caretLineBox(focusNode, focusOffset);
		if (!line) return null;
		const text = rendered.getBoundingClientRect();
		const y = offChatDragLineY(
			downClient?.y ?? line.top,
			text.top,
			line.top,
			line.bottom
		);
		const start = caretAt(text.left + 1, y);
		return start && rendered.contains(start.node) ? start : null;
	};
	const clampOffChatDrag = (): void => {
		if (origin !== "margin") return;
		try {
			const live = window.getSelection();
			if (!live || live.rangeCount === 0) return;
			// Mid-drag engine collapse first (same restore as the
			// in-message path below): WebKit folds the drag when
			// the focus crosses unselectable content.
			restoreDragSelection(live);
			if (live.isCollapsed) return;
			const anchorNode = live.anchorNode;
			const focusNode = live.focusNode;
			if (!anchorNode || !focusNode) return;
			const anchorEl =
				anchorNode instanceof Element ? anchorNode : anchorNode.parentElement;
			const focusEl =
				focusNode instanceof Element ? focusNode : focusNode.parentElement;
			if (!focusEl?.closest(".messages .rendered")) return;
			// Anchors in the prompt or a control are their own
			// gesture (editor selections, button presses) — never
			// an off-chat message drag.
			if (anchorEl?.closest("input, textarea")) return;
			const anchor = { node: anchorNode, offset: live.anchorOffset };
			const focus = { node: focusNode, offset: live.focusOffset };
			const sameArticle =
				!!anchorEl?.closest(".messages .rendered") &&
				articleOf(anchorNode) === articleOf(focusNode);
			// First contact with message text anchors the drag: later
			// moves into other articles clamp at this article's edge
			// instead of flipping the anchor (see containDragTo).
			containDragTo(articleOf(focusNode));
			// A margin press has no text under it, so the engine seats
			// the anchor at some nearby selectable spot — often an
			// earlier paragraph. The drag starts where the press was
			// instead: the visual line beside it (or the cursor's
			// line), never above. Anchors on or after that line in
			// this message stay (a drag leftwards or down is real).
			const start = offChatLineStart(focusNode, live.focusOffset);
			if (start) {
				const keep =
					sameArticle &&
					caretOrder(anchor, start) >= 0 &&
					caretOrder(anchor, focus) <= 0;
				if (!keep && caretOrder(start, focus) <= 0)
					live.setBaseAndExtent(
						start.node,
						start.offset,
						focusNode,
						live.focusOffset
					);
				trackDragSelection(live);
				return;
			}
			// No layout to read (text-only fallback): newline lines.
			if (sameArticle) return;
			if (focusNode instanceof Text) {
				const text = focusNode.textContent ?? "";
				const lineStart = lineStartOffset(text, live.focusOffset);
				live.setBaseAndExtent(
					focusNode,
					lineStart,
					focusNode,
					live.focusOffset
				);
			}
			trackDragSelection(live);
		} catch {
			// Selection trimming is cosmetic: never break the drag.
		}
	};

	function begin(
		event: MouseEvent,
		guarded: boolean,
		androidUI: boolean
	): void {
		const target = event.target instanceof Element ? event.target : null;
		downClient =
			event.button === 0 ? { x: event.clientX, y: event.clientY } : null;
		const armed = !guarded && downClient !== null;
		origin = !armed
			? null
			: target?.closest(".messages .rendered")
				? "message"
				: "margin";
		lastGoodDragRange = null;
		pressedArticle = origin === "message" ? articleOf(target) : null;
		containDragTo(null);
		// Third press on: WebKit picks the whole paragraph on the
		// press, then the release swaps in the sentence (a paragraph
		// flash). Holding the press keeps the last pick; the release
		// picks from the point (onSelectEnd).
		if (origin === "message" && event.detail >= 3 && !androidUI)
			event.preventDefault();
	}
	function move(event: MouseEvent): void {
		if (!origin) return;
		lastMoveClient = { x: event.clientX, y: event.clientY };
		if (pressedArticle && moved(lastMoveClient)) containDragTo(pressedArticle);
		// Restore silent WebKit collapses before paint. The trim handler
		// covers collapses that fire selectionchange.
		const live = window.getSelection();
		if (live) {
			restoreDragSelection(live);
			trackDragSelection(live);
		}
	}

	/** True while a message drag owns the selection. Defer any UI that
	 * reacts to an ordinary selection change until the gesture ends. */
	function trim(): boolean {
		if (origin === "message") {
			const live = window.getSelection();
			if (live) {
				restoreDragSelection(live);
				trackDragSelection(live);
				lockSelectionToMessage(live, articleOf);
			}
			return true;
		}
		clampOffChatDrag();
		return false;
	}

	function clearContainment(): void {
		lastGoodDragRange = null;
		lastMoveClient = null;
		pressedArticle = null;
		containDragTo(null);
	}

	function release(event: MouseEvent): boolean {
		// WebKit can collapse the selection as a drag crosses a control.
		// Restore it before dropping containment on an in-chat release.
		const upTarget = event.target instanceof Element ? event.target : null;
		if (event.button !== 2 && upTarget?.closest(".messages")) {
			const liveUp = window.getSelection();
			if (liveUp) restoreDragSelection(liveUp);
		}
		origin = null;

		clearContainment();
		return moved({ x: event.clientX, y: event.clientY });
	}

	return { begin, move, trim, release, clearContainment };
}
