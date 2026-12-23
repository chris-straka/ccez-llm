import { describe, expect, it } from "vitest";
import { replySystemPrompt } from "./replyPrompt";
import { CORRECTION_HINT, defaultSettings } from "./settings";
import { asProviderId } from "./providers/registry";

describe("replySystemPrompt", () => {
	it("keeps the selected language after the English guide even without practice", () => {
		const settings = defaultSettings();
		settings.activeProviderId = asProviderId("deepseek");
		const prompt = replySystemPrompt(settings, "de", { replyLang: "de" });
		expect(prompt.lastIndexOf("Reply in German.")).toBeGreaterThan(
			prompt.indexOf("# LLM: how the app works")
		);
		expect(replySystemPrompt(settings, null, undefined)).not.toContain(
			"Use the selected reply language"
		);
	});

	it("adds the correction line only for a correcting chat with a reply language", () => {
		const settings = defaultSettings();
		expect(
			replySystemPrompt(settings, "de", { correction: true, replyLang: "de" })
		).toContain(CORRECTION_HINT);
		expect(
			replySystemPrompt(settings, null, { correction: true, replyLang: null })
		).not.toContain(CORRECTION_HINT);
	});
});
