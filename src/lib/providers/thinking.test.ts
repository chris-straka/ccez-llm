import { describe, it, expect } from "vitest";
import { thinkingFor, resolveThinkingId } from "./thinking";

describe("thinking", () => {
	it("never leaves DeepSeek's thinking unset: unknown saves resolve to low", () => {
		const support = thinkingFor("deepseek-mac", "deepseek-flash");
		expect(resolveThinkingId(support, undefined)).toBe("low");
		// An old save's Muse level means nothing here.
		expect(resolveThinkingId(support, "xhigh")).toBe("low");
		expect(support.wireFields(resolveThinkingId(support, "minimal"))).toEqual({
			thinking: { type: "enabled" },
			reasoning_effort: "low"
		});
	});
});
