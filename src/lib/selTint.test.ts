// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
	scopePlainOffset,
	scopePlainText,
	selectionSlices,
	tintSelectionSpans,
	unwrapFuriganaTint
} from "./selTint";

afterEach(() => {
	document.body.innerHTML = "";
	window.getSelection()?.removeAllRanges();
});

function rendered(text: string): HTMLElement {
	const div = document.createElement("div");
	div.className = "rendered";
	div.textContent = text;
	document.body.append(div);
	return div;
}

function selectAll(el: HTMLElement): Range {
	const range = document.createRange();
	range.selectNodeContents(el);
	const sel = window.getSelection();
	if (!sel) throw new Error("no selection");
	sel.removeAllRanges();
	sel.addRange(range);
	return range;
}

describe("scopePlainText and scopePlainOffset", () => {
	it("skip badge digits and ruby readings, keeping offsets aligned", () => {
		const div = rendered("");
		div.innerHTML =
			'夜は<span>日記<button data-ann-badge="x">1</button></span>を' +
			"<ruby>書<rt>か</rt></ruby>きます。";
		expect(scopePlainText(div)).toBe("夜は日記を書きます。");
		const wo = div.childNodes[2];
		expect(wo instanceof Text).toBe(true);
		expect(scopePlainOffset(div, wo as Node, 0)).toBe(4);
		const badgeText = div.querySelector("button")?.firstChild;
		expect(scopePlainOffset(div, badgeText as Node, 0)).toBe(-1);
		// An element container resolves to its first text inside.
		expect(scopePlainOffset(div, div, 1)).toBe(2);
		expect(scopePlainOffset(div, div, div.childNodes.length)).toBe(10);
	});
});

describe("tint + unwrap roundtrip", () => {
	it("wraps the span in its color class and keeps the highlight text", () => {
		const div = rendered("日本語テスト");
		selectAll(div);
		const range = window.getSelection()?.getRangeAt(0);
		if (!range) throw new Error("no range");
		const slices = selectionSlices(range);
		if (!slices) throw new Error("no slices");
		expect(tintSelectionSpans(slices, [{ start: 0, end: 2, color: 1 }])).toBe(
			true
		);
		const wrap = div.querySelector("span.frbt1");
		expect(wrap?.textContent).toBe("日本");
		expect(window.getSelection()?.toString()).toBe("日本語テスト");
		unwrapFuriganaTint();
		expect(div.querySelector("span.frbt1")).toBeNull();
		expect(div.textContent).toBe("日本語テスト");
	});
});
