import { describe, it, expect } from "vitest";
import {
	chromeChord,
	commandChord,
	deleteScope,
	enterKeyAction,
	messageKeyAction,
	promptIdleKeyAction,
	scrollEnterAction,
	sendKeyAction,
	spaceKeyAction,
	type ChromeChordFacts,
	type CommandChordFacts,
	type DeleteKeyFacts,
	type MessageKeyFacts,
	type PromptIdleFacts,
	type ScrollEnterFacts,
	type SendKeyFacts,
	type SpaceKeyFacts
} from "./keybindings";

const msgBase: MessageKeyFacts = {
	key: "a",
	code: "KeyA",
	metaKey: false,
	ctrlKey: false,
	altKey: false,
	shiftKey: false,
	inEditor: false,
	inField: false,
	inEditable: false,
	inInteractive: false,
	inFieldOrFilter: false,
	hasSelection: false,
	selInMessage: false,
	hoveredIdx: 2,
	escDownAt: 0
};

const spaceBase: SpaceKeyFacts = {
	key: " ",
	metaKey: false,
	ctrlKey: false,
	altKey: false,
	shiftKey: false,
	repeat: false,
	isComposing: false,
	editing: false,
	hasAttachments: false,
	composerEmpty: true,
	inPrompt: true
};

const delBase: DeleteKeyFacts = {
	metaKey: true,
	ctrlKey: false,
	altKey: false,
	shiftKey: false,
	key: "Backspace",
	inEditor: false,
	inEditable: false,
	hovered: true
};

describe("messageKeyAction", () => {
	it("trims only hovered, never shifted or in fields", () => {
		const trim = { ...msgBase, key: "t", code: "KeyT" };
		expect(messageKeyAction(trim)).toBe("trim-hovered");
		// Physical Shift+T is not the trim key (bare T only).
		expect(messageKeyAction({ ...trim, shiftKey: true })).toBe(null);
		expect(messageKeyAction({ ...trim, hoveredIdx: -1 })).toBe(null);
		expect(messageKeyAction({ ...trim, inEditor: true })).toBe(null);
		expect(messageKeyAction({ ...trim, inField: true })).toBe(null);
		expect(messageKeyAction({ ...trim, metaKey: true })).toBe(null);
	});

	it("rejects modifiers, the editor, fields, and no hover", () => {
		expect(messageKeyAction({ ...msgBase, metaKey: true })).toBe(null);
		expect(messageKeyAction({ ...msgBase, ctrlKey: true })).toBe(null);
		expect(messageKeyAction({ ...msgBase, inEditor: true })).toBe(null);
		expect(messageKeyAction({ ...msgBase, inField: true })).toBe(null);
		expect(messageKeyAction({ ...msgBase, hoveredIdx: -1 })).toBe(null);
		expect(messageKeyAction({ ...msgBase, key: "z", code: "KeyZ" })).toBe(null);
	});

	it("holds X to rich editors while A still fires there", () => {
		// contenteditable: not a plain field, but editable.
		const rich = { ...msgBase, inField: false, inEditable: true };
		expect(messageKeyAction({ ...rich, key: "x", code: "KeyX" })).toBe(null);
		expect(
			messageKeyAction({ ...rich, key: "a", code: "KeyA", hoverWord: "x" })
		).toBe("annotate-hovered-instant");
	});

	it("takes Shift+D by physical code with its wider guard", () => {
		const shiftD = { ...msgBase, key: "D", code: "KeyD", shiftKey: true };
		expect(messageKeyAction(shiftD)).toBe("delete-hovered");
		expect(messageKeyAction({ ...shiftD, inInteractive: true })).toBe(null);
		expect(messageKeyAction({ ...shiftD, metaKey: true })).toBe(null);
		// Bare D (any layout) is not a binding.
		expect(messageKeyAction({ ...msgBase, key: "d", code: "KeyD" })).toBe(null);
	});

	it("drops a hovered badge on bare Delete/Backspace, nothing else", () => {
		const badge = { ...msgBase, hoverBadgeId: "ann-1" };
		expect(messageKeyAction({ ...badge, key: "Delete" })).toBe("delete-badge");
		expect(messageKeyAction({ ...badge, key: "Backspace" })).toBe(
			"delete-badge"
		);
		// No badge hovered: bare Delete stays dead (messages still
		// need Shift+D, chats need Cmd).
		expect(messageKeyAction({ ...msgBase, key: "Delete" })).toBe(null);
		// Shift+Delete over the message clears every annotation on
		// it, badge hovered or not; fields keep their keys.
		const shiftDel = { ...msgBase, key: "Delete", shiftKey: true };
		expect(messageKeyAction(shiftDel)).toBe("delete-annotations-hovered");
		expect(messageKeyAction({ ...shiftDel, key: "Backspace" })).toBe(
			"delete-annotations-hovered"
		);
		expect(messageKeyAction({ ...shiftDel, hoverBadgeId: "ann-1" })).toBe(
			"delete-annotations-hovered"
		);
		expect(messageKeyAction({ ...shiftDel, hoveredIdx: -1 })).toBeNull();
		expect(messageKeyAction({ ...shiftDel, inField: true })).toBeNull();
		expect(messageKeyAction({ ...shiftDel, metaKey: true })).toBeNull();
		expect(
			messageKeyAction({ ...badge, hoverBadgeId: null, key: "Delete" })
		).toBe(null);
		// Modifiers and typing targets keep their keys (Shift+Delete
		// is the message-wide clear above).
		expect(messageKeyAction({ ...badge, key: "Delete", metaKey: true })).toBe(
			null
		);
		expect(messageKeyAction({ ...badge, key: "Delete", inField: true })).toBe(
			null
		);
		expect(messageKeyAction({ ...badge, key: "Delete", inEditor: true })).toBe(
			null
		);
		expect(
			messageKeyAction({ ...badge, key: "Delete", inEditable: true })
		).toBe(null);
	});
});

describe("spaceKeyAction", () => {
	it("keeps Space as content while editing, attaching, or composing", () => {
		expect(spaceKeyAction({ ...spaceBase, editing: true })).toBe(null);
		expect(spaceKeyAction({ ...spaceBase, hasAttachments: true })).toBe(null);
		expect(spaceKeyAction({ ...spaceBase, composerEmpty: false })).toBe(null);
		expect(spaceKeyAction({ ...spaceBase, isComposing: true })).toBe(null);
		expect(spaceKeyAction({ ...spaceBase, inPrompt: false })).toBe(null);
		expect(
			spaceKeyAction({ ...spaceBase, repeat: true, inPrompt: false })
		).toBe(null);
		expect(spaceKeyAction({ ...spaceBase, key: "Enter" })).toBe(null);
	});
});

describe("enterKeyAction", () => {
	const enterBase = { ...spaceBase, key: "Enter" };

	it("keeps Shift+Enter a newline and guards the rest like Space", () => {
		expect(enterKeyAction({ ...enterBase, shiftKey: true })).toBe(null);
		expect(enterKeyAction({ ...enterBase, repeat: true })).toBe(null);
		expect(enterKeyAction({ ...enterBase, metaKey: true })).toBe(null);
		expect(enterKeyAction({ ...enterBase, ctrlKey: true })).toBe(null);
		expect(enterKeyAction({ ...enterBase, editing: true })).toBe(null);
		expect(enterKeyAction({ ...enterBase, hasAttachments: true })).toBe(null);
		expect(enterKeyAction({ ...enterBase, composerEmpty: false })).toBe(null);
		expect(enterKeyAction({ ...enterBase, isComposing: true })).toBe(null);
		expect(enterKeyAction({ ...enterBase, inPrompt: false })).toBe(null);
		expect(enterKeyAction({ ...spaceBase })).toBe(null);
	});
});

describe("deleteScope", () => {
	it("no-ops with nothing hovered — the plain chord never takes the chat", () => {
		expect(deleteScope({ ...delBase, hovered: false })).toBe(null);
	});

	it("drops the hovered annotation badge, never the message underneath", () => {
		expect(deleteScope({ ...delBase, hoverBadgeId: "a1" })).toBe("badge");
		expect(deleteScope({ ...delBase, hoverBadgeId: null })).toBe("message");
		expect(deleteScope(delBase)).toBe("message");
	});

	it("keeps the plain chord for typing and line-kill habits", () => {
		expect(deleteScope({ ...delBase, altKey: true })).toBe(null);
		expect(deleteScope({ ...delBase, metaKey: false, ctrlKey: false })).toBe(
			null
		);
		expect(deleteScope({ ...delBase, inEditor: true })).toBe(null);
		expect(deleteScope({ ...delBase, inEditable: true })).toBe(null);
		expect(deleteScope({ ...delBase, key: "d" })).toBe(null);
	});
});

describe("sendKeyAction", () => {
	const sendBase: SendKeyFacts = { sendChord: true, inField: false };

	it("sends from anywhere but settings fields", () => {
		expect(sendKeyAction(sendBase)).toBe("send");
		expect(sendKeyAction({ ...sendBase, inField: true })).toBe("field-keeps");
	});
});

const idleBase: PromptIdleFacts = {
	key: "i",
	metaKey: false,
	ctrlKey: false,
	altKey: false,
	shiftKey: false,
	repeat: false,
	isComposing: false,
	inPromptEditor: false,
	activeInPrompt: false,
	overlayOpen: false,
	inOwnedTarget: false
};

describe("promptIdleKeyAction", () => {
	it("swallows blind keystrokes into the hidden composer", () => {
		expect(
			promptIdleKeyAction({ ...idleBase, key: "x", inPromptEditor: true })
		).toBe("swallow");
		expect(
			promptIdleKeyAction({
				...idleBase,
				key: "Backspace",
				inPromptEditor: true
			})
		).toBe("swallow");
		expect(
			promptIdleKeyAction({
				...idleBase,
				key: "?",
				shiftKey: true,
				inPromptEditor: true
			})
		).toBe("swallow");
		// Outside the hidden editor there is nothing to swallow; chords,
		// IME, and control keys keep their behavior everywhere.
		expect(promptIdleKeyAction({ ...idleBase, key: "x" })).toBe(null);
		expect(
			promptIdleKeyAction({
				...idleBase,
				key: "x",
				inPromptEditor: true,
				metaKey: true
			})
		).toBe(null);
		expect(
			promptIdleKeyAction({ ...idleBase, key: "Tab", inPromptEditor: true })
		).toBe(null);
	});
});

const chordBase: CommandChordFacts = {
	key: "",
	code: "",
	metaKey: false,
	ctrlKey: false,
	altKey: false,
	shiftKey: false,
	inShell: true
};

describe("commandChord", () => {
	it("ignores Ctrl+Alt chords while AltGr types a character", () => {
		const altGr = {
			...chordBase,
			isMac: false,
			ctrlKey: true,
			altKey: true,
			altGraph: true
		};
		expect(commandChord({ ...altGr, code: "KeyS", key: "ś" })).toBe(null);
		expect(commandChord({ ...altGr, code: "KeyN", key: "ń" })).toBe(null);
		expect(
			commandChord({ ...altGr, key: "ArrowRight", code: "ArrowRight" })
		).toBe(null);
		const ctrlAlt = { ...altGr, altGraph: false };
		expect(commandChord({ ...ctrlAlt, code: "KeyS", key: "s" })).toBe(
			"toggle-voice"
		);
		// ⌥L types ¬ on a Mac: matched on the physical key.
		expect(commandChord({ ...ctrlAlt, code: "KeyL", key: "¬" })).toBe(
			"toggle-annotation-lang"
		);
		expect(commandChord({ ...ctrlAlt, code: "KeyN", key: "n" })).toBe(
			"new-chat"
		);
	});

	it("passes browser-claimed chords through on the web only", () => {
		// Print, find, and ⌘E (use selection for find) belong to
		// the browser outside the shell.
		expect(
			commandChord({
				...chordBase,
				inShell: false,
				metaKey: true,
				code: "KeyP"
			})
		).toBe(null);
		expect(
			commandChord({
				...chordBase,
				inShell: false,
				metaKey: true,
				code: "KeyF"
			})
		).toBe(null);
		expect(
			commandChord({
				...chordBase,
				inShell: false,
				metaKey: true,
				code: "KeyE"
			})
		).toBe(null);
		// The ⌘+Ctrl+F fullscreen chord has no browser claim: it works
		// everywhere, as do send and the deliberate Ctrl+O swallow.
		expect(
			commandChord({
				...chordBase,
				inShell: false,
				metaKey: true,
				ctrlKey: true,
				code: "KeyF"
			})
		).toBe("toggle-fullscreen");
		expect(
			commandChord({
				...chordBase,
				inShell: false,
				metaKey: true,
				key: "Enter"
			})
		).toBe("send");
		expect(
			commandChord({ ...chordBase, inShell: false, ctrlKey: true, key: "o" })
		).toBe("toggle-pastes");
	});
});

const chromeBase: ChromeChordFacts = {
	key: "",
	code: "",
	metaKey: true,
	ctrlKey: false,
	altKey: false,
	shiftKey: false,
	inEditor: false,
	hovered: false,
	inField: false,
	inShell: true
};

describe("chromeChord", () => {
	it("⌘Z outside fields undoes a message delete", () => {
		const z = { ...chromeBase, key: "z", code: "KeyZ" };
		expect(chromeChord(z)).toBe("undo-delete");
		expect(chromeChord({ ...z, inShell: false })).toBe("undo-delete");
		expect(chromeChord({ ...z, inEditor: true })).toBeNull();
		expect(chromeChord({ ...z, inField: true })).toBeNull();
		// Redo spellings stay free.
		expect(chromeChord({ ...z, shiftKey: true })).not.toBe("undo-delete");
	});
});

const enterBase: ScrollEnterFacts = {
	key: "g",
	metaKey: false,
	ctrlKey: true,
	altKey: false,
	shiftKey: false,
	inScrollMode: false,
	inEditor: false,
	androidUI: false,
	shortcutsOpen: false,
	searchOpen: false,
	inspectOpen: false,
	inOwnedTarget: false
};

describe("scrollEnterAction", () => {
	it("stays out of scroll mode, the editor, overlays, and owned targets", () => {
		expect(scrollEnterAction({ ...enterBase, inScrollMode: true })).toBe(false);
		expect(scrollEnterAction({ ...enterBase, inEditor: true })).toBe(false);
		expect(scrollEnterAction({ ...enterBase, androidUI: true })).toBe(false);
		expect(scrollEnterAction({ ...enterBase, shortcutsOpen: true })).toBe(
			false
		);
		expect(scrollEnterAction({ ...enterBase, searchOpen: true })).toBe(false);
		expect(scrollEnterAction({ ...enterBase, inspectOpen: true })).toBe(false);
		expect(scrollEnterAction({ ...enterBase, inOwnedTarget: true })).toBe(
			false
		);
		expect(scrollEnterAction({ ...enterBase, ctrlKey: false })).toBe(false);
		expect(scrollEnterAction({ ...enterBase, metaKey: true })).toBe(false);
		expect(scrollEnterAction({ ...enterBase, key: "j" })).toBe(false);
	});
});

describe("chromeChord without the command key", () => {
	const base = {
		key: "H",
		code: "KeyH",
		metaKey: false,
		ctrlKey: false,
		altKey: false,
		shiftKey: true,
		inEditor: false,
		hovered: false,
		inField: false,
		inShell: true
	};
	it("leaves typing alone", () => {
		expect(chromeChord({ ...base, inEditor: true })).toBeNull();
		expect(chromeChord({ ...base, inField: true })).toBeNull();
		expect(chromeChord({ ...base, shiftKey: false, key: "h" })).toBeNull();
	});
});
