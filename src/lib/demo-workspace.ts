import {
	activeChat,
	cancelSend,
	createChatState,
	newChat,
	newChatMsgId,
	selectChat,
	sendMessage,
	type ChatState
} from "./chat";
import { followUps, order } from "./demo-replies";
import { messageText, type ChatProvider } from "./providers/types";
import type { KeyValueStore } from "./settings";

const ticket = {
	question: "How do I buy a ticket to Lyon?",
	lead: "At the ticket window, try",
	french: "« Un billet pour Lyon, s’il vous plaît. »"
};
const platform = {
	question: "Which platform does my train leave from?",
	lead: "Ask for the platform number.",
	french: "De quel quai part mon train ?"
};
const departure = {
	question: "How do I ask what time it leaves?",
	lead: "Use « à quelle heure » for “at what time”.",
	french: "À quelle heure part le train pour Lyon ?"
};

export const lessons = [
	{
		name: "Café",
		title: "At a French café",
		initial: order,
		suggestions: followUps,
		hint: "Ask about coffee, a croissant or the bill",
		answer(text: string) {
			if (/croissant|pastry/i.test(text)) return followUps[0];
			if (/bill|check|addition|pay/i.test(text)) return followUps[1];
			if (/coffee|caf[eé]|voudrais|order/i.test(text)) return order;
		}
	},
	{
		name: "Station",
		title: "At the station",
		initial: ticket,
		suggestions: [platform, departure],
		hint: "Ask about tickets, platforms or departure times",
		answer(text: string) {
			if (/platform|track|quai|which/i.test(text)) return platform;
			if (/time|when|heure|leav|depart/i.test(text)) return departure;
			if (/ticket|billet|lyon|train/i.test(text)) return ticket;
		}
	}
] as const;
type Lesson = (typeof lessons)[number];

function format(turn: typeof order) {
	return turn.lead + "\n" + turn.french;
}

export function scriptedProvider(lesson: Lesson): ChatProvider {
	return {
		id: "demo",
		chat(messages) {
			const turn = lesson.answer(messageText(messages.at(-1)?.content ?? ""));
			const content = turn
				? format(turn)
				: "This demo follows a script. " + lesson.hint + ".";
			return Promise.resolve({ content, usage: null });
		},
		async stream(messages, callbacks, options) {
			const result = await this.chat(messages);
			for (const word of result.content.match(/\S+\s*/g) ?? []) {
				await new Promise((resolve) => setTimeout(resolve, 85));
				options?.signal?.throwIfAborted();
				callbacks.onToken(word);
			}
			return result;
		}
	};
}

// A fresh store per visit keeps even an in-flight save on the demo side
// of the boundary. All chat operations that can persist receive it explicitly.
export function createDemo() {
	const data = new Map<string, string>();
	const store: KeyValueStore = {
		getItem: (key) => data.get(key) ?? null,
		setItem: (key, value) => void data.set(key, value)
	};
	const state = createChatState(store);
	const first = state.activeChatId;
	const sessions = lessons.map((lesson, index) => {
		if (index) newChat(state, store);
		const chat = activeChat(state);
		chat.messages = [
			{
				id: newChatMsgId(),
				role: "user",
				content: lesson.initial.question,
				usage: null,
				error: null
			},
			{
				id: newChatMsgId(),
				role: "assistant",
				content: format(lesson.initial),
				usage: null,
				error: null
			}
		];
		const notes: Record<string, string> = {};
		return {
			id: chat.id,
			lesson,
			notes,
			draft: readDraft(lesson)
		};
	});
	selectChat(state, first);
	return { state, sessions, store };
}

export function askDemo(demo: ReturnType<typeof createDemo>, question: string) {
	const { state, sessions, store } = demo;
	const session = sessions.find((item) => item.id === state.activeChatId)!;
	return sendMessage(
		state,
		scriptedProvider(session.lesson),
		"",
		question,
		{},
		store
	);
}

export function stopDemo(state: ChatState) {
	for (const id of [...state.sendingChatIds]) cancelSend(state, id);
}

// Only unsent text survives a reload, scoped to this tab and lesson.
// In private browsing even access to sessionStorage can throw.
function draftKey(lesson: Lesson) {
	return "ccez-demo-draft-" + lesson.name;
}
function readDraft(lesson: Lesson) {
	try {
		return sessionStorage.getItem(draftKey(lesson)) ?? "";
	} catch {
		return "";
	}
}

export function setDraft(
	session: { lesson: Lesson; draft: string },
	text: string
) {
	session.draft = text;
	try {
		const key = draftKey(session.lesson);
		if (text) sessionStorage.setItem(key, text);
		else sessionStorage.removeItem(key);
	} catch {
		// Switching conversations still preserves the in-memory draft.
	}
}
