import type { AnnotateMode } from "./annotate-mode.svelte";
import {
	isFieldTarget,
	isEditableTarget,
	isInteractiveTarget,
	isInspectFieldTarget
} from "./events";
import {
	keyFacts,
	messageKeyAction,
	type MessageKeyFacts
} from "./keybindings";
import { hoverWordRange } from "./word-at-point";

type MessageContext = Pick<
	MessageKeyFacts,
	"inEditor" | "hoverBadgeId" | "hoveredIdx" | "escDownAt"
> & {
	news: boolean;
	pointer: { x: number; y: number };
};

/** A selection wins over the word under the pointer. Only the annotation
 * shortcuts need the browser's relatively expensive caret hit test. */
export function messageShortcut(
	event: KeyboardEvent,
	context: MessageContext,
	hitTest = hoverWordRange
) {
	const { pointer, news, ...facts } = context;
	const selection = window.getSelection();
	const hasSelection = !!selection?.toString();
	const anchor = selection?.anchorNode;
	const element = anchor instanceof Element ? anchor : anchor?.parentElement;
	const annotationKey =
		(event.key === "A" || (event.key === "a" && !event.shiftKey)) &&
		!event.metaKey &&
		!event.ctrlKey &&
		!event.altKey;
	const word =
		annotationKey && !hasSelection && (facts.hoveredIdx >= 0 || news)
			? hitTest(pointer)
			: null;
	const action = messageKeyAction({
		...keyFacts(event),
		...facts,
		inField: isFieldTarget(event.target),
		inEditable: isEditableTarget(event.target),
		inInteractive: isInteractiveTarget(event.target),
		inFieldOrFilter: isInspectFieldTarget(event.target),
		hasSelection,
		selInMessage:
			!selection?.isCollapsed &&
			!!element?.closest(".messages .rendered, .news-card-title"),
		hoverWord: word?.word ?? null,
		hoverHot: word !== null
	});
	return { action, word };
}

/** A files immediately. Shift+A starts a note with the same range.
 * Both run synchronously so the temporary menu never paints. */
export function annotateShortcut(
	event: KeyboardEvent,
	{ action, word }: ReturnType<typeof messageShortcut>,
	mode: Pick<AnnotateMode, "placeSelMenu" | "annotate" | "selMenu">
): boolean {
	if (
		action !== "annotate-selection" &&
		action !== "annotate-hovered-instant" &&
		action !== "annotate-empty"
	)
		return false;
	event.preventDefault();
	if (word)
		window
			.getSelection()
			?.setBaseAndExtent(word.node, word.start, word.node, word.end);
	mode.placeSelMenu();
	const instant = action !== "annotate-empty";
	mode.annotate("", instant);
	if (instant) mode.selMenu = null;
	return true;
}
