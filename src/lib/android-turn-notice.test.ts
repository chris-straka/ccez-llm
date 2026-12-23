import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";

/**
 * The foreground-service notice is title-only ("Reply coming…"): the
 * body line was explicitly unwanted, so this pins its absence in
 * TurnSvc. Asserts on source: the notice only exists on hardware
 * (release service plus the shade).
 */
function turnSvc(): string {
	return readFileSync(
		new URL(
			"../../src-tauri/gen/android/app/src/main/java/studio/ccez/app/TurnSvc.kt",
			import.meta.url
		),
		"utf8"
	);
}

describe("android turn notice", () => {
	it("keeps the title and carries no body text", () => {
		const source = turnSvc();
		expect(source).toContain("Reply coming…");
		expect(source).not.toContain("setContentText");
	});
});

describe("android reply ping", () => {
	it("stays title-only with no body text", () => {
		const source = readFileSync(
			new URL("../../src-tauri/src/turn.rs", import.meta.url),
			"utf8"
		);
		expect(source).toContain('.title("Reply ready")');
		expect(source).not.toContain("finished while you were away");
	});
});

describe("android notice tap", () => {
	it("retargets a content intent at the claiming turn's chat", () => {
		const source = turnSvc();
		expect(source).toContain("setContentIntent");
		expect(source).toContain("OPEN_CHAT_ACTION");
		expect(source).toContain("OPEN_CHAT_EXTRA");
		expect(source).toContain("FLAG_IMMUTABLE");
	});
});
