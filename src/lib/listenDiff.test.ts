import { describe, expect, it } from "vitest";
import { diffGuess, diffWords, type DiffOp } from "./listenDiff";

const kinds = (ops: DiffOp[]): string => ops.map((o) => o.kind).join(" ");

describe("diffGuess", () => {
	it("accents and elisions typed loosely count as heard (near)", () => {
		const d = diffGuess(
			"Il a été interrogé sur la possibilité d'une épidémie",
			"il a ete interroge sur la possibilite dune epidemie",
			"fr"
		);
		expect(d.ops.filter((o) => o.kind === "near").map((o) => o.ref)).toEqual([
			"été",
			"interrogé",
			"possibilité",
			"d'une",
			"épidémie"
		]);
		expect(d.got).toBe(d.total);
	});

	it("pairs a mishearing with the word it replaced", () => {
		const d = diffGuess(
			"Ce qui est incroyable, c'est que Trump",
			"ce qui est incroyable c'est quand Trump",
			"fr"
		);
		const wrong = d.ops.filter((o) => o.kind === "wrong");
		expect(wrong).toEqual([{ kind: "wrong", ref: "que", guess: "quand" }]);
	});

	it("Japanese and Chinese diff per character", () => {
		expect(diffWords("今日は雨です。", "ja")).toEqual([
			"今",
			"日",
			"は",
			"雨",
			"で",
			"す"
		]);
		const d = diffGuess("今日は雨です。", "今日は飴です", "ja");
		expect(kinds(d.ops)).toBe("ok ok ok wrong ok ok");
		expect(diffGuess("我们走吧", "我们走", "zh").got).toBe(3);
	});
});
