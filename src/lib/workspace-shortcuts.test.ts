import { expect, it } from "vitest";
import { newAnnotationId } from "./annotations";
import { workspaceShortcut } from "./workspace-shortcuts";

const answerId = newAnnotationId();
const base = {
	key: "e",
	code: "KeyE",
	metaKey: false,
	ctrlKey: false,
	altKey: false,
	shiftKey: false,
	inShell: true,
	isMac: true,
	shortcutsOpen: false,
	inEditor: false,
	inEditable: false,
	inField: false,
	summon: false,
	hovered: true,
	hasHoveredMessage: true,
	hoverBadgeId: null,
	answerId
};

it("resolves an open answer before the hovered message but after modified commands", () => {
	expect(workspaceShortcut(base)).toEqual({
		kind: "edit-answer",
		id: answerId,
		event: "prevent"
	});
	expect(workspaceShortcut({ ...base, key: "r", code: "KeyR" })).toEqual({
		kind: "reply",
		id: answerId,
		event: "prevent"
	});
	expect(workspaceShortcut({ ...base, metaKey: true })).toEqual({
		kind: "command",
		action: "edit-newest",
		event: "consume"
	});
	for (const owner of [
		{ inField: true },
		{ inEditor: true },
		{ inEditable: true },
		{ answerId: null }
	])
		expect(workspaceShortcut({ ...base, ...owner })).toBeNull();
});

it("distinguishes a key kept by a field from a blocked file-open command", () => {
	const modified = { ...base, ctrlKey: true, inField: true, inEditable: true };
	expect(
		workspaceShortcut({ ...modified, key: "Enter", code: "Enter" })
	).toEqual({ kind: "handled", event: "keep" });
	expect(workspaceShortcut({ ...modified, key: "o", code: "KeyO" })).toEqual({
		kind: "handled",
		event: "consume"
	});
});

it("lets the shortcuts filter claim Find before both app and browser Find", () => {
	const find = {
		...base,
		key: "f",
		code: "KeyF",
		metaKey: true,
		inShell: false
	};
	expect(workspaceShortcut(find)).toBeNull();
	expect(workspaceShortcut({ ...find, shortcutsOpen: true })).toEqual({
		kind: "command",
		action: "focus-filter",
		event: "consume"
	});
});

it("distinguishes deleting a badge from suppressing the bookmark shortcut", () => {
	const del = {
		...base,
		metaKey: true,
		key: "Backspace",
		code: "Backspace",
		hasHoveredMessage: false
	};
	expect(workspaceShortcut(del)).toBeNull();
	expect(workspaceShortcut({ ...del, hoverBadgeId: "badge" })).toEqual({
		kind: "badge",
		id: "badge",
		event: "consume"
	});
	const bookmark = { ...base, metaKey: true, key: "d", code: "KeyD" };
	expect(workspaceShortcut({ ...bookmark, hoverBadgeId: "badge" })).toEqual({
		kind: "badge",
		id: "badge",
		event: "prevent"
	});
	expect(workspaceShortcut({ ...bookmark, hovered: false })).toEqual({
		kind: "handled",
		event: "prevent"
	});
	expect(workspaceShortcut(bookmark)).toEqual({
		kind: "panel",
		action: "delete-annotations",
		event: "consume"
	});
});

it("offers browser undo when no app deletion can be undone", () => {
	const undo = { ...base, ctrlKey: true, key: "z", code: "KeyZ" };
	expect(workspaceShortcut(undo)).toEqual({ kind: "undo", event: "keep" });
	expect(workspaceShortcut({ ...undo, inField: true })).toBeNull();
});

it("uses the physical digit on alternate layouts and preserves browser tab switching", () => {
	const digit = { ...base, metaKey: true, key: "&", code: "Digit1" };
	expect(workspaceShortcut(digit)).toEqual({
		kind: "language",
		code: "fr",
		event: "consume"
	});
	expect(workspaceShortcut({ ...digit, inShell: false })).toBeNull();
});
