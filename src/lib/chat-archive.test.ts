import { INTERRUPTED_REPLY } from "./reply-recovery";
import { describe, it, expect, vi, afterEach } from "vitest";
import {
	createChatState,
	newChat,
	renameChat,
	deleteChat,
	appendAssistantMessage,
	activeChat,
	deleteMessage,
	editMessageContent,
	sendMessage,
	persistChats
} from "./chat";
import { onSaveFailure } from "./save-failure";

function reply(content: string) {
	return {
		id: "fake",
		chat: vi.fn(),
		stream: () => Promise.resolve({ content, usage: null })
	};
}

function tabs() {
	const data = new Map<string, string>();
	const store = {
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => {
			data.set(key, value);
		}
	};
	const first = createChatState(store);
	const id = first.activeChatId;
	renameChat(first, id, "Shared", store);
	appendAssistantMessage(first, id, "Hello", store);
	const load = () => createChatState(store);
	return { store, first, second: load(), id, load };
}
afterEach(() => onSaveFailure(null));

describe("saving from multiple tabs", () => {
	it("checkpoints only the stored reply without clobbering a concurrent rename", async () => {
		const { first, store, id, load } = tabs();
		let finish!: () => void;
		const streamed = new Promise<void>((resolve) => {
			finish = resolve;
		});
		const send = sendMessage(
			first,
			{
				...reply("done"),
				async stream(_messages, cb) {
					cb.onToken("partial");
					expect(activeChat(first).messages.at(-1)?.error).toBeNull();
					const other = load();
					expect(activeChat(other).messages.at(-1)).toMatchObject({
						content: "partial",
						error: INTERRUPTED_REPLY
					});
					renameChat(other, id, "Retitled", store);
					cb.onRoundRetract?.();
					expect(activeChat(load()).messages.at(-1)?.content).toBe("");
					await streamed;
					return { content: "complete", usage: null };
				}
			},
			"",
			"question",
			{},
			store
		);
		expect(activeChat(load()).messages.at(-1)).toMatchObject({
			content: "",
			error: INTERRUPTED_REPLY
		});
		finish();
		await send;
		const saved = activeChat(load());
		expect(saved.title).toBe("Retitled");
		expect(saved.messages.at(-1)).toMatchObject({
			content: "complete",
			error: null
		});
	});
	it("keeps a new chat when another tab renames an older chat repeatedly", () => {
		const { first, second, id, load, store } = tabs();
		newChat(first, store);
		renameChat(first, first.activeChatId, "New", store);
		renameChat(second, id, "Edited", store);
		renameChat(second, id, "Edited again", store);
		expect(load().chats.map((c) => c.title)).toEqual(["Edited again", "New"]);
	});
	it("never resurrects a deleted chat on an unrelated save", () => {
		const { first, id, load, store } = tabs();
		newChat(first, store);
		const other = load();
		deleteChat(first, id, store);
		renameChat(other, first.activeChatId, "Survivor", store);
		expect(load().chats.map((c) => c.title)).toEqual(["Survivor"]);
	});
	it("merges a rename and concurrent appends without replacing the active thread", () => {
		const { first, second, id, load, store } = tabs();
		const original = activeChat(second);
		renameChat(first, id, "Renamed", store);
		appendAssistantMessage(first, id, "From A", store);
		appendAssistantMessage(second, id, "From B", store);
		appendAssistantMessage(first, id, "Again", store);
		const persisted = activeChat(load());
		expect(persisted.title).toBe("Renamed");
		expect(persisted.messages.map((m) => m.content)).toEqual([
			"Hello",
			"From A",
			"From B",
			"Again"
		]);
		expect(activeChat(second)).toBe(original);
	});
	it("keeps each streamed reply with its own question when two tabs send together", async () => {
		const { first, second, store, load } = tabs();
		await Promise.all([
			sendMessage(first, reply("Answer A"), "", "Question A", {}, store),
			sendMessage(second, reply("Answer B"), "", "Question B", {}, store)
		]);
		expect(activeChat(load()).messages.map((m) => m.content)).toEqual([
			"Hello",
			"Question A",
			"Answer A",
			"Question B",
			"Answer B"
		]);
	});

	it("preserves the saved edit and warns the other writer about a conflicting edit", async () => {
		const { first, store, load } = tabs();
		await sendMessage(first, reply("Reply"), "", "Question", {}, store);
		const second = load();
		const id = activeChat(first).messages[1]!.id;
		const warn = vi.fn();
		onSaveFailure(warn);
		editMessageContent(first, id, "First version", {}, store);
		editMessageContent(second, id, "Different version", {}, store);
		expect(warn).toHaveBeenCalledWith(expect.stringContaining("another tab"));
		expect(activeChat(load()).messages[1]?.content).toBe("First version");
		expect(activeChat(second).messages[1]?.content).toBe("Different version");
	});
	it("keeps a message deletion when a late reply arrives elsewhere", () => {
		const { first, second, id, load, store } = tabs();
		deleteMessage(first, 0, store);
		appendAssistantMessage(second, id, "Late", store);
		expect(activeChat(load()).messages.map((m) => m.content)).toEqual(["Late"]);
	});
	it("warns about edits to a chat deleted elsewhere without undoing the deletion", () => {
		const { first, second, id, load, store } = tabs();
		const warn = vi.fn();
		onSaveFailure(warn);
		deleteChat(first, id, store);
		appendAssistantMessage(second, id, "Late", store);
		expect(warn).toHaveBeenCalledWith(expect.stringContaining("another tab"));
		expect(load().chats.some((c) => c.id === id)).toBe(false);
		expect(activeChat(second).messages.at(-1)?.content).toBe("Late");
	});
	it("retries the whole local change after a failed write", () => {
		const { first, second, id, load, store } = tabs();
		vi.spyOn(store, "setItem").mockImplementationOnce(() => {
			throw new Error("full");
		});
		newChat(first, store);
		renameChat(second, id, "Changed", store);
		persistChats(first, store);
		expect(load().chats.map((c) => c.id)).toEqual([id, first.activeChatId]);
		expect(activeChat(load()).title).toBe("Changed");
	});
});

describe("damaged history", () => {
	const key = "ccez-llm-chats-v1";
	it.each([
		'[{"id":"lost"',
		"{}",
		'[{"id":"broken"},{"id":"valid","messages":[]}]'
	])("preserves the original bytes before replacing %s", (raw) => {
		const data = new Map([[key, raw]]);
		const store = {
			getItem: (k: string) => data.get(k) ?? null,
			setItem: (k: string, v: string) => void data.set(k, v)
		};
		const state = createChatState(store);
		renameChat(state, state.activeChatId, "Working", store);
		expect([...data.values()]).toContain(raw);
		expect(store.getItem(key)).toContain("Working");
		expect(activeChat(createChatState(store)).title).toBe("Working");
	});
	it("leaves the original untouched when a recovery copy cannot be written", () => {
		let raw = '[{"id":"lost"';
		const store = {
			getItem: (k: string) => (k === key ? raw : null),
			setItem: (k: string, v: string) => {
				if (k !== key) throw new Error("quota");
				raw = v;
			}
		};
		const state = createChatState(store);
		renameChat(state, state.activeChatId, "New", store);
		expect(raw).toBe('[{"id":"lost"');
	});
});
