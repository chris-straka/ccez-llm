// @vitest-environment jsdom
import { tick } from "svelte";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { activeChat, createChatState, newChatId, newChatMsgId } from "./chat";
import { createThreadCursor } from "./thread-cursor.svelte";

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
	document.body.replaceChildren();
});

function setup() {
	const view = activeChat(createChatState());
	view.messages = ["first", "second", "last"].map((content) => ({
		id: newChatMsgId(),
		role: "user",
		content,
		usage: null,
		error: null
	}));
	const box = document.body.appendChild(document.createElement("section"));
	Object.defineProperty(box, "onscrollend", { value: null });
	box.getBoundingClientRect = () => new DOMRect(0, 100, 400, 400);
	function row(index: number, top: number, height: number) {
		const el = box.appendChild(document.createElement("article"));
		el.id = `msg-${index}`;
		el.tabIndex = -1;
		el.getBoundingClientRect = () => new DOMRect(0, top, 400, height);

		return el;
	}
	const first = row(0, 0, 110);
	const second = row(1, 120, 130);
	const last = row(2, 260, 600);
	const prompt = document.body.appendChild(document.createElement("div"));
	prompt.className = "prompt";
	const input = prompt.appendChild(document.createElement("textarea"));
	input.className = "ta-input";
	const host = {
		box,
		view,
		activeCount: view.messages.length,
		editor: {
			focus: vi.fn(() => input.focus()),
			blur: vi.fn(() => input.blur())
		},
		prompt: { idle: false, restore: vi.fn() },
		sidebarCollapsed: true
	};
	return {
		cursor: createThreadCursor(host),
		host,
		input,
		box,
		first,
		second,
		last
	};
}

it("returns to the composer only when navigation began there", () => {
	const { cursor, input, second } = setup();
	input.focus();
	cursor.enterScroll("prompt");
	expect(cursor.fromPrompt).toBe(true);
	expect(cursor.selected).toBe(2);
	expect(document.activeElement).not.toBe(input);
	cursor.move("enter-edit");
	expect(document.activeElement).toBe(input);
	cursor.move("enter-scroll");
	expect(cursor.mode).toBe("scroll");
	expect(cursor.fromPrompt).toBe(false);
	expect(cursor.selected).toBe(1);
	expect(document.activeElement).toBe(second);
	cursor.escape();
	expect(cursor.selected).toBe(-1);
	expect(cursor.mode).toBe("edit");
	expect(document.activeElement).toBe(document.body);
});

it("selects the last short message without forcing focus past the reading line", () => {
	const { cursor, host, second, last } = setup();
	second.remove();
	last.remove();
	host.view.messages.splice(1);
	host.activeCount = 1;
	cursor.move("enter-scroll");
	expect(cursor.selected).toBe(0);
	expect(document.activeElement).toBe(document.body);
});

it("a find result replaces the parked cursor without inheriting a return to the prompt", () => {
	const { cursor } = setup();
	cursor.enterScroll("prompt");
	cursor.enterScroll("thread", 0);
	expect(cursor.selected).toBe(0);
	expect(cursor.fromPrompt).toBe(false);
	cursor.move("exit-scroll");
	expect(cursor.selected).toBe(-1);
});

it("keeps original row indices for reading aids and clamps jumps to the trim marker", () => {
	const { cursor, host, first, second, last } = setup();
	first.remove();
	host.view.trimmedThrough = host.view.messages[1]!.id;
	expect(cursor.centerIndex()).toBe(2);
	const scroll = vi.fn();
	second.scrollIntoView = scroll;
	cursor.move({ index: 0, pulse: false });
	expect(cursor.selected).toBe(1);
	expect(scroll).toHaveBeenCalledWith({
		block: "start",
		behavior: "smooth"
	});
	second.remove();
	last.remove();
	expect(cursor.centerIndex()).toBe(-1);
});

it("highlights only the latest jump, once, even if the fallback timer also elapses", () => {
	const { cursor, box, first, second } = setup();
	cursor.pulse(0);
	cursor.pulse(1);
	box.dispatchEvent(new Event("scrollend"));
	expect(first.classList.contains("landed")).toBe(false);
	expect(second.classList.contains("landed")).toBe(true);
	second.dispatchEvent(new Event("animationend"));
	vi.runAllTimers();
	expect(second.classList.contains("landed")).toBe(false);
	cursor.pulse(0);
	vi.runAllTimers();
	expect(first.classList.contains("landed")).toBe(true);
});

it.each(["chat", "message", "unmount"])(
	"drops a pending jump after a change of %s",
	(change) => {
		const { cursor, host, box, first } = setup();
		cursor.pulse(0);
		if (change === "chat") host.view.id = newChatId();
		if (change === "message") host.view.messages.shift();
		if (change === "unmount") cursor.destroy();
		box.dispatchEvent(new Event("scrollend"));
		vi.runAllTimers();
		expect(first.classList.contains("landed")).toBe(false);
	}
);

it("retries a parked composer through a collapsing sidebar and stops when focus lands", async () => {
	const { cursor, host, input } = setup();
	host.editor.focus.mockImplementationOnce(() => {});
	cursor.edit();
	const sidebar = document.body.appendChild(document.createElement("aside"));
	sidebar.appendChild(document.createElement("button")).focus();
	await tick();
	vi.advanceTimersToNextFrame();
	expect(document.activeElement).toBe(input);
	input.blur();
	vi.runAllTimers();
	expect(host.editor.focus).toHaveBeenCalledTimes(2);
});

it.each(["field", "idle", "scroll", "unmount"])(
	"abandons a pending focus retry on %s",
	async (reason) => {
		const { cursor, host } = setup();
		host.editor.focus.mockImplementationOnce(() => {});
		cursor.edit();
		await tick();
		if (reason === "field")
			document.body.appendChild(document.createElement("input")).focus();
		if (reason === "idle") host.prompt.idle = true;
		if (reason === "scroll") cursor.enterScroll("thread");
		if (reason === "unmount") cursor.destroy();
		vi.runAllTimers();
		expect(host.editor.focus).toHaveBeenCalledOnce();
	}
);
