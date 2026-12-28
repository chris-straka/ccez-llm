// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { activeChat, createChatState, newChat, renameChat } from "./chat";
import { createSidebarList } from "./sidebar-list.svelte";

function setup() {
	const store = { getItem: () => null, setItem: () => {} };
	const state = createChatState(store);
	for (const name of ["Paris", "Berlin", "Parler"]) {
		if (state.chats[0]?.title) newChat(state, store);
		renameChat(state, activeChat(state).id, name, store);
	}
	const env = { open: true, navigate: vi.fn(), drop: vi.fn(), enter: vi.fn() };
	const list = createSidebarList(state, env);
	list.search = "par";
	document.body.innerHTML = "<aside><input/><ul></ul></aside>";
	const aside = document.querySelector("aside")!;
	const buttons = list.visible().map((item) => {
		const li = document.createElement("li");
		const button = document.createElement("button");
		button.className = "side-chat";
		button.dataset.chatId = item.id;
		button.scrollIntoView = vi.fn();
		li.append(button);
		aside.querySelector("ul")!.append(li);
		return button;
	});
	aside.addEventListener("keydown", (event) => list.handleKey(event));
	const press = (key: string, at: Element = aside) =>
		!at.dispatchEvent(
			new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
		);
	return { list, env, state, buttons, press };
}
afterEach(() => {
	document.body.replaceChildren();
	localStorage.clear();
});
it("walks filtered rows and lets a directly focused row override the cursor", () => {
	const { list, env, state, buttons, press } = setup();
	expect(list.visible().map((c) => c.title)).toEqual(["Paris", "Parler"]);
	expect(press("k", buttons[1])).toBe(true);
	expect(document.activeElement).toBe(buttons[0]);
	expect(env.navigate).toHaveBeenCalledExactlyOnceWith(state.chats[0]!.id);
	press("Enter", buttons[1]);
	expect(env.navigate).toHaveBeenLastCalledWith(state.chats[2]!.id);
	expect(env.enter).toHaveBeenCalledOnce();
});
it("keeps typing in search and reopens the current chat on bare Space", () => {
	const { press, env } = setup();
	expect(press("j", document.querySelector("input")!)).toBe(false);
	expect(press(" ")).toBe(true);
	expect(env.enter).toHaveBeenCalledOnce();
	expect(env.navigate).not.toHaveBeenCalled();
});
it("cancels rename without saving and commits the next edit to its own row", () => {
	const { list, state } = setup();
	list.startRename(state.chats[0]!);
	list.renameDraft = "Cancelled";
	list.cancelRename();
	list.commitRename();
	expect(state.chats[0]?.title).toBe("Paris");
	list.startRename(state.chats[1]!);
	list.renameDraft = "New name";
	list.commitRename();
	expect(state.chats[1]?.title).toBe("New name");
});
