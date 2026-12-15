import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

function answerSource(): string {
	return readFileSync(new URL("./AnnAnswer.svelte", import.meta.url), "utf8");
}

describe("annotation answer card", () => {
	it("renders answer text as text, never HTML", () => {
		// Each answer line renders through a text binding.
		expect(answerSource()).toContain("{line}");
		expect(answerSource()).not.toContain("{@html");
	});
});
