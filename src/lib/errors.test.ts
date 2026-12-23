import { describe, expect, it } from "vitest";
import { errorMessage } from "./errors";

describe("errorMessage", () => {
	it("never throws, even on circular payloads", () => {
		const loop: Record<string, unknown> = {};
		loop.self = loop;
		expect(() => errorMessage(loop)).not.toThrow();
	});
});
