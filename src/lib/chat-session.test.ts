// @vitest-environment jsdom
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { AnnotationDrafts } from "./annotation-drafts.svelte";
import { newAnnotationId } from "./annotations";
import { makePastedTextAttachment } from "./attachments";
import {
	activeChat,
	appendAssistantMessage,
	createChatState,
	newChatId,
	type ChatId
} from "./chat";
import { createChatSession, type ChatSession } from "./chat-session.svelte";
import { createEditorAttachments } from "./editor-attachments.svelte";
import { createTextareaEditor, type PromptEditor } from "./textarea-editor";

function setup() {
	const state = createChatState();
	const source = state.activeChatId;
	const messageId = appendAssistantMessage(state, source, "Bonjour");
	if (!messageId) throw new Error("Missing source message");
	appendAssistantMessage(state, source, "Au revoir");
	const drafts = new AnnotationDrafts({
		getActiveChatId: () => state.activeChatId,
		getChatIds: () => state.chats.map((chat) => chat.id),
		resolveProvider: async () => null,
		answerContextFor: () => "",
		answerQuestion: vi.fn(),
		answerFollowUp: vi.fn(),
		notifyBanner: vi.fn(),
		clearBanner: vi.fn(),
		toastError: vi.fn(),
		isPhone: () => false,
		isNewsStoryOpen: () => false,
		openBadge: vi.fn()
	});
	const note = {
		id: newAnnotationId(),
		messageId,
		quote: "Bonjour",
		comment: "Meaning?",
		answer: "Hello"
	};
	drafts.list = [note];
	const node = document.createElement("div");
	document.body.appendChild(node);
	const composer = createEditorAttachments(
		() => editor,
		{ clearError: vi.fn(), error: vi.fn() },
		async (file) => makePastedTextAttachment(file.name)
	);
	const editor: PromptEditor = createTextareaEditor(node, {
		onSubmit: vi.fn(),
		onHopOut: vi.fn(),
		...composer.handlers
	});
	onTestFinished(() => editor.destroy());

	const scroll = {
		save: vi.fn(() => ({
			active: state.activeChatId,
			preview: session.previewId
		})),
		restore: vi.fn((id: ChatId) => ({
			id,
			active: state.activeChatId,
			preview: session.previewId
		})),
		forget: vi.fn(),
		endPreview: vi.fn()
	};
	const stopTurn = vi.fn((id: ChatId) =>
		state.chats.some((chat) => chat.id === id)
	);
	const session: ChatSession = createChatSession(state, {
		get text() {
			return editor.getText();
		},
		composer,
		drafts,
		scroll,
		stopTurn
	});
	return {
		state,
		source,
		drafts,
		note,
		composer,
		editor,
		session,
		scroll,
		stopTurn
	};
}

afterEach(() => {
	document.body.replaceChildren();
	localStorage.clear();
});

describe("chat session", () => {
	it("branches from sent history and keeps each chat's unsent work separate", () => {
		const { state, source, session, drafts, note, editor, composer } = setup();
		composer.setText("original draft");
		composer.addText("a pasted passage");
		const original = editor.getText();
		session.start(0);
		const branch = state.activeChatId;
		expect(activeChat(state).messages.map((m) => m.content)).toEqual([
			"Bonjour"
		]);
		expect(activeChat(state).messages[0]?.id).not.toBe(note.messageId);
		expect(editor.getText()).toBe("");
		expect(composer.list).toEqual([]);
		expect(drafts.list).toEqual([]);

		composer.setText("branch draft");
		session.open(source);
		expect(editor.getText()).toBe(original);
		expect(composer.list.map((item) => item.text)).toEqual([
			"a pasted passage"
		]);
		expect(drafts.list).toMatchObject([note]);
		session.open(branch);
		expect(editor.getText()).toBe("branch draft");
		expect(composer.list).toEqual([]);
		expect(drafts.list).toEqual([]);
	});

	it("restores the neighbor's draft and notes when the open chat is deleted", () => {
		const {
			state,
			source,
			session,
			drafts,
			note,
			editor,
			composer,
			scroll,
			stopTurn
		} = setup();
		composer.setText("keep this");
		session.start();
		const blank = state.activeChatId;
		expect(editor.getText()).toBe("");
		expect(drafts.list).toEqual([]);
		composer.setText("discard this");
		session.drop(blank);
		expect(stopTurn).toHaveBeenCalledWith(blank);
		expect(stopTurn).toHaveReturnedWith(true);
		expect(scroll.forget).toHaveBeenCalledWith(blank);
		expect(state.activeChatId).toBe(source);
		expect(editor.getText()).toBe("keep this");
		expect(drafts.list).toMatchObject([note]);
		expect(scroll.restore).toHaveBeenCalledWith(source);
	});

	it("deleting a preview leaves the active editor intact and prunes the deleted notes", () => {
		const { state, source, session, drafts, composer, editor, scroll } =
			setup();
		session.start();
		const active = state.activeChatId;
		composer.addText("still typing");
		const before = editor.getText();
		session.preview(source);
		expect(session.previewChat?.id).toBe(source);
		expect(state.activeChatId).toBe(active);
		expect(drafts.draftsFor(source)).toHaveLength(1);
		session.drop(source);
		expect(session.previewId).toBeNull();
		expect(scroll.endPreview).toHaveBeenCalledOnce();
		expect(drafts.draftsFor(source)).toEqual([]);
		expect(editor.getText()).toBe(before);
		expect(composer.list[0]?.text).toBe("still typing");
	});

	it("keeps the preview visible to scroll saving until the selection changes", () => {
		const { state, source, session, scroll } = setup();
		session.start();
		const active = state.activeChatId;
		session.preview(source);
		expect(scroll.save).toHaveLastReturnedWith({ active, preview: null });
		session.open(source);
		expect(scroll.save).toHaveLastReturnedWith({ active, preview: source });
		expect(scroll.restore).toHaveLastReturnedWith({
			id: source,
			active: source,
			preview: null
		});
		expect(scroll.endPreview).not.toHaveBeenCalled();
	});

	it("invalidates pending file reads even when both chats have empty prompts", async () => {
		const { session, composer, editor } = setup();
		const read = composer.addFiles([new File([], "slow.txt")]);
		session.start();
		await read;
		expect(composer.list).toEqual([]);
		expect(editor.getText()).toBe("");
	});

	it("preserves pending file reads on a stale link or a pick of the same chat", async () => {
		const { state, source, session, composer } = setup();
		const read = composer.addFiles([new File([], "slow.txt")]);
		session.open(newChatId());
		session.open(source);
		await read;
		expect(state.activeChatId).toBe(source);
		expect(composer.list[0]?.text).toBe("slow.txt");
	});
});
