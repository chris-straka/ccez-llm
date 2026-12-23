// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { stampLearning } from "./learningMarks";

describe("Learning words in replies", () => {
	it("underlines them in the text, not in code or readings, and only whole words", () => {
		const root = document.createElement("div");
		root.innerHTML =
			"<p>Trotzdem ging er. <code>trotzdem</code> trotzdemer</p>";
		stampLearning(root, new Map([["trotzdem", "trotzdem"]]), "de");
		const marks = root.querySelectorAll(".ccez-learning");
		expect(marks.length).toBe(1);
		expect(marks[0]?.textContent).toBe("Trotzdem");
		// Stamping again changes nothing.
		stampLearning(root, new Map([["trotzdem", "trotzdem"]]), "de");
		expect(root.querySelectorAll(".ccez-learning").length).toBe(1);
		stampLearning(root, new Map(), "de");
		expect(root.querySelector(".ccez-learning")).toBeNull();
		expect(root.textContent).toBe("Trotzdem ging er. trotzdem trotzdemer");
	});
});
