// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { mathHtml } from "./render-math";
import { renderMarkdown, renderMessage } from "./render";

describe("latex math", () => {
	it("shows a fenced-plus-display pair exactly once", () => {
		const { html } = renderMessage(
			"Quad:\n\n```latex\n$$x = 1$$\n```\n\n$$x = 1$$",
			false
		);
		expect(html.match(/data-math-index="0"/g)).toHaveLength(1);
		expect(html).not.toContain("ccez-code");
	});

	it("keeps invalid math as plain text, never fatal", () => {
		const { html, maths } = renderMarkdown("$$\\notacommand{$$");
		expect(maths).toHaveLength(1);
		expect(html).not.toContain("katex");
		expect(html).toContain("notacommand");
		expect(() =>
			mathHtml({ kind: "display", tex: "   ", raw: "$$   $$" }, 0)
		).not.toThrow();
		expect(
			mathHtml({ kind: "display", tex: "   ", raw: "$$   $$" }, 0)
		).toContain("$$");
	});

	it("leaves unclosed delimiters literal (streaming-safe)", () => {
		const { html, maths } = renderMarkdown("halfway $$x^2 and \\(y");
		expect(maths).toEqual([]);
		expect(html).not.toContain("ccez-math");
		expect(html).toContain("x^2");
	});

	it("never renders math inside fenced code or inline code spans", () => {
		const { html, codes, maths } = renderMarkdown(
			"```tex\n$$x^2$$\n```\n\n`\\(y\\)` and `$$z$$`"
		);
		expect(maths).toEqual([]);
		expect(codes).toHaveLength(1);
		expect(html).not.toContain("ccez-math");
		expect(html).toContain("ccez-code");
	});

	it("leaves prices, mid-word joins, and padded dollars literal", () => {
		const { html, maths } = renderMarkdown(
			"costs $5 and $10, plus a$b and $ x$ done"
		);
		expect(maths).toEqual([]);
		expect(html).not.toContain("ccez-math");
		expect(html).toContain("$5");
	});
});
