import { describe, it, expect } from "vitest";
import {
	answerFitsView,
	dockAnswerPopover,
	annPopBlurAction,
	annPopCancelKind,
	annPopSaveKind,
	annPopWidth,
	annComposerWidth,
	noteEditorWidth,
	pillWashId,
	placeAnnAnswer,
	placeAnnCard,
	placeAnnComposer,
	placeAnswerPopover,
	placeNoteEditor,
	quoteAnchor
} from "./annPop";

describe("annPopSaveKind", () => {
	it("commits the pending annotation, else edits the saved comment", () => {
		expect(annPopSaveKind("a", "a")).toBe("commit-pending");
		expect(annPopSaveKind("a", "b")).toBe("save-edit");
		expect(annPopSaveKind("a", null)).toBe("save-edit");
	});
});

describe("annPopCancelKind", () => {
	it("drops never-submitted pendings first, even when fresh", () => {
		expect(annPopCancelKind("a", true, "a")).toBe("drop-pending");
		expect(annPopCancelKind("a", false, "a")).toBe("drop-pending");
	});

	it("deletes fresh annotations no matter what was typed", () => {
		expect(annPopCancelKind("a", true, null)).toBe("delete-fresh");
		expect(annPopCancelKind("a", true, "b")).toBe("delete-fresh");
	});

	it("keeps existing annotations as they were", () => {
		expect(annPopCancelKind("a", false, null)).toBe("keep-existing");
		expect(annPopCancelKind("a", false, "b")).toBe("keep-existing");
	});
});

describe("annPopBlurAction", () => {
	it("cancels empty drafts and saves typed ones", () => {
		expect(annPopBlurAction("")).toBe("cancel");
		expect(annPopBlurAction("   ")).toBe("cancel");
		expect(annPopBlurAction("note")).toBe("save");
		expect(annPopBlurAction(" ?")).toBe("save");
	});
});

describe("pillWashId", () => {
	it("holds the wash while open and releases it as the pill closes", () => {
		expect(pillWashId({ id: "a" }, false)).toBe("a");
		expect(pillWashId({ id: "a" }, true)).toBeNull();
		expect(pillWashId(null, false)).toBeNull();
		expect(pillWashId(null, true)).toBeNull();
	});
});

describe("annPopWidth", () => {
	it("clamps to the viewport on narrow phones", () => {
		expect(annPopWidth({ chatWidthRem: 36, viewportWidth: 300 })).toBe(284);
	});
});

describe("annComposerWidth", () => {
	it("starts compact and holds its width when text is deleted", () => {
		const base = { fontPx: 16, viewportWidth: 1280 };
		expect(annComposerWidth(base)).toBe(288);
		const grown = annComposerWidth({
			...base,
			contentWidth: 330,
			chromeWidth: 30
		});
		expect(grown).toBe(360);
		expect(annComposerWidth({ ...base, previousWidth: grown })).toBe(grown);
	});
	it("caps long notes and refits to a narrower viewport", () => {
		expect(
			annComposerWidth({ fontPx: 16, viewportWidth: 1280, contentWidth: 2000 })
		).toBe(480);
		expect(
			annComposerWidth({ fontPx: 16, viewportWidth: 300, previousWidth: 480 })
		).toBe(284);
		expect(annComposerWidth({ fontPx: 32, viewportWidth: 1280 })).toBe(576);
		expect(
			annComposerWidth({ fontPx: 16, viewportWidth: 400, android: true })
		).toBe(384);
	});
});

describe("placeAnnCard", () => {
	it("centers over the anchor inside the viewport", () => {
		expect(
			placeAnnCard({
				anchorX: 640,
				anchorY: 400,
				width: 384,
				viewportWidth: 1280,
				viewportHeight: 800,
				cardHeight: 240
			})
		).toEqual({ x: 448, y: 408 });
	});
	it("clamps narrow viewports instead of running off-screen", () => {
		const { x } = placeAnnCard({
			anchorX: 40,
			anchorY: 400,
			width: 384,
			viewportWidth: 412,
			viewportHeight: 915,
			cardHeight: 240
		});
		expect(x).toBe(8);
	});
	it("drops above the anchor past the bottom edge", () => {
		expect(
			placeAnnCard({
				anchorX: 640,
				anchorY: 780,
				width: 384,
				viewportWidth: 1280,
				viewportHeight: 800,
				cardHeight: 240
			})
		).toEqual({ x: 448, y: 532 });
	});
	it("lands a short card right above a bottom badge", () => {
		// The old fixed 240px estimate left ~100px of daylight here.
		expect(
			placeAnnCard({
				anchorX: 200,
				anchorY: 660,
				width: 320,
				viewportWidth: 412,
				viewportHeight: 700,
				cardHeight: 140
			})
		).toEqual({ x: 40, y: 512 });
	});
	it("fits below the badge when the keyboard shortens the viewport", () => {
		expect(
			placeAnnCard({
				anchorX: 200,
				anchorY: 100,
				width: 320,
				viewportWidth: 412,
				viewportHeight: 400,
				cardHeight: 140
			})
		).toEqual({ x: 40, y: 108 });
	});
	it("pins an overflowing card to the top", () => {
		expect(
			placeAnnCard({
				anchorX: 200,
				anchorY: 150,
				width: 320,
				viewportWidth: 412,
				viewportHeight: 300,
				cardHeight: 280
			})
		).toEqual({ x: 40, y: 8 });
	});
});

describe("placeAnnComposer", () => {
	it("pins phones high and centered", () => {
		expect(
			placeAnnComposer({
				android: true,
				viewportWidth: 400,
				viewportHeight: 800,
				width: 300,
				menuX: 50,
				highlightLeft: 40,
				highlightWidth: 60,
				highlightTop: 580,
				highlightBottom: 600,
				fontScale: 1
			})
		).toEqual({ x: 50, y: 96 });
	});

	it("anchors the left edge beneath both narrow and wide highlights", () => {
		const narrow = {
			android: false,
			viewportWidth: 1000,
			viewportHeight: 800,
			width: 304,
			menuX: 500,
			highlightLeft: 100,
			highlightWidth: 50,
			highlightTop: 280,
			highlightBottom: 300,
			fontScale: 1
		};
		// Below the highlight with the 1x breath, never on the word.
		expect(placeAnnComposer(narrow)).toEqual({ x: 100, y: 302 });
		expect(placeAnnComposer({ ...narrow, highlightWidth: 500 })).toEqual({
			x: 100,
			y: 302
		});
	});

	it("scales the below-word gap with the font, flipping above at the edge", () => {
		const base = {
			android: false,
			viewportWidth: 1000,
			viewportHeight: 800,
			width: 304,
			menuX: 500,
			highlightLeft: 100,
			highlightWidth: 50,
			highlightTop: 280,
			highlightBottom: 300,
			fontScale: 3.7
		};
		// 2 + 2.7 × 12 ≈ 34px below the highlight bottom.
		expect(placeAnnComposer(base)).toEqual({ x: 100, y: 334 });
		// No room below: the box goes above the highlight top.
		const edge = { ...base, highlightTop: 700, highlightBottom: 720 };
		const placed = placeAnnComposer(edge);
		expect(placed.y + 99).toBeLessThanOrEqual(700);
		expect(placed.y).toBeGreaterThanOrEqual(8);
	});
});

describe("placeAnnAnswer", () => {
	const base = {
		viewportWidth: 1000,
		menuX: 500,
		highlightLeft: 100,
		highlightWidth: 50,
		highlightBottom: 300,
		width: 304,
		fontScale: 1
	};
	it("hangs below the quote with the create pill's gap", () => {
		expect(placeAnnAnswer(base).y).toEqual(
			placeAnnComposer({
				...base,
				android: false,
				viewportHeight: 800,
				highlightTop: 280
			}).y
		);
		expect(placeAnnAnswer(base)).toEqual({ x: 8, y: 302 });
	});
	it("never flips above at the edge: the page scrolls instead", () => {
		const edge = { ...base, highlightBottom: 790 };
		expect(placeAnnAnswer(edge)).toEqual({ x: 8, y: 792 });
	});
	it("scales the gap with the font", () => {
		expect(placeAnnAnswer({ ...base, fontScale: 3.7 })).toEqual({
			x: 8,
			y: 334
		});
	});
});

describe("phone reply docking", () => {
	const anchor = { left: 100, top: 300, right: 160, bottom: 320 };
	it("keeps the card by its word while word, card and buttons all show", () => {
		const place = {
			x: 10,
			y: 331,
			side: "below" as const,
			maxHeight: 400,
			tailX: 20
		};
		expect(
			answerFitsView(place, {
				anchor,
				cardHeight: 200,
				outside: 40,
				top: 24,
				bottom: 600
			})
		).toBe(true);
	});
	it("docks when the keyboard covers the word", () => {
		// The card above a word that slid under a 400px keyboard top.
		const place = {
			x: 10,
			y: 90,
			side: "above" as const,
			maxHeight: 400,
			tailX: 20
		};
		expect(
			answerFitsView(place, {
				anchor: { ...anchor, top: 480, bottom: 500 },
				cardHeight: 300,
				outside: 40,
				top: 24,
				bottom: 400
			})
		).toBe(false);
	});
	it("docks when the button row would run under the keyboard", () => {
		const place = {
			x: 10,
			y: 331,
			side: "below" as const,
			maxHeight: 400,
			tailX: 20
		};
		expect(
			answerFitsView(place, {
				anchor,
				cardHeight: 200,
				outside: 40,
				top: 24,
				bottom: 560
			})
		).toBe(false);
	});
	it("sits on the keyboard, centred, buttons above, capped to the room", () => {
		expect(
			dockAnswerPopover({
				cardWidth: 380,
				cardHeight: 900,
				viewportWidth: 412,
				top: 24,
				bottom: 500,
				outside: 40
			})
		).toEqual({ x: 16, y: 72, side: "above", maxHeight: 420, tailX: 190 });
		// A short card keeps its own height, still on the keyboard.
		const short = dockAnswerPopover({
			cardWidth: 380,
			cardHeight: 150,
			viewportWidth: 412,
			top: 24,
			bottom: 500,
			outside: 40
		});
		expect(short.y + 150).toBe(492);
	});
});

describe("placeAnswerPopover", () => {
	const base = {
		anchor: { left: 400, top: 300, right: 460, bottom: 320 },
		clearTop: 288,
		pointX: 430,
		cardWidth: 300,
		cardHeight: 200,
		viewportWidth: 1000,
		viewportHeight: 800,
		gap: 2,
		tail: 9
	};
	it("hangs below the word, centered, tail on the word", () => {
		expect(placeAnswerPopover(base)).toEqual({
			x: 280,
			y: 331,
			side: "below",
			maxHeight: 461,
			tailX: 150
		});
	});
	it("stays inside the article column when a short line sits at its edge", () => {
		// A short last line at the column's left edge: centered on it,
		// the card would swing out past the text toward the window edge.
		const p = placeAnswerPopover({
			...base,
			anchor: { left: 230, top: 300, right: 300, bottom: 320 },
			pointX: 260,
			column: { left: 230, right: 830 }
		});
		expect(p.x).toBe(230);
		expect(p.tailX).toBe(35);
	});
	it("falls back to the viewport when the card is wider than the column", () => {
		const p = placeAnswerPopover({
			...base,
			cardWidth: 700,
			column: { left: 230, right: 830 }
		});
		expect(p.x).toBe(80);
	});
	it("flips above, clear of the badge, when the bottom has no room", () => {
		const p = placeAnswerPopover({
			...base,
			anchor: { left: 400, top: 700, right: 460, bottom: 720 },
			clearTop: 688
		});
		expect(p.side).toBe("above");
		expect(p.y + 200).toBeLessThanOrEqual(688 - 11);
		expect(p.y).toBeGreaterThanOrEqual(8);
	});
	it("keeps its open side and height while the word scrolls", () => {
		// Opened mid-screen (below, 461px of room); scrolled until the
		// word sits near the bottom, it would otherwise flip above.
		const p = placeAnswerPopover({
			...base,
			anchor: { left: 400, top: 700, right: 460, bottom: 720 },
			clearTop: 688,
			home: base.anchor
		});
		expect(p.side).toBe("below");
		expect(p.maxHeight).toBe(461);
		expect(p.y).toBe(731);
	});
	it("caps the height on the roomier side when neither fits", () => {
		const p = placeAnswerPopover({
			...base,
			cardHeight: 2000,
			anchor: { left: 400, top: 500, right: 460, bottom: 520 },
			clearTop: 488
		});
		expect(p.side).toBe("above");
		expect(p.maxHeight).toBe(488 - 11 - 8);
		expect(p.y).toBe(8);
		const low = placeAnswerPopover({ ...base, cardHeight: 2000 });
		expect(low.side).toBe("below");
		expect(low.y + low.maxHeight).toBe(800 - 8);
	});
	it("leaves room for the button row outside the far edge", () => {
		const low = placeAnswerPopover({ ...base, cardHeight: 2000, outside: 40 });
		expect(low.side).toBe("below");
		expect(low.y + low.maxHeight).toBe(800 - 8 - 40);
		const high = placeAnswerPopover({
			...base,
			cardHeight: 2000,
			outside: 40,
			anchor: { left: 400, top: 500, right: 460, bottom: 520 },
			clearTop: 488
		});
		expect(high.side).toBe("above");
		expect(high.y).toBe(8 + 40);
		// A card that fits below only without its row flips above.
		const tight = {
			...base,
			cardHeight: 150,
			anchor: { left: 400, top: 600, right: 460, bottom: 620 },
			clearTop: 588
		};
		expect(placeAnswerPopover(tight).side).toBe("below");
		expect(placeAnswerPopover({ ...tight, outside: 40 }).side).toBe("above");
	});
	it("keeps the card and its button row under a phone's status bar", () => {
		const high = placeAnswerPopover({
			...base,
			cardHeight: 2000,
			outside: 40,
			viewportTop: 36,
			anchor: { left: 400, top: 500, right: 460, bottom: 520 },
			clearTop: 488
		});
		expect(high.side).toBe("above");
		// The row's top: 36 (status bar) + 8 margin, the card under it.
		expect(high.y).toBe(36 + 8 + 40);
	});
	it("stays inside the viewport and keeps the tail on the word at edges", () => {
		const left = placeAnswerPopover({
			...base,
			anchor: { left: 4, top: 300, right: 30, bottom: 320 }
		});
		expect(left.x).toBe(8);
		expect(left.tailX).toBe(18);
		const right = placeAnswerPopover({
			...base,
			viewportWidth: 390,
			anchor: { left: 360, top: 300, right: 386, bottom: 320 }
		});
		expect(right.x).toBe(390 - 300 - 8);
		expect(right.x + right.tailX).toBeGreaterThan(360);
	});
	it("points at the pointer inside quotes wider than the card", () => {
		const p = placeAnswerPopover({
			...base,
			anchor: { left: 50, top: 300, right: 950, bottom: 340 },
			pointX: 700
		});
		expect(p.x + p.tailX).toBe(700);
	});
});

describe("quoteAnchor", () => {
	it("anchors on the last line and clears the whole quote and badge", () => {
		const got = quoteAnchor(
			[
				{ left: 300, top: 100, right: 600, bottom: 120 },
				{ left: 40, top: 124, right: 90, bottom: 144 },
				{ left: 90, top: 126, right: 120, bottom: 142 },
				{ left: 0, top: 0, right: 0, bottom: 0 }
			],
			110
		);
		expect(got).toEqual({
			anchor: { left: 40, top: 124, right: 120, bottom: 144 },
			clearTop: 100
		});
		expect(
			quoteAnchor([{ left: 1, top: 50, right: 9, bottom: 60 }], 38)?.clearTop
		).toBe(38);
	});
	it("is null without boxes", () => {
		expect(quoteAnchor([], 10)).toBeNull();
	});
});

describe("noteEditorWidth", () => {
	const base = {
		fontPx: 16,
		columnWidth: 600,
		contentWidth: 0,
		chromeWidth: 40,
		previousWidth: 0
	};
	it("grows with the note up to the column, then wraps", () => {
		expect(noteEditorWidth({ ...base, contentWidth: 400 })).toBe(440);
		expect(noteEditorWidth({ ...base, contentWidth: 2000 })).toBe(600);
	});
	it("keeps its widest size while text is deleted", () => {
		expect(noteEditorWidth({ ...base, previousWidth: 500 })).toBe(500);
	});
	it("never passes a narrow column, floor included", () => {
		expect(noteEditorWidth({ ...base, columnWidth: 200 })).toBe(200);
	});
});

describe("placeNoteEditor", () => {
	const base = {
		anchor: { left: 400, top: 300, right: 460, bottom: 320 },
		clearTop: 288,
		column: { left: 100, right: 900 },
		cardWidth: 300,
		cardHeight: 120,
		floor: 800,
		gap: 2,
		tail: 9
	};
	it("opens just below the quote, tail on the word", () => {
		const p = placeNoteEditor(base);
		expect(p.side).toBe("below");
		expect(p.y).toBe(331);
		// Under the quote's left edge, the tail 24px into it.
		expect(p.x).toBe(400);
		expect(p.x + p.tailX).toBe(424);
		expect(p.maxHeight).toBe(800 - 8 - 331);
	});
	it("shifts left to stay inside the column", () => {
		const p = placeNoteEditor({
			...base,
			anchor: { left: 820, top: 300, right: 880, bottom: 320 }
		});
		expect(p.x + 300).toBe(900);
		// The tail still points at the quote.
		expect(p.x + p.tailX).toBe(844);
	});
	it("shifts a little left so the tail lands on a short word", () => {
		const p = placeNoteEditor({
			...base,
			anchor: { left: 400, top: 300, right: 410, bottom: 320 }
		});
		expect(p.x + p.tailX).toBe(405);
		expect(p.x).toBe(405 - 18);
	});
	it("never starts left of the column", () => {
		const p = placeNoteEditor({
			...base,
			anchor: { left: 90, top: 300, right: 110, bottom: 320 }
		});
		expect(p.x).toBe(100);
	});
	it("goes above, clear of the badge, only when below is short", () => {
		const low = { left: 400, top: 700, right: 460, bottom: 720 };
		const p = placeNoteEditor({ ...base, anchor: low, clearTop: 688 });
		expect(p.side).toBe("above");
		expect(p.y + 120).toBeLessThanOrEqual(688 - 11);
		// Pinned below, a growing note stays below and scrolls.
		const pinned = placeNoteEditor({
			...base,
			anchor: low,
			clearTop: 688,
			side: "below"
		});
		expect(pinned.side).toBe("below");
		expect(pinned.maxHeight).toBe(800 - 8 - 731);
	});
	it("never covers the quote when it flips", () => {
		const p = placeNoteEditor({
			...base,
			anchor: { left: 400, top: 500, right: 460, bottom: 520 },
			clearTop: 470,
			cardHeight: 400,
			floor: 600
		});
		expect(p.side).toBe("above");
		expect(p.y + Math.min(400, p.maxHeight)).toBeLessThanOrEqual(470 - 11);
	});
});
