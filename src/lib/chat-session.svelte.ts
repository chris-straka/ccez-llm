import { SvelteMap } from "svelte/reactivity";
import type { AnnotationDrafts } from "./annotation-drafts.svelte";
import type { Attachment } from "./attachments";
import {
	branchFrom,
	deleteChat,
	newChat,
	selectChat,
	type ChatId,
	type ChatState
} from "./chat";
import { fileComposerDraft, type ComposerDraft } from "./chatSwitch";
import type { createEditorAttachments } from "./editor-attachments.svelte";
import type { createThreadScroll } from "./thread-scroll.svelte";

interface SessionHost {
	readonly text: string | undefined;
	composer: Pick<
		ReturnType<typeof createEditorAttachments>,
		"list" | "reset" | "setText"
	>;
	drafts: Pick<
		AnnotationDrafts,
		| "fileChat"
		| "clearForNewChat"
		| "restoreChat"
		| "discardChat"
		| "resumeUnanswered"
	>;
	scroll: Pick<
		ReturnType<typeof createThreadScroll>,
		"save" | "restore" | "endPreview" | "forget"
	>;
	stopTurn(id: ChatId): void;
}

/** One composer and viewport are shared across chats. Keep each change
 * synchronous so autosave sees the incoming chat with its own notes.
 * A preview borrows the viewport without taking over the composer. */
export function createChatSession(state: ChatState, host: SessionHost) {
	const { composer, drafts, scroll } = host;
	const unsent = new SvelteMap<ChatId, ComposerDraft<Attachment>>();
	let previewId = $state<ChatId | null>(null);

	function preview(id: ChatId) {
		scroll.save();
		previewId = id;
	}

	function endPreview() {
		if (previewId === null) return;
		previewId = null;
		scroll.endPreview();
	}

	function loadComposer(id: ChatId | null, currentText: string | undefined) {
		const next = id === null ? undefined : unsent.get(id);
		if (id !== null) unsent.delete(id);
		const empty = !next && !currentText && composer.list.length === 0;
		// Reset even for an empty draft. It cancels pending file reads so a
		// slow attachment cannot arrive in the next conversation.
		composer.reset(next ? [...next.attachments] : []);
		if (!empty) composer.setText(next?.text ?? "");
	}

	function leave(to: ChatId | null) {
		const from = state.activeChatId;
		// Save before dropping the preview flag. During a peek, save()
		// deliberately ignores the other chat's position.
		scroll.save();
		previewId = null;
		drafts.fileChat(from);
		if (from === to) return;
		const text = host.text;
		if (text !== undefined)
			fileComposerDraft(unsent, from, { text, attachments: composer.list });
		loadComposer(to, text);
	}

	function open(id: ChatId) {
		if (!state.chats.some((chat) => chat.id === id)) return;
		leave(id);
		selectChat(state, id);
		drafts.restoreChat(id);
		drafts.resumeUnanswered();
		scroll.restore(id);
	}

	/** A branch copies sent history only. Both ways of starting a chat
	 * file the previous draft before clearing its live annotations. */
	function start(branchAt?: number) {
		leave(null);
		drafts.clearForNewChat();
		if (branchAt === undefined) newChat(state);
		else branchFrom(state, branchAt);
	}

	function drop(id: ChatId) {
		const active = state.activeChatId === id;
		if (active) {
			scroll.save();
			previewId = null;
			drafts.discardChat(
				id,
				state.chats.filter((c) => c.id !== id).map((c) => c.id)
			);
			drafts.clearForNewChat();
		}
		host.stopTurn(id);
		deleteChat(state, id);
		scroll.forget(id);
		unsent.delete(id);

		if (active) {
			const next = state.activeChatId;
			loadComposer(next, host.text);
			drafts.restoreChat(next);
			scroll.restore(next);
		} else {
			// Saving against the surviving ids prunes the deleted notes
			// without replacing anything the user is currently typing.
			drafts.fileChat(state.activeChatId);
			if (previewId === id) endPreview();
		}
	}

	return {
		get previewId() {
			return previewId;
		},
		get previewChat() {
			return previewId === null || previewId === state.activeChatId
				? null
				: (state.chats.find((chat) => chat.id === previewId) ?? null);
		},
		preview,
		endPreview,
		open,
		start,
		drop
	};
}

export type ChatSession = ReturnType<typeof createChatSession>;
