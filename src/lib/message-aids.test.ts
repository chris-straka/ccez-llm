import { describe, expect, it, vi } from "vitest";
import { newChatMsgId } from "./chat";
import { createMessageAids } from "./message-aids.svelte";
import type { ChatProvider, ChatResult } from "./providers/types";

function setup() {
	const chat = vi.fn<ChatProvider["chat"]>();
	const provider: ChatProvider = { id: "test", chat, stream: vi.fn() };
	const host = {
		provider: vi
			.fn<() => Promise<ChatProvider | null>>()
			.mockResolvedValue(provider),
		missingKey: vi.fn(),
		modelError: vi.fn(),
		localError: vi.fn()
	};
	return { aids: createMessageAids(host), host, chat, id: newChatMsgId() };
}

describe("local readings", () => {
	it("keeps independent pins and only reports a failed dictionary once", () => {
		const { aids, host, id } = setup();
		aids.pin(id, "furigana");
		aids.pin(id, "pinyin");
		const both = aids.activeKinds(id, ["furigana", "pinyin"]);
		expect(both).toEqual(["furigana", "pinyin"]);
		expect(aids.activeKinds(id, ["furigana", "pinyin"])).toBe(both);
		expect(aids.activeKinds(id, ["furigana"])).toEqual(["furigana"]);
		aids.failed(id, "offline");
		aids.failed(id, "offline");
		expect(host.localError).toHaveBeenCalledExactlyOnceWith(
			expect.stringContaining("offline")
		);
		expect(aids.activeKinds(id, ["furigana", "pinyin"])).toEqual(["pinyin"]);
	});

	it("uses the same pins for shortcuts and buttons and ignores unavailable readings", () => {
		const { aids, id } = setup();
		const msg = { id, content: "你好世界" };
		expect(aids.toggle({ id, content: "hello" }, "pinyin", "zh")).toBe(false);
		expect(aids.toggle(msg, "pinyin", "zh")).toBe(true);
		expect(aids.activeKinds(id, ["pinyin"])).toEqual(["pinyin"]);
		aids.unpin(id, "pinyin");
		expect(aids.activeKinds(id, ["pinyin"])).toEqual([]);
	});
});

describe("model readings", () => {
	it("claims a request before provider lookup, sends only Arabic lines and reuses the result", async () => {
		const { aids, id, host, chat } = setup();
		const msg = { id, content: "Hello\nمرحبا\n你好" };
		aids.pin(id, "pinyin");
		chat.mockResolvedValue({ content: "مَرْحَبًا", usage: null });
		const first = aids.pinModel(msg, "tashkeel");
		expect(aids.vocalizing(id)).toBe(true);
		await Promise.all([first, aids.pinModel(msg, "tashkeel")]);
		expect(aids.vocalizing(id)).toBe(false);
		expect(chat.mock.calls[0]?.[0].at(-1)?.content).toBe("مرحبا");
		expect(aids.modelText(msg)).toBe("Hello\nمَرْحَبًا\n你好");
		expect(aids.modelText({ id, content: "different reply" })).toBeNull();
		aids.unpinModel(id);
		expect(aids.modelText(msg)).toBeNull();
		expect(aids.activeKinds(id, ["pinyin"])).toEqual(["pinyin"]);
		await aids.pinModel(msg, "tashkeel");
		expect(aids.modelText(msg)).toBe("Hello\nمَرْحَبًا\n你好");
		expect(host.provider).toHaveBeenCalledOnce();
		expect(chat).toHaveBeenCalledOnce();
	});

	it("ignores a late completion for replaced text without clearing the newer request", async () => {
		const { aids, id, chat } = setup();
		const old = { id, content: "بيت" };
		const next = { id, content: "باب" };
		const late = Promise.withResolvers<ChatResult>();
		const current = Promise.withResolvers<ChatResult>();
		chat.mockReturnValueOnce(late.promise).mockReturnValueOnce(current.promise);
		const first = aids.pinModel(old, "tashkeel");
		await Promise.resolve();
		const second = aids.pinModel(next, "tashkeel");
		expect(chat.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
		late.resolve({ content: "بَيْت", usage: null });
		await first;
		expect(aids.modelText(old)).toBeNull();
		expect(aids.vocalizing(id)).toBe(true);
		current.resolve({ content: "بَاب", usage: null });
		await second;
		expect(aids.modelText(next)).toBe("بَاب");
		expect(aids.vocalizing(id)).toBe(false);
	});

	it("lets the user retry after a missing key or a network error", async () => {
		const { aids, id, host, chat } = setup();
		const msg = { id, content: "قمر" };
		host.provider.mockResolvedValueOnce(null);
		await aids.pinModel(msg, "tashkeel");
		expect(host.missingKey).toHaveBeenCalledOnce();
		expect(aids.vocalizing(id)).toBe(false);
		chat.mockRejectedValueOnce(new Error("offline"));
		await aids.pinModel(msg, "tashkeel");
		expect(host.modelError).toHaveBeenLastCalledWith("offline");
		expect(aids.vocalizing(id)).toBe(false);
		chat.mockResolvedValueOnce({ content: "قَمَر", usage: null });
		await aids.pinModel(msg, "tashkeel");
		expect(host.modelError).toHaveBeenLastCalledWith(null);
		expect(aids.modelText(msg)).toBe("قَمَر");
	});

	it("does not start a chat after teardown during provider lookup", async () => {
		const { aids, id, chat } = setup();
		const request = aids.pinModel({ id, content: "سلام" }, "tashkeel");
		aids.destroy();
		await request;
		expect(chat).not.toHaveBeenCalled();
		expect(aids.vocalizing(id)).toBe(false);
	});
});
