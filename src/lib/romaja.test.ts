import { describe, it, expect } from "vitest";
import { romajaOf } from "./romaja";

describe("romajaOf", () => {
	it("carries a final over to a vowel", () => {
		expect(romajaOf("한국어")).toBe("hangugeo");
		expect(romajaOf("음악")).toBe("eumak");
		expect(romajaOf("없어요")).toBe("eopseoyo");
		expect(romajaOf("읽어")).toBe("ilgeo");
		expect(romajaOf("영어")).toBe("yeongeo");
	});

	it("keeps spaces and other characters, syllable by syllable", () => {
		expect(romajaOf("한국어 공부")).toBe("hangugeo gongbu");
		expect(romajaOf("접미사(接尾辭)")).toBe("jeommisa(接尾辭)");
		expect(romajaOf("hello")).toBe("hello");
	});
});
