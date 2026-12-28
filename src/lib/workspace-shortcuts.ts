import type { AnnotationId } from "./annotations";
import { chatCommand, type ChatCommand, type ChatKey } from "./chat-commands";
import {
	answerCardKeyAction,
	chromeChord,
	quickLangIndex,
	type ChromeChord
} from "./keybindings";
import { QUICK_LANG_CODES } from "./languages";

interface WorkspaceFacts extends ChatKey {
	// A hover index can outlive its row, for example after deletion.
	hasHoveredMessage: boolean;
	answerId: AnnotationId | null;
}

export type CommandAction = Exclude<
	ChatCommand,
	"field-keeps" | "block-open" | "delete-badge"
>;
export type PanelAction = Exclude<
	ChromeChord,
	"undo-delete" | "quick-lang" | "delete-badge" | "swallow"
>;

type WorkspaceShortcut =
	| { kind: "command"; action: CommandAction; event: "consume" }
	| { kind: "panel"; action: PanelAction; event: "consume" }
	| { kind: "language"; code: string; event: "consume" }
	| { kind: "badge"; id: string; event: "consume" | "prevent" }
	| { kind: "edit-answer" | "reply"; id: AnnotationId; event: "prevent" }
	| { kind: "undo"; event: "keep" }
	| { kind: "handled"; event: "keep" | "prevent" | "consume" };

/** A command takes priority over panel navigation, then an open answer
 * gets E and R before a hovered message. A null result passes the key on.
 * "keep" ends chat dispatch without taking the key from the browser. */
export function workspaceShortcut(
	facts: WorkspaceFacts
): WorkspaceShortcut | null {
	const command = chatCommand(facts);
	if (command === "field-keeps") return { kind: "handled", event: "keep" };
	if (command === "block-open") return { kind: "handled", event: "consume" };
	if (command === "delete-message" && !facts.hasHoveredMessage) return null;
	if (command === "delete-badge") return badge(facts, "consume");
	if (command) return { kind: "command", action: command, event: "consume" };

	const panel = chromeChord(facts);
	// Browser undo remains available until the app restores a deleted row.
	if (panel === "undo-delete") return { kind: "undo", event: "keep" };
	if (panel === "swallow") return { kind: "handled", event: "prevent" };
	if (panel === "delete-badge") return badge(facts, "prevent");
	if (panel === "quick-lang") {
		const code = QUICK_LANG_CODES[quickLangIndex(facts)];
		return code ? { kind: "language", code, event: "consume" } : null;
	}
	if (panel) return { kind: "panel", action: panel, event: "consume" };

	if (facts.answerId === null) return null;
	const action = answerCardKeyAction({ ...facts, cardOpen: true });
	return action ? { kind: action, id: facts.answerId, event: "prevent" } : null;
}

function badge(
	facts: WorkspaceFacts,
	event: "prevent" | "consume"
): WorkspaceShortcut | null {
	return facts.hoverBadgeId === null
		? null
		: { kind: "badge", id: facts.hoverBadgeId, event };
}
