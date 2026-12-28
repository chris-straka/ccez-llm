// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { activeChat, createChatState, newChatMsgId } from "./chat";
import { createThreadFind } from "./thread-find.svelte";

function setup() {
	const chat = activeChat(createChatState());
	chat.messages = ["rice bowl", "miso soup", "rice vinegar", "Rice cake"].map(
		(content) => ({
			id: newChatMsgId(),
			content,
			role: "user",
			usage: null,
			error: null
		})
	);
	const land = vi.fn();
	const find = createThreadFind(() => chat, land);
	return { find, chat, land };
}

describe("in-chat find", () => {
	it("wraps within the visible part of the chat and resets when the query changes", () => {
		const { chat, land, find } = setup();
		chat.trimmedThrough = chat.messages[1]!.id;
		find.open();
		find.input("rice");
		expect(find.count).toBe(2);
		expect(land).toHaveBeenLastCalledWith(2, "rice");
		find.step(-1);
		expect(land).toHaveBeenLastCalledWith(3, "Rice");
		find.input("soup");
		expect(land).toHaveBeenLastCalledWith(1, "soup");
		find.input("missing");
		find.step(1);
		expect(land).toHaveBeenCalledTimes(3);
	});
	it("retains the query after an outside press and clears it on explicit close", () => {
		const { find } = setup();
		find.open();
		find.input("rice");
		find.hide();
		expect(find.count).toBe(0);
		find.open();
		expect(find.count).toBe(3);
		find.close();
		expect(find.state.query).toBe("");
	});
	it("continues a phone search at the chosen hit only when more stops exist", async () => {
		const { chat, land, find } = setup();
		expect(find.openAt(chat, "soup", 1)).toBe(false);
		expect(find.openAt(chat, "rice", 1)).toBe(false);
		expect(find.openAt(chat, "from:me rice", 2)).toBe(true);
		await new Promise(requestAnimationFrame);
		expect(find.state.cursor).toBe(1);
		expect(land).toHaveBeenCalledWith(2, "rice");
	});
});
