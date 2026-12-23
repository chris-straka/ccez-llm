import { describe, it, expect, vi, beforeEach } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import {
	keepBestRecognition,
	ocrFallbackLangs,
	ocrScriptLangs,
	OCR_SCRIPT_FLOOR,
	type OcrResult
} from "./nativeOcr";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const mockInvoke = vi.mocked(invoke);

beforeEach(() => {
	mockInvoke.mockReset();
	// No shell outside Tauri: every bridge call rejects, like the real
	// invoke does in browsers and tests.
	mockInvoke.mockRejectedValue(new Error("no bridge"));
});

describe("ocrFallbackLangs", () => {
	it("pairs CJK replies with their traineddata plus English", () => {
		expect(ocrFallbackLangs("ja")).toEqual(["jpn", "eng"]);
		expect(ocrFallbackLangs("zh")).toEqual(["chi_sim", "eng"]);
		expect(ocrFallbackLangs("ko")).toEqual(["kor", "eng"]);
	});
});

describe("ocrScriptLangs", () => {
	it("maps the user's failing scripts to their traineddata", () => {
		expect(ocrScriptLangs("Japanese", 90)).toEqual(["jpn", "eng"]);
		expect(ocrScriptLangs("Chinese", 90)).toEqual([
			"chi_sim",
			"chi_tra",
			"eng"
		]);
		expect(ocrScriptLangs("Cyrillic", 90)).toEqual(["rus", "ukr", "eng"]);
		expect(ocrScriptLangs("Arabic", 90)).toEqual(["ara", "eng"]);
		expect(ocrScriptLangs("Devanagari", 90)).toEqual(["hin", "eng"]);
	});

	it("rejects shaky, missing, and unmodeled scripts", () => {
		expect(ocrScriptLangs("Japanese", OCR_SCRIPT_FLOOR - 1)).toBeNull();
		expect(ocrScriptLangs("Japanese", null)).toBeNull();
		expect(ocrScriptLangs(null, 90)).toBeNull();
		expect(ocrScriptLangs("Georgian", 95)).toBeNull();
		expect(ocrScriptLangs("", 95)).toBeNull();
	});
});

describe("keepBestRecognition", () => {
	const res = (text: string, confidence: number): OcrResult => ({
		text,
		lines: [{ text, confidence }],
		confidence
	});

	it("keeps the first observation on ties and empty retries", () => {
		const first = res(",_ i", 0.3);
		expect(keepBestRecognition(first, res("alt", 0.3))).toBe(first);
		expect(keepBestRecognition(first, res("", 0))).toBe(first);
	});
});
