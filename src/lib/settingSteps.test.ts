import { describe, expect, it } from "vitest";
import { TEXT_SIZE_LADDER } from "./settingSteps";

describe("ladders", () => {
	it("keep the full text-size range (80% to 2000%)", () => {
		expect(TEXT_SIZE_LADDER[0]).toBe(80);
		expect(TEXT_SIZE_LADDER.at(-1)).toBe(2000);
	});
});
