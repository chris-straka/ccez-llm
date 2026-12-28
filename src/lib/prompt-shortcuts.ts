import {
	keyFacts,
	promptIdleKeyAction,
	shortcutsFilterBlocksKey,
	spaceKeyAction,
	enterKeyAction
} from "./keybindings";
import {
	isFilterTarget,
	isIdleOwnedTarget,
	isPromptEditorTarget,
	isPromptTarget
} from "./events";
import { stageOwnedByOverlay } from "./chrome";

import type { StageOwnerFlags } from "./chrome";
import type { PromptIdleAction, SpaceKeyAction } from "./keybindings";

/** Restore runs before overlay shortcuts. A hidden editor can still have
 * focus while the transition is in progress, so inspect it synchronously. */
export function idlePromptKey(
	event: KeyboardEvent,
	overlays: StageOwnerFlags
): PromptIdleAction | null {
	return promptIdleKeyAction({
		...keyFacts(event),
		repeat: event.repeat,
		isComposing: event.isComposing,
		inPromptEditor: isPromptEditorTarget(event.target),
		activeInPrompt: isPromptTarget(document.activeElement),
		overlayOpen: stageOwnedByOverlay(overlays),
		inOwnedTarget: isIdleOwnedTarget(event.target)
	});
}

/** The filter keeps ordinary text. Only the three dismissal keys need
 * to read the draft, which can be large after a paste. */
export function promptKey(
	event: KeyboardEvent,
	context: {
		editing: boolean;
		hasAttachments: boolean;
		text: () => string;
	}
): SpaceKeyAction | "field-keeps" | null {
	if (
		shortcutsFilterBlocksKey({
			...keyFacts(event),
			inFilter: isFilterTarget(event.target)
		})
	)
		return "field-keeps";
	if (event.key !== " " && event.key !== "Enter" && event.key !== "\\")
		return null;
	const facts = {
		...keyFacts(event),
		repeat: event.repeat,
		isComposing: event.isComposing,
		editing: context.editing,
		hasAttachments: context.hasAttachments,
		composerEmpty: context.text() === "",
		inPrompt: isPromptEditorTarget(event.target)
	};
	return spaceKeyAction(facts) ?? enterKeyAction(facts);
}

export function focusFilter(input: HTMLInputElement | null | undefined): void {
	input?.focus();
	input?.select();
}
