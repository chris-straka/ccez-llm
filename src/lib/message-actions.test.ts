import { describe, it, expect } from "vitest";
import { newChatMsgId, type ChatMsg } from "./chat";
import { rerunIndexFor, trimWarning, rowShortcut } from "./message-actions";

describe("rerunIndexFor", () => {
	const messages = [
		{ role: "user" },
		{ role: "assistant" },
		{ role: "user" },
		{ role: "assistant" }
	];
	it("reruns your message itself, a reply from the turn it answered", () => {
		expect(rerunIndexFor(messages, 2, false)).toBe(2);
		expect(rerunIndexFor(messages, 3, false)).toBe(2);
		expect(rerunIndexFor(messages, 1, false)).toBe(0);
	});
	it("does nothing mid-send, off the list, or with no turn above", () => {
		expect(rerunIndexFor(messages, 3, true)).toBeNull();
		expect(rerunIndexFor(messages, 9, false)).toBeNull();
		expect(rerunIndexFor([{ role: "assistant" }], 0, false)).toBeNull();
	});
});

it("distinguishes a missing trim target from a reply with nothing above it", () => {
	const rows = [{ role: "assistant" }, { role: "user" }, { role: "assistant" }];
	expect(trimWarning(rows, -1)).toBe(
		"Hover an assistant message to trim above it."
	);
	expect(trimWarning(rows, 1)).toBe(trimWarning(rows, -1));
	expect(trimWarning(rows, 0)).toBe("Nothing above to trim.");
	expect(trimWarning(rows, 2)).toBeNull();
});

describe("row shortcuts", () => {
	const messages: ChatMsg[] = [
		{
			id: newChatMsgId(),
			role: "user",
			content: "hello",
			error: null,
			usage: null
		},
		{
			id: newChatMsgId(),
			role: "assistant",
			content: "hi",
			error: null,
			usage: null
		}
	];
	const facts = { messages, index: 1, sending: false, previewing: false };

	it("only allows read operations on a preview", () => {
		const preview = { ...facts, previewing: true };
		for (const action of ["copy-hovered", "speak-hovered"] as const)
			expect(rowShortcut(action, preview)).toEqual({
				action,
				message: messages[1]
			});
		for (const action of [
			"delete-hovered",
			"cut-hovered",
			"branch-hovered",
			"delete-annotations-hovered",
			"fold-hovered",
			"rerun-hovered",
			"trim-hovered",
			"edit-hovered"
		] as const)
			expect(rowShortcut(action, { ...preview, index: 0 })).toBeNull();
	});

	it("edits only a question and targets that same question when rerunning its reply", () => {
		expect(rowShortcut("edit-hovered", facts)).toBeNull();
		expect(rowShortcut("edit-hovered", { ...facts, index: 0 })).toMatchObject({
			index: 0
		});
		expect(rowShortcut("rerun-hovered", facts)).toEqual({
			action: "rerun-hovered",
			index: 0
		});
		expect(
			rowShortcut("rerun-hovered", { ...facts, sending: true })
		).toBeNull();
	});

	it("distinguishes invalid trim feedback from a stale hover", () => {
		expect(rowShortcut("trim-hovered", { ...facts, index: 0 })).toMatchObject({
			action: "warn"
		});
		expect(rowShortcut("delete-hovered", { ...facts, index: 2 })).toBeNull();
		expect(rowShortcut("copy-hovered", { ...facts, index: 2 })).toBeNull();
	});
});
