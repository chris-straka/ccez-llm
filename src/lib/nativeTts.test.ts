import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
	quoteLangFor,
	quoteLangForContext,
	sentenceLangsFor,
	speakNative,
	speakNativeMulti,
	stopNative
} from "./nativeTts";
import { ttsLangFor } from "./reading";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

const mockInvoke = vi.mocked(invoke);
const mockListen = vi.mocked(listen);

beforeEach(() => {
	vi.useRealTimers();
	mockInvoke.mockReset();
	mockListen.mockReset();
	// No shell outside Tauri: every bridge call rejects, like the real
	// invoke does in browsers and tests.
	mockInvoke.mockRejectedValue(new Error("no bridge"));
	mockListen.mockResolvedValue(() => {});
});

describe("quoteLangFor", () => {
	it("routes toned pinyin to Chinese before the recognizer can say Vietnamese", async () => {
		// Apple's recognizer reads toned pinyin as vi (~0.98); the guard
		// must win even when the bridge would answer otherwise.
		mockInvoke.mockResolvedValue("vi");
		await expect(
			quoteLangFor("nǐ hǎo, wǒ shì xuéshēng, wǒ xuéxí zhōngwén", "en-US")
		).resolves.toBe("zh-CN");
		expect(mockInvoke).not.toHaveBeenCalled();
	});

	it("uses the offline scorer when the bridge answers null", async () => {
		mockInvoke.mockResolvedValue(null);
		await expect(
			quoteLangFor(
				"Les enfants jouent dans le jardin avec leurs amis pour feter la fin",
				"en-US"
			)
		).resolves.toBe("fr-FR");
	});

	it("reads a French elision with the sentence voice over a stray bridge tag", async () => {
		// NLLanguageRecognizer reads "l'accident" as Catalan (~0.82);
		// Catalan is outside the supported set, so orthography wins.
		mockInvoke.mockResolvedValue("ca");
		await expect(quoteLangFor("l'accident", "fr-FR")).resolves.toBe("fr-FR");
	});
});

describe("quoteLangForContext", () => {
	const JA =
		"昨夜は星空がとても綺麗で、つい時間を忘れて眺めてしまいました。熊猫慢悠悠地吃着竹子。";

	it("reads kanji with the sentence's voice when kana is near", async () => {
		await expect(quoteLangForContext("眺め", JA, "en-US")).resolves.toBe(
			"ja-JP"
		);
		expect(mockInvoke).not.toHaveBeenCalled();
	});

	it("reads a shared-kanji date Chinese inside a Chinese sentence", async () => {
		// The bridge reads bare shared-kanji dates as Japanese, so a
		// probe carrying distinctive forms (风, 气) must never reach
		// it — even with a Japanese seed voice.
		const ZH =
			"今天是九月二十三日，凉爽的秋风带来了秋天的气息，天空高远而清澈。";
		await expect(
			quoteLangForContext("九月二十三日", ZH, "ja-JP")
		).resolves.toBe("zh-CN");
		expect(mockInvoke).not.toHaveBeenCalled();
	});
});

/** Payload text of a mocked `tts_identify_lang` call. */
function identifyText(args: unknown): string {
	if (typeof args !== "object" || args === null) return "";
	const text = (args as Record<string, unknown>)["text"];
	return typeof text === "string" ? text : "";
}

describe("sentenceLangsFor", () => {
	// Four languages in one highlight: kana and Arabic resolve by
	// script with no bridge; each Latin sentence gets its own
	// recognizer pass instead of sharing one voice.
	const MIXED =
		"今日はいい天気ですね。Hello world, how are you doing today. " +
		"Bonjour le monde, comment allez-vous aujourd'hui. مرحبا بك في هذا الاختبار الطويل.";
	const route = async (cmd: string, args?: unknown): Promise<string> => {
		if (cmd !== "tts_identify_lang")
			throw new Error(`unmocked command: ${cmd}`);
		const text = identifyText(args);
		if (/[\u3040-\u30FF\u0600-\u06FF]/.test(text))
			throw new Error("script text hit the bridge");
		return text.includes("Bonjour") ? "fr-FR" : "en-US";
	};

	it("gives every sentence its own voice", async () => {
		mockInvoke.mockImplementation(route);
		const langFor = await sentenceLangsFor(MIXED, "en-US", []);
		expect(langFor("今日はいい天気ですね。")).toBe("ja-JP");
		expect(langFor("Hello world, how are you doing today.")).toBe("en-US");
		expect(langFor("Bonjour le monde, comment allez-vous aujourd'hui.")).toBe(
			"fr-FR"
		);
		expect(langFor("مرحبا بك في هذا الاختبار الطويل.")).toBe("ar-SA");
	});

	it("reads gloss terms in the seed and translations in the gloss voice", async () => {
		mockInvoke.mockResolvedValue(null);
		const langFor = await sentenceLangsFor(
			"Das Wetter ist heute sehr schön und warm. miteinander = with each other",
			"de-DE",
			[],
			"en-US"
		);
		expect(langFor("miteinander")).toBe("de-DE");
		expect(langFor("with each other")).toBe("en-US");
	});
});

describe("speakNativeMulti", () => {
	const langFor = (sentence: string): string => ttsLangFor(sentence, "en-US");
	afterEach(() => {
		stopNative();
	});

	it("stops the chain after a segment fails", async () => {
		const errors: string[] = [];
		const ended: string[] = [];
		const ok = speakNativeMulti("Hello world. 你好世界。", langFor, {
			onError: (message) => errors.push(message),
			onEnd: () => ended.push("end")
		});
		expect(ok).toBe(true);
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(errors.length).toBe(1);
		expect(ended).toEqual([]);
		// The bridge rejects everything: only the first segment speaks.
		expect(mockInvoke).toHaveBeenCalledTimes(1);
		expect(mockInvoke.mock.calls[0]?.[1]).toMatchObject({ lang: "en-US" });
	});
});

describe("speakNative watchdog", () => {
	afterEach(() => {
		stopNative();
		vi.useRealTimers();
	});

	it("surfaces a wedged bridge via onError instead of sticking", async () => {
		vi.useFakeTimers();
		mockInvoke.mockImplementation(() => new Promise(() => {}));
		const errors: string[] = [];
		const ended: string[] = [];
		const ok = speakNative("Hello world, this is a spoken test.", "en-US", {
			onError: (message) => errors.push(message),
			onEnd: () => ended.push("end")
		});
		expect(ok).toBe(true);
		// 35 chars → max(30s, 35 × 250ms) = 30s ceiling.
		await vi.advanceTimersByTimeAsync(31_000);
		expect(errors).toEqual(["Speech timed out — stopped. Try again."]);
		expect(ended).toEqual([]);
	});

	it("stays silent when a stop supersedes the stuck utterance", async () => {
		vi.useFakeTimers();
		mockInvoke.mockImplementation(() => new Promise(() => {}));
		const errors: string[] = [];
		speakNative("First utterance that will wedge.", "en-US", {
			onError: (message) => errors.push(message)
		});
		await vi.advanceTimersByTimeAsync(10_000);
		stopNative();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(errors).toEqual([]);
	});
});
