// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { learningIn, stampLearning } from "./learningMarks";
import { WordList } from "./wordList.svelte";
import { useWordSource } from "./weakSpots";

describe("Learning words in replies", () => {
	it("shares lookups with cards and respects a known headword over stale inflections", async () => {
		let requests = 0;
		const list = new WordList("https://words.test", async () => {
			requests++;
			return Response.json({ beschlossen: "beschließen" });
		});
		list.statuses = {
			"de:beschließen": "learning",
			"de:beschlossen": "learning",
			"de:trotzdem": "learning",
			"de:wasser": "known"
		};
		const text = "Sie haben es beschlossen, trotzdem kein Wasser.";
		useWordSource(list);
		try {
			const [marks] = await Promise.all([
				learningIn(text, "de"),
				list.replyForms(text, "de-AT")
			]);
			expect([...marks]).toEqual([
				["beschlossen", "beschließen"],
				["trotzdem", "trotzdem"]
			]);
			expect(requests).toBe(1);
			list.statuses["de:beschließen"] = "known";
			expect((await learningIn(text, "de")).has("beschlossen")).toBe(false);
		} finally {
			useWordSource(null);
		}
	});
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
