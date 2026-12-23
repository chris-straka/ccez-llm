import { describe, expect, it } from "vitest";
import { noRunnerReason, runnerFor, runCodeBlock } from "./coderun";

describe("runnerFor", () => {
	it("returns null for unknown languages — never a guess", () => {
		expect(runnerFor("haskell")).toBeNull();
		expect(runnerFor("")).toBeNull();
		expect(runnerFor("text")).toBeNull();
		expect(noRunnerReason("haskell")).toContain(
			'No local runner for "haskell"'
		);
	});
});

describe("runCodeBlock outside the shell", () => {
	it("reports unknown languages without touching the backend", async () => {
		// Mapping is checked before the shell: the no-runner note wins
		// in every runtime, including this backend-less one.
		const outcome = await runCodeBlock("haskell", "main = return ()");
		expect(outcome.kind).toBe("unavailable");
		if (outcome.kind === "unavailable")
			expect(outcome.reason).toContain("No local runner");
	});
});
