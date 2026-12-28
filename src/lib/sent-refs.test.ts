// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { withAnnotations } from "./annotation-block";
import { newChatMsgId } from "./chat";
import { createSentRefsCard } from "./sent-refs.svelte";

const note = { n: 1, quote: "bonjour", comment: "greeting?", answer: "Yes." };

function setup() {
	vi.useFakeTimers();
	const id = newChatMsgId();
	const msg = {
		id,
		role: "user" as const,
		content: withAnnotations("explain", [note])
	};
	const host = {
		messages: [msg],
		update: vi.fn(),
		remove: vi.fn(),
		jump: vi.fn(),
		copy: vi.fn(),
		toast: vi.fn(),
		error: vi.fn()
	};
	const card = createSentRefsCard(host);
	card.toggle(id);
	return { card, host, msg, id };
}

afterEach(() => {
	window.getSelection()?.removeAllRanges();
	document.body.replaceChildren();
	vi.useRealTimers();
});

it("rewrites the latest message once, preserving the answer and any newer prompt text", () => {
	const { card, host, msg, id } = setup();
	card.startEdit(id, note);
	expect(card.draft).toBe(note.comment);
	card.draft = "formal?";
	msg.content = withAnnotations("revised", [note]);
	card.save();
	card.save();
	expect(host.update).toHaveBeenCalledExactlyOnceWith(
		id,
		withAnnotations("revised", [{ ...note, comment: "formal?" }])
	);
	expect(card.editing).toBeNull();
	expect(card.openId).toBe(id);
});

it("keeps a hidden draft when another card closes and cancels it on its own Escape", () => {
	const { card, id, host } = setup();
	card.startEdit(id, note);
	card.draft = "in progress";
	card.close();
	card.toggle(newChatMsgId());
	card.escape();
	expect(card.openId).toBeNull();
	card.toggle(id);
	expect(card.draft).toBe("in progress");
	card.escape();
	expect(card.openId).toBe(id);
	expect(card.editing).toBeNull();
	expect(card.draft).toBe("");
	expect(host.update).not.toHaveBeenCalled();
});

it("skips untouched comments and reports a missing message without writing to history", () => {
	const { card, id, host } = setup();
	card.startEdit(id, note);
	card.save();
	expect(host.error).not.toHaveBeenCalled();
	card.startEdit(id, note);
	host.messages.pop();
	card.save();
	expect(host.error).toHaveBeenCalledWith("Annotation no longer exists");
	expect(host.update).not.toHaveBeenCalled();
	expect(card.editing).toBeNull();
});

it("clears an active edit together with the references and keeps the prompt", () => {
	const { card, id, host } = setup();
	card.startEdit(id, note);
	card.clearAll(id);
	expect(card.openId).toBeNull();
	expect(card.editing).toBeNull();
	expect(host.update).toHaveBeenCalledExactlyOnceWith(id, "explain");
	expect(host.remove).not.toHaveBeenCalled();
});

it("does not navigate during selection or editing and cancels the flash on close", () => {
	const { card, host, id } = setup();
	const text = document.body.appendChild(document.createTextNode("bonjour"));
	window.getSelection()?.setBaseAndExtent(text, 0, text, 4);
	card.quoteClick(id, note);
	window.getSelection()?.removeAllRanges();
	card.startEdit(id, note);
	card.quoteClick(id, note);
	expect(host.jump).not.toHaveBeenCalled();
	card.cancel();
	card.quoteClick(id, note);
	expect(host.jump).toHaveBeenCalledExactlyOnceWith(id, note.quote);
	expect(card.blink).toEqual({ messageId: id, n: note.n });
	vi.advanceTimersByTime(700);
	expect(card.blink).toBeNull();
	card.close();
	vi.advanceTimersByTime(350);
	expect(card.blink).toBeNull();
});
