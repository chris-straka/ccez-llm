// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { activeChat, createChatState, newChatMsgId } from "./chat";
import { createWaypointMenu } from "./waypoint-menu.svelte";

function setup() {
	const state = createChatState();
	const chat = activeChat(state);
	const box = document.createElement("section");
	for (let i = 0; i < 8; i++) {
		chat.messages.push({
			id: newChatMsgId(),
			role: i % 2 ? "assistant" : "user",
			content: String(i),
			usage: null,
			error: null
		});
		const row = box.appendChild(document.createElement("article"));
		row.id = `msg-${i}`;
		Object.defineProperty(row, "offsetTop", { value: i * 100 });
	}
	const host = { box, previewing: false, tap: vi.fn(), jump: vi.fn() };
	return { menu: createWaypointMenu(state, host), host, chat, box };
}

afterEach(() => {
	vi.useRealTimers();
});

it("navigates to the question's message index and closes both triggers", () => {
	const { menu, host } = setup();
	expect(menu.points).toEqual([0, 2, 4, 6]);
	menu.toggle();
	expect(menu.open).toBe(true);
	menu.jump(menu.points[2]!);
	expect(host.jump).toHaveBeenCalledExactlyOnceWith(4);
	expect(menu.open).toBe(false);
	menu.close();
	expect(host.tap).toHaveBeenCalledTimes(2);
});

it("counts trimmed questions but stops at a missing visible row", () => {
	const { menu, box, chat } = setup();
	chat.trimmedThrough = chat.messages[3]!.id;
	box.querySelector("#msg-0")!.remove();
	box.querySelector("#msg-2")!.remove();
	box.scrollTop = 300;
	menu.refresh();
	expect(menu.position).toBe(3);
	box.querySelector("#msg-4")!.remove();
	box.scrollTop = 600;
	menu.refresh();
	expect(menu.position).toBe(2);
});

it("reads layout after rendering and ignores previews and cancelled frames", () => {
	vi.useFakeTimers();
	const { menu, host, box } = setup();
	menu.watchPosition();
	box.scrollTop = 285;
	vi.advanceTimersToNextFrame();
	expect(menu.position).toBe(3);
	host.previewing = true;
	box.scrollTop = 0;
	menu.refresh();
	expect(menu.position).toBe(3);
	host.previewing = false;
	const cancel = menu.watchPosition();
	cancel?.();
	vi.advanceTimersToNextFrame();
	expect(menu.position).toBe(3);
	menu.refresh();
	expect(menu.position).toBe(1);
});
