import { describe, expect, it } from "vitest";
import { bumpVersion, parseBump } from "./version";

describe("bumpVersion", () => {
	it("bumps minor and resets patch", () => {
		expect(bumpVersion("0.1.9", "minor")).toBe("0.2.0");
	});

	it("rejects non-semver input", () => {
		expect(() => bumpVersion("1.2", "patch")).toThrow("non-semver");
	});
});

describe("parseBump", () => {
	it("rejects both flags", () => {
		expect(() => parseBump(["--major", "--minor"])).toThrow("Pick one");
	});
});
