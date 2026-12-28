// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { newChatId, newChatMsgId, type ChatMsg } from "./chat";
import { createMessageClipboard } from "./message-clipboard";

function setup() {
	const pending = Promise.withResolvers<void>();
	const writeText = vi.fn(() => pending.promise);
	vi.stubGlobal("navigator", { clipboard: { writeText } });
	const message: ChatMsg = {
		id: newChatMsgId(),
		content: "original",
		role: "user",
		usage: null,
		error: null
	};
	const other = { ...message, id: newChatMsgId() };
	const host = {
		chat: { id: newChatId(), messages: [other, message] },
		confirm: vi.fn(),
		fail: vi.fn(),
		remove: vi.fn()
	};
	const clipboard = createMessageClipboard(host);
	return { message, other, host, clipboard, writeText, pending };
}

afterEach(() => {
	vi.unstubAllGlobals();
});

it("waits for the clipboard, then follows the original message if its position changed", async () => {
	const { message, host, clipboard, pending, writeText } = setup();
	const cut = clipboard.cut(message, "plain text");
	expect(writeText).toHaveBeenCalledExactlyOnceWith("plain text");
	expect(host.remove).not.toHaveBeenCalled();
	host.chat.messages.shift();
	pending.resolve();
	await cut;
	expect(host.remove).toHaveBeenCalledExactlyOnceWith(0);
	expect(host.confirm).toHaveBeenCalledWith("Cut to clipboard");
});

it.each(["chat", "text", "id"] as const)(
	"keeps the row if its %s changed before the write finished",
	async (change) => {
		const { message, host, clipboard, pending, other } = setup();
		const cut = clipboard.cut(message, message.content);
		if (change === "chat") host.chat.id = newChatId();
		if (change === "text")
			host.chat.messages[1] = { ...message, content: "new reply" };
		if (change === "id")
			host.chat.messages = [other, { ...message, id: newChatMsgId() }];
		pending.resolve();
		await cut;
		expect(host.remove).not.toHaveBeenCalled();
		expect(host.confirm).toHaveBeenCalledWith("Copied");
	}
);

it("does not delete or report success after a failed or unavailable clipboard write", async () => {
	const { message, host, clipboard, pending } = setup();
	const cut = clipboard.cut(message, message.content);
	pending.reject(new Error("permission denied"));
	await cut;
	vi.stubGlobal("navigator", {});
	await clipboard.cut(message, message.content);
	expect(host.remove).not.toHaveBeenCalled();
	expect(host.confirm).not.toHaveBeenCalled();
	expect(host.fail).toHaveBeenCalledTimes(2);
});

it("ignores completion from an unmounted page", async () => {
	const { message, host, clipboard, pending } = setup();
	const cut = clipboard.cut(message, message.content);
	clipboard.destroy();
	pending.resolve();
	await cut;
	expect(host.remove).not.toHaveBeenCalled();
	expect(host.confirm).not.toHaveBeenCalled();
});
