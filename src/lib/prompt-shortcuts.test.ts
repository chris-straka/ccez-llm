// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { idlePromptKey, promptKey } from "./prompt-shortcuts";

afterEach(() => document.body.replaceChildren());

function setup() {
	document.body.innerHTML =
		'<div class="prompt"><textarea class="ta-input"></textarea></div><input class="shortcuts-filter">';
	const composer = document.querySelector("textarea")!;
	const filter = document.querySelector("input")!;
	const context = {
		editing: false,
		hasAttachments: false,
		text: vi.fn(() => "")
	};
	function press(
		key: string,
		target: HTMLElement = composer,
		init: KeyboardEventInit = {}
	) {
		const event = new KeyboardEvent("keydown", { key, ...init });
		target.dispatchEvent(event);
		return promptKey(event, context);
	}
	return { composer, filter, press, context };
}

it("shares the draft guard across Enter, Space and backslash", () => {
	const { press, composer, context } = setup();
	for (const key of ["Enter", " ", "\\"]) {
		context.hasAttachments = false;
		expect(press(key)).toBe("dismiss-composer");
		context.hasAttachments = true;
		expect(press(key)).toBeNull();
	}
	expect(press(" ", composer, { repeat: true })).toBe("swallow-repeat");
});
it("does not read the draft while typing or dismiss the prompt from its filter", () => {
	const { press, filter, context } = setup();
	expect(press("d")).toBeNull();
	expect(press(" ", filter)).toBe("field-keeps");
	expect(context.text).not.toHaveBeenCalled();
});
it("distinguishes a stale event after send from a deliberate restore", () => {
	const { composer } = setup();
	const flags = {
		shortcutsOpen: false,
		settingsOpen: false,
		searchOpen: false,
		inspectOpen: false,
		findOpen: false,
		sidebarOpen: false
	};
	const event = new KeyboardEvent("keydown", { key: "Enter" });
	composer.dispatchEvent(event);
	expect(idlePromptKey(event, flags)).toBeNull();
	composer.focus();
	expect(idlePromptKey(event, flags)).toBe("restore");
	expect(
		idlePromptKey(new KeyboardEvent("keydown", { key: "i" }), {
			...flags,
			settingsOpen: true
		})
	).toBeNull();
});
