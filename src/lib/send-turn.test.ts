import { OFFLINE_FALLBACK_ID } from "./offline";
import { describe, expect, it, vi } from "vitest";
import { SvelteSet } from "svelte/reactivity";
import {
	activeChat,
	createChatState,
	newChat,
	stageMessage,
	type ChatId
} from "./chat";
import type { ChatProvider } from "./providers/types";
import { defaultSettings } from "./settings";
import { sendTurn } from "./send-turn";
import type { NativeTurns } from "./native-turns.svelte";
import type { NativeTurnConfig } from "./turns";

const config: NativeTurnConfig = {
	baseUrl: "",
	apiKey: "",
	savedModel: "test",
	requestModel: "test",
	extraBody: null,
	quickExtraBody: null,
	serverTools: null
};

function setup() {
	const state = createChatState({ getItem: () => null, setItem: () => {} });
	const reply = { content: "done", usage: null };
	const provider: ChatProvider = {
		id: "test",
		async chat() {
			return reply;
		},
		async stream(_messages, callbacks) {
			callbacks.onToken("done");
			return reply;
		}
	};
	const env = {
		state,
		settings: defaultSettings(),
		mock: true,
		keys: {
			missing: false,
			resolve: vi.fn(() => provider),
			resolveActive: vi
				.fn<() => Promise<ChatProvider | null>>()
				.mockResolvedValue(provider)
		},
		native: {
			live: new SvelteSet<ChatId>(),
			fetching: new SvelteSet<ChatId>(),
			route: vi.fn<() => NativeTurnConfig | null>().mockReturnValue(null),
			send: vi.fn<NativeTurns["send"]>(async () => {}),
			resend: vi.fn(async () => {})
		},
		viewport: { atBottom: vi.fn(() => true), afterRender: vi.fn() },
		firstToken: vi.fn(),
		markToken: vi.fn()
	};
	const draft = {
		kind: "send" as const,
		text: "Hello",
		pastes: [],
		attachments: [],
		commit: vi.fn(() => true)
	};
	return { state, env, provider, draft };
}

describe("chat turn dispatch", () => {
	it("keeps an interrupted reply when retry is blocked by a missing key", async () => {
		const { env, state, draft } = setup();
		await sendTurn(env, draft);
		const chat = activeChat(state);
		const partial = {
			...chat.messages[1]!,
			content: "partial",
			error: "Interrupted"
		};
		chat.messages = [chat.messages[0]!, partial];
		env.keys.resolveActive.mockResolvedValueOnce(null);
		expect(await sendTurn(env, { kind: "retry" })).toEqual({ kind: "blocked" });
		expect(chat.messages.at(-1)).toEqual(partial);
		await sendTurn(env, { kind: "retry" });
		expect(chat.messages.map((m) => m.content)).toEqual(["Hello", "done"]);
	});
	it.each(["send", "retry"] as const)(
		"keeps the next chat untouched when a %s waits for credentials",
		async (kind) => {
			const { env, state, draft } = setup();
			const original = activeChat(state);
			if (kind === "retry") stageMessage(state, "First");
			const pending = sendTurn(env, kind === "retry" ? { kind } : draft);
			newChat(state);
			stageMessage(state, "Second");
			expect(await pending).toEqual({ kind: "blocked" });
			expect(draft.commit).not.toHaveBeenCalled();
			expect(original.messages).toHaveLength(kind === "send" ? 0 : 1);
			expect(activeChat(state).messages.map((m) => m.content)).toEqual([
				"Second"
			]);
			expect(env.firstToken).not.toHaveBeenCalled();
		}
	);

	it("does not mark a replacement provider as missing when the old lookup fails", async () => {
		const { env, draft } = setup();
		env.keys.resolveActive.mockResolvedValue(null);
		const pending = sendTurn(env, draft);
		env.settings.activeProviderId = OFFLINE_FALLBACK_ID;
		expect(await pending).toEqual({ kind: "blocked" });
		expect(env.keys.missing).toBe(false);
		expect(draft.commit).not.toHaveBeenCalled();
	});

	it("preserves the draft on a missing key and backs out if the draft changes", async () => {
		const { env, state, draft } = setup();
		env.keys.resolveActive.mockResolvedValueOnce(null);
		expect(await sendTurn(env, draft)).toEqual({ kind: "blocked" });
		expect(env.keys.missing).toBe(true);
		expect(draft.commit).not.toHaveBeenCalled();
		draft.commit.mockReturnValueOnce(false);
		expect(await sendTurn(env, draft)).toEqual({ kind: "blocked" });
		expect(env.keys.missing).toBe(false);
		expect(activeChat(state).messages).toEqual([]);
	});

	it("commits once when two submits race and follows only a pinned thread", async () => {
		const { env, state, draft } = setup();
		const origin = state.activeChatId;
		const results = await Promise.all([
			sendTurn(env, draft),
			sendTurn(env, draft)
		]);
		expect(results).toEqual([
			{ kind: "finished", origin },
			{ kind: "blocked" }
		]);
		expect(draft.commit).toHaveBeenCalledOnce();
		expect(activeChat(state).messages.map((m) => m.content)).toEqual([
			"Hello",
			"done"
		]);
		expect(env.viewport.afterRender).toHaveBeenCalledOnce();
		env.viewport.atBottom.mockReturnValue(false);
		await sendTurn(env, draft);
		expect(env.viewport.afterRender).toHaveBeenCalledOnce();
	});

	it("keeps token events and completion with the original chat during a switch", async () => {
		const { env, state, provider, draft } = setup();
		const origin = activeChat(state);
		provider.stream = async (_messages, callbacks) => {
			newChat(state);
			callbacks.onToken("answer");
			return { content: "answer", usage: null };
		};
		expect(await sendTurn(env, draft)).toEqual({
			kind: "finished",
			origin: origin.id
		});
		expect(env.firstToken).toHaveBeenCalledWith(origin.id);
		expect(env.markToken).toHaveBeenCalledWith(origin.id);
		expect(origin.messages.at(-1)?.content).toBe("answer");
		expect(activeChat(state).messages).toEqual([]);
	});

	it("routes native sends and retries before key resolution and leaves completion to the listener", async () => {
		const { env, state, draft } = setup();
		env.native.route.mockReturnValue(config);
		const result = sendTurn(env, {
			...draft,
			pastes: [{ from: 0, to: 5, chars: 5 }]
		});
		expect(draft.commit).toHaveBeenCalledOnce();
		expect(await result).toEqual({ kind: "detached" });
		expect(env.native.send.mock.calls[0]?.[0]).toMatchObject({
			baked: "Hello",
			pasteFolds: [{ start: 0, end: 5, chars: 5 }],
			practice: { grade: false }
		});
		stageMessage(state, "again");
		expect(await sendTurn(env, { kind: "retry" })).toEqual({
			kind: "detached"
		});
		expect(env.native.resend).toHaveBeenCalledWith(config);
		expect(env.keys.resolveActive).not.toHaveBeenCalled();
		expect(env.viewport.afterRender).not.toHaveBeenCalled();
	});

	it("leaves a retry alone if another turn already replaced its question", async () => {
		const { env, state } = setup();
		stageMessage(state, "previous");
		const pending = sendTurn(env, { kind: "retry" });
		stageMessage(state, "another");
		expect(await pending).toEqual({ kind: "blocked" });
		expect(activeChat(state).messages).toHaveLength(2);
	});
});
