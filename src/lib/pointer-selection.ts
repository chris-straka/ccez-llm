import { cjkWordRangeAtPoint } from "./word-at-point";
import { selectSentenceAtPoint, selectParagraphAtPoint } from "./tap-selection";
import { createMessageDrag } from "./message-drag";
import {
	trimParagraphTerminator,
	lockSelectionToMessage,
	snapSelectionToWordEdges
} from "./annotations-stamp";
import type { AnnotateMode } from "./annotate-mode.svelte";
import { mouseupKeepsSelection, isAnnotationUiTarget } from "./events";

type Mode = Pick<
	AnnotateMode,
	| "selMenu"
	| "answerPop"
	| "answerClosing"
	| "articleOf"
	| "headlineOf"
	| "placeSelMenu"
>;
interface Context {
	readonly phone: boolean;
	readonly editing: boolean;
	readings: { dismiss: () => void; selectionChanged: () => void };
	touchReleased: () => boolean;
	tapReleased: () => boolean;
	dismissMenu: (target: Element | null) => void;
}

/** Browser selection can finish after mouseup. Keep each click sequence
 * with its drag boundaries and let a new press cancel a pending menu. */
export function createPointerSelection(mode: Mode, env: Context) {
	let badgePressAt = -Infinity;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const drag = createMessageDrag((node) => mode.articleOf(node));
	function clearPending() {
		clearTimeout(timer);
		timer = undefined;
	}
	function trimTerminator(live: Selection | null) {
		if (!live?.rangeCount) return;
		try {
			trimParagraphTerminator(live.getRangeAt(0));
		} catch {
			// A streamed replacement can detach the range before this event.
		}
	}

	function onSelectEnd(event: MouseEvent): void {
		if (event.altKey) return; // Option-click folds; never a menu.
		const live = window.getSelection();
		const anchorEl =
			live?.anchorNode instanceof Element
				? live.anchorNode
				: live?.anchorNode?.parentElement;
		if (anchorEl && isAnnotationUiTarget(anchorEl)) return;

		// A repeated badge press can slip a few pixels into the surrounding text.
		if (!env.phone && event.detail >= 3 && Date.now() - badgePressAt > 1000) {
			const picked =
				event.detail === 3
					? selectSentenceAtPoint(event.clientX, event.clientY)
					: selectParagraphAtPoint(event.clientX, event.clientY);
			if (!picked) return;
		}
		if (live)
			lockSelectionToMessage(
				live,
				(n) => mode.articleOf(n) ?? mode.headlineOf(n)
			);

		if (event.detail >= 2 && live) {
			trimTerminator(live);
			snapSelectionToWordEdges(live);
		}
		const { clientX, clientY } = event;
		// Let a third or fourth press still land on the sentence or paragraph.
		if (!env.phone && event.detail >= 2) {
			clearPending();
			timer = setTimeout(() => {
				timer = undefined;
				mode.placeSelMenu(clientX, clientY);
			}, 300);
		} else mode.placeSelMenu(clientX, clientY);
	}
	const clickGuardsPass = (event: MouseEvent): boolean => {
		if (event.altKey) return false;
		const target = event.target instanceof Element ? event.target : null;
		if (target?.closest(".sel-menu, .review, button, input, textarea")) {
			return false;
		}
		return true;
	};
	const onDoubleClick = (event: MouseEvent) => {
		if (!clickGuardsPass(event)) return;

		// Keep native word selection except at CJK boundaries, which vary by engine.
		const cjk = cjkWordRangeAtPoint(event.clientX, event.clientY);
		if (cjk) {
			try {
				const pick = window.getSelection();
				pick?.removeAllRanges();
				pick?.addRange(cjk);
			} catch {
				// Detached ranges leave the browser in charge of selection.
			}
		}
		const live = window.getSelection();
		if (live) lockSelectionToMessage(live, (n) => mode.articleOf(n));

		trimTerminator(live);
		mode.placeSelMenu(event.clientX, event.clientY);
	};
	let downSel = "";
	const snapSelection = () => {
		clearPending();
		downSel = window.getSelection()?.toString() ?? "";
	};
	// Starting a drag in the gutter should not collapse a highlight on press.
	const preserveMessageHighlight = (event: MouseEvent): void => {
		if (event.button !== 0) return;
		const target = event.target instanceof Element ? event.target : null;
		if (!target?.closest("main") || target.closest(".rendered, .prompt"))
			return;
		const live = window.getSelection();
		const anchor =
			live && !live.isCollapsed
				? live.anchorNode instanceof Element
					? live.anchorNode
					: live.anchorNode?.parentElement
				: null;
		if (!anchor?.closest(".messages .rendered")) return;
		event.preventDefault();
	};
	const guardPopupSelection = (event: MouseEvent): void => {
		if (event.button !== 0) return;

		const pillOpen = env.editing;
		const cardOpen = mode.answerPop !== null && !mode.answerClosing;
		if (!pillOpen && !cardOpen) return;
		const el = event.target instanceof Element ? event.target : null;
		if (
			!el ||
			el.closest(
				".ann-pop, .ann-answer, .review, input, textarea, button, a, [contenteditable], [data-ann-badge]"
			)
		)
			return;
		event.preventDefault();
		pressGuarded = true;
		const active = document.activeElement;
		if (active instanceof HTMLElement && active.closest(".ann-pop"))
			active.blur();
	};
	let pressGuarded = false;
	const armMessageDrag = (event: MouseEvent): void => {
		const target = event.target instanceof Element ? event.target : null;
		if (!target?.closest("[data-ann-badge]")) env.readings.dismiss();
		drag.begin(event, pressGuarded, env.phone);
		pressGuarded = false;
	};
	const trimMessageDrag = (): void => {
		if (drag.trim()) return;
		env.readings.selectionChanged();
	};
	const onMouseUp = (event: MouseEvent) => {
		const dragged = drag.release(event);
		if (env.touchReleased()) return;
		if (event.button === 2) return; // right-click speaks via contextmenu, never the menu
		const target = event.target instanceof Element ? event.target : null;

		env.dismissMenu(target);
		// A button click can end a drag. A menu button must keep its quote,
		// and a native text field must keep its own selection.
		if (
			target?.closest(
				".sel-menu, .ann-dock, .review, button, input, textarea"
			) &&
			!target?.closest(".news-open")
		) {
			if (!target?.closest(".sel-menu, .ann-dock")) {
				if (!dragged) {
					if (!mouseupKeepsSelection(event.target, document.activeElement)) {
						window.getSelection()?.removeAllRanges();
					}
					mode.selMenu = null;
				} else if ((window.getSelection()?.toString() ?? "") === "") {
					mode.selMenu = null;
				}
			}
			return;
		}
		const live = window.getSelection();
		const liveText = live?.toString() ?? "";

		// A click in empty space can leave the old range untouched. Preserve
		// only the multi-click cases that are still building a new selection.
		if (
			!dragged &&
			liveText === downSel &&
			(event.detail <= 1 ||
				(event.detail >= 4 &&
					!target?.closest(".rendered, .news-card-title"))) &&
			!env.tapReleased()
		) {
			if (liveText !== "") live?.removeAllRanges();
			mode.selMenu = null;
			return;
		}
		if (
			!dragged &&
			!target?.closest(".rendered") &&
			liveText !== "" &&
			liveText === downSel
		) {
			live?.removeAllRanges();
			mode.selMenu = null;
			return;
		}

		onSelectEnd(event);
	};
	return {
		get downText() {
			return downSel;
		},
		badgePressed: () => {
			badgePressAt = Date.now();
		},
		snapSelection,
		preserveMessageHighlight,
		guardPopupSelection,
		armMessageDrag,
		trimMessageDrag,
		onMouseUp,
		onDoubleClick,
		move: drag.move,
		reset: drag.clearContainment,
		destroy: () => {
			clearPending();
			drag.clearContainment();
		}
	};
}
