import { expect, it } from "vitest";
import { chatCommand } from "./chat-commands";

const key = {
	key: "f",
	code: "KeyF",
	metaKey: true,
	ctrlKey: false,
	altKey: false,
	shiftKey: false,
	shortcutsOpen: false,
	inShell: true,
	inField: false,
	inEditable: false,
	inEditor: false,
	hovered: false,
	hoverBadgeId: null,
	summon: false
};
it("sends Find to the shortcuts filter first even in the browser", () => {
	expect(chatCommand(key)).toBe("find-toggle");
	expect(chatCommand({ ...key, inShell: false })).toBeNull();
	expect(chatCommand({ ...key, inShell: false, shortcutsOpen: true })).toBe(
		"focus-filter"
	);
	expect(chatCommand({ ...key, ctrlKey: true, shortcutsOpen: true })).toBe(
		"focus-filter"
	);
	expect(chatCommand({ ...key, ctrlKey: true })).toBe("toggle-fullscreen");
});
it("leaves modified Enter with fields and blocks opening files off the composer", () => {
	const enter = { ...key, key: "Enter", code: "Enter" };
	expect(chatCommand(enter)).toBe("send");
	expect(chatCommand({ ...enter, inField: true })).toBe("field-keeps");
	const open = {
		...key,
		key: "o",
		code: "KeyO",
		metaKey: false,
		ctrlKey: true
	};
	expect(chatCommand(open)).toBe("block-open");
	expect(chatCommand({ ...open, inEditor: true })).toBe("toggle-pastes");
	expect(chatCommand({ ...open, shiftKey: true })).toBe("capture-window");
});
it("hides a summoned window only outside an editor", () => {
	const space = {
		...key,
		code: "Space",
		key: " ",
		shiftKey: true,
		summon: true
	};
	expect(chatCommand(space)).toBe("hide-window");
	expect(chatCommand({ ...space, inEditor: true })).toBeNull();
});
it("narrows deletion to the badge or row unless Shift explicitly selects the chat", () => {
	const del = { ...key, key: "Backspace", code: "Backspace", hovered: true };
	expect(chatCommand(del)).toBe("delete-message");
	expect(chatCommand({ ...del, hoverBadgeId: "note" })).toBe("delete-badge");
	expect(chatCommand({ ...del, inEditable: true })).toBeNull();
	expect(
		chatCommand({
			...del,
			inEditor: true,
			shiftKey: true,
			hoverBadgeId: "note"
		})
	).toBe("delete-chat");
});
