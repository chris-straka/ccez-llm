// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { pageExcerpt, selectQuote } from "./browser";

describe("annotating a page's selection", () => {
	it("stays on the selection's line: a card's heading and links aren't the sentence", () => {
		const block =
			"More Images\nMarché de Noël\nUn marché de Noël est un marché en plein air qui se tient traditionnellement pendant l'Avent. On y trouve tout.\nContinued in Wikipedia (FR)";
		expect(pageExcerpt("traditionnellement", block)).toBe(
			"Un marché de Noël est un marché en plein air qui se tient traditionnellement pendant l'Avent."
		);
	});

	it("selects the quote again inside the chat's message, across its elements", () => {
		document.body.innerHTML =
			'<article id="msg-3"><div class="rendered"><p>Il <em>attire</em> chaque année</p><p>— <a href="#">Wikipédia</a></p></div></article>';
		const root = document.querySelector(".rendered")!;
		expect(selectQuote(root, "attire chaque")).toBe(true);
		expect(document.getSelection()?.toString()).toBe("attire chaque");
		expect(selectQuote(root, "absent")).toBe(false);
	});
});
