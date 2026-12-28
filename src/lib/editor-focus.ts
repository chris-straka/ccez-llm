import { clearStudyBadge } from "./studyMedia";
import type { PromptEditor } from "./textarea-editor";

interface EditorFocus {
	editor: Pick<PromptEditor, "focus" | "remeasure">;
	touch: boolean;
	readonly alwaysHidden: boolean;
	readonly note: HTMLElement | null | undefined;
}

function fieldHasFocus() {
	const active = document.activeElement;
	return (
		active instanceof HTMLElement &&
		active !== document.body &&
		(active.matches("input, textarea, select") || active.isContentEditable)
	);
}

/** Initial focus and window re-entry have different rules. On phones,
 * focusing the prompt during startup would open the software keyboard. */
export function watchEditorFocus(signal: AbortSignal, host: EditorFocus) {
	const { editor } = host;
	const autofocus = !host.touch && !host.alwaysHidden;
	if (autofocus) editor.focus();

	// Hydration can drop focus before first paint. Never steal it back
	// from a field the user has already moved to.
	let frame = requestAnimationFrame(() => {
		if (autofocus && !host.alwaysHidden && !fieldHasFocus()) editor.focus();
		// The restored window's line measurements settle after paint.
		frame = requestAnimationFrame(() => editor.remeasure());
	});
	signal.addEventListener("abort", () => cancelAnimationFrame(frame), {
		once: true
	});

	window.addEventListener(
		"focus",
		() => {
			clearStudyBadge();
			if (fieldHasFocus()) return;
			if (host.note) host.note.focus({ preventScroll: true });
			else if (!host.alwaysHidden) {
				editor.remeasure();
				editor.focus();
			}
		},
		{ signal }
	);
}
