// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import {
	extractThoughts,
	renderMarkdown,
	renderMessage,
	applyPasteFolds,
	messageCopyText
} from "./render";
import type { AttachTagModel } from "./attachments";

describe("thoughts", () => {
	it("treats an unclosed tag as streaming thoughts", () => {
		const { thoughts, body } = extractThoughts(
			"Answer so far<think>still thinking…"
		);
		expect(thoughts).toBe("still thinking…");
		expect(body).toBe("Answer so far");
	});
});

describe("markdown rendering", () => {
	it("runs only runnable fences: text and unknown labels get copy alone", () => {
		for (const fence of ["text", "", "haskell"]) {
			const { html } = renderMarkdown("```" + fence + "\nhello\n```");
			expect(html).toContain('class="ccez-code-copy"');
			expect(html).not.toContain("ccez-code-run");
		}
		for (const fence of ["python", "js", "bash"]) {
			const { html } = renderMarkdown("```" + fence + "\nhello\n```");
			expect(html).toContain('class="ccez-code-run"');
		}
	});

	it("strips scripts and dangerous attributes", () => {
		const { html } = renderMarkdown(
			'hello <script>alert(1)</script><img src="x" onerror="alert(2)">'
		);
		expect(html).not.toContain("<script");
		expect(html).not.toContain("onerror");
		expect(html).toContain("hello");
	});

	it("strips correction blocks: the answer renders, the block diffs elsewhere", () => {
		const { html, codes } = renderMessage(
			"Bien sûr !\n\n```correction\nJe vais au parc\n```",
			false
		);
		expect(html).toContain("Bien sûr");
		expect(html).not.toContain("correction");
		expect(html).not.toContain("Je vais au parc");
		expect(codes).toHaveLength(0);
	});

	it("directs mixed Arabic and English blocks by their majority", () => {
		const { html } = renderMarkdown(
			"مَا is what\n\nهذا كتاب جميل جدا\n\n1. الأول\n2. الثاني"
		);
		// First-strong would make this RTL and show "is what مَا".
		expect(html).toContain('<p dir="ltr">مَا is what</p>');
		expect(html).toContain('<p dir="rtl">هذا كتاب جميل جدا</p>');
		// The list takes a side too, so its markers and indent follow.
		expect(html).toMatch(/<ol dir="rtl">\s*<li dir="rtl">الأول<\/li>/);
	});
});

describe("model HTML that could fool or restyle the app", () => {
	const html = (md: string) => renderMessage(md, false).html;
	it("drops style sheets, forms and fields, keeps a task list's checkbox", () => {
		const out = html(
			'<style>body{display:none}</style><form action="https://x"><input type="password"><textarea></textarea></form>\n\n- [x] done'
		);
		expect(out).not.toMatch(/<style|<form|<textarea|password|action=/);
		expect(out).toMatch(/type="checkbox"/);
	});
	it("drops ids and styles that pin something over the app", () => {
		const out = html(
			'<div id="app" style="position:fixed;inset:0">Enter your key</div> <span style="color:red">red</span>'
		);
		expect(out).not.toMatch(/id="app"|position/);
		expect(out).toMatch(/color:\s*red/);
	});
});

describe("sent-message tags", () => {
	const img: AttachTagModel = {
		id: "img-1",
		kind: "image",
		name: "shot.png",
		tokens: 85,
		open: false,
		dataUrl: "data:image/png;base64,AAA",
		text: null
	};

	it("rebuilds literals as fold buttons paired by kind order", () => {
		const { html } = renderMarkdown("[Pasted image] what do you see here?", [
			img
		]);
		expect(html).toContain('class="paste-fold sent-fold"');
		expect(html).toContain('data-sent-toggle="img-1"');
		expect(html).toContain("[Pasted image]");
		expect(html).not.toContain("sent-card");
		expect(html).toContain("what do you see here?");
	});

	it("leaves literals inside code alone", () => {
		const { html } = renderMarkdown("`[Pasted image]`", [img]);
		expect(html).not.toContain("sent-tag");
	});
});

describe("applyPasteFolds", () => {
	it("ignores invalid and overlapping folds", () => {
		const out = applyPasteFolds("abcdef", [
			{ start: 1, end: 3, chars: 2 },
			{ start: 2, end: 5, chars: 3 },
			{ start: -2, end: 1, chars: 3 },
			{ start: 4, end: 99, chars: 95 }
		]);
		expect(out).toContain('data-paste-fold="0"');
		expect(out.match(/data-paste-fold/g)).toHaveLength(1);
	});
});

describe("messageCopyText", () => {
	it("redacts message bodies for copy", () => {
		expect(messageCopyText("hello", "user", false)).toBe("hello");
		expect(messageCopyText("hello", "assistant", false)).toBe("hello");
	});

	it("excludes correction blocks from assistant copy", () => {
		expect(
			messageCopyText(
				"Bien sûr !\n\n```correction\nJe vais au parc\n```",
				"assistant",
				false
			)
		).toBe("Bien sûr !");
	});
});
