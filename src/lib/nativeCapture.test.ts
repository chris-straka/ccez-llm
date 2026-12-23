import { describe, it, expect } from "vitest";
import { shouldStageCapture } from "./nativeCapture";

describe("capture send shape", () => {
	it("stages weak reads instead of auto-sending", () => {
		expect(shouldStageCapture("hello", 0)).toBe(true);
		expect(shouldStageCapture("hello", 0.59)).toBe(true);
		expect(shouldStageCapture("hello", 0.6)).toBe(false);
		expect(shouldStageCapture("hello", 0.95)).toBe(false);
	});

	it("sends accurate CJK reads at 0.4 and stages below", () => {
		const game = "（・・・・一見、なんのヘンテツもない）";
		expect(shouldStageCapture(game, 0.39)).toBe(true);
		expect(shouldStageCapture(game, 0.4)).toBe(false);
		expect(shouldStageCapture(game, 0.5)).toBe(false);
		// Latin keeps the 0.6 floor at the same confidence.
		expect(shouldStageCapture("screenshot", 0.4)).toBe(true);
		expect(shouldStageCapture("screenshot", 0.5)).toBe(true);
	});
});
