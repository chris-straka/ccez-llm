// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { handlePromptShortcut } from "./prompt-shortcuts";
import type { StageOwnerFlags } from "./chrome";

afterEach(() => document.body.replaceChildren());

const clear: StageOwnerFlags = {
	shortcutsOpen: false,
	settingsOpen: false,
	searchOpen: false,
	inspectOpen: false,
	findOpen: false,
	sidebarOpen: false
};

function setup(idle: StageOwnerFlags | null = null) {
	document.body.innerHTML =
		'<div class="prompt"><textarea class="ta-input"></textarea></div><input class="shortcuts-filter">';
	const composer = document.querySelector("textarea")!;
	const filter = document.querySelector("input")!;
	const context = {
		idle,
		inspect: vi.fn(() => false),
		restore: vi.fn(),
		dismiss: vi.fn(),
		editing: false,
		hasAttachments: false,
		text: vi.fn(() => "")
	};
	function press(
		key: string,
		target: HTMLElement = composer,
		init: KeyboardEventInit = {}
	) {
		const event = new KeyboardEvent("keydown", {
			key,
			cancelable: true,
			...init
		});
		target.dispatchEvent(event);
		const handled = handlePromptShortcut(event, context);
		return { handled, prevented: event.defaultPrevented };
	}
	return { composer, filter, press, context };
}

it("dismisses an empty prompt once and suppresses subsequent Space repeats", () => {
	const { press, composer, context } = setup();
	expect(press(" ")).toEqual({ handled: true, prevented: true });
	expect(press(" ", composer, { repeat: true })).toEqual({
		handled: true,
		prevented: true
	});
	expect(context.dismiss).toHaveBeenCalledOnce();
	expect(context.text).toHaveBeenCalledOnce();
});

it("leaves the filter's default text entry intact while blocking chat shortcuts", () => {
	const { press, filter, context } = setup();
	expect(press(" ", filter)).toEqual({ handled: true, prevented: false });
	expect(press("Escape", filter)).toEqual({ handled: false, prevented: false });
	expect(context.text).not.toHaveBeenCalled();
});

it("reads the draft only for a possible dismissal in the composer", () => {
	const { press, composer, context } = setup();
	expect(press("d").handled).toBe(false);
	expect(press("Enter", document.body).handled).toBe(false);
	expect(press("Enter", composer, { shiftKey: true }).handled).toBe(false);
	context.hasAttachments = true;
	expect(press("\\").handled).toBe(false);
	expect(context.text).not.toHaveBeenCalled();
	context.hasAttachments = false;
	context.text.mockReturnValue("draft");
	expect(press("Enter")).toEqual({ handled: false, prevented: false });
	expect(context.text).toHaveBeenCalledOnce();
	expect(context.dismiss).not.toHaveBeenCalled();
});

it("distinguishes a stale event after send from a deliberate restore", () => {
	const { composer, press, context } = setup(clear);
	press("Enter");
	expect(context.restore).not.toHaveBeenCalled();
	composer.focus();
	expect(press("Enter")).toEqual({ handled: true, prevented: true });
	expect(context.restore).toHaveBeenCalledOnce();
});

it("guards the hidden editor before the inspector gets a key", () => {
	const { press, context } = setup(clear);
	expect(press("h")).toEqual({ handled: true, prevented: true });
	expect(press("i", document.body)).toEqual({ handled: true, prevented: true });
	expect(context.restore).toHaveBeenCalledOnce();
	expect(context.inspect).not.toHaveBeenCalled();
	expect(context.text).not.toHaveBeenCalled();
});

it("lets an overlay block restore and the inspector handle its own keys", () => {
	const { press, context } = setup({ ...clear, inspectOpen: true });
	expect(press("i", document.body).handled).toBe(false);
	context.inspect.mockReturnValue(true);
	expect(press("h", document.body).handled).toBe(true);
	expect(context.restore).not.toHaveBeenCalled();
	expect(context.text).not.toHaveBeenCalled();
});
