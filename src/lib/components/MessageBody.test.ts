import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";

function bodyStyle(): string {
	const source = readFileSync(
		new URL("./MessageBody.svelte", import.meta.url),
		"utf8"
	);
	const match = source.match(/<style>([\s\S]*)<\/style>/);
	if (!match) throw new Error("MessageBody.svelte has no <style> block");
	// Strip CSS comments so prose can't trip the assertions below.
	return match[1]!.replace(/\/\*[\s\S]*?\*\//g, "");
}

describe("platform-specific code controls", () => {
	it("hides the run button on Android but keeps it on iOS and desktop", () => {
		// No usable local runner in the Android sandbox: runnable
		// fences keep copy alone there. iOS keeps the button (the
		// browser fallback stamps the no-runner reason instead).
		const css = bodyStyle();
		const hiding = [
			...css.matchAll(/([^{}]*\.ccez-code-run[^{}]*)\{([^}]*)\}/g)
		].filter((rule) => /display\s*:\s*none/.test(rule[2]!));
		const android = hiding.filter((rule) =>
			rule[1]!.includes(".app[data-android]")
		);
		expect(
			android,
			"no android-gated rule hides .ccez-code-run"
		).not.toHaveLength(0);
		for (const rule of android)
			expect(rule[1], "android run-button rule must spare iOS").toContain(
				":not([data-ios])"
			);
	});
});
