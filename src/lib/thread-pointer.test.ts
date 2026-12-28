// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { watchThreadPointer } from "./thread-pointer";

let page: AbortController;
function setup() {
	page = new AbortController();
	const order: string[] = [];
	const record = (name: string) => () => {
		order.push(name);
	};
	const selection = {
		downText: "before",
		guardPopupSelection: vi.fn<(event: MouseEvent) => void>(record("guard")),
		badgePressed: record("badge"),
		preserveMessageHighlight: record("preserve"),
		snapSelection: record("snap"),
		armMessageDrag: record("drag"),
		move: vi.fn(),
		trimMessageDrag: vi.fn(),
		onMouseUp: vi.fn(),
		onDoubleClick: vi.fn(),
		reset: vi.fn(),
		destroy: vi.fn()
	};
	const actions = {
		dismissReview: record("dismiss"),
		removedBadge: vi.fn(() => false),
		openBadge: vi.fn(record("open")),
		hover: vi.fn(),
		contextMenu: vi.fn(),
		middle: {
			messageAt: vi.fn(),
			fold: vi.fn(),
			step: vi.fn(),
			shortcuts: vi.fn()
		}
	};
	watchThreadPointer(page.signal, selection, actions);
	const badge = document.body.appendChild(document.createElement("button"));
	badge.dataset.annBadge = "note";
	const icon = badge.appendChild(document.createElement("span"));
	function press() {
		const event = new MouseEvent("mousedown", {
			bubbles: true,
			cancelable: true,
			clientX: 7,
			clientY: 13
		});
		icon.dispatchEvent(event);
		return event;
	}
	return { order, selection, actions, press, badge };
}

afterEach(() => {
	page.abort();
	document.body.replaceChildren();
});

it("offers the badge the press before selection and drag handling", () => {
	const { press, order, actions } = setup();
	expect(press().defaultPrevented).toBe(true);
	expect(order).toEqual([
		"guard",
		"dismiss",
		"badge",
		"open",
		"preserve",
		"snap",
		"drag"
	]);
	expect(actions.openBadge).toHaveBeenCalledWith("note", { x: 7, y: 13 });
});

it("honors the popup selection guard and ignores a follow-up press on a removed badge", () => {
	const { press, selection, actions, order, badge } = setup();
	selection.guardPopupSelection.mockImplementationOnce((event) =>
		event.stopImmediatePropagation()
	);
	press();
	expect(order).toEqual([]);
	badge.className = "ann-wrap";
	actions.removedBadge.mockReturnValue(true);
	expect(press().defaultPrevented).toBe(false);
	expect(order).toEqual(["guard", "badge", "preserve", "snap", "drag"]);
	expect(actions.openBadge).not.toHaveBeenCalled();
});

it("reads the current press text and detaches pointer and document listeners on abort", () => {
	const { selection, actions, press } = setup();
	selection.downText = "current";
	const menu = new MouseEvent("contextmenu");
	window.dispatchEvent(menu);
	expect(actions.contextMenu).toHaveBeenCalledWith(menu, "current");
	window.dispatchEvent(new Event("blur"));
	document.dispatchEvent(new Event("selectionchange"));
	page.abort();
	press();
	window.dispatchEvent(new Event("blur"));
	document.dispatchEvent(new Event("selectionchange"));
	expect(selection.reset).toHaveBeenCalledOnce();
	expect(selection.trimMessageDrag).toHaveBeenCalledOnce();
	expect(selection.destroy).toHaveBeenCalledOnce();
	expect(actions.openBadge).not.toHaveBeenCalled();
});
