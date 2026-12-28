import type { AnnotateMode } from "./annotate-mode.svelte";
import type { ChatMsgId } from "./chat";

type Menu = Pick<
	AnnotateMode,
	| "selMenu"
	| "selMenuOpenedAt"
	| "selMenuHover"
	| "lastProgrammaticClearAt"
	| "currentQuote"
	| "placeSelMenu"
>;

interface SelectionContext {
	readonly phone: boolean;
	readonly blocked: boolean;
	hasMessage(id: ChatMsgId): boolean;
}

/** WebKit can lose a selection as the cursor moves onto the menu or a
 * streamed message replaces its HTML. A press since the menu opened is
 * evidence of a deliberate clear. Touch handles own their range exclusively. */
function restoreHighlight(live: Selection, range: Range) {
	if (
		!document.contains(range.startContainer) ||
		!document.contains(range.endContainer)
	)
		return false;
	try {
		live.removeAllRanges();
		live.addRange(range.cloneRange());
		return live.toString() !== "";
	} catch {
		return false;
	}
}

export function createSelectionEvents() {
	let menuPressAt = -Infinity;
	let hoverAt = -Infinity;
	let touchMenuAt = -Infinity;
	let pressAt = 0;
	let swapAt = 0;
	let observer: MutationObserver | undefined;
	let root: Element | null = null;

	function observeMessages() {
		const messages = document.querySelector(".messages");
		if (messages === root) return;
		observer?.disconnect();
		root = messages;
		if (!root) return;
		observer = new MutationObserver(() => {
			swapAt = Date.now();
		});
		observer.observe(root, {
			childList: true,
			subtree: true,
			characterData: true
		});
	}

	function stampPress() {
		pressAt = Date.now();
	}
	function watchPresses() {
		observeMessages();
		window.addEventListener("pointerdown", stampPress, { passive: true });
		window.addEventListener("keydown", stampPress);
		return () => {
			observer?.disconnect();
			root = null;
			window.removeEventListener("pointerdown", stampPress);
			window.removeEventListener("keydown", stampPress);
		};
	}

	function refresh(mode: Menu, context: SelectionContext) {
		const menu = mode.selMenu;
		// A button press collapses the highlight before Annotate can read it.
		if (!menu || Date.now() - menuPressAt < 1000) return;
		const live = window.getSelection();
		if (live && !live.isCollapsed && live.toString() !== "") {
			const next = mode.currentQuote();
			if (next && next.quote !== menu.quote) {
				mode.selMenu = {
					...menu,
					quote: next.quote,
					context: next.context,
					messageId: next.messageId,
					range: live.rangeCount ? live.getRangeAt(0).cloneRange() : menu.range
				};
			}
			return;
		}

		const cleared = mode.lastProgrammaticClearAt > mode.selMenuOpenedAt;
		const hover = Date.now() - hoverAt < 500;
		const untouched = pressAt <= mode.selMenuOpenedAt && !cleared;
		if (
			!context.phone &&
			(hover || untouched) &&
			live &&
			menu.range &&
			restoreHighlight(live, menu.range)
		)
			return;

		const anchor = live?.anchorNode;
		if (!anchor) {
			if (!cleared && !mode.selMenuHover) mode.selMenu = null;
			return;
		}
		if (!document.contains(anchor) || swapAt > pressAt) return;
		if (
			mode.selMenuHover &&
			menu.messageId !== null &&
			context.hasMessage(menu.messageId)
		)
			return;
		mode.selMenu = null;
	}

	function markTouch() {
		touchMenuAt = Date.now();
	}

	/** A long press can end with a native selection followed by a synthetic
	 * mouse release. Keep the first pick, and ignore unchanged handle nudges. */
	function watch(signal: AbortSignal, mode: Menu, context: SelectionContext) {
		let initial: string | null = null;
		const options = { passive: true, signal };
		window.addEventListener(
			"touchstart",
			(event) => {
				// A second finger invalidates the sequence through the last lift.
				initial =
					event.touches.length === 1
						? (window.getSelection()?.toString() ?? "")
						: null;
			},
			options
		);
		window.addEventListener(
			"touchcancel",
			() => {
				initial = null;
			},
			options
		);
		window.addEventListener(
			"touchend",
			(event) => {
				const before = initial;
				initial = null;
				if (
					before === null ||
					event.touches.length ||
					!context.phone ||
					context.blocked
				)
					return;
				const touch = event.changedTouches[0];
				if (!touch) return;
				const { clientX, clientY } = touch;
				const target = document.elementFromPoint(clientX, clientY);
				if (!target?.closest(".messages .rendered, .news-card-title")) return;
				const live = window.getSelection()?.toString() ?? "";
				if (!live || live === before) return;
				mode.placeSelMenu(clientX, clientY);
				markTouch();
			},
			options
		);
		document.addEventListener("selectionchange", () => refresh(mode, context), {
			signal
		});
	}

	return {
		observeMessages,
		watchPresses,
		watch,
		markTouch,
		pressedMenu: () => {
			menuPressAt = Date.now();
		},
		changedHover: () => {
			hoverAt = Date.now();
		},
		ownsMouseRelease: () => Date.now() - touchMenuAt < 800
	};
}
