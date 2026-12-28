// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import {
	selectWordAtPoint,
	selectSentenceAtPoint,
	selectParagraphAtPoint
} from "./tap-selection";
import { hoverWordRange, selectionHitsPoint } from "./word-at-point";

afterEach(() => {
	window.getSelection()?.removeAllRanges();
	Reflect.deleteProperty(document, "caretRangeFromPoint");
	document.body.replaceChildren();
});

function caret(node: Node, offset: number) {
	const range = document.createRange();
	range.setStart(node, offset);
	range.collapse(true);
	document.caretRangeFromPoint = () => range;
}

it("selects a word, sentence or paragraph across inline formatting", () => {
	document.body.innerHTML =
		'<div class="messages"><div class="rendered"><p>First. A <b>cof</b>fee please. Next.</p></div></div>';
	caret(document.querySelector("b")!.firstChild!, 1);
	const text = () => window.getSelection()?.toString();
	expect(selectWordAtPoint(5, 5)).toBe(true);
	expect(text()).toBe("coffee");
	expect(selectSentenceAtPoint(5, 5)).toBe(true);
	expect(text()).toBe("A coffee please.");
	expect(selectParagraphAtPoint(5, 5)).toBe(true);
	expect(text()).toBe("First. A coffee please. Next.");
});

it("keeps an existing selection outside prose and accepts news headlines", () => {
	document.body.innerHTML =
		'<span class="news-card-title">City news</span><button>Settings</button>';
	const point = { x: 1, y: 1 };
	caret(document.querySelector("span")!.firstChild!, 2);
	expect(hoverWordRange(point)?.word).toBe("City");
	expect(selectWordAtPoint(1, 1)).toBe(true);
	caret(document.querySelector("button")!.firstChild!, 2);
	expect(hoverWordRange(point)).toBeNull();
	expect(selectWordAtPoint(1, 1)).toBe(false);
	expect(window.getSelection()?.toString()).toBe("City");
});

it("only treats clicks on a selection fragment as a selection hit", () => {
	document.body.textContent = "Hello";
	const range = document.createRange();
	range.selectNodeContents(document.body);
	Object.defineProperty(range, "getClientRects", {
		value: () => [new DOMRect(20, 10, 20, 10), new DOMRect(0, 30, 15, 10)]
	});
	window.getSelection()?.addRange(range);
	expect(selectionHitsPoint(18, 12)).toBe(true);
	expect(selectionHitsPoint(3, 35)).toBe(true);
	expect(selectionHitsPoint(3, 12)).toBe(false);
});
