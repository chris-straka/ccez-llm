import {
	commandChord,
	deleteScope,
	pastesKeyAction,
	sendKeyAction,
	summonHideAction,
	type CommandChord,
	type CommandChordFacts
} from "./keybindings";

export interface ChatKey extends CommandChordFacts {
	shortcutsOpen: boolean;
	inEditor: boolean;
	inEditable: boolean;
	inField: boolean;
	summon: boolean;
	hovered: boolean;
	hoverBadgeId: string | null;
}

/** A field that keeps its key stops chat dispatch but still gets the
 * browser event. A blocked file-open chord consumes it even without an editor. */
export type ChatCommand =
	| CommandChord
	| "focus-filter"
	| "escape"
	| "hide-window"
	| "field-keeps"
	| "block-open"
	| "delete-chat"
	| "delete-message"
	| "delete-badge";

export function chatCommand(facts: ChatKey): ChatCommand | null {
	// The shortcuts dialog owns Find in both the browser and the desktop shell.
	if (
		facts.shortcutsOpen &&
		(facts.metaKey || facts.ctrlKey) &&
		!facts.altKey &&
		!facts.shiftKey &&
		facts.code === "KeyF"
	)
		return "focus-filter";
	if (facts.key === "Escape") return "escape";
	const chord = commandChord(facts);
	if (summonHideAction(facts)) return "hide-window";
	const pastes = pastesKeyAction({
		pastesChord: chord === "toggle-pastes",
		inEditor: facts.inEditor
	});
	if (pastes) return pastes === "toggle" ? "toggle-pastes" : "block-open";
	const send = sendKeyAction({
		sendChord: chord === "send",
		inField: facts.inField
	});
	if (send) return send;
	if (chord) return chord;
	const scope = deleteScope(facts);
	return scope ? `delete-${scope}` : null;
}
