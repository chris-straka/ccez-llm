import { describe, expect, it } from "vitest";
import { cleanPhraseForm } from "./phrase-list";

describe("cleanPhraseForm", () => {
	it("falls back to the quote when the reply rambles", () => {
		expect(cleanPhraseForm("", "s'est éloigné")).toBe("s'est éloigné");
		expect(
			cleanPhraseForm(
				"The dictionary form here would be the reflexive verb s'éloigner meaning to move away",
				"s'est éloigné"
			)
		).toBe("s'est éloigné");
	});
});
