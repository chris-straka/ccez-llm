import { describe, expect, it } from "vitest";
import { activeChat, createChatState, newChat } from "./chat";
import { endMusicChat, setMusicSong, startMusicChat } from "./musicChat";
import type { KeyValueStore } from "./settings";

function memory(): KeyValueStore & { data: Record<string, string> } {
	const data: Record<string, string> = {};
	return {
		data,
		getItem: (k) => data[k] ?? null,
		setItem: (k, v) => {
			data[k] = v;
		}
	};
}

const SONG = {
	id: "1f583cw0FOk",
	title: "SUM-80",
	channel: "Krrish",
	thumbnail: ""
};

describe("music chats", () => {
	it("only an empty chat turns into one, and ending it leaves a plain chat", () => {
		const store = memory();
		const state = createChatState(store);
		newChat(state, store);
		const id = activeChat(state).id;
		startMusicChat(state, id, store);
		setMusicSong(state, id, SONG, store);
		endMusicChat(state, id, store);
		const chat = activeChat(state);
		expect(chat.music).toBeUndefined();
		expect(chat.title).toBeUndefined();
		chat.messages.push({
			id: "m" as never,
			role: "user",
			content: "hi",
			usage: null,
			error: null
		});
		startMusicChat(state, id, store);
		expect(activeChat(state).music).toBeUndefined();
	});
});
