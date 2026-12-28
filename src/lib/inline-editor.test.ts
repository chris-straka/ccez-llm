// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { withAnnotations } from "./annotation-block";
import { newAnnotationId } from "./annotations";
import { activeChat, createChatState, stageMessage } from "./chat";
import { createInlineEditor } from "./inline-editor.svelte";

function setup(text = "original") {
	const state = createChatState({ getItem: () => null, setItem: () => {} });
	stageMessage(state, text);
	const chat = activeChat(state);
	const message = chat.messages[0]!;
	const actions = { commit: vi.fn(), cancel: vi.fn(), hopOut: vi.fn() };
	const inline = createInlineEditor(actions, {
		clearError: vi.fn(),
		error: vi.fn()
	});
	const notes = inline.begin(message);
	function mount() {
		const article = document.createElement("article");
		const host = document.createElement("div");
		host.className = "msg-edit";
		article.appendChild(host);
		document.body.appendChild(article);
		const mounted = inline.mount(host);
		const field = host.querySelector("textarea")!;
		return { field, article, destroy: () => mounted.destroy() };
	}
	return { state, chat, message, actions, inline, notes, mount };
}

afterEach(() => {
	document.body.replaceChildren();
	localStorage.clear();
});

describe("in-place message edits", () => {
	it("shows only prose, saves surviving references and excludes unrelated notes", () => {
		const first = { quote: "first", comment: "why?" };
		const second = { quote: "second", comment: "when?" };
		const { state, chat, message, inline, notes, mount } = setup(
			withAnnotations("original", [first, second])
		);
		const { field, destroy } = mount();
		expect(field.value).toBe("original");
		field.value = "updated";
		const unrelated = {
			id: newAnnotationId(),
			quote: "private",
			comment: "elsewhere"
		};
		expect(inline.save(state, [notes[1]!, unrelated])).toEqual(message);
		expect(chat.messages[0]?.content).toBe(
			withAnnotations("updated", [second])
		);
		destroy();
	});

	it("uses its own seed before mount and preserves the open state of an unchanged fold", () => {
		const { state, chat, message, inline } = setup();
		const folds = [{ start: 0, end: 8, chars: 8, open: true }];
		message.pasteFolds = folds;
		inline.save(state, []);
		expect(chat.messages[0]).toMatchObject({
			content: "original",
			pasteFolds: folds
		});
	});

	it("ignores a vanished target instead of changing a neighbor", () => {
		const { state, chat, inline } = setup();
		stageMessage(state, "neighbor");
		chat.messages = chat.messages.slice(1);
		expect(inline.save(state, [])).toBeNull();
		expect(chat.messages[0]?.content).toBe("neighbor");
	});

	it("keeps hover blur, Ctrl+G, the action row and composer presses inside the edit", () => {
		const { actions, mount } = setup();
		const { field, article, destroy } = mount();
		const press = (node: Element) =>
			node.dispatchEvent(new Event("pointerdown", { bubbles: true }));
		field.dispatchEvent(
			new FocusEvent("focusout", { bubbles: true, relatedTarget: null })
		);
		field.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "g",
				code: "KeyG",
				ctrlKey: true,
				bubbles: true
			})
		);
		expect(actions.hopOut).toHaveBeenCalledOnce();
		press(article);
		const prompt = document.createElement("div");
		prompt.className = "prompt";
		document.body.appendChild(prompt);
		press(prompt);
		expect(actions.cancel).not.toHaveBeenCalled();
		press(document.body);
		destroy();
		press(document.body);
		expect(actions.cancel).toHaveBeenCalledOnce();
	});

	it("cancels when focus lands outside the row", () => {
		const { actions, mount } = setup();
		const { field, destroy } = mount();
		const outside = document.createElement("button");
		document.body.appendChild(outside);
		field.dispatchEvent(
			new FocusEvent("focusout", { bubbles: true, relatedTarget: outside })
		);
		expect(actions.cancel).toHaveBeenCalledOnce();
		destroy();
	});

	it("destroying the previous textarea leaves the new edit functional", () => {
		const { state, chat, inline, mount, actions } = setup();
		const old = mount();
		inline.clear();
		stageMessage(state, "next");
		inline.begin(chat.messages[1]!);
		const next = mount();
		old.destroy();
		expect(actions.cancel).not.toHaveBeenCalled();
		next.field.value = "edited";
		next.field.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
		);
		expect(actions.commit).toHaveBeenCalledOnce();
		inline.save(state, []);
		expect(chat.messages.map((m) => m.content)).toEqual(["original", "edited"]);
		next.destroy();
	});
});
