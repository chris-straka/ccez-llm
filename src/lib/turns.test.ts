import { describe, it, expect, vi, afterEach } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import {
	applyTurnFile,
	frontendPingOnDone,
	nativeTurnConfig,
	nativeListenGrader,
	nativeRouteFor,
	releaseNativeTurn,
	resumableKilledTurn,
	type NativeTurnOwnership,
	type TurnId,
	startNativeTurn,
	nativeHistoryInput,
	turnHistory,
	type NativeTurnFile
} from "./turns";
import {
	buildApiMessages,
	createChatState,
	type ChatId,
	type ChatMsgId,
	type ChatMsg,
	type ChatState
} from "./chat";
import type { AppSettings } from "./settings";
import { rememberDeepSeekDefaults } from "./providers/deepseek";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const mockInvoke = vi.mocked(invoke);

afterEach(() => {
	vi.resetAllMocks();
});

function settingsWith(
	provider: string,
	conf: { baseUrl: string; apiKey: string; model: string }
): AppSettings {
	return {
		activeProviderId: provider,
		providers: { [provider]: { ...conf, models: [] } },
		thinking: {}
	} as unknown as AppSettings;
}

function stateWithMessages(messages: ChatMsg[]): {
	state: ChatState;
	store: {
		data: Map<string, string>;
		getItem(k: string): string | null;
		setItem(k: string, v: string): void;
	};
} {
	const store = {
		data: new Map<string, string>(),
		getItem(k: string) {
			return this.data.get(k) ?? null;
		},
		setItem(k: string, v: string) {
			void this.data.set(k, v);
		}
	};
	const state = createChatState(store);
	state.chats[0]!.messages = messages;
	return { state, store };
}

function msg(
	id: string,
	role: "user" | "assistant",
	content: string,
	error: string | null = null
): ChatMsg {
	return { id: id as ChatMsg["id"], role, content, usage: null, error };
}

describe("nativeTurnConfig", () => {
	it("snapshots config plus thinking fields for a keyed provider", () => {
		const settings = settingsWith("deepseek", {
			baseUrl: "https://x.test/v1/",
			apiKey: "k",
			model: "deepseek-flash"
		});
		const config = nativeTurnConfig(settings);
		expect(config).toMatchObject({
			baseUrl: "https://x.test/v1/",
			apiKey: "k",
			savedModel: "deepseek-flash",
			requestModel: "deepseek-flash"
		});
		// Same tables the TypeScript engine sends: the chat thinks at
		// low, quick work (the summary fold, grading) never thinks, and
		// DeepSeek's own web tools replace fetch_url.
		expect(config?.extraBody).toEqual({
			thinking: { type: "enabled" },
			reasoning_effort: "low"
		});
		expect(config?.quickExtraBody).toEqual({ thinking: { type: "disabled" } });
		expect(config?.serverTools).toEqual([
			{ type: "deepseek_web_search" },
			{ type: "deepseek_read_url" }
		]);
	});

	it("refuses a blank key and an unknown provider", () => {
		const blank = settingsWith("deepseek", {
			baseUrl: "https://x.test/v1/",
			apiKey: "  ",
			model: "m"
		});
		expect(nativeTurnConfig(blank)).toBeNull();
		const unknown = settingsWith("nope", {
			baseUrl: "https://x.test/v1/",
			apiKey: "k",
			model: "m"
		});
		expect(nativeTurnConfig(unknown)).toBeNull();
	});
});

describe("turnHistory", () => {
	it("skips failed replies and keeps text", () => {
		expect(
			turnHistory([
				msg("u1", "user", "hi"),
				msg("a1", "assistant", "old", "Load failed"),
				msg("a2", "assistant", "kept")
			])
		).toEqual([
			{ role: "user", content: "hi" },
			{ role: "assistant", content: "kept" }
		]);
	});
});

describe("nativeHistoryInput", () => {
	function bigChat(turns: number): ReturnType<typeof stateWithMessages> {
		const messages: ChatMsg[] = [];
		for (let i = 0; i < turns; i++) {
			messages.push(msg(`u${i}`, "user", `u${i} ${"x".repeat(4000)}`));
			messages.push(msg(`a${i}`, "assistant", `a${i} ${"y".repeat(4000)}`));
		}
		return stateWithMessages(messages);
	}

	it("keeps a trimmed answer on screen without sending an orphan to either engine", () => {
		const chat = stateWithMessages([
			msg("a1", "assistant", "old answer"),
			msg("u2", "user", "second question"),
			msg("a2", "assistant", "second answer"),
			msg("u3", "user", "third question"),
			msg("a3", "assistant", "third answer"),
			msg("u4", "user", "fourth question")
		]).state.chats[0]!;
		const expected = chat.messages
			.slice(1)
			.map(({ role, content }) => ({ role, content }));
		expect(buildApiMessages(chat, "system").slice(1)).toEqual(expected);
		expect(nativeHistoryInput(chat, null).messages).toEqual(expected);
		expect(chat.messages[0]?.content).toBe("old answer");
	});

	it("passes fold inputs and no summary block when a fold is pending", () => {
		const seeded = bigChat(10);
		const input = nativeHistoryInput(seeded.state.chats[0], null);
		// Rust inserts the resolved summary itself, so the messages
		// must not already carry one (never two blocks).
		expect(input.messages[0]?.role).not.toBe("system");
		expect(input.priorSummary).toBe("");
		expect(input.foldText).toContain("User: u0");
		expect(input.foldText).not.toContain("u9 xxxx");
		// Watermark: the newest folded message (7 oldest of 20).
		expect(input.foldThrough).toBe("u3");
	});
});

describe("applyTurnFile", () => {
	const file = (
		status: string,
		content = "",
		error?: string
	): NativeTurnFile => ({
		turn_id: "t1" as TurnId,
		chat_id: "c1" as ChatId,
		message_id: "r1" as ChatMsgId,
		status,
		content,
		error,
		finished_at: 1
	});

	function stateWithPlaceholder(): ReturnType<typeof stateWithMessages> {
		const seeded = stateWithMessages([
			msg("u1", "user", "hi"),
			msg("r1", "assistant", "")
		]);
		seeded.state.chats[0]!.id = "c1" as ChatId;
		return seeded;
	}

	it("persists a refreshed summary with its watermark", () => {
		const seeded = stateWithPlaceholder();
		expect(
			applyTurnFile(
				seeded.state,
				{
					...file("done", "hello"),
					summary: "rolled up",
					summary_through: "u1"
				},
				seeded.store
			)
		).toBe("applied");
		const chat = seeded.state.chats[0]!;
		expect(chat.summary).toBe("rolled up");
		expect(chat.summaryThrough).toBe("u1");
		const persisted = JSON.parse(
			seeded.store.data.get("ccez-llm-chats-v1") ?? "[]"
		) as Array<{ summary?: string }>;
		expect(persisted[0]?.summary).toBe("rolled up");
	});

	it("keeps the fold work even when the turn itself failed", () => {
		const seeded = stateWithPlaceholder();
		expect(
			applyTurnFile(
				seeded.state,
				{
					...file("error", "", "boom"),
					summary: "rolled up",
					summary_through: "u1"
				},
				seeded.store
			)
		).toBe("applied");
		expect(seeded.state.chats[0]!.messages[1]?.error).toBe("boom");
		expect(seeded.state.chats[0]!.summary).toBe("rolled up");
	});
});

describe("resumableKilledTurn", () => {
	const file = (): NativeTurnFile => ({
		turn_id: "t1" as TurnId,
		chat_id: "c1" as ChatId,
		message_id: "r1" as ChatMsgId,
		status: "streaming",
		content: "",
		finished_at: 1
	});

	function idle(messages: ChatMsg[]): ChatState {
		const seeded = stateWithMessages(messages);
		seeded.state.chats[0]!.id = "c1" as ChatId;
		return seeded.state;
	}

	it("refuses errored placeholders (explicit Retry owns those)", () => {
		const state = idle([
			msg("u1", "user", "hi"),
			msg("r1", "assistant", "", "boom")
		]);
		expect(resumableKilledTurn(state, file())).toBe(false);
	});

	it("refuses busy chats, moved placeholders, and missing chats", () => {
		const busy = idle([msg("u1", "user", "hi"), msg("r1", "assistant", "")]);
		busy.sendingChatIds = ["c1" as ChatId];
		expect(resumableKilledTurn(busy, file())).toBe(false);
		// Placeholder no longer last: the thread moved on.
		const moved = idle([
			msg("u1", "user", "hi"),
			msg("r1", "assistant", "old"),
			msg("u2", "user", "new")
		]);
		expect(resumableKilledTurn(moved, file())).toBe(false);
		// Placeholder deleted outright.
		const deleted = idle([msg("u1", "user", "hi")]);
		expect(resumableKilledTurn(deleted, file())).toBe(false);
		// Chat itself gone.
		const gone = idle([msg("u1", "user", "hi"), msg("r1", "assistant", "")]);
		expect(
			resumableKilledTurn(gone, { ...file(), chat_id: "gone" as ChatId })
		).toBe(false);
	});
});

describe("invoke wrappers", () => {
	it("maps camelCase to the Rust snake_case contract", async () => {
		mockInvoke.mockResolvedValue("t1");
		await expect(
			startNativeTurn({
				turn_id: "t1" as TurnId,
				chat_id: "c1" as ChatId,
				message_id: "r1" as ChatMsgId,
				baseUrl: "https://x.test/v1/",
				apiKey: "k",
				model: "m",
				extraBody: {},
				quickExtraBody: { thinking: { type: "disabled" } },
				serverTools: [{ type: "deepseek_web_search" }],
				system: "sys",
				messages: [{ role: "user", content: "hi" }],
				priorSummary: "old",
				foldText: "folded",
				foldThrough: "m9"
			})
		).resolves.toBe("t1");
		expect(mockInvoke).toHaveBeenCalledWith("turn_start", {
			req: {
				turn_id: "t1" as TurnId,
				chat_id: "c1" as ChatId,
				message_id: "r1" as ChatMsgId,
				base_url: "https://x.test/v1/",
				api_key: "k",
				model: "m",
				extra_body: {},
				quick_extra_body: { thinking: { type: "disabled" } },
				server_tools: [{ type: "deepseek_web_search" }],
				system: "sys",
				messages: [{ role: "user", content: "hi" }],
				prior_summary: "old",
				fold_text: "folded",
				fold_through: "m9"
			}
		});
	});
});

describe("nativeRouteFor", () => {
	const facts = { androidUI: true, shell: true, mock: false, onDevice: false };
	const settings = settingsWith("deepseek", {
		baseUrl: "https://x.test/v1/",
		apiKey: "k",
		model: "m"
	});

	it("routes text turns with config, images stay TypeScript", () => {
		expect(nativeRouteFor(facts, [], settings)?.requestModel).toBe("m");
		expect(
			nativeRouteFor(facts, [{ kind: "image" } as never], settings)
		).toBeNull();
	});

	it("sends the resolved model to Listen grading without changing saved choices", async () => {
		rememberDeepSeekDefaults(
			{ flash: "deepseek-next", pro: "deepseek-next-pro" },
			"words"
		);
		const baseUrl = "https://api.deepseek.com";
		const items = [{ i: 1, prompt: "grade", retry: false }];
		for (const [saved, sent] of [
			["deepseek-flash", "deepseek-next"],
			["deepseek-v4-pro", "deepseek-v4-pro"]
		] as const) {
			const direct = settingsWith("deepseek", {
				baseUrl,
				apiKey: "k",
				model: saved
			});
			const route = nativeRouteFor(facts, [], direct)!;
			expect(route.savedModel).toBe(saved);
			await nativeListenGrader(route).start("c1" as ChatId, items);
			expect(mockInvoke).toHaveBeenLastCalledWith("listen_grade_start", {
				req: {
					chat_id: "c1",
					base_url: baseUrl,
					api_key: "k",
					model: sent,
					extra_body: { thinking: { type: "disabled" } },
					items
				}
			});
		}
	});
});

describe("DeepSeek's extras on the native path", () => {
	it("sends an earlier reply's thinking and steps to the runner", () => {
		const reply = {
			...msg("r1", "assistant", "a"),
			reasoning: "thought",
			webCalls: [{ index: 0, calls: [] }]
		};
		expect(turnHistory([msg("u1", "user", "q"), reply])).toEqual([
			{ role: "user", content: "q" },
			{
				role: "assistant",
				content: "a",
				reasoning_content: "thought",
				server_tool_calls: [{ index: 0, calls: [] }]
			}
		]);
	});

	it("keeps a finished turn's thinking, sources and citations with the reply", () => {
		const { state, store } = stateWithMessages([
			msg("u1", "user", "q"),
			msg("r1", "assistant", "")
		]);
		const chatId = state.chats[0]!.id;
		expect(
			applyTurnFile(
				state,
				{
					turn_id: "t1" as TurnId,
					chat_id: chatId,
					message_id: "r1" as ChatMsgId,
					status: "done",
					content: "About 400,000.",
					reasoning: "Enough.",
					server_tool_calls: [
						{
							index: 0,
							reasoning_content: "long thought",
							calls: [
								{
									index: 0,
									status: "completed",
									sources: [{ url: "https://statice.is/", snippet: "s" }]
								}
							]
						}
					],
					cited: ["https://statice.is/"],
					finished_at: 1
				},
				store
			)
		).toBe("applied");
		const reply = state.chats[0]!.messages[1]!;
		expect(reply.content).toBe("About 400,000.");
		expect(reply.reasoning).toBe("Enough.");
		expect(reply.webCited).toEqual(["https://statice.is/"]);
		expect(JSON.stringify(reply.webCalls)).toContain("https://statice.is/");
		expect(JSON.stringify(reply.webCalls)).not.toContain("long thought");
	});
});

describe("releaseNativeTurn", () => {
	function owned(): NativeTurnOwnership {
		return {
			turns: new Map([
				[
					"t1" as TurnId,
					{ chatId: "c1" as ChatId, replyId: "r1" as ChatMsgId }
				],
				["t2" as TurnId, { chatId: "c1" as ChatId, replyId: "r2" as ChatMsgId }]
			]),
			texts: new Map([["t1" as TurnId, "hi"]]),
			fetching: new Set(["c1" as ChatId]),
			live: new Set(["c1" as ChatId])
		};
	}

	it("drops the turn but holds liveness while a sibling owns the chat", () => {
		const own = owned();
		releaseNativeTurn(own, "t1" as TurnId, "c1" as ChatId);
		expect(own.turns.has("t1" as TurnId)).toBe(false);
		expect(own.texts.has("t1" as TurnId)).toBe(false);
		expect(own.fetching.has("c1" as ChatId)).toBe(false);
		expect(own.live.has("c1" as ChatId)).toBe(true);
	});
});

describe("frontendPingOnDone", () => {
	it("leaves native turns to Rust (same id would double-buzz)", () => {
		expect(frontendPingOnDone(true)).toBe(false);
	});
});
