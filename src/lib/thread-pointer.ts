import type { AnnotationId } from "./annotations";
import { closestFromTarget } from "./events";
import { watchMiddleButton, type MiddleActions } from "./middle-button";
import type { createPointerSelection } from "./pointer-selection";

interface PointerActions {
	middle: MiddleActions;
	dismissReview(): void;
	removedBadge(id: AnnotationId): boolean;
	openBadge(id: AnnotationId, point: { x: number; y: number }): void;
	hover(point: { x: number; y: number }): void;
	contextMenu(event: MouseEvent, downText: string): void;
}

/** A single press can move between two badges, dismiss a review, or
 * begin a drag. Keep each capture listener separate so a handler can
 * stop immediate propagation before a later one changes the selection. */
export function watchThreadPointer(
	signal: AbortSignal,
	selection: ReturnType<typeof createPointerSelection>,
	actions: PointerActions
) {
	const capture = { capture: true, signal };
	window.addEventListener("mousedown", selection.guardPopupSelection, capture);
	window.addEventListener(
		"mousedown",
		(event) => {
			if (event.button === 0 && !closestFromTarget(event.target, ".ann-wrap"))
				actions.dismissReview();
		},
		capture
	);
	window.addEventListener(
		"mousedown",
		(event) => {
			if (event.button !== 0) return;
			const badge = closestFromTarget(event.target, "[data-ann-badge]");
			if (!badge) return;
			selection.badgePressed();
			const id = badge.dataset.annBadge as AnnotationId;
			if (actions.removedBadge(id)) return;
			// Preserve the selection and the previous note's focus until its
			// owner can finish the edit and switch directly to this badge.
			event.preventDefault();
			actions.openBadge(id, { x: event.clientX, y: event.clientY });
		},
		capture
	);
	window.addEventListener(
		"mousedown",
		selection.preserveMessageHighlight,
		capture
	);
	window.addEventListener("mousedown", selection.snapSelection, capture);
	window.addEventListener("mousedown", selection.armMessageDrag, capture);
	watchMiddleButton(signal, actions.middle);
	window.addEventListener("mousemove", selection.move, {
		passive: true,
		signal
	});
	window.addEventListener(
		"mousemove",
		(event) => actions.hover({ x: event.clientX, y: event.clientY }),
		{ passive: true, signal }
	);
	document.addEventListener("selectionchange", selection.trimMessageDrag, {
		signal
	});
	window.addEventListener("mouseup", selection.onMouseUp, { signal });
	window.addEventListener("dblclick", selection.onDoubleClick, { signal });
	window.addEventListener(
		"contextmenu",
		(event) => actions.contextMenu(event, selection.downText),
		capture
	);
	// Releasing outside the window never delivers mouseup.
	window.addEventListener("blur", selection.reset, { signal });
	signal.addEventListener("abort", selection.destroy, { once: true });
}
