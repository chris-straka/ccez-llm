import { describe, it, expect } from "vitest";
import { stickAfterScroll } from "./viewport";

describe("stickAfterScroll", () => {
	const base = { stick: true, top: 1000, lastTop: 1000, gap: 0, slop: 64 };
	it("unpins on any upward move, inside the slop too", () => {
		expect(stickAfterScroll({ ...base, top: 997, gap: 3 })).toBe(false);
		expect(stickAfterScroll({ ...base, top: 600, gap: 400 })).toBe(false);
	});
});
