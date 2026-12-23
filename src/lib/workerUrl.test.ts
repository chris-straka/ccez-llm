import { describe, expect, it } from "vitest";
import { appRoot } from "./workerUrl";

describe("appRoot", () => {
	it("handles the Tauri custom scheme", () => {
		expect(appRoot("tauri://localhost/_app/immutable/workers/f.js")).toBe(
			"tauri://localhost"
		);
	});
});
