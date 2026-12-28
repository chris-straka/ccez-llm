import { SvelteSet } from "svelte/reactivity";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	activeChat,
	createChatState,
	newChat,
	newChatMsgId,
	sendMessage,
	stageMessage,
	type ChatId,
	type ChatMsg
} from "./chat";
import { createReplyActivity } from "./reply-activity.svelte";

function setup() {
	const state = createChatState({ getItem: () => null, setItem: () => {} });
	const live = new SvelteSet<ChatId>();
	const fetching = new SvelteSet<ChatId>();
	const stopChat = vi.fn(async (id: ChatId) => {
		live.delete(id);
		fetching.delete(id);
	});
	const activity = createReplyActivity(state, { live, fetching, stopChat });
	return { state, id: state.activeChatId, activity, live, fetching, stopChat };
}

function pending(content: string) {
	const env = setup();
	stageMessage(env.state, "revised");
	const chat = activeChat(env.state);
	const question = chat.messages[0]!;
	const reply: ChatMsg = {
		id: newChatMsgId(),
		role: "assistant",
		content,
		error: null,
		usage: null
	};
	chat.messages.push(reply);
	env.live.add(chat.id);
	return { ...env, chat, reply, question, retry: vi.fn(async () => true) };
}

afterEach(() => {
	vi.useRealTimers();
});

describe("reply progress", () => {
	it("shares one clock across engines and keeps each chat's original start", () => {
		vi.useFakeTimers();
		const { state, id, activity, live, fetching } = setup();
		state.sendingChatIds = [id];
		const cleanup = activity.watch(activity.working());
		vi.advanceTimersByTime(2500);
		newChat(state);
		const other = state.activeChatId;
		live.add(other);
		fetching.add(other);
		expect([...activity.working()]).toEqual([id, other]);
		cleanup?.();
		const dispose = activity.watch(activity.working());
		activity.markToken(other);
		vi.advanceTimersByTime(1000);
		expect(activity.elapsed(id)).toBe(3);
		expect(activity.elapsed(other)).toBe(1);
		expect(activity.lastToken(other)).toBe(Date.now() - 1000);
		expect(vi.getTimerCount()).toBe(1);
		dispose?.();
		expect(vi.getTimerCount()).toBe(0);
	});

	it("forgets a finished turn, including native tokens with no completion event", () => {
		vi.useFakeTimers();
		const { activity, fetching, id } = setup();
		fetching.add(id);
		const cleanup = activity.watch(activity.working());
		activity.markToken(id);
		vi.advanceTimersByTime(4000);
		expect(activity.elapsed(id)).toBe(4);
		fetching.clear();
		cleanup?.();
		activity.watch(activity.working());
		expect(activity.elapsed(id)).toBe(0);
		expect(activity.lastToken(id)).toBeNull();
		expect(vi.getTimerCount()).toBe(0);
	});
});

describe("stopping and revising a reply", () => {
	it("keeps a stopped partial answer and drops an empty placeholder", async () => {
		for (const text of ["partial", ""]) {
			const { activity, chat, question, reply } = pending(text);
			expect(await activity.stop(chat.id)).toBe(true);
			expect(chat.messages).toEqual(text ? [question, reply] : [question]);
			expect(await activity.stop(chat.id)).toBe(false);
		}
	});

	it("waits for a streaming send to settle before retrying with the revised question", async () => {
		const { state, activity } = setup();
		const started = Promise.withResolvers<void>();
		const turn = sendMessage(
			state,
			{
				id: "test",
				async chat() {
					throw new Error("unused");
				},
				stream(_messages, callbacks, opts) {
					callbacks.onToken("old reply");
					return new Promise((_, reject) => {
						opts?.signal?.addEventListener("abort", () =>
							reject(new Error("stopped"))
						);
						started.resolve();
					});
				}
			},
			"",
			"original"
		);
		await started.promise;
		const chat = activeChat(state);
		const question = { ...chat.messages[0]!, content: "revised" };
		chat.messages = [question, ...chat.messages.slice(1)];
		const retry = vi.fn(async () => {
			expect(state.sendingChatIds).toEqual([]);
			expect(chat.messages).toEqual([question]);
		});
		await activity.reaskIfEdited(question.id, "original", retry);
		await turn;
		expect(retry).toHaveBeenCalledOnce();
	});

	it("keeps a live reply for an unchanged edit", async () => {
		const { activity, question, retry, stopChat } = pending("");
		await activity.reaskIfEdited(question.id, question.content, retry);
		expect(stopChat).not.toHaveBeenCalled();
		expect(retry).not.toHaveBeenCalled();
	});

	it("does not retry in a different chat", async () => {
		const { state, activity, question, retry } = pending("partial");
		const done = activity.reaskIfEdited(question.id, "original", retry);
		newChat(state);
		await done;
		expect(activeChat(state).messages).toEqual([]);
		expect(retry).not.toHaveBeenCalled();
	});

	it("spares the replacement reply if the thread changes during native cancellation", async () => {
		const { activity, chat, reply, question, retry } = pending("partial");
		const done = activity.reaskIfEdited(question.id, "original", retry);
		const next = { ...reply, id: newChatMsgId(), content: "" };
		chat.messages = [question, next];
		await done;
		expect(chat.messages).toEqual([question, next]);
		expect(retry).not.toHaveBeenCalled();
	});
});
