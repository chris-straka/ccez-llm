import { invoke } from "@tauri-apps/api/core";

import { tauriBackendAvailable } from "./secrets";

/**
 * Prompt-and-settings native OS text menu.
 *
 * The Activity swaps every floating selection menu for an empty dummy
 * except while a live selection sits inside the main prompt, the
 * settings panel, or the annotation answer card: then the real OS
 * menu (Copy / Cut / Paste / Select All) shows, since selectable
 * labels are only honest with a menu behind them; so does a bare
 * caret in any text field, whose menu is Paste. Chat text matches
 * none. The page owns the anchor fact and reports transitions to
 * Rust, which the Activity reads synchronously at menu time.
 */

export type ContainsNode = Pick<Node, "contains">;

/**
 * True when a focused field holds a live (non-collapsed) range.
 * Native fields keep their selection off `window.getSelection()`
 * (the anchor stays null), so the field's own start/end is the only
 * signal — this is the whole ballgame for the prompt textarea and
 * settings inputs. Pure and unit-tested.
 */
export function fieldSelectionLive(
	start: number | null,
	end: number | null
): boolean {
	return start !== null && end !== null && start !== end;
}

/**
 * True for a field that takes typed text (a textarea, a text-like
 * input): a long-press there brings the OS Paste menu even with a
 * bare caret, so a picture or text on the clipboard can come in.
 * Checkboxes, radios and buttons have no caret (selectionStart null).
 */
export function isTextField(el: Element | null): boolean {
	if (el === null) return false;
	if (
		typeof HTMLTextAreaElement !== "undefined" &&
		el instanceof HTMLTextAreaElement
	)
		return !el.disabled && !el.readOnly;
	if (
		typeof HTMLInputElement !== "undefined" &&
		el instanceof HTMLInputElement
	) {
		if (el.disabled || el.readOnly) return false;
		try {
			return el.selectionStart !== null;
		} catch {
			return false;
		}
	}
	return false;
}

const EDITABLE_SELECTOR = "input, textarea, [contenteditable='true']";

type MaybeElement = {
	closest?: (selector: string) => unknown;
	parentElement?: MaybeElement | null;
};

/**
 * True when the anchor sits inside an editable field (text selections
 * anchor text nodes, so climb one level). Static panel copy never
 * matches — only fields get the native menu.
 */
function inEditableField(node: Node): boolean {
	const probe = node as unknown as MaybeElement;
	try {
		if (typeof probe.closest === "function") {
			return probe.closest(EDITABLE_SELECTOR) !== null;
		}
		const parent = probe.parentElement;
		if (parent && typeof parent.closest === "function") {
			return parent.closest(EDITABLE_SELECTOR) !== null;
		}
	} catch {
		return false;
	}
	return false;
}

/**
 * Pure read: is there a live range for the native menu? `fieldLive`
 * carries the focused field's own range (native fields hide theirs
 * from `window.getSelection()`); roots and the anchor cover rendered
 * editors and contenteditable. Static text matches nothing.
 */
export function osMenuSelectionActive(
	roots: Array<ContainsNode | null | undefined>,
	anchor: Node | null,
	collapsed: boolean,
	fieldLive = false
): boolean {
	if (fieldLive) return true;
	if (anchor == null || collapsed) return false;
	if (inEditableField(anchor)) return true;
	return roots.some((root) => {
		if (root == null) return false;
		try {
			return root.contains(anchor);
		} catch {
			return false;
		}
	});
}

let lastReported = false;

async function defaultSink(allowed: boolean): Promise<void> {
	if (!tauriBackendAvailable()) return;
	try {
		await invoke("set_prompt_menu_allowed", { allowed });
	} catch {
		// Backend gone mid-transition (dev reload, teardown): the flag
		// keeps its last value, which degrades to today's dummy menu.
	}
}

/**
 * Report the current selection state; invokes only on transitions so
 * handle drags don't chatter the bridge. The sink is injectable for
 * tests; production passes none.
 */
export function reportOsMenu(
	roots: Array<ContainsNode | null | undefined>,
	anchor: Node | null,
	collapsed: boolean,
	sink: (allowed: boolean) => unknown = defaultSink,
	fieldLive = false
): void {
	const active = osMenuSelectionActive(roots, anchor, collapsed, fieldLive);
	if (active === lastReported) return;
	lastReported = active;
	void sink(active);
}

/** Test seam: reset the transition latch between cases. */
export function resetOsMenuLatch(): void {
	lastReported = false;
}

/** Native fields hide their selection from window.getSelection(). Capture
 * field presses before Android asks whether to show its Paste menu. */
export function watchNativeTextMenu(
	signal: AbortSignal,
	roots: () => Array<ContainsNode | null | undefined>,
	sink: (allowed: boolean) => unknown = defaultSink
) {
	const notePromptPress = (event: TouchEvent): void => {
		const target = event.target instanceof Element ? event.target : null;
		const field = target?.closest("textarea, input");
		reportOsMenu([], null, true, sink, isTextField(field ?? null));
	};
	const notePromptSelection = (): void => {
		const live = window.getSelection();
		const focused = document.activeElement;
		let fieldLive = false;
		if (
			focused instanceof HTMLInputElement ||
			focused instanceof HTMLTextAreaElement
		) {
			try {
				// A range in the field, or its bare caret (the Paste menu)
				// while nothing outside it is selected.
				fieldLive =
					fieldSelectionLive(focused.selectionStart, focused.selectionEnd) ||
					(isTextField(focused) && (live?.isCollapsed ?? true));
			} catch {
				fieldLive = false;
			}
		}
		reportOsMenu(
			roots(),
			live?.anchorNode ?? null,
			live?.isCollapsed ?? true,
			sink,
			fieldLive
		);
	};

	document.addEventListener("selectionchange", notePromptSelection, { signal });
	document.addEventListener("select", notePromptSelection, {
		capture: true,
		signal
	});
	document.addEventListener("touchstart", notePromptPress, {
		capture: true,
		passive: true,
		signal
	});
}
