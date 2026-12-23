import { describe, it, expect } from "vitest";
import {
	expandDraft,
	replyLanguageFor,
	stepPillVoice,
	type PillVoiceState
} from "./languages";

describe("stepPillVoice", () => {
	const locale = (code: string): string | null =>
		replyLanguageFor(code)?.voice ?? null;
	const state = (over: Partial<PillVoiceState> = {}): PillVoiceState => ({
		appliedPill: null,
		pillBaseVoice: null,
		voiceLang: "en-US",
		voiceLangPinned: false,
		...over
	});
	it("a manual pick the leaving pill doesn't match stands untouched", () => {
		const manual = state({
			appliedPill: "fr",
			pillBaseVoice: "en-US",
			voiceLang: "de-DE",
			voiceLangPinned: true
		});
		expect(stepPillVoice(manual, null, locale)).toEqual({
			appliedPill: null,
			pillBaseVoice: "en-US",
			voiceLang: "de-DE",
			voiceLangPinned: true
		});
	});
});

describe("expand on this part", () => {
	it("quotes every line, then the ask, under any draft", () => {
		expect(expandDraft("", " line one\nline two ", "Ask.")).toBe(
			"> line one\n> line two\n\nAsk."
		);
		expect(expandDraft("my note ", "q", "Ask.")).toBe("my note\n\n> q\n\nAsk.");
	});
});
