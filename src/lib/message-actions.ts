/** Decisions shared by hovered-message shortcuts and the action row. */
import type { ChatMsg } from "./chat";
import type { MessageKeyAction } from "./keybindings";
import type { LocalAid } from "./reading";

/**
 * Single-aid toggle for the M/N hotkeys: null when the center message
 * doesn't offer the wanted kind (stays off), otherwise the direction
 * of the toggle.
 */
export function toggleSingleAid(
	offered: LocalAid[],
	pinned: LocalAid[],
	want: LocalAid
): "pin" | "unpin" | null {
	if (!offered.includes(want)) return null;
	return pinned.includes(want) ? "unpin" : "pin";
}

/**
 * The E hotkey pulls own messages into the composer — same ownership
 * rule as F fold, own messages only. Structural rows (only `role`
 * matters), so tests never build full messages.
 */
export function canEditMessage(
	messages: { role: string }[],
	hoveredIdx: number
): boolean {
	return messages[hoveredIdx]?.role === "user";
}

/**
 * R over a message: the user turn to rerun from. Your own message
 * reruns itself; a reply (failed or not) reruns the turn it answered,
 * which regenerates it. Null mid-send or with no turn of yours above.
 */
export function rerunIndexFor(
	messages: { role: string }[],
	hoveredIdx: number,
	sending: boolean
): number | null {
	if (sending || !messages[hoveredIdx]) return null;
	for (let i = hoveredIdx; i >= 0; i--) {
		if (messages[i]?.role === "user") return i;
	}
	return null;
}

/** A trim requires a reply and at least one message above it. Returning
 * the reason lets keyboard users distinguish an empty trim from a miss. */
export function trimWarning(
	messages: readonly { role: string }[],
	index: number
): string | null {
	if (messages[index]?.role !== "assistant")
		return "Hover an assistant message to trim above it.";
	if (index <= 0) return "Nothing above to trim.";
	return null;
}

export type RowAction = Extract<MessageKeyAction, `${string}-hovered`>;

/** A shortcut can read a preview, but an edit by row index must never
 * reach the hidden conversation. Rerun targets the preceding question. */
export function rowShortcut(
	action: RowAction,
	facts: {
		messages: ChatMsg[];
		index: number;
		previewing: boolean;
		sending: boolean;
	}
) {
	const { messages, index, previewing, sending } = facts;
	const message = messages[index];
	if (action === "copy-hovered" || action === "speak-hovered")
		return message ? ({ action, message } as const) : null;
	if (previewing) return null;
	if (action === "trim-hovered") {
		const warning = trimWarning(messages, index);
		if (warning) return { action: "warn", warning } as const;
	}
	if (!message) return null;
	if (action === "edit-hovered" && !canEditMessage(messages, index))
		return null;
	if (action === "rerun-hovered") {
		const at = rerunIndexFor(messages, index, sending);
		return at === null ? null : ({ action, index: at } as const);
	}
	return { action, index, message } as const;
}
