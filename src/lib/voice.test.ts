// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import {
	speechText,
	webSpeechStopped,
	speechErrorStep,
	sentenceSpeechLang,
	punjabiSpeechText,
	splitSpeechSegments
} from "./voice";
import { ttsLangFor } from "./reading";

describe("speechText", () => {
	it("drops code fences and markdown noise", () => {
		const text = speechText(
			"# Title\n\nHello **world**.\n\n```ts\nconst x = 1;\n```\n\n[Pasted an image]"
		);
		expect(text).toContain("Title");
		expect(text).toContain("Hello world.");
		expect(text).not.toContain("const x");
		expect(text).not.toContain("```");
		expect(text).not.toContain("[Pasted an image]");
	});
});

describe("sentenceSpeechLang", () => {
	it("hands mid-highlight fragments back to the surrounding voice", () => {
		expect(sentenceSpeechLang("自", "ja-JP")).toBe("ja-JP");
		expect(sentenceSpeechLang("自然", "ja-JP")).toBe("ja-JP");
		expect(sentenceSpeechLang("自", "zh-CN")).toBe("zh-CN");
	});

	it("reads a long distinctive Chinese tail in Mandarin under a CJK seed", () => {
		// Simplified-only 适/节 identify the fragment; short shared
		// fragments still inherit (two kanji identify nothing).
		expect(sentenceSpeechLang("秋天是中国最舒适的季节之", "ja-JP")).toBe(
			"zh-CN"
		);
		expect(sentenceSpeechLang("汉语是", "ja-JP")).toBe("ja-JP");
		expect(sentenceSpeechLang("日本経済新聞社", "zh-CN")).toBe("zh-CN");
		// Traditional-only 國/說 identify just as well.
		expect(sentenceSpeechLang("我國小說是好看的故事書本", "ja-JP")).toBe(
			"zh-CN"
		);
	});
});

describe("splitSpeechSegments", () => {
	const langFor = (sentence: string): string => ttsLangFor(sentence, "en-US");
	it("splits same-sentence script runs with no break between halves", () => {
		expect(splitSpeechSegments("Hello世界。", langFor)).toEqual([
			{ text: "Hello", lang: "en-US" },
			{ text: "世界。", lang: "zh-CN" }
		]);
	});
});

describe("splitGlossHalves", () => {
	it("reads gloss halves in different voices, same-voice lines whole", () => {
		const halves = (s: string): string =>
			s === "miteinander" ? "de-DE" : "en-US";
		expect(
			splitSpeechSegments("miteinander = with each other", halves)
		).toEqual([
			{ text: "miteinander", lang: "de-DE" },
			{ text: "with each other", lang: "en-US" }
		]);
		expect(
			splitSpeechSegments("miteinander = with each other", () => "de-DE")
		).toEqual([{ text: "miteinander = with each other", lang: "de-DE" }]);
	});
});

describe("punjabiSpeechText", () => {
	const NO_PA = [{ lang: "en-US" }, { lang: "hi-IN" }];
	it("transliterates Gurmukhi when Punjabi has no voice but Hindi does", () => {
		expect(punjabiSpeechText("ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ", NO_PA)).toBe("सति स्री अकाल");
		expect(punjabiSpeechText("hello ਸਤਿ", NO_PA)).toBe("hello सति");
	});
});

describe("speechErrorStep", () => {
	it("falls back once on the first native failure", () => {
		expect(speechErrorStep({ useNative: true, fellBack: false })).toBe(
			"fallback"
		);
	});

	it("reports web failures and repeat native failures", () => {
		expect(speechErrorStep({ useNative: false, fellBack: false })).toBe(
			"report"
		);
		expect(speechErrorStep({ useNative: true, fellBack: true })).toBe("report");
		expect(speechErrorStep({ useNative: false, fellBack: true })).toBe(
			"report"
		);
	});
});

describe("webSpeechStopped", () => {
	it("treats a stop or a newer speak as no error", () => {
		expect(webSpeechStopped("canceled")).toBe(true);
		expect(webSpeechStopped("interrupted")).toBe(true);
		expect(webSpeechStopped("synthesis-failed")).toBe(false);
	});
});
