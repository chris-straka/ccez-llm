/**
 * Annotation-pill save/cancel decisions for +page.svelte.
 *
 * The fade timer, pin storage, focus effects, and every state mutation
 * stay in the component: only the submit/cancel matrix moves here, so
 * the pending-vs-fresh-vs-existing branches are unit-tested instead of
 * re-verified by ear. Bodies keep their liveness guards
 * (`!annPop || annPopClosing`) and fall through unchanged.
 */
import { placeAnnPopX } from "$lib/sel-geometry";

export type AnnPopSaveKind = "commit-pending" | "save-edit";

/**
 * Submit writes a pending annotation or edits the saved comment of an
 * existing one. The pop id decides: a pop still addressing its pending
 * annotation commits it.
 */
export function annPopSaveKind(
	popId: string,
	pendingId: string | null
): AnnPopSaveKind {
	return pendingId !== null && popId === pendingId
		? "commit-pending"
		: "save-edit";
}

export type AnnPopCancelKind =
	"drop-pending" | "delete-fresh" | "keep-existing";

/**
 * Cancel means "as it was", checked in handler order: a never-submitted
 * pending annotation never existed (drop it); a fresh one goes no matter
 * what was typed; an existing one keeps its saved comment (nothing is
 * written until Save).
 */
export function annPopCancelKind(
	popId: string,
	fresh: boolean,
	pendingId: string | null
): AnnPopCancelKind {
	if (pendingId !== null && popId === pendingId) return "drop-pending";
	if (fresh) return "delete-fresh";
	return "keep-existing";
}

/**
 * Clicking off the pill: an empty draft cancels (no ghost empty
 * annotations), a typed draft still saves — typed comments are never
 * silently dropped. Enter with no text is the way to file an empty one.
 */
export function annPopBlurAction(draft: string): "cancel" | "save" {
	return draft.trim() === "" ? "cancel" : "save";
}

/**
 * Wash ownership for the open pill: the wash releases the moment the
 * pill starts closing (save or cancel), not 160ms later when it
 * unmounts — the fade then starts at the click, so filing never holds
 * a full-bright wash through the pill fade before clearing it.
 */
export function pillWashId(
	pop: { id: string } | null,
	closing: boolean
): string | null {
	return pop && !closing ? pop.id : null;
}

/**
 * Popover width in px (16px root): every orange popup — card and
 * creation pill alike — runs 90% of the chat column (see .ann-pop),
 * so wide columns earn wide popups instead of a fixed 32rem cap.
 * The column already widens with huge type, so no separate font
 * term: the viewport clamp keeps narrow phones inside the screen.
 */
export function annPopWidth(facts: {
	chatWidthRem: number;
	viewportWidth: number;
}): number {
	return Math.min(facts.chatWidthRem * 0.9 * 16, facts.viewportWidth - 16);
}

/** Creation fields grow rightward, retaining their widest size until reopened. */
export function annComposerWidth(facts: {
	fontPx: number;
	viewportWidth: number;
	contentWidth?: number;
	chromeWidth?: number;
	previousWidth?: number;
	android?: boolean;
}): number {
	const available = Math.max(1, facts.viewportWidth - 16);
	if (facts.android || available <= 18 * facts.fontPx) return available;
	return Math.min(
		available,
		30 * facts.fontPx,
		Math.max(
			18 * facts.fontPx,
			facts.previousWidth ?? 0,
			(facts.contentWidth ?? 0) + (facts.chromeWidth ?? 0)
		)
	);
}

/**
 * Edit-card placement from a badge anchor: centered over the anchor,
 * clamped inside the viewport; drops above the anchor when the card
 * would run past the bottom edge. The height is measured post-mount,
 * never estimated: a fixed estimate overshoots short cards (daylight
 * above bottom badges) and collapses to the top whenever the keyboard
 * shortens the viewport. Narrow viewports clamp first or x goes
 * negative and the popover runs off-screen.
 */
export function placeAnnCard(facts: {
	anchorX: number;
	anchorY: number;
	width: number;
	viewportWidth: number;
	viewportHeight: number;
	cardHeight: number;
}): { x: number; y: number } {
	const x = Math.min(
		Math.max(8, facts.anchorX - facts.width / 2),
		facts.viewportWidth - facts.width - 8
	);
	const height = Math.max(1, Math.ceil(facts.cardHeight));
	let y = facts.anchorY + 8;
	if (y + height > facts.viewportHeight - 8)
		y = Math.max(8, facts.anchorY - height - 8);
	return { x, y };
}

/**
 * Answer-card placement from the quote rect: always below the
 * highlight with the create pill's em-scaled gap —
 * never flipped above, never covering the word. When the bottom
 * edge would clip, the page scrolls the thread to make room
 * instead (the card stays glued to its quote). Pure.
 */
export function placeAnnAnswer(facts: {
	viewportWidth: number;
	menuX: number;
	highlightLeft: number;
	highlightWidth: number;
	highlightBottom: number;
	width: number;
	fontScale: number;
}): { x: number; y: number } {
	const gap = Math.max(2, Math.round(2 + (facts.fontScale - 1) * 12));
	return {
		x: placeAnnPopX({
			cursorX: facts.menuX,
			highlightLeft: facts.highlightLeft,
			highlightWidth: facts.highlightWidth,
			popWidth: facts.width,
			viewportWidth: facts.viewportWidth
		}),
		// Floored: a fractional highlight bottom would leave the
		// card a subpixel past the viewport edge after scrolling.
		y: Math.floor(facts.highlightBottom + gap)
	};
}

/** Creation fields start beneath the quote's left edge, clamped to fit. */
export function placeAnnComposer(facts: {
	android: boolean;
	viewportWidth: number;
	viewportHeight: number;
	width: number;
	menuX: number;
	highlightLeft: number;
	highlightWidth: number;
	highlightTop: number;
	highlightBottom: number;
	fontScale: number;
}): { x: number; y: number } {
	if (facts.android) {
		return {
			x: Math.max(8, (facts.viewportWidth - facts.width) / 2),
			y: Math.max(8, facts.viewportHeight * 0.12)
		};
	}
	// A breath at 1x, half a line more per extra scale: the pill
	// clears descenders at any size without drifting away at 1x.
	const gap = Math.max(2, Math.round(2 + (facts.fontScale - 1) * 12));
	// Fresh-pill first line plus chrome: ~22px per scale step.
	const estH = Math.round(22 * Math.max(1, facts.fontScale) + 18);
	const below = facts.highlightBottom + gap;
	const y =
		below + estH <= facts.viewportHeight - 8
			? below
			: Math.max(8, facts.highlightTop - gap - estH);
	return {
		x: Math.max(
			8,
			Math.min(facts.highlightLeft, facts.viewportWidth - facts.width - 8)
		),
		y
	};
}

/** Viewport rect of an annotated quote (a DOMRect's edges). */
export interface AnchorRect {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

export interface AnswerPlacement {
	x: number;
	y: number;
	side: "below" | "above";
	/** Card height cap (px): the body scrolls past it. */
	maxHeight: number;
	/** Tail center, px from the card's left edge. */
	tailX: number;
}

/**
 * Answer-popover placement from the quote rect and the card's measured
 * size: below the word when the whole card fits there, above when it
 * fits there instead, otherwise on the roomier side with its height
 * capped to that side (the body scrolls). Never covers the word or its
 * badge (`clearTop` is the badge's top) and never needs the page to
 * scroll. Centered on the word (on the pointer inside wide quotes),
 * clamped inside the viewport; the tail points back at that x. The
 * card's button row hangs outside it on the far side from the word
 * (`outside`, px), so that side's room shrinks by it. With `home`, the
 * side and height cap come from the word's spot at open, so a scroll
 * never flips the card or changes how much of it shows.
 */
export function placeAnswerPopover(facts: {
	anchor: AnchorRect;
	/** Top edge to keep clear above the quote (its badge). */
	clearTop: number;
	pointX: number;
	cardWidth: number;
	cardHeight: number;
	viewportWidth: number;
	viewportHeight: number;
	/** Word-to-tail-tip breath (px). */
	gap: number;
	/** Tail depth past the card edge (px). */
	tail: number;
	margin?: number;
	/** Height hung outside the card's far edge (its button row). */
	outside?: number;
	/** Where the usable screen starts (a phone's status bar height). */
	viewportTop?: number;
	/** The quote's article column: a card that fits stays inside it,
	so a short last line near the column's edge never swings the card
	out past the text. */
	column?: NoteColumn;
	/** Where the word sat when the card opened: the side and height
	are decided there, so scrolling only carries the card along. */
	home?: AnchorRect;
}): AnswerPlacement {
	const m = facts.margin ?? 8;
	const { anchor, cardWidth: w } = facts;
	const wordWidth = anchor.right - anchor.left;
	const target =
		wordWidth < w
			? anchor.left + wordWidth / 2
			: Math.min(Math.max(facts.pointX, anchor.left), anchor.right);
	let lo = m;
	let hi = facts.viewportWidth - w - m;
	if (facts.column) {
		const cLo = Math.max(lo, facts.column.left);
		const cHi = Math.min(hi, facts.column.right - w);
		if (cHi >= cLo) {
			lo = cLo;
			hi = cHi;
		}
	}
	const x = Math.max(lo, Math.min(target - w / 2, hi));
	const tailInset = Math.min(18, w / 2);
	const tailX = Math.min(Math.max(target - x, tailInset), w - tailInset);
	const reach = facts.gap + facts.tail;
	const out = facts.outside ?? 0;
	const home = facts.home ?? anchor;
	// The badge sits the same distance above the word wherever it scrolls.
	const homeClear = facts.clearTop - anchor.top + home.top;
	const below = facts.viewportHeight - m - out - (home.bottom + reach);
	const above =
		Math.min(home.top, homeClear) - reach - (facts.viewportTop ?? 0) - m - out;
	const h = Math.max(1, Math.ceil(facts.cardHeight));
	const side: "below" | "above" =
		h <= below || (h > above && below >= above) ? "below" : "above";
	const maxHeight = Math.max(48, Math.floor(side === "below" ? below : above));
	const shown = Math.min(h, maxHeight);
	const y =
		side === "below"
			? Math.floor(anchor.bottom + reach)
			: Math.ceil(Math.min(anchor.top, facts.clearTop) - reach - shown);
	return { x: Math.round(x), y, side, maxHeight, tailX: Math.round(tailX) };
}

/**
 * True when a placed answer card, its button row and its word all
 * show between `top` and `bottom` (the part of the screen the keyboard
 * leaves). A phone reply whose word went under the keyboard fails
 * this and docks instead (dockAnswerPopover). Pure.
 */
export function answerFitsView(
	place: AnswerPlacement,
	facts: {
		anchor: AnchorRect;
		cardHeight: number;
		/** Height hung outside the card's far edge (its button row). */
		outside: number;
		top: number;
		bottom: number;
	}
): boolean {
	const shown = Math.min(Math.ceil(facts.cardHeight), place.maxHeight);
	const cardTop = place.side === "above" ? place.y - facts.outside : place.y;
	const cardBottom =
		place.y + shown + (place.side === "below" ? facts.outside : 0);
	const slack = 1;
	return (
		facts.anchor.top >= facts.top - slack &&
		facts.anchor.bottom <= facts.bottom + slack &&
		cardTop >= facts.top - slack &&
		cardBottom <= facts.bottom + slack
	);
}

/**
 * A phone reply's card when its word has no room on screen: centred,
 * sitting on the keyboard with its button row above it, as tall as the
 * room allows (the body scrolls past that), so the field being typed
 * in stays in sight. Pure.
 */
export function dockAnswerPopover(facts: {
	cardWidth: number;
	cardHeight: number;
	viewportWidth: number;
	/** Where the usable screen starts (a phone's status bar height). */
	top: number;
	/** Where it ends: the keyboard's top edge. */
	bottom: number;
	/** Height hung above the card (its button row). */
	outside: number;
	margin?: number;
}): AnswerPlacement {
	const m = facts.margin ?? 8;
	const w = facts.cardWidth;
	const x = Math.max(
		m,
		Math.min(
			Math.round((facts.viewportWidth - w) / 2),
			facts.viewportWidth - w - m
		)
	);
	const maxHeight = Math.max(
		48,
		Math.floor(facts.bottom - m - (facts.top + m + facts.outside))
	);
	const shown = Math.min(Math.max(1, Math.ceil(facts.cardHeight)), maxHeight);
	return {
		x,
		y: Math.floor(facts.bottom - m - shown),
		side: "above",
		maxHeight,
		tailX: Math.round(w / 2)
	};
}

/**
 * Note editor width (create pill and edit card): the note's natural
 * width (its longest line plus the card chrome) between an 18em floor
 * and the article column, never narrower than the widest it has been
 * since it opened, so deleting text never jitters the box. Long notes
 * wrap at the column width and grow downward from there. Pure.
 */
export function noteEditorWidth(facts: {
	fontPx: number;
	columnWidth: number;
	contentWidth: number;
	chromeWidth: number;
	previousWidth: number;
}): number {
	const cap = Math.max(1, Math.floor(facts.columnWidth));
	return Math.min(
		cap,
		Math.max(
			18 * facts.fontPx,
			facts.previousWidth,
			Math.ceil(facts.contentWidth + facts.chromeWidth)
		)
	);
}

/** The article column a note editor stays inside (viewport px). */
export interface NoteColumn {
	left: number;
	right: number;
}

/** Where a desktop note editor hangs: the quote's last line, the top
edge kept clear above it (its badge), and the article column. */
export interface NoteAnchor {
	anchor: AnchorRect;
	clearTop: number;
	column: NoteColumn;
}

/**
 * Note editor placement, the answer card's sibling: just below the
 * quote's last line, starting under its left edge with the tail
 * pointing back at it, inside the article column (shifted left when
 * the box would cross the column's right edge), above the quote only when the room below is too short
 * and the top has more. Never covers the quote or its badge
 * (`clearTop`). `side` pins the side chosen at open, so a growing
 * note never flips mid-typing; the height cap is the room on that
 * side (the field scrolls past it). Pure.
 */
export function placeNoteEditor(facts: {
	anchor: AnchorRect;
	clearTop: number;
	column: NoteColumn;
	cardWidth: number;
	cardHeight: number;
	/** Lowest edge the card may reach (composer top or viewport bottom). */
	floor: number;
	gap: number;
	tail: number;
	side?: "below" | "above";
	margin?: number;
}): AnswerPlacement {
	const m = facts.margin ?? 8;
	const { anchor, column, cardWidth: w } = facts;
	const tailInset = Math.min(18, w / 2);
	const lineWidth = Math.max(0, anchor.right - anchor.left);
	// The box starts under the quote's left edge with the tail near
	// the quote's start (its middle for short words); a word too short
	// to reach the tail's inset pulls the box that little bit left.
	const target = anchor.left + Math.min(lineWidth / 2, 24);
	const start = lineWidth / 2 >= tailInset ? anchor.left : target - tailInset;
	const x = Math.max(column.left, Math.min(start, column.right - w));
	const tailX = Math.min(Math.max(target - x, tailInset), w - tailInset);
	const reach = facts.gap + facts.tail;
	const below = facts.floor - m - (anchor.bottom + reach);
	const above = Math.min(anchor.top, facts.clearTop) - reach - m;
	const h = Math.max(1, Math.ceil(facts.cardHeight));
	const side: "below" | "above" =
		facts.side ?? (h <= below || below >= above ? "below" : "above");
	const maxHeight = Math.max(48, Math.floor(side === "below" ? below : above));
	const shown = Math.min(h, maxHeight);
	const y =
		side === "below"
			? Math.floor(anchor.bottom + reach)
			: Math.ceil(Math.min(anchor.top, facts.clearTop) - reach - shown);
	return { x: Math.round(x), y, side, maxHeight, tailX: Math.round(tailX) };
}

/**
 * Popover anchor from a quote's line-box rects (Range.getClientRects):
 * the last line's fragment, where the badge sits and the tail points,
 * with the whole quote (and its badge) kept clear above it, so an
 * above-flip never covers an earlier line of a wrapped quote. Null
 * when the quote renders no boxes.
 */
export function quoteAnchor(
	rects: readonly AnchorRect[],
	badgeTop: number | null
): { anchor: AnchorRect; clearTop: number } | null {
	const boxes = rects.filter(
		(r) => r.right - r.left > 0 && r.bottom - r.top > 0
	);
	const last = boxes.at(-1);
	if (!last) return null;
	const line = boxes.filter(
		(r) => Math.abs(r.bottom - last.bottom) < (last.bottom - last.top) / 2
	);
	const anchor = {
		left: Math.min(...line.map((r) => r.left)),
		top: Math.min(...line.map((r) => r.top)),
		right: Math.max(...line.map((r) => r.right)),
		bottom: Math.max(...line.map((r) => r.bottom))
	};
	const top = Math.min(...boxes.map((r) => r.top));
	return {
		anchor,
		clearTop: badgeTop === null ? top : Math.min(top, badgeTop)
	};
}
