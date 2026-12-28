// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { createMessageDrag } from "./message-drag";

function setup() {
	document.body.innerHTML =
		'<main class="messages"><article id="msg-0"><p class="rendered">one</p></article><article id="msg-1"><p class="rendered">two</p></article></main>';
	const first = document.querySelector(".rendered")!;
	const second = document.querySelectorAll(".rendered")[1]!;
	const drag = createMessageDrag(
		(node) =>
			(node instanceof Element ? node : node?.parentElement)?.closest(
				"article"
			) ?? null
	);
	function press(guarded = false, android = false) {
		const event = new MouseEvent("mousedown", { detail: 3, cancelable: true });
		first.dispatchEvent(event);
		drag.begin(event, guarded, android);
		return event;
	}
	return { drag, first, second, press };
}

afterEach(() => {
	window.getSelection()?.removeAllRanges();
	document.body.replaceChildren();
});

it("contains moved selections until release and leaves clicks selectable", () => {
	const { drag, first, second, press } = setup();
	expect(press().defaultPrevented).toBe(true);
	drag.move(new MouseEvent("mousemove", { clientX: 4 }));
	expect(second.hasAttribute("data-drag-none")).toBe(false);
	expect(drag.release(new MouseEvent("mouseup", { clientX: 4 }))).toBe(false);
	press();
	drag.move(new MouseEvent("mousemove", { clientX: 5 }));
	expect(first.closest("[data-drag-anchor]")).toBe(first.parentElement);
	expect(second.getAttribute("data-drag-none")).toBe("1");
	expect(drag.trim()).toBe(true);
	expect(drag.release(new MouseEvent("mouseup", { clientX: 5 }))).toBe(true);
	expect(second.hasAttribute("data-drag-none")).toBe(false);
	expect(drag.trim()).toBe(false);
});

it("respects guarded presses, native touch selection and focus loss", () => {
	const { drag, second, press } = setup();
	expect(press(true).defaultPrevented).toBe(false);
	drag.move(new MouseEvent("mousemove", { clientX: 20 }));
	expect(drag.trim()).toBe(false);
	expect(second.hasAttribute("data-drag-none")).toBe(false);
	expect(press(false, true).defaultPrevented).toBe(false);
	drag.move(new MouseEvent("mousemove", { clientX: 30 }));
	expect(second.hasAttribute("data-drag-none")).toBe(true);
	drag.clearContainment();
	expect(second.hasAttribute("data-drag-none")).toBe(false);
});

it("restores an in-message range collapsed by a drag across another article", () => {
	const { drag, first, second, press } = setup();
	const selection = window.getSelection()!;
	press();
	selection.setBaseAndExtent(first.firstChild!, 0, first.firstChild!, 3);
	drag.move(new MouseEvent("mousemove", { clientX: 12 }));
	selection.collapse(second.firstChild, 0);
	drag.trim();
	expect(selection.toString()).toBe("one");
});
