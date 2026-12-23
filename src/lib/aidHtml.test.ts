// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { aidPinyinHtml, convertAidNode } from "./aidHtml";

describe("convertAidNode", () => {
	it("rubies Han text in pinyin mode, escapes the rest", async () => {
		const converted = await convertAidNode("中文 test", "pinyin", null);
		expect(converted).toContain("<ruby>");
		expect(converted).toContain("test");
	});
});

describe("aidPinyinHtml", () => {
	it("rubies prose but keeps code and math blocks intact", () => {
		const html = aidPinyinHtml(
			"<p>中文段落</p>" +
				'<pre><code>print("中文")\n</code></pre>' +
				'<div class="ccez-math" data-math-index="0"><div class="ccez-math-body">' +
				'<span class="katex">E = mc^2 中文</span></div></div>',
			null
		);
		expect(html).toContain("<ruby>");
		// Code and math carry no ruby and keep their structure.
		expect(html).toContain('<pre><code>print("中文")');
		expect(html).toContain("ccez-math-body");
		expect(html.match(/<ruby>/g)?.length).toBeGreaterThan(0);
		const mathPart = html.slice(html.indexOf("ccez-math"));
		expect(mathPart).not.toContain("<ruby>");
	});
});
