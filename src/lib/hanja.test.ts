import { describe, expect, it } from "vitest";
import { hanjaReading, quoteReadingLang, panelVoice } from "./hanja";

describe("hanjaReading", () => {
	it("reads hanja in Korean, Japanese forms through their old forms", () => {
		expect(hanjaReading("接尾辭")).toBe("접미사");
		expect(hanjaReading("接尾辞")).toBe("접미사");
		expect(hanjaReading("漢字")).toBe("한자");
		expect(hanjaReading("學校")).toBe("학교");
	});

	it("gives a word-initial hanja its initial form", () => {
		expect(hanjaReading("露出")).toBe("노출");
		expect(hanjaReading("白露")).toBe("백로");
		expect(hanjaReading("李")).toBe("이");
	});
});

describe("quoteReadingLang", () => {
	const korean = "한국어의 복수 접미사 들은 接尾辞 로 쓰기도 합니다.";
	const chinese = "韩语的复数后缀是들，日语用接尾辞。";

	it("falls back to the paragraph when the sentence has no Hangul", () => {
		expect(quoteReadingLang("接尾辞", "接尾辞.", korean, true)).toBe("ko");
		expect(quoteReadingLang("接尾辞", "接尾辞.", chinese, true)).toBe("zh");
	});
});

describe("panelVoice", () => {
	it("chooses the voice that matches the displayed reading", () => {
		expect(panelVoice("zh", "漢字")).toBe("zh-CN");
		expect(panelVoice("ko", "漢字")).toBe("ko-KR");
	});
	it("leaves kana, mixed lines and text without readings to contextual speech", () => {
		expect(panelVoice("ja", "漢字")).toBeUndefined();
		expect(panelVoice("zh", "漢字 and English")).toBeUndefined();
		expect(panelVoice(null, "漢字")).toBeUndefined();
	});
});
