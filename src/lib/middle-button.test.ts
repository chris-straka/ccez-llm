// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { newChatMsgId } from "./chat";
import { watchMiddleButton } from "./middle-button";

let page: AbortController;
function setup() {
	page = new AbortController();
	const id = newChatMsgId();
	const actions = {
		messageAt: () => id,
		fold: vi.fn(),
		step: vi.fn(),
		shortcuts: vi.fn()
	};
	watchMiddleButton(page.signal, actions);
	document.body.innerHTML =
		'<article id="msg-0"><p>text</p></article><aside class="browser"><button>tab</button></aside>';
	const body = document.querySelector("p")!;
	const mouse = (type: string, x = 0, y = 0, target: Element = body) =>
		target.dispatchEvent(
			new MouseEvent(type, {
				bubbles: true,
				cancelable: true,
				button: 1,
				buttons: type === "mousemove" ? 4 : 0,
				clientX: x,
				clientY: y
			})
		);
	return { actions, id, mouse };
}

afterEach(() => {
	page.abort();
	document.body.replaceChildren();
});

it("folds once and consumes the trailing click, then accepts an ordinary middle click", () => {
	const { actions, id, mouse } = setup();
	mouse("mousedown");
	mouse("mousemove", 180);
	mouse("mousemove", 300);
	mouse("mouseup");
	mouse("auxclick");
	expect(actions.fold).toHaveBeenCalledExactlyOnceWith(id);
	expect(actions.shortcuts).not.toHaveBeenCalled();
	mouse("mousedown");
	mouse("mouseup");
	mouse("auxclick");
	expect(actions.shortcuts).toHaveBeenCalledOnce();
});

it("steps vertically and keeps tab-strip clicks with the browser", () => {
	const { actions, mouse } = setup();
	mouse("mousedown");
	mouse("mousemove", 0, -180);
	mouse("mouseup");
	mouse("auxclick");
	expect(actions.step).toHaveBeenCalledExactlyOnceWith(-1);
	const tab = document.querySelector("button")!;
	mouse("mousedown", 0, 0, tab);
	mouse("auxclick", 0, 0, tab);
	page.abort();
	mouse("auxclick");
	expect(actions.shortcuts).not.toHaveBeenCalled();
});
