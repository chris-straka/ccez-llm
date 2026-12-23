import { describe, expect, it } from "vitest";
import { previewText } from "./sidebar";

describe("previewText", () => {
	it("leaves a reasoning model's thoughts out", () => {
		expect(previewText("<think>Let me see.</think>The answer.")).toBe(
			"The answer."
		);
		expect(previewText("Start <think>still thinking")).toBe("Start");
	});
});
