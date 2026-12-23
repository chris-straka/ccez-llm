import { describe, it, expect } from "vitest";
import {
	dockAnswerPopover,
	annPopBlurAction,
	annPopCancelKind,
	placeAnnCard,
	placeAnswerPopover
} from "./annPop";

describe("annPopCancelKind", () => {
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

describe("placeAnnCard", () => {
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
});

describe("phone reply docking", () => {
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
});
