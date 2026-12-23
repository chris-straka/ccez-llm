// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { type AnnotationMark, type AnnotationId } from "./annotations";
import {
	applyMarks,
	deferStampWhileSelected,
	lockSelectionToMessage
} from "./annotations-stamp";

function rootWith(text: string): HTMLDivElement {
	const root = document.createElement("div");
	root.textContent = text;
	return root;
}

/** Base text only: badges and readings are overlay, never content. */
function baseText(root: Element): string {
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	const parts: string[] = [];
	while (walker.nextNode()) {
		const node = walker.currentNode;
		const parent = node.parentNode;
		if (
			parent instanceof Element &&
			parent.closest("[data-ann-badge], rt, rp, .frt")
		) {
			continue;
		}
		parts.push(node.textContent ?? "");
	}
	return parts.join("");
}

describe("applyMarks badges over reading overlays", () => {
	function readingBody(): HTMLDivElement {
		const root = document.createElement("div");
		root.innerHTML =
			'<p><span class="frb">漢字<span class="frt">かんじ</span></span>を読む</p>';
		return root;
	}

	const one: AnnotationMark[] = [
		{ id: "a1" as AnnotationId, number: 1, quote: "漢字を読む" }
	];

	it("never matches a reading as message text", () => {
		const root = readingBody();
		applyMarks(
			root,
			[{ id: "a1" as AnnotationId, number: 1, quote: "かんじ" }],
			false,
			null
		);
		expect(root.querySelector("[data-ann-badge]")).toBeNull();
		expect(root.querySelector(".frt")?.textContent).toBe("かんじ");
	});

	it("re-stamping unwraps anchors without accumulating", () => {
		const root = readingBody();
		applyMarks(root, one, false, null);
		applyMarks(root, one, false, null);
		expect(root.querySelectorAll("[data-ann-badge]")).toHaveLength(1);
		expect(root.querySelectorAll(".ccez-ann-anchor")).toHaveLength(1);
		expect(baseText(root)).toBe("漢字を読む");
	});
});

describe("lockSelectionToMessage", () => {
	const articleOf = (node: Node | null): Element | null => {
		const el = node instanceof Element ? node : node?.parentElement;
		return el?.closest("article") ?? null;
	};

	it("trims a focus that escapes below every message (prompt editor)", () => {
		const root = document.createElement("div");
		root.innerHTML =
			'<article id="msg-0"><div class="rendered"><p>first message here</p></div>' +
			'<div class="actions"><button>読み仮名</button></div></article>' +
			'<div id="composer" contenteditable="true"><p>prompt</p></div>';
		document.body.append(root);
		try {
			const sel = document.getSelection();
			if (!sel) throw new Error("no selection");
			const first = root.querySelector("#msg-0 p")?.firstChild;
			const outside = root.querySelector("#composer p")?.firstChild;
			if (!first || !outside) throw new Error("no text nodes");
			// Double-click past a line's end stretches into the editor;
			// the trim must stop at the prose edge, never bake the aid
			// button's label into the selection.
			sel.setBaseAndExtent(first, 18, outside, 0);
			expect(lockSelectionToMessage(sel, articleOf)).toBe(true);
			expect(sel.focusNode === first || first.contains(sel.focusNode)).toBe(
				true
			);
			expect(sel.toString()).toBe("");
		} finally {
			root.remove();
			document.getSelection()?.removeAllRanges();
		}
	});
});

describe("applyMarks wash over paragraphs", () => {
	it("keeps a held highlight on its words when a badge files before it", () => {
		const root = rootWith("alpha and beta here");
		document.body.append(root);
		try {
			const sel = document.getSelection();
			if (!sel) throw new Error("no selection");
			const text = root.firstChild;
			if (!(text instanceof Text)) throw new Error("no text");
			sel.setBaseAndExtent(text, 10, text, 14);
			expect(sel.toString()).toBe("beta");
			// A note on "alpha" files: its badge (digits) lands before
			// the held highlight on the re-stamp.
			applyMarks(
				root,
				[{ id: "a1" as AnnotationId, number: 12, quote: "alpha" }],
				false,
				null
			);
			expect(root.querySelector("[data-ann-badge]")).not.toBeNull();
			expect(sel.toString()).toBe("beta");
		} finally {
			root.remove();
			document.getSelection()?.removeAllRanges();
		}
	});

	it("never anchors in the correction diff under a message", () => {
		const root = document.createElement("div");
		root.innerHTML =
			'<p>je suis allé</p><div class="correction"><del>allé</del> <ins>allée</ins></div>';
		applyMarks(
			root,
			[{ id: "a1" as AnnotationId, number: 1, quote: "allé", at: 1 }],
			false,
			null
		);
		// Only one "allé" is the message's own: the second repeat
		// doesn't exist, so no badge lands in the diff.
		expect(root.querySelector(".correction [data-ann-badge]")).toBeNull();
	});
});

describe("tashkeel-anchored marks", () => {
	// Same words, bare vs vocalized: markers anchor to the base text
	// and must survive the aid toggle either way.
	const BASE = "مرحبا بك";
	const VOCALIZED = "مَرحَبًا بِكَ";

	it("keeps the badge when tashkeel is removed (aid unpinned)", () => {
		const marks: AnnotationMark[] = [
			{ id: "a1" as AnnotationId, number: 1, quote: VOCALIZED }
		];
		const root = rootWith(VOCALIZED);
		applyMarks(root, marks, false, null);
		expect(root.querySelector("[data-ann-badge]")).not.toBeNull();
		// Unpinning the aid swaps the body back to the bare base text;
		// the re-stamp must re-anchor instead of dropping the badge.
		root.textContent = BASE;
		applyMarks(root, marks, false, null);
		expect(root.querySelector("[data-ann-badge]")).not.toBeNull();
		expect(baseText(root)).toBe(BASE);
	});
});

describe("grapheme-cluster-safe stamping", () => {
	const VOCALIZED = "مَرحَبًا بِكَ";

	/** Text nodes starting with a combining mark: a split cluster. */
	function strandedMarks(root: Element): string[] {
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		const bad: string[] = [];
		while (walker.nextNode()) {
			const node = walker.currentNode;
			const parent = node.parentNode;
			if (
				parent instanceof Element &&
				parent.closest("[data-ann-badge], rt, rp, .frt")
			)
				continue;
			const text = node.textContent ?? "";
			if (/^[\p{Mn}\p{Me}]/u.test(text)) bad.push(text);
		}
		return bad;
	}

	it("wraps a partial bare quote over vocalized text without splitting", () => {
		const root = rootWith(VOCALIZED);
		// Bare "مرحب" ends on a base letter carrying a mark in the
		// node: the wash must expand to the cluster end, not cut it.
		applyMarks(
			root,
			[{ id: "a1" as AnnotationId, number: 1, quote: "مرحب" }],
			false,
			"a1"
		);
		expect(root.querySelector("mark.ccez-ann")).not.toBeNull();
		expect(strandedMarks(root)).toEqual([]);
	});
});

describe("deferStampWhileSelected", () => {
	function paragraph(text: string): HTMLElement {
		const root = document.createElement("p");
		root.textContent = text;
		document.body.append(root);
		return root;
	}
	// Past the settle wait (STAMP_SETTLE_MS).
	const flush = () => new Promise((r) => setTimeout(r, 450));

	it("keeps waiting through a selection that empties for a moment", async () => {
		const root = paragraph("مرحبا بالعالم");
		const text = root.firstChild!;
		window.getSelection()?.setBaseAndExtent(text, 0, text, 5);
		const run = vi.fn();
		expect(deferStampWhileSelected(root, run, true)).toBe(true);
		// A handle drag across a bidi edge: gone, then back at once.
		window.getSelection()?.removeAllRanges();
		document.dispatchEvent(new Event("selectionchange"));
		window.getSelection()?.setBaseAndExtent(text, 0, text, 7);
		document.dispatchEvent(new Event("selectionchange"));
		await flush();
		expect(run).not.toHaveBeenCalled();
		window.getSelection()?.removeAllRanges();
		document.dispatchEvent(new Event("selectionchange"));
		await flush();
		expect(run).toHaveBeenCalledOnce();
		root.remove();
	});
});
