import { stageOwnedByOverlay, type StageOwnerFlags } from "./chrome";
import {
	composerKeyAction,
	keyFacts,
	promptIdleKeyAction,
	shortcutsFilterBlocksKey,
	type PromptIdleAction
} from "./keybindings";
import {
	isFilterTarget,
	isIdleOwnedTarget,
	isPromptEditorTarget,
	isPromptTarget
} from "./events";

/** Restore runs before overlay shortcuts. A hidden editor can still have
 * focus while the transition is in progress, so inspect it synchronously. */
function idlePromptKey(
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

interface PromptContext {
	idle: StageOwnerFlags | null;
	inspect(event: KeyboardEvent): boolean;
	editing: boolean;
	hasAttachments: boolean;
	text(): string;
	restore(): void;
	dismiss(): void;
}

/** The hidden prompt gets first refusal, then the character inspector.
 * A true result ends chat dispatch. The shortcuts filter still needs
 * the browser's default action to insert the character. */
export function handlePromptShortcut(
	event: KeyboardEvent,
	context: PromptContext
): boolean {
	if (context.idle) {
		const idle = idlePromptKey(event, context.idle);
		if (idle) {
			event.preventDefault();
			if (idle === "restore") context.restore();
			return true;
		}
	}
	if (context.inspect(event)) return true;
	const key = keyFacts(event);
	if (
		shortcutsFilterBlocksKey({
			...key,
			inFilter: isFilterTarget(event.target)
		})
	)
		return true;

	const action = composerKeyAction({
		...key,
		repeat: event.repeat,
		isComposing: event.isComposing,
		editing: context.editing,
		hasAttachments: context.hasAttachments,
		get inPrompt() {
			return isPromptEditorTarget(event.target);
		},
		get composerEmpty() {
			return context.text() === "";
		}
	});
	if (!action) return false;
	event.preventDefault();
	if (action === "dismiss-composer") context.dismiss();
	return true;
}

export function focusFilter(input: HTMLInputElement | null | undefined): void {
	input?.focus();
	input?.select();
}
