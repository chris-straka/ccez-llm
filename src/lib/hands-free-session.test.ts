import { describe, expect, it, vi } from "vitest";
import { newChatId, newChatMsgId, type ChatMsg } from "./chat";
import { createHandsFreeSession } from "./hands-free-session.svelte";

type Options = Parameters<typeof createHandsFreeSession>[0];
const answer: ChatMsg = {
	id: newChatMsgId(),
	role: "assistant",
	content: "hello",
	usage: null,
	error: null
};

function setup() {
	const env = {
		chatId: newChatId(),
		locked: false,
		mic: { start: vi.fn<Options["mic"]["start"]>(), stop: vi.fn() },
		submit: vi.fn<Options["submit"]>(async (_text, claim) => claim()),
		read: vi.fn<Options["read"]>().mockResolvedValue(true),
		stopVoice: vi.fn(),
		abort: vi.fn(async () => true),
		error: vi.fn()
	};
	const loop = createHandsFreeSession(env);
	loop.toggle();
	const say = (text: string) => env.mic.start.mock.calls.at(-1)![1](text);
	return { loop, env, say };
}

describe("hands-free turns", () => {
	it("ignores other chats and reads the exact reply once before listening again", () => {
		const { loop, env, say } = setup();
		const origin = env.chatId;
		say("first question");
		env.chatId = newChatId();
		expect(loop.complete(env.chatId, answer)).toBe(false);
		expect(loop.phase).toBe("sending");
		expect(env.read).not.toHaveBeenCalled();
		expect(loop.complete(origin, answer)).toBe(true);
		expect(loop.complete(origin, answer)).toBe(false);
		expect(env.read.mock.calls[0]?.[0]).toBe(answer);
		expect(loop.phase).toBe("speaking");
		expect(env.mic.start).toHaveBeenCalledOnce();
		env.read.mock.calls[0]?.[1]();
		expect(env.mic.start).toHaveBeenCalledTimes(2);
		expect(loop.phase).toBe("listening");
	});
	it("does not claim or abort a chat if the user stopped before the provider was ready", async () => {
		const { env, loop, say } = setup();
		env.submit.mockImplementationOnce(async (_text, claim) => {
			await Promise.resolve();
			return claim();
		});
		say("late");
		loop.stop();
		await Promise.resolve();
		expect(env.abort).not.toHaveBeenCalled();
		expect(loop.complete(env.chatId, answer)).toBe(false);
		expect(loop.phase).toBe("idle");
	});
	it("consumes a stopped reply without advancing a new conversation", () => {
		const { env, loop, say } = setup();
		const old = env.chatId;
		say("old");
		loop.stop();
		expect(env.abort).toHaveBeenCalledWith(old);
		env.chatId = newChatId();
		loop.toggle();
		say("new");
		expect(loop.complete(old, answer)).toBe(true);
		expect(loop.phase).toBe("sending");
		expect(env.read).not.toHaveBeenCalled();
		loop.complete(env.chatId, answer);
		expect(loop.phase).toBe("speaking");
	});

	it("re-arms a refused send and exits if the provider locks", async () => {
		const { env, loop, say } = setup();
		env.submit.mockResolvedValueOnce(false);
		say("saved as a draft");
		await Promise.resolve();
		expect(loop.phase).toBe("listening");
		env.locked = true;
		say("unavailable");
		expect(loop.phase).toBe("idle");
		expect(env.submit).toHaveBeenCalledOnce();
	});

	it("ends a failed read without opening the mic or cancelling a later reply", () => {
		const { env, loop, say } = setup();
		say("hello");
		loop.complete(env.chatId, answer);
		env.read.mock.calls[0]?.[2]();
		env.read.mock.calls[0]?.[1]();
		expect(loop.phase).toBe("idle");
		expect(env.error).toHaveBeenCalledOnce();
		expect(env.mic.start).toHaveBeenCalledOnce();
		expect(env.abort).not.toHaveBeenCalled();
	});
});
