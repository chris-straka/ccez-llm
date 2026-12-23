import { describe, expect, it } from "vitest";
import {
	correctionHtmlFor,
	diffCorrection,
	extractCorrection
} from "./correction";

describe("extractCorrection", () => {
	it("hides an unclosed fence to the end mid-stream", () => {
		const { correction, body } = extractCorrection(
			"Voici :\n\n```correction\nJe vais au"
		);
		expect(correction).toBe("Je vais au");
		expect(body).toBe("Voici :");
	});

	it("joins multiple blocks and leaves other fences alone", () => {
		const { correction, body } = extractCorrection(
			"```js\nconst x = 1;\n```\n\n```correction\nUn\n```\n\n```correction\nDeux\n```"
		);
		expect(correction).toBe("Un\n\nDeux");
		expect(body).toContain("```js");
		expect(body).not.toContain("```correction");
	});
});

describe("diffCorrection", () => {
	it("diffs CJK at the character level", () => {
		expect(diffCorrection("私は公園に行く", "私は公園へ行く")).toEqual([
			{ type: "same", text: "私は公園" },
			{ type: "del", text: "に" },
			{ type: "ins", text: "へ" },
			{ type: "same", text: "行く" }
		]);
	});
});

describe("correctionHtmlFor", () => {
	const block = (text: string): string =>
		`Bien sûr !\n\n\`\`\`correction\n${text}\n\`\`\``;

	it("diffs against the display text, not the baked block", () => {
		const html = correctionHtmlFor(
			'Je vais au le parc\n\nAnnotated selections:\n1. "bonjour" — ?',
			block("Je vais au parc")
		);
		expect(html).toBe('Je vais au <span class="corr-del">le </span>parc');
	});

	it("escapes model HTML in the diff", () => {
		const html = correctionHtmlFor("Hello", block("Hello <b>world</b>"));
		expect(html).toContain("&lt;b&gt;");
		expect(html).not.toContain("<b>");
	});
});
