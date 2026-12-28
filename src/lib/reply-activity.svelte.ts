import { untrack } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import {
	activeChat,
	cancelSend,
	isSending,
	restoreChatMessages,
	type ChatId,
	type ChatMsgId,
	type ChatState
} from "./chat";
import { sendAgeSec, syncSendStarts } from "./chatSwitch";
import type { NativeTurns } from "./native-turns.svelte";
import { editReasks } from "./submit";

/** The chat list, progress chip and stop actions follow the same turns.
 * A detached Android turn can outlive its TypeScript send. */
export function createReplyActivity(
	state: ChatState,
	native: Pick<NativeTurns, "fetching" | "live" | "stopChat">
) {
	const starts = new SvelteMap<ChatId, number>();
	const tokens = new SvelteMap<ChatId, number>();
	let now = $state(Date.now());

	function working() {
		return new SvelteSet([
			...state.sendingChatIds,
			...native.fetching,
			...native.live
		]);
	}

	/** Called from a page effect. Only membership drives this clock.
	 * Switching chats and receiving tokens must leave start times alone. */
	function watch(live: ReadonlySet<ChatId>) {
		const time = Date.now();
		untrack(() => {
			syncSendStarts(starts, live, time);
			for (const id of tokens.keys()) if (!live.has(id)) tokens.delete(id);
		});
		now = time;
		if (!live.size) return;
		const timer = setInterval(() => {
			now = Date.now();
		}, 1000);
		return () => clearInterval(timer);
	}

	function dismiss(id: ChatId, replyId: ChatMsgId) {
		const chat = state.chats.find((c) => c.id === id);
		const last = chat?.messages.at(-1);
		if (chat && last?.role === "assistant" && last.id === replyId)
			restoreChatMessages(state, id, chat.messages.slice(0, -1));
	}

	/** Stop keeps partial text. Native cancellation can leave an empty
	 * placeholder, so remove it only if it still belongs to this turn. */
	async function stop(id: ChatId): Promise<boolean> {
		const nativeLive = native.live.has(id) || native.fetching.has(id);
		if (nativeLive) {
			const chat = state.chats.find((c) => c.id === id);
			const replyId = chat?.messages.at(-1)?.id;
			await native.stopChat(id);
			const latest = state.chats.find((c) => c.id === id)?.messages.at(-1);
			if (latest?.id !== replyId) return true;
			if (replyId && latest?.content === "") dismiss(id, replyId);
		}
		if (!cancelSend(state, id)) return nativeLive;
		// The stream settles on its own tick once the abort lands.
		for (let i = 0; i < 100 && isSending(state, id); i++)
			await new Promise((resolve) => setTimeout(resolve, 20));
		return true;
	}

	/** An edited question invalidates even a partial reply. While the
	 * abort settles the user can switch chats, delete the question or
	 * start another turn. Never remove or retry a replacement turn. */
	async function reaskIfEdited(
		questionId: ChatMsgId,
		previous: string | undefined,
		retry: () => Promise<unknown>
	) {
		const { id, messages } = activeChat(state);
		const reply = messages.at(-1);
		if (
			!reply ||
			!editReasks(messages, questionId, {
				sending: working().has(id),
				changed: messages.at(-2)?.content !== previous
			})
		)
			return;

		await stop(id);
		if (state.activeChatId !== id || working().has(id)) return;
		const current = activeChat(state).messages;
		if (current.at(-1)?.id === reply.id && current.at(-2)?.id === questionId)
			dismiss(id, reply.id);
		if (activeChat(state).messages.at(-1)?.id === questionId) await retry();
	}

	return {
		working,
		watch,
		stop,
		reaskIfEdited,
		elapsed: (id: ChatId) => sendAgeSec(starts, id, now),
		markToken: (id: ChatId) => tokens.set(id, Date.now()),
		lastToken: (id: ChatId) => tokens.get(id) ?? null,
		finish: (id: ChatId) => tokens.delete(id)
	};
}
