import { describe, it, expect } from "vitest";
import { CLICK_PICK_PX, isClickPick } from "./areaPick";

describe("click pick", () => {
	it("treats a press-release without a real drag as fullscreen", () => {
		expect(isClickPick({ x: 5, y: 5, width: 0, height: 0 })).toBe(true);
		expect(
			isClickPick({
				x: 5,
				y: 5,
				width: CLICK_PICK_PX - 1,
				height: CLICK_PICK_PX - 1
			})
		).toBe(true);
	});

	it("keeps a small-but-real square a rect", () => {
		expect(isClickPick({ x: 5, y: 5, width: CLICK_PICK_PX, height: 40 })).toBe(
			false
		);
		expect(isClickPick({ x: 5, y: 5, width: 60, height: 25 })).toBe(false);
	});
});
