import { describe, expect, it } from "vitest";
import { errorMessage } from "./errors";

describe("errorMessage", () => {
	it("reads message off plain rejection objects", () => {
		// Tauri IPC denials arrive shaped like this, never as Errors.
		expect(errorMessage({ message: "capability denied" })).toBe(
			"capability denied"
		);
	});
	it("serializes message-less objects instead of [object Object]", () => {
		const text = errorMessage({ code: 403, kind: "denied" });
		expect(text).not.toContain("[object Object]");
		expect(text).toContain("403");
	});
	it("never throws, even on circular payloads", () => {
		const loop: Record<string, unknown> = {};
		loop.self = loop;
		expect(() => errorMessage(loop)).not.toThrow();
	});
});
