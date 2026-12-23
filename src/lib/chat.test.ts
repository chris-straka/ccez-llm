import { describe, it, expect } from "vitest";
import {
	createChatState,
	importHomeAsks,
	activeChat,
	abortSend,
	newChat,
	newChatMsgId,
	selectChat,
	appendAssistantMessage,
	setChatReplyLang,
	deleteChat,
	deleteMessage,
	restoreDeletedMessages,
	cancelSend,
	stageMessage,
	branchFrom,
	truncateToMessage,
	editMessageContent,
	dismissFailedAssistant,
	resendLast,
	sendMessage,
	fileAssistantMessage,
	apiContent,
	buildApiMessages,
	selectHistoryWindow,
	refreshChatSummary,
	refreshTrimSummary,
	setTrimPoint,
	trimPointIndex,
	summaryBlock,
	HISTORY_WINDOW_CHARS,
	isSending,
	hasFetchActive,
	lookupLabelFor,
	beginNativeSend,
	settleNativeSend,
	type ChatState
} from "./chat";
import { generateChatTitle, renameChat } from "./chat";
import type { ChatMessage, ChatProvider, ChatResult } from "./providers/types";

function freshStore() {
	return {
		data: new Map<string, string>(),
		getItem(k: string) {
			return this.data.get(k) ?? null;
		},
		setItem(k: string, v: string) {
			void this.data.set(k, v);
		}
	};
}

type Store = ReturnType<typeof freshStore>;

function stateWith(store: Store): { state: ChatState; store: Store } {
	return { state: createChatState(store), store };
}

function scriptedProvider(
	script: string[],
	usage = { prompt: 1, completion: 1, total: 2 }
): ChatProvider {
	return {
		id: "scripted",
		async chat(): Promise<ChatResult> {
			return { content: script.join(""), usage };
		},
		async stream(_messages, callbacks): Promise<ChatResult> {
			for (const token of script) callbacks.onToken(token);
			return { content: script.join(""), usage };
		}
	};
}

describe("chat", () => {
	it("streams a reply, records usage, and totals tokens", async () => {
		const { state, store } = stateWith(freshStore());
		await sendMessage(
			state,
			scriptedProvider(["hel", "lo"]),
			"sys",
			"hi",
			{},
			store
		);
		const chat = activeChat(state);
		expect(chat.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
		expect(chat.messages[1]?.content).toBe("hello");
		expect(chat.messages[1]?.usage?.total).toBe(2);
		expect(state.sending).toBe(false);
	});

	it("files a capture made while a reply is coming above that reply", async () => {
		const { state, store } = stateWith(freshStore());
		newChat(state, store);
		let release: () => void = () => undefined;
		const gate = new Promise<void>((r) => (release = r));
		const provider: ChatProvider = {
			id: "gated",
			chat: async () => ({ content: "", usage: null }),
			stream: async (_messages, callbacks) => {
				await gate;
				callbacks.onToken("Antwort");
				return { content: "Antwort", usage: null };
			}
		};
		const sending = sendMessage(state, provider, "sys", "Frage", {}, store);
		await Promise.resolve();
		const chat = activeChat(state);
		expect(state.sendingChatIds).toEqual([chat.id]);
		fileAssistantMessage(state, "次の行", store);
		appendAssistantMessage(state, chat.id, "もう一行", store);
		release();
		await sending;
		expect(chat.messages.map((m) => m.content)).toEqual([
			"Frage",
			"次の行",
			"もう一行",
			"Antwort"
		]);
	});

	it("opens, refuses, and settles native sends", () => {
		// The page passes these ids to turn_start; the runner fills the
		// placeholder and the done/scan paths settle the flags.
		const { state, store } = stateWith(freshStore());
		const opened = beginNativeSend(state, "hi", {}, store);
		expect(opened).not.toBeNull();
		expect(activeChat(state).messages).toHaveLength(2);
		expect(activeChat(state).messages[1]).toMatchObject({
			role: "assistant",
			content: ""
		});
		expect(isSending(state, state.activeChatId)).toBe(true);
		// A second send into the same chat races out.
		expect(beginNativeSend(state, "again", {}, store)).toBeNull();
		settleNativeSend(state, opened!.chatId, store);
		expect(isSending(state, state.activeChatId)).toBe(false);
		expect(hasFetchActive(state, state.activeChatId)).toBe(false);
		// Nothing to send: empty text, no attachments.
		expect(beginNativeSend(state, "  ", {}, store)).toBeNull();
	});

	it("names DeepSeek's lookups while they run and keeps its sources with the reply", async () => {
		const { state, store } = stateWith(freshStore());
		const seen: Array<{ label: string | null; calls: number }> = [];
		const search = { type: "search", queries: ["iceland population"] };
		const deepseek: ChatProvider = {
			id: "deepseek",
			async chat(): Promise<ChatResult> {
				return { content: "", usage: null };
			},
			async stream(_messages, callbacks): Promise<ChatResult> {
				const look = (): void => {
					const reply = activeChat(state).messages.at(-1);
					seen.push({
						label: lookupLabelFor(state, state.activeChatId),
						calls: reply?.webCalls?.length ?? 0
					});
				};
				callbacks.onLookup?.({
					type: "call_started",
					step: 0,
					call: { index: 0, action: search }
				});
				look();
				callbacks.onLookup?.({
					type: "call_completed",
					step: 0,
					call: {
						index: 0,
						action: search,
						status: "completed",
						sources: [{ url: "https://statice.is/", snippet: "big" }]
					}
				});
				look();
				callbacks.onToken("About 400,000.");
				return {
					content: "About 400,000.",
					usage: null,
					reasoning: "Enough.",
					serverToolCalls: [
						{
							index: 0,
							reasoning_content: "step thinking",
							calls: [
								{
									index: 0,
									action: search,
									status: "completed",
									sources: [{ url: "https://statice.is/", snippet: "big" }]
								},
								{
									index: 1,
									action: { type: "read_link", url: "https://a.test/" },
									status: "completed",
									page: { url: "https://a.test/" },
									signature: "sig"
								}
							]
						}
					],
					cited: ["https://statice.is/"]
				};
			}
		};
		await sendMessage(
			state,
			deepseek,
			"sys",
			"how many people live in iceland",
			{},
			store
		);
		expect(seen).toEqual([
			{ label: "Searching “iceland population”", calls: 1 },
			{ label: null, calls: 1 }
		]);
		expect(lookupLabelFor(state, state.activeChatId)).toBeNull();
		const reply = activeChat(state).messages.at(-1);
		expect(reply?.reasoning).toBe("Enough.");
		expect(reply?.webCited).toEqual(["https://statice.is/"]);
		const kept = JSON.stringify(reply?.webCalls);
		// The signature stays (the page comes back next turn); snippets
		// and step thinking don't (DeepSeek ignores them coming back).
		expect(kept).toContain("sig");
		expect(kept).not.toContain("big");
		expect(kept).not.toContain("step thinking");
		// Saved with the chat: a reload still has them.
		const reloaded = createChatState(store);
		const back = reloaded.chats
			.find((c) => c.id === state.activeChatId)
			?.messages.at(-1);
		expect(back?.webCalls).toEqual(reply?.webCalls);
		expect(back?.webCited).toEqual(["https://statice.is/"]);
	});

	it("sends an earlier DeepSeek reply's thinking and steps back with it", () => {
		const { state, store } = stateWith(freshStore());
		const chat = activeChat(state);
		chat.messages = [
			{
				id: newChatMsgId(),
				role: "user",
				content: "q",
				usage: null,
				error: null
			},
			{
				id: newChatMsgId(),
				role: "assistant",
				content: "a",
				usage: null,
				error: null,
				reasoning: "thought",
				webCalls: [{ index: 0, calls: [] }]
			},
			{
				id: newChatMsgId(),
				role: "user",
				content: "more",
				usage: null,
				error: null
			}
		];
		void store;
		const api = buildApiMessages(chat, "sys");
		expect(api.find((m) => m.role === "assistant")).toEqual({
			role: "assistant",
			content: "a",
			reasoning_content: "thought",
			server_tool_calls: [{ index: 0, calls: [] }]
		});
		// User turns carry nothing extra.
		expect(
			api
				.filter((m) => m.role === "user")
				.every((m) => !("server_tool_calls" in m))
		).toBe(true);
	});

	it("clears a stranded fetch phase when the turn throws", async () => {
		// A fetch cut short by an abort must not strand the chip: the
		// send's finally owns the flag, not the fetch end callback.
		const { state, store } = stateWith(freshStore());
		const bomb: ChatProvider = {
			id: "bomb",
			async chat(): Promise<ChatResult> {
				throw new Error("x");
			},
			async stream(_messages, callbacks): Promise<ChatResult> {
				callbacks.onFetchStart?.("https://example.com/");
				throw new Error("boom");
			}
		};
		await sendMessage(state, bomb, "sys", "hi", {}, store);
		expect(hasFetchActive(state, state.activeChatId)).toBe(false);
		expect(isSending(state, state.activeChatId)).toBe(false);
	});

	it("marks failed replies retryable and keeps the prompt", async () => {
		const failing: ChatProvider = {
			id: "failing",
			async chat(): Promise<ChatResult> {
				throw new Error("bad key");
			},
			async stream(): Promise<ChatResult> {
				throw new Error("bad key");
			}
		};
		const { state, store } = stateWith(freshStore());
		await sendMessage(state, failing, "sys", "hi", {}, store);
		const chat = activeChat(state);
		const last = chat.messages[chat.messages.length - 1];
		expect(last?.error).toBe("bad key");
		expect(last?.content).toBe("");

		dismissFailedAssistant(state, store);
		expect(activeChat(state).messages.map((m) => m.role)).toEqual(["user"]);
		await sendMessage(
			state,
			scriptedProvider(["ok"]),
			"sys",
			"again",
			{},
			store
		);
		expect(activeChat(state).messages).toHaveLength(3);
	});

	it("resends the last prompt after a failure or a take-back", async () => {
		let calls = 0;
		const flaky: ChatProvider = {
			id: "flaky",
			async chat(): Promise<ChatResult> {
				return { content: "x", usage: null };
			},
			async stream(_m, cb): Promise<ChatResult> {
				calls++;
				if (calls === 1) throw new Error("boom");
				cb.onToken("recovered");
				return { content: "recovered", usage: null };
			}
		};
		const { state, store } = stateWith(freshStore());
		await sendMessage(state, flaky, "sys", "q", {}, store);
		expect(activeChat(state).messages).toHaveLength(2);
		dismissFailedAssistant(state, store);
		await resendLast(state, flaky, "sys", { store });
		expect(activeChat(state).messages.map((m) => m.role)).toEqual([
			"user",
			"assistant"
		]);
		expect(activeChat(state).messages[1]?.content).toBe("recovered");
	});

	it("locks send and stage while a reply streams", async () => {
		const { state, store } = stateWith(freshStore());
		let resolveStream!: (result: ChatResult) => void;
		const gated: ChatProvider = {
			id: "gated",
			async chat(): Promise<ChatResult> {
				throw new Error("unused");
			},
			stream(): Promise<ChatResult> {
				return new Promise<ChatResult>((resolve) => {
					resolveStream = resolve;
				});
			}
		};
		const sending = sendMessage(state, gated, "sys", "first", {}, store);
		await new Promise((r) => setTimeout(r, 20));
		expect(state.sending).toBe(true);
		// A second send and a stage both wait for quiet: neither lands.
		await sendMessage(state, gated, "sys", "second", {}, store);
		stageMessage(state, "staged", [], store);
		expect(activeChat(state).messages.map((m) => m.content)).toEqual([
			"first",
			""
		]);
		resolveStream({
			content: "reply",
			usage: { prompt: 1, completion: 1, total: 2 }
		});
		await sending;
		// Quiet again: staging works, and the queued text was never lost.
		stageMessage(state, "staged", [], store);
		expect(activeChat(state).messages.map((m) => m.content)).toEqual([
			"first",
			"reply",
			"staged"
		]);
	});

	it("dropping one chat aborts only its own stream", async () => {
		const { state, store } = stateWith(freshStore());
		const aborted: string[] = [];
		const hanging = (tag: string): ChatProvider => ({
			id: tag,
			async chat(): Promise<ChatResult> {
				throw new Error("unused");
			},
			stream(_m, _cb, opts): Promise<ChatResult> {
				return new Promise<ChatResult>((_resolve, reject) => {
					opts?.signal?.addEventListener("abort", () => {
						aborted.push(tag);
						reject(new DOMException("aborted", "AbortError"));
					});
				});
			}
		});
		const originId = state.activeChatId;
		const first = sendMessage(state, hanging("one"), "sys", "one", {}, store);
		await new Promise((r) => setTimeout(r, 20));
		newChat(state, store);
		const awayId = state.activeChatId;
		const second = sendMessage(state, hanging("two"), "sys", "two", {}, store);
		await new Promise((r) => setTimeout(r, 20));
		deleteChat(state, originId, store);
		await first;
		expect(aborted).toEqual(["one"]);
		expect(isSending(state, awayId)).toBe(true);
		expect(state.sending).toBe(true);
		abortSend(awayId);
		await second;
		expect(state.sending).toBe(false);
	});

	it("reruns from any user message, deleting everything after it", async () => {
		const { state, store } = stateWith(freshStore());
		const provider = scriptedProvider(["r"]);
		await sendMessage(state, provider, "sys", "one", {}, store);
		await sendMessage(state, provider, "sys", "two", {}, store);
		expect(activeChat(state).messages).toHaveLength(4);

		truncateToMessage(state, 0, store);
		expect(activeChat(state).messages.map((m) => m.content)).toEqual(["one"]);
		await resendLast(state, provider, "sys", { store });
		expect(activeChat(state).messages.map((m) => m.role)).toEqual([
			"user",
			"assistant"
		]);

		// Non-user targets and out-of-range indices are no-ops.
		truncateToMessage(state, 1, store);
		expect(activeChat(state).messages).toHaveLength(2);
		truncateToMessage(state, 99, store);
		expect(activeChat(state).messages).toHaveLength(2);
	});

	it("edits an own message in place without touching history", async () => {
		const { state, store } = stateWith(freshStore());
		const provider = scriptedProvider(["r"]);
		await sendMessage(state, provider, "sys", "one", {}, store);
		await sendMessage(state, provider, "sys", "two", {}, store);
		const target = activeChat(state).messages[2];
		if (!target) throw new Error("seed message missing");

		expect(editMessageContent(state, target.id, "TWO!", {}, store)).toBe(true);
		expect(activeChat(state).messages.map((m) => m.content)).toEqual([
			"one",
			"r",
			"TWO!",
			"r"
		]);

		// Unknown ids and non-user targets are no-ops.
		expect(editMessageContent(state, "nope" as never, "x", {}, store)).toBe(
			false
		);
		const reply = activeChat(state).messages[3];
		if (!reply) throw new Error("seed reply missing");
		expect(editMessageContent(state, reply.id, "x", {}, store)).toBe(false);
		expect(activeChat(state).messages.map((m) => m.content)).toEqual([
			"one",
			"r",
			"TWO!",
			"r"
		]);
	});

	it("stages messages last without sending, in order", async () => {
		const { state, store } = stateWith(freshStore());
		await sendMessage(state, scriptedProvider(["r"]), "sys", "q", {}, store);
		stageMessage(state, "foo", [], store);
		expect(activeChat(state).messages.map((m) => m.content)).toEqual([
			"q",
			"r",
			"foo"
		]);
		// foo rides unseen until the next submit carries it in order.
		expect(
			buildApiMessages(activeChat(state), "sys").map((m) => m.content)
		).toEqual(["sys", "q", "r", "foo"]);
		await sendMessage(state, scriptedProvider(["ok"]), "sys", "bar", {}, store);
		expect(activeChat(state).messages.map((m) => m.content)).toEqual([
			"q",
			"r",
			"foo",
			"bar",
			"ok"
		]);
		// Empty stages are ignored.
		stageMessage(state, "   ", [], store);
		expect(activeChat(state).messages).toHaveLength(5);
	});

	/** A provider that streams the given tokens, then hangs until aborted. */
	function hangingAfter(tokens: string[]): ChatProvider {
		return {
			id: "hang",
			async chat(): Promise<ChatResult> {
				throw new Error("unused");
			},
			stream(_m, cb, opts): Promise<ChatResult> {
				for (const t of tokens) cb.onToken(t);
				return new Promise<ChatResult>((_resolve, reject) => {
					opts?.signal?.addEventListener("abort", () =>
						reject(new DOMException("aborted", "AbortError"))
					);
				});
			}
		};
	}

	it("deleting the question of a thinking reply takes the reply along", async () => {
		const { state, store } = stateWith(freshStore());
		const sending = sendMessage(
			state,
			hangingAfter([]),
			"sys",
			"hi",
			{},
			store
		);
		await new Promise((r) => setTimeout(r, 10));
		const removed = deleteMessage(state, 0, store);
		expect(removed.map((r) => r.message.content)).toEqual(["hi"]);
		await sending;
		expect(isSending(state)).toBe(false);
		expect(activeChat(state).messages).toHaveLength(0);
	});

	it("restores deleted messages where they were", async () => {
		const { state, store } = stateWith(freshStore());
		await sendMessage(state, scriptedProvider(["r1"]), "sys", "one", {}, store);
		await sendMessage(state, scriptedProvider(["r2"]), "sys", "two", {}, store);
		const removed = deleteMessage(state, 1, store);
		expect(activeChat(state).messages.map((m) => m.content)).toEqual([
			"one",
			"two",
			"r2"
		]);
		expect(restoreDeletedMessages(state, removed, store)).toBe(true);
		expect(activeChat(state).messages.map((m) => m.content)).toEqual([
			"one",
			"r1",
			"two",
			"r2"
		]);
		// Already back: a second undo of the same entry changes nothing.
		expect(restoreDeletedMessages(state, removed, store)).toBe(false);
		// A chat that shrank takes the message at its end.
		const tail = deleteMessage(state, 3, store);
		deleteMessage(state, 2, store);
		restoreDeletedMessages(state, tail, store);
		expect(activeChat(state).messages.map((m) => m.content)).toEqual([
			"one",
			"r1",
			"r2"
		]);
	});

	it("restoring into a deleted chat does nothing", async () => {
		const { state, store } = stateWith(freshStore());
		await sendMessage(state, scriptedProvider(["r"]), "sys", "one", {}, store);
		const removed = deleteMessage(state, 0, store);
		deleteChat(state, state.activeChatId, store);
		expect(restoreDeletedMessages(state, removed, store)).toBe(false);
	});

	it("a cancelled reply keeps its partial text without an error", async () => {
		const { state, store } = stateWith(freshStore());
		const sending = sendMessage(
			state,
			hangingAfter(["Partial ", "answer"]),
			"sys",
			"hi",
			{},
			store
		);
		await new Promise((r) => setTimeout(r, 10));
		expect(cancelSend(state, state.activeChatId)).toBe(true);
		await sending;
		const reply = activeChat(state).messages[1];
		expect(reply?.content).toBe("Partial answer");
		expect(reply?.error).toBeNull();
		expect(isSending(state)).toBe(false);
	});

	it("a cancelled reply that never started leaves no bubble", async () => {
		const { state, store } = stateWith(freshStore());
		const sending = sendMessage(
			state,
			hangingAfter([]),
			"sys",
			"hi",
			{},
			store
		);
		await new Promise((r) => setTimeout(r, 10));
		cancelSend(state, state.activeChatId);
		await sending;
		expect(activeChat(state).messages.map((m) => m.role)).toEqual(["user"]);
		expect(cancelSend(state, state.activeChatId)).toBe(false);
	});

	it("loads chats saved under the pre-rename key", () => {
		const store = freshStore();
		store.setItem(
			"ccez-studio-chats-v1",
			JSON.stringify([
				{ id: "c1", createdAt: 1, replyLang: null, messages: [] }
			])
		);
		const state = createChatState(store);
		expect(state.chats.map((c) => c.id)).toEqual(["c1"]);
	});

	it("keeps a reply pill per chat and persists it on load", async () => {
		const { state, store } = stateWith(freshStore());
		newChat(state, store);
		const [first, second] = state.chats;
		expect(first!.replyLang).toBeNull();
		setChatReplyLang(state, first!.id, null, store);
		setChatReplyLang(state, second!.id, "ar", store);
		expect(activeChat(state).replyLang).toBe("ar");
		selectChat(state, first!.id);
		expect(activeChat(state).replyLang).toBeNull();
		const again = createChatState(store);
		expect(again.chats[0]?.replyLang).toBeNull();
		expect(again.chats[1]?.replyLang).toBe("ar");
		// Unknown codes from retired languages fall back to no pill.
		const raw = JSON.parse(
			store.getItem("ccez-llm-chats-v1") as string
		) as Array<{
			replyLang: unknown;
		}>;
		raw[1]!.replyLang = "xx";
		store.setItem("ccez-llm-chats-v1", JSON.stringify(raw));
		const healed = createChatState(store);
		expect(healed.chats[1]?.replyLang).toBeNull();
	});

	it("persists across instances and tolerates corruption", async () => {
		const store = freshStore();
		const first = createChatState(store);
		await sendMessage(
			first,
			scriptedProvider(["hi"]),
			"sys",
			"hello",
			{},
			store
		);
		const again = createChatState(store);
		expect(activeChat(again).messages).toHaveLength(2);

		store.setItem("ccez-llm-chats-v1", "garbage{");
		const fresh = createChatState(store);
		expect(activeChat(fresh).messages).toEqual([]);
	});

	it("sends images as content parts and inlines text files", async () => {
		const { state, store } = stateWith(freshStore());
		const attachments = [
			{
				id: "img",
				name: "pic.jpg",
				mime: "image/jpeg",
				kind: "image",
				dataUrl: "data:image/jpeg;base64,AAA",
				text: null,
				width: 100,
				height: 100,
				tokens: 255
			},
			{
				id: "txt",
				name: "notes.txt",
				mime: "text/plain",
				kind: "text",
				dataUrl: null,
				text: "remember this",
				width: null,
				height: null,
				tokens: 4
			}
		] as const;
		await sendMessage(
			state,
			scriptedProvider(["ok"]),
			"sys",
			"look",
			{
				attachments: [...attachments]
			},
			store
		);
		const sent = activeChat(state).messages[0];
		expect(sent?.attachments).toHaveLength(2);

		const api = buildApiMessages(activeChat(state), "sys");
		const user = api.find((m) => m.role === "user");
		expect(Array.isArray(user?.content)).toBe(true);
		const parts = user?.content as Array<{ type: string }>;
		expect(parts[0]).toEqual({
			type: "text",
			text: "look\n\n```notes.txt\nremember this\n```"
		});
		expect(parts[1]).toEqual({
			type: "image_url",
			image_url: { url: "data:image/jpeg;base64,AAA" }
		});
	});

	it("carries attachments across resend and branch", async () => {
		const { state, store } = stateWith(freshStore());
		const attachments = [
			{
				id: "t",
				name: "a.txt",
				mime: "text/plain",
				kind: "text",
				dataUrl: null,
				text: "x",
				width: null,
				height: null,
				tokens: 1
			}
		] as const;
		await sendMessage(
			state,
			scriptedProvider(["one"]),
			"sys",
			"first",
			{
				attachments: [...attachments]
			},
			store
		);
		await resendLast(state, scriptedProvider(["two"]), "sys", { store });
		expect(activeChat(state).messages[0]?.attachments).toHaveLength(1);

		branchFrom(state, 1, store);
		selectChat(state, state.chats[0]!.id);
		expect(activeChat(state).messages[0]?.attachments).toHaveLength(1);
	});
});

describe("apiContent", () => {
	it("strips stored image literals, keeping clean prose plus image parts", () => {
		const out = apiContent({
			id: newChatMsgId(),
			role: "user",
			content: "look [Pasted image]",
			usage: null,
			error: null,
			attachments: [
				{
					id: "a1",
					kind: "image",
					name: "solo.png",
					mime: "image/png",
					tokens: 0,
					dataUrl: "data:image/png;base64,AAA",
					text: null,
					width: 8,
					height: 8
				}
			]
		});
		if (typeof out === "string") throw new Error("expected multimodal parts");
		expect(out[0]).toEqual({ type: "text", text: "look " });
		expect(out[1]).toEqual({
			type: "image_url",
			image_url: { url: "data:image/png;base64,AAA" }
		});
	});
});

describe("history compaction", () => {
	function seedTurns(state: ChatState, turns: number, chars: number): void {
		const chat = activeChat(state);
		for (let i = 0; i < turns; i++) {
			chat.messages = [
				...chat.messages,
				{
					id: newChatMsgId(),
					role: "user",
					content: `u${i} ${"x".repeat(chars)}`,
					usage: null,
					error: null
				},
				{
					id: newChatMsgId(),
					role: "assistant",
					content: `a${i} ${"y".repeat(chars)}`,
					usage: null,
					error: null
				}
			];
		}
	}

	function countingProvider(summary: string): {
		provider: ChatProvider;
		chats: ChatMessage[][];
		streams: ChatMessage[][];
	} {
		const chats: ChatMessage[][] = [];
		const streams: ChatMessage[][] = [];
		const usage = { prompt: 1, completion: 1, total: 2 };
		return {
			provider: {
				id: "counting",
				async chat(messages): Promise<ChatResult> {
					chats.push(messages);
					return { content: summary, usage };
				},
				async stream(messages, callbacks): Promise<ChatResult> {
					streams.push(messages);
					callbacks.onToken("hi");
					return { content: "hi", usage };
				}
			},
			chats,
			streams
		};
	}

	it("windows large chats newest-first and folds the oldest", () => {
		const { state } = stateWith(freshStore());
		seedTurns(state, 10, 4000);
		const chat = activeChat(state);
		const window = selectHistoryWindow(chat);
		// No overlap, fold strictly older than turns (a dropped
		// middle may sit between them on giant histories — it folds
		// on later sends).
		const turnIds = new Set(window.turns.map((m) => m.id));
		const foldIds = window.fold.map((m) => m.id);
		expect(foldIds.length).toBeGreaterThan(0);
		expect(foldIds.every((id) => !turnIds.has(id))).toBe(true);
		const firstTurn = chat.messages.findIndex(
			(m) => m.id === window.turns[0]?.id
		);
		const lastFold = chat.messages.findIndex(
			(m) => m.id === foldIds[foldIds.length - 1]
		);
		expect(lastFold).toBeLessThan(firstTurn);
		// Window bounded, newest kept.
		const chars = window.turns.reduce((n, m) => n + m.content.length, 0);
		expect(chars).toBeLessThanOrEqual(HISTORY_WINDOW_CHARS);
		expect(window.turns[window.turns.length - 1]?.content).toContain("a9");
	});

	it("resumes after the watermark and heals an orphaned one", () => {
		const { state } = stateWith(freshStore());
		seedTurns(state, 3, 10);
		const chat = activeChat(state);
		const through = chat.messages[1]?.id;
		if (!through) throw new Error("seed failed");
		chat.summary = "old stuff";
		chat.summaryThrough = through;
		const resumed = selectHistoryWindow(chat);
		expect(resumed.summary).toBe("old stuff");
		expect(resumed.turns.map((m) => m.id)).toEqual(
			chat.messages.slice(2).map((m) => m.id)
		);
		// Watermark id gone (deleted, truncated): the orphaned
		// summary drops and the full history is eligible again —
		// lossless, since compaction never deletes messages.
		chat.summaryThrough = newChatMsgId();
		const healed = selectHistoryWindow(chat);
		expect(healed.summary).toBeNull();
		expect(healed.turns).toHaveLength(chat.messages.length);
	});

	it("excludes the live placeholder and failed replies", () => {
		const { state } = stateWith(freshStore());
		seedTurns(state, 3, 10);
		const chat = activeChat(state);
		const last = chat.messages[chat.messages.length - 1];
		if (!last) throw new Error("seed failed");
		const window = selectHistoryWindow(chat, last.id);
		expect(window.turns.map((m) => m.id)).not.toContain(last.id);
		expect(window.fold.map((m) => m.id)).not.toContain(last.id);
		const failed = chat.messages[0];
		if (!failed || failed.role !== "user") throw new Error("seed failed");
		const failedReply = chat.messages[1];
		if (!failedReply) throw new Error("seed failed");
		chat.messages = chat.messages.map((m) =>
			m.id === failedReply.id ? { ...m, error: "boom" } : m
		);
		const dropped = selectHistoryWindow(activeChat(state));
		expect(dropped.turns.map((m) => m.id)).not.toContain(failedReply.id);
	});

	it("refreshes once on overflow and persists summary plus watermark", async () => {
		const store = freshStore();
		const { state } = stateWith(store);
		seedTurns(state, 10, 4000);
		const { provider, chats } = countingProvider("  fresh summary  ");
		await refreshChatSummary(state, activeChat(state), provider, {}, store);
		expect(chats).toHaveLength(1);
		expect(chats[0]).toHaveLength(2);
		const chat = activeChat(state);
		expect(chat.summary).toBe("fresh summary");
		const through = chat.summaryThrough;
		expect(through).toBeDefined();
		const persisted = JSON.parse(
			store.data.get("ccez-llm-chats-v1") ?? "[]"
		) as Array<{ summary?: string }>;
		expect(persisted[0]?.summary).toBe("fresh summary");
		// Giant histories converge over refreshes, then go quiet (no
		// call once the watermark covers everything past the window).
		await refreshChatSummary(state, activeChat(state), provider, {});
		await refreshChatSummary(state, activeChat(state), provider, {});
		expect(chats).toHaveLength(2);
		expect(chat.summaryThrough).not.toBe(through);
	});

	it("fails silent so the send still goes out windowed", async () => {
		const { state, store } = stateWith(freshStore());
		seedTurns(state, 10, 4000);
		const failing: ChatProvider = {
			id: "failing",
			async chat(): Promise<ChatResult> {
				throw new Error("down");
			},
			async stream(_messages, callbacks): Promise<ChatResult> {
				callbacks.onToken("hi");
				return {
					content: "hi",
					usage: { prompt: 1, completion: 1, total: 2 }
				};
			}
		};
		await refreshChatSummary(state, activeChat(state), failing, {});
		expect(activeChat(state).summary).toBeUndefined();
		// And the full send still lands (bounded fallback).
		await sendMessage(state, failing, "sys", "again", {}, store);
		const messages = activeChat(state).messages;
		expect(messages[messages.length - 1]?.content).toBe("hi");
		expect(messages[messages.length - 1]?.error).toBeNull();
	});

	it("rethrows a stop instead of swallowing it", async () => {
		const { state } = stateWith(freshStore());
		seedTurns(state, 10, 4000);
		const controller = new AbortController();
		controller.abort();
		const aborting: ChatProvider = {
			id: "aborting",
			async chat(): Promise<ChatResult> {
				throw new DOMException("aborted", "AbortError");
			},
			async stream(_messages, callbacks): Promise<ChatResult> {
				callbacks.onToken("hi");
				return {
					content: "hi",
					usage: { prompt: 1, completion: 1, total: 2 }
				};
			}
		};
		await expect(
			refreshChatSummary(state, activeChat(state), aborting, {
				signal: controller.signal
			})
		).rejects.toThrow();
		expect(activeChat(state).summary).toBeUndefined();
	});

	it("sends overflowed chats with the fresh summary ahead of the window", async () => {
		const { state, store } = stateWith(freshStore());
		seedTurns(state, 10, 4000);
		const { provider, chats, streams } = countingProvider("rolled up");
		await sendMessage(state, provider, "sys", "one more", {}, store);
		expect(chats).toHaveLength(1);
		expect(streams).toHaveLength(1);
		const sent = streams[0] ?? [];
		expect(sent[0]).toEqual({ role: "system", content: "sys" });
		expect(sent[1]).toEqual({
			role: "system",
			content: summaryBlock("rolled up")
		});
		// Oldest turns folded out of the verbatim window.
		const text = JSON.stringify(sent);
		expect(text).not.toContain("u0 xxxx");
		expect(text).toContain("one more");
		expect(activeChat(state).summary).toBe("rolled up");
	});
});

describe("manual trim", () => {
	function seedLong(state: ChatState, turns: number, chars: number): void {
		const chat = activeChat(state);
		for (let i = 0; i < turns; i++) {
			for (const role of ["user", "assistant"] as const) {
				chat.messages = [
					...chat.messages,
					{
						id: newChatMsgId(),
						role,
						content: `${role}${i} ${"z".repeat(chars)}`,
						usage: null,
						error: null
					}
				];
			}
		}
	}

	function recording(summary: string): {
		provider: ChatProvider;
		chats: ChatMessage[][];
	} {
		const chats: ChatMessage[][] = [];
		const usage = { prompt: 1, completion: 1, total: 2 };
		return {
			provider: {
				id: "recording",
				async chat(messages): Promise<ChatResult> {
					chats.push(messages);
					return { content: summary, usage };
				},
				async stream(): Promise<ChatResult> {
					throw new Error("no stream in trim tests");
				}
			},
			chats
		};
	}

	it("pins the trim point by id and heals a deleted one", () => {
		const { state, store } = stateWith(freshStore());
		seedLong(state, 2, 10);
		const chat = activeChat(state);
		expect(trimPointIndex(chat)).toBe(-1);
		const top = chat.messages[2];
		if (!top) throw new Error("seed short");
		setTrimPoint(state, chat, top.id, store);
		expect(trimPointIndex(chat)).toBe(2);
		const persisted = JSON.parse(
			store.data.get("ccez-llm-chats-v1") ?? "[]"
		) as Array<{ trimmedThrough?: string }>;
		expect(persisted[0]?.trimmedThrough).toBe(top.id);
		setTrimPoint(state, chat, null, store);
		expect(trimPointIndex(chat)).toBe(-1);
		chat.trimmedThrough = newChatMsgId();
		expect(trimPointIndex(chat)).toBe(-1);
	});

	it("skips covered prefixes and folds only the rest on retrim", async () => {
		const { state } = stateWith(freshStore());
		seedLong(state, 5, 800);
		const chat = activeChat(state);
		const first = chat.messages[3];
		const second = chat.messages[7];
		if (!first || !second) throw new Error("seed short");
		const { provider, chats } = recording("first pass");
		await refreshTrimSummary(state, chat, provider, first.id);
		expect(chats).toHaveLength(1);
		// Same point again: covered, no call.
		expect(await refreshTrimSummary(state, chat, provider, first.id)).toBe(0);
		expect(chats).toHaveLength(1);
		// Later point: folds only the gap, merging the prior.
		const folded = await refreshTrimSummary(state, chat, provider, second.id);
		expect(folded).toBe(4);
		expect(chats).toHaveLength(2);
		expect(chats[1]?.[1]?.content).toContain("Previous summary:\nfirst pass");
		expect(chat.summaryThrough).toBe(chat.messages[6]?.id);
	});

	it("throws on model failure and leaves the summary alone", async () => {
		const { state } = stateWith(freshStore());
		seedLong(state, 4, 800);
		const chat = activeChat(state);
		const top = chat.messages[5];
		if (!top) throw new Error("seed short");
		const failing: ChatProvider = {
			id: "failing",
			async chat(): Promise<ChatResult> {
				throw new Error("down");
			},
			async stream(): Promise<ChatResult> {
				throw new Error("down");
			}
		};
		await expect(
			refreshTrimSummary(state, chat, failing, top.id)
		).rejects.toThrow("down");
		expect(chat.summary).toBeUndefined();
		expect(chat.summaryThrough).toBeUndefined();
	});
});

describe("chat titles", () => {
	async function answered(reply = "Über means over.") {
		const { state, store } = stateWith(freshStore());
		await sendMessage(
			state,
			scriptedProvider([reply]),
			"sys",
			"Was heißt über?",
			{},
			store
		);
		return { state, store, chat: activeChat(state) };
	}

	it("lets a rename that lands mid-call win", async () => {
		const { state, store, chat } = await answered();
		const slow: ChatProvider = {
			...scriptedProvider([]),
			async chat(): Promise<ChatResult> {
				renameChat(state, chat.id, "Mine", store);
				return {
					content: "Model name",
					usage: { prompt: 1, completion: 1, total: 2 }
				};
			}
		};
		await generateChatTitle(state, chat, slow, store);
		expect(activeChat(state).title).toBe("Mine");
	});
});

describe("loading chats", () => {
	it("a damaged chat is skipped, never every chat", () => {
		const saved = JSON.stringify([
			{ id: "bad", createdAt: 1, listen: { clips: [] } },
			{
				id: "good",
				createdAt: 2,
				messages: [{ id: "m", role: "user", content: "keep me" }]
			}
		]);
		const store = {
			getItem: (k: string) => (k === "ccez-llm-chats-v1" ? saved : null),
			setItem: () => undefined,
			removeItem: () => undefined
		};
		const state = createChatState(store);
		expect(state.chats.map((c) => c.id)).toEqual(["good"]);
	});
});

describe("questions asked from the phone's home", () => {
	const memory = () => {
		const data = new Map<string, string>();
		return {
			getItem: (k: string) => data.get(k) ?? null,
			setItem: (k: string, v: string) => void data.set(k, v),
			removeItem: (k: string) => void data.delete(k)
		};
	};
	const thread = (id: string, msgs: Array<[string, string, string[]?]>) => ({
		id,
		createdAt: 1700000000000,
		messages: msgs.map(([role, content, cited]) => ({ role, content, cited }))
	});

	it("lands each thread as its own chat, titled with its question", () => {
		const store = memory();
		const state = createChatState(store);
		const raw = JSON.stringify({
			chats: [
				thread("a1", [
					["user", "Qu'est-ce que « déchu » veut dire ?"],
					["assistant", "Fallen.", ["https://fr.wiktionary.org/wiki/déchu"]]
				])
			]
		});
		expect(importHomeAsks(state, raw, store)).toEqual(["home-a1"]);
		const chat = state.chats.find((c) => c.id === "home-a1");
		expect(chat?.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
		expect(chat?.messages[1]?.webCited).toEqual([
			"https://fr.wiktionary.org/wiki/déchu"
		]);
		expect(chat?.title).toBe("Qu'est-ce que « déchu » veut dire ?");
		expect(chat?.createdAt).toBe(1700000000000);
		// Saved: a fresh load sees it.
		expect(createChatState(store).chats.some((c) => c.id === "home-a1")).toBe(
			true
		);
	});

	it("takes a follow-up as the newer whole thread, never shrinks one carried on here", () => {
		const state = createChatState(memory());
		importHomeAsks(
			state,
			JSON.stringify({
				chats: [
					thread("b", [
						["user", "un"],
						["assistant", "one"]
					])
				]
			})
		);
		importHomeAsks(
			state,
			JSON.stringify({
				chats: [
					thread("b", [
						["user", "un"],
						["assistant", "one"],
						["user", "deux"],
						["assistant", "two"]
					])
				]
			})
		);
		expect(state.chats.find((c) => c.id === "home-b")?.messages.length).toBe(4);
		expect(
			importHomeAsks(
				state,
				JSON.stringify({
					chats: [
						thread("b", [
							["user", "un"],
							["assistant", "one"]
						])
					]
				})
			)
		).toEqual([]);
		expect(state.chats.find((c) => c.id === "home-b")?.messages.length).toBe(4);
	});

	it("skips what isn't a thread, never throws", () => {
		const state = createChatState(memory());
		const before = state.chats.length;
		expect(importHomeAsks(state, "not json")).toEqual([]);
		expect(
			importHomeAsks(
				state,
				JSON.stringify({
					chats: [
						{ id: "../x", messages: [] },
						{ id: "ok", messages: [{ role: "system", content: "x" }] },
						null
					]
				})
			)
		).toEqual([]);
		expect(state.chats.length).toBe(before);
	});
});
