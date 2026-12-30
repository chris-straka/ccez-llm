import { expect, it } from "vitest";
import { canStarQuote } from "./phrase-list";

it("lets short selections be starred even without a word card", () => {
	expect(canStarQuote("sens")).toBe(true);
	expect(canStarQuote("s'est éloigné")).toBe(true);
	expect(canStarQuote("First sentence. Another.")).toBe(false);
});
