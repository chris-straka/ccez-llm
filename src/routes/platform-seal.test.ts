import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";

function appHtml(): string {
	return readFileSync(new URL("../app.html", import.meta.url), "utf8");
}

describe("platform seal", () => {
	it("keeps resizes-content on the viewport meta (keyboard glides, no pan)", () => {
		expect(appHtml()).toContain("interactive-widget=resizes-content");
	});
});
