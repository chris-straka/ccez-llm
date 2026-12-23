import { describe, expect, it } from "vitest";
import { readerKeyAction, readerPhrases, type ReaderKeyFacts } from "./reader";

describe("readerPhrases", () => {
	it("phrases Japanese on word boundaries", () => {
		const phrases = readerPhrases(
			"今日は天気がいいです。散歩に行きましょう。",
			6
		);
		expect(phrases.length).toBeGreaterThan(2);
		expect(phrases.map((p) => p.text).join("")).toBe(
			"今日は天気がいいです。散歩に行きましょう。"
		);
		expect(phrases.every((p) => p.text.length <= 8)).toBe(true);
	});
});

describe("readerKeyAction", () => {
	const k = (
		key: string,
		code: string,
		mods: Partial<ReaderKeyFacts> = {}
	): ReaderKeyFacts => ({
		key,
		code,
		metaKey: false,
		ctrlKey: false,
		altKey: false,
		repeat: false,
		...mods
	});
	it("maps reader keys and fences the chat behind", () => {
		expect(readerKeyAction(k(" ", "Space"))).toBe("tap");
		expect(readerKeyAction(k("Enter", "Enter"))).toBe("tap");
		expect(readerKeyAction(k("ArrowRight", "ArrowRight"))).toBe("next");
		expect(readerKeyAction(k("ArrowLeft", "ArrowLeft"))).toBe("prev");
		expect(readerKeyAction(k("Escape", "Escape"))).toBe("close");
		expect(readerKeyAction(k("j", "KeyJ"))).toBe("swallow");
		expect(readerKeyAction(k("q", "KeyQ", { metaKey: true }))).toBe("pass");
	});
});
