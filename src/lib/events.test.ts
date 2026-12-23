// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import {
	isClickControlTarget,
	isEditableTarget,
	isFieldTarget,
	isIdleOwnedTarget,
	isInspectFieldTarget,
	isInteractiveTarget,
	isMathTarget,
	isScrollEnterOwnedTarget,
	isSpaceInteractiveTarget,
	isTapOverlayTarget,
	mouseupKeepsSelection,
	isAnnotationUiTarget,
	middleDragGesture,
	flickZoneOfTarget
} from "./events";

describe("page event idioms", () => {
	it("spots plain form fields only", () => {
		document.body.innerHTML =
			'<input id="i"><textarea id="t"></textarea><select id="s"></select><div id="d" contenteditable="true">x</div><p id="p">y</p>';
		const byId = (id: string): Element | null => document.getElementById(id);
		expect(isFieldTarget(byId("i"))).toBe(true);
		expect(isFieldTarget(byId("t"))).toBe(true);
		expect(isFieldTarget(byId("s"))).toBe(true);
		expect(isFieldTarget(byId("d"))).toBe(false);
		expect(isFieldTarget(byId("p"))).toBe(false);
		expect(isFieldTarget(null)).toBe(false);
	});

	it("includes rich editors in the editable check", () => {
		document.body.innerHTML =
			'<input id="i"><div id="d" contenteditable="true">x</div><p id="p">y</p>';
		const byId = (id: string): Element | null => document.getElementById(id);
		expect(isEditableTarget(byId("i"))).toBe(true);
		expect(isEditableTarget(byId("d"))).toBe(true);
		expect(isEditableTarget(byId("p"))).toBe(false);
		expect(isEditableTarget(null)).toBe(false);
	});

	it("keeps the wider interactive and field spellings apart", () => {
		document.body.innerHTML =
			'<button id="b">x</button><a id="a" href="#">y</a><input id="i"><div id="d" contenteditable="true">z</div>' +
			'<input class="shortcuts-filter" id="f"><p id="p">w</p>';
		const byId = (id: string): Element | null => document.getElementById(id);
		expect(isInteractiveTarget(byId("b"))).toBe(true);
		expect(isInteractiveTarget(byId("a"))).toBe(true);
		expect(isInteractiveTarget(byId("p"))).toBe(false);
		expect(isInspectFieldTarget(byId("f"))).toBe(true);
		expect(isInspectFieldTarget(byId("i"))).toBe(true);
		expect(isInspectFieldTarget(byId("b"))).toBe(false);
		expect(isSpaceInteractiveTarget(byId("b"))).toBe(true);
		expect(isSpaceInteractiveTarget(byId("f"))).toBe(true);
		expect(isSpaceInteractiveTarget(byId("p"))).toBe(false);
	});

	it("treats the news card surface as button-behaved", () => {
		// The card is a div (buttons swallow drag-selection), so it
		// matches the control guards by class: keys, presses, and
		// summons treat it exactly like the button it was.
		document.body.innerHTML =
			'<div class="news-open" id="card"><span class="news-card-title" id="title">Rivière en crue</span></div><p id="p">w</p>';
		const byId = (id: string): Element | null => document.getElementById(id);
		for (const probe of [
			isInteractiveTarget,
			isSpaceInteractiveTarget,
			isIdleOwnedTarget,
			isScrollEnterOwnedTarget,
			isClickControlTarget
		]) {
			expect(probe(byId("card"))).toBe(true);
			expect(probe(byId("title"))).toBe(true);
			expect(probe(byId("p"))).toBe(false);
		}
	});

	it("spots click controls, math, and tap overlays", () => {
		document.body.innerHTML =
			'<button id="b">x</button><summary id="s">y</summary><div class="ccez-code" id="c">z</div>' +
			'<div data-math-index="0" id="m">w</div><aside id="a">v</aside><div class="modal" id="mo">u</div><p id="p">t</p>';
		const byId = (id: string): Element | null => document.getElementById(id);
		expect(isClickControlTarget(byId("b"))).toBe(true);
		expect(isClickControlTarget(byId("s"))).toBe(true);
		expect(isClickControlTarget(byId("c"))).toBe(true);
		expect(isClickControlTarget(byId("p"))).toBe(false);
		expect(isMathTarget(byId("m"))).toBe(true);
		expect(isMathTarget(byId("p"))).toBe(false);
		expect(isTapOverlayTarget(byId("a"))).toBe(true);
		expect(isTapOverlayTarget(byId("mo"))).toBe(true);
		expect(isTapOverlayTarget(byId("b"))).toBe(false);
		expect(isTapOverlayTarget(byId("p"))).toBe(false);
	});

	it("keeps the selection for editable press targets and focused fields", () => {
		document.body.innerHTML =
			'<input id="i"><div id="d" contenteditable="true">x</div><button id="b">y</button><p id="p">z</p>';
		const byId = (id: string): Element | null => document.getElementById(id);
		// A press into a field: the caret just landed there.
		expect(mouseupKeepsSelection(byId("i"), byId("p"))).toBe(true);
		expect(mouseupKeepsSelection(byId("d"), byId("p"))).toBe(true);
		// A button press while a field holds focus (preventDefault
		// presses keep it there): spare the kept caret.
		expect(mouseupKeepsSelection(byId("b"), byId("i"))).toBe(true);
		// Ordinary control presses still clear.
		expect(mouseupKeepsSelection(byId("b"), byId("p"))).toBe(false);
		expect(mouseupKeepsSelection(byId("b"), null)).toBe(false);
		expect(mouseupKeepsSelection(null, null)).toBe(false);
	});

	it("keeps annotation-UI picks out of the menu", () => {
		document.body.innerHTML =
			'<div class="review"><span id="r">note</span></div><div class="ann-pop"><span id="p">draft</span></div>' +
			'<div class="ann-refs-pop"><span id="s">saved</span></div>' +
			'<article><div class="rendered" id="m">prose</div></article><p id="x">other</p>';
		const byId = (id: string): Element | null => document.getElementById(id);
		expect(isAnnotationUiTarget(byId("r"))).toBe(true);
		expect(isAnnotationUiTarget(byId("p"))).toBe(true);
		expect(isAnnotationUiTarget(byId("s"))).toBe(true);
		expect(isAnnotationUiTarget(byId("m"))).toBe(false);
		expect(isAnnotationUiTarget(byId("x"))).toBe(false);
		expect(isAnnotationUiTarget(null)).toBe(false);
	});

	it("keeps the two owned-stage spellings deliberately apart", () => {
		document.body.innerHTML =
			'<div class="lang-menu" id="lm">x</div><summary id="s">y</summary>' +
			'<div class="modal" id="m">z</div><p id="p">w</p>';
		const byId = (id: string): Element | null => document.getElementById(id);
		// Idle-restore yields in the language menu and summaries...
		expect(isIdleOwnedTarget(byId("lm"))).toBe(true);
		expect(isIdleOwnedTarget(byId("s"))).toBe(true);
		expect(isIdleOwnedTarget(byId("m"))).toBe(true);
		expect(isIdleOwnedTarget(byId("p"))).toBe(false);
		// ...while Ctrl+G entry does not.
		expect(isScrollEnterOwnedTarget(byId("lm"))).toBe(false);
		expect(isScrollEnterOwnedTarget(byId("s"))).toBe(false);
		expect(isScrollEnterOwnedTarget(byId("m"))).toBe(true);
		expect(isScrollEnterOwnedTarget(byId("p"))).toBe(false);
	});

	it("classifies middle-drag displacements by dominant axis", () => {
		// Still a press: the shortcuts toggle owns it.
		expect(middleDragGesture(0, 0)).toBeNull();
		expect(middleDragGesture(5, -4)).toBeNull();
		// Horizontal run folds either way.
		expect(middleDragGesture(40, 3)).toBe("fold-message");
		expect(middleDragGesture(-60, -8)).toBe("fold-message");
		// Vertical run switches: up goes older, down newer.
		expect(middleDragGesture(4, -50)).toBe("older-chat");
		expect(middleDragGesture(-6, 80)).toBe("newer-chat");
		// Near-diagonal stays a press: never fold and switch at once.
		expect(middleDragGesture(40, 38)).toBeNull();
		expect(middleDragGesture(30, 60)).toBe("newer-chat");
	});

	it("zones news taps as other, never empty", () => {
		document.body.innerHTML =
			'<main><div class="news-panel">' +
			'<div class="news-chips"><button id="chip">x</button></div>' +
			'<div class="news-open"><span class="news-card-title" id="title">y</span></div></div>' +
			'<article id="msg-0"><div class="rendered" id="body">z</div></article>' +
			'<p id="dead">w</p></main>' +
			'<div class="prompt"><div id="card">v</div></div>';
		const byId = (id: string): Element | null => document.getElementById(id);
		const isArticle = (el: Element): boolean =>
			el.closest('article[id^="msg-"]') !== null;
		// Story taps own themselves (menu, selection): the panel sits
		// in main-column dead space, so without the carve-out they
		// read "empty" — focusing the composer on tap, summoning the
		// quick switcher on hold instead of the annotate menu.
		expect(flickZoneOfTarget(byId("title"), isArticle)).toBe("other");
		expect(flickZoneOfTarget(byId("chip"), isArticle)).toBe("other");
		expect(flickZoneOfTarget(byId("body"), isArticle)).toBe("message");
		expect(flickZoneOfTarget(byId("dead"), isArticle)).toBe("empty");
		expect(flickZoneOfTarget(byId("card"), isArticle)).toBe("prompt");
		expect(flickZoneOfTarget(null, isArticle)).toBe("other");
	});
});
