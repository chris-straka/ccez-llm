import { tick } from "svelte";
import { trimPointIndex, type Chat } from "./chat";
import { isPromptEditorTarget } from "./events";
import { indexAtViewportLine, viewCursorLine } from "./scrollkeys";
import type { ScrollDestination } from "./scroll-shortcuts";
import type { PromptEditor } from "./textarea-editor";

interface CursorHost {
	readonly box: HTMLElement | undefined;
	readonly view: Chat;
	readonly activeCount: number;
	readonly editor: Pick<PromptEditor, "focus" | "blur"> | null;
	readonly prompt: { readonly idle: boolean; restore(): void };
	readonly sidebarCollapsed: boolean;
}

function article(index: number) {
	return document.getElementById(`msg-${index}`);
}

/** The keyboard cursor can be parked while typing. Only a Ctrl+G
 * that started in the composer should return the caret there. */
export function createThreadCursor(host: CursorHost) {
	let origin = $state<"prompt" | "thread" | null>(null);
	let selected = $state(-1);
	let closed = false;
	let cancelFocus: (() => void) | undefined;
	let cancelPulse: (() => void) | undefined;

	function markEditing() {
		cancelFocus?.();
		origin = null;
	}

	/** Search can clear the cursor while leaving focus on a result. */
	function clear() {
		markEditing();
		selected = -1;
	}

	function exit() {
		clear();
		if (document.activeElement instanceof HTMLElement)
			document.activeElement.blur();
	}

	function enterScroll(from: "prompt" | "thread", index?: number) {
		cancelFocus?.();
		origin = from;
		host.editor?.blur();
		if (index !== undefined) selected = index;
		else if (selected < 0 && host.activeCount) selected = host.activeCount - 1;
	}

	/** On entry from the thread, skip a sliver of the preceding message.
	 * A row taller than the viewport still owns the reading line. */
	function enterAtViewport() {
		enterScroll("thread");
		const count = host.activeCount;
		if (!count) return;
		const viewport = host.box?.getBoundingClientRect();
		const bottom = viewport?.bottom ?? window.innerHeight;
		const line = viewCursorLine(viewport?.top ?? 0, bottom);
		for (let i = 0; i < count; i++) {
			const el = article(i);
			if (!el) continue;
			const rect = el.getBoundingClientRect();
			if (rect.bottom > line && rect.top < bottom) {
				selected = i;
				el.focus({ preventScroll: true });
				return;
			}
		}
		selected = count - 1;
	}

	/** Reading aids use the middle of the visible thread. Trimmed rows
	 * have no element, so keep the original indices with the rectangles. */
	function centerIndex() {
		const box = host.box;
		if (!box) return -1;
		const rect = box.getBoundingClientRect();
		const rows = [];
		for (let i = 0; i < host.view.messages.length; i++) {
			const bounds = article(i)?.getBoundingClientRect();
			if (bounds)
				rows.push({ index: i, top: bounds.top, bottom: bounds.bottom });
		}
		const at = indexAtViewportLine(rows, rect.top + rect.height / 2);
		return rows[at]?.index ?? -1;
	}

	/** A parked composer may still be hidden for several frames. Stop
	 * retrying if the user dismisses it or focuses something else. The
	 * disappearing sidebar can briefly keep its own row focused. */
	function edit() {
		if (closed) return;
		markEditing();
		host.prompt.restore();
		const from = document.activeElement;
		host.editor?.focus();
		if (isPromptEditorTarget(document.activeElement)) return;

		let frame: number | undefined;
		let attempts = 0;
		const cancel = () => {
			if (frame !== undefined) cancelAnimationFrame(frame);
			cancelFocus = undefined;
		};
		cancelFocus = cancel;
		const land = () => {
			const active = document.activeElement;
			if (
				host.prompt.idle ||
				(active &&
					active !== document.body &&
					active !== from &&
					!(host.sidebarCollapsed && active.closest("aside")))
			)
				return cancel();
			const node = document.querySelector<HTMLElement>(".prompt .ta-input");
			if (node && getComputedStyle(node).visibility !== "hidden") {
				host.editor?.focus();
				if (isPromptEditorTarget(document.activeElement)) return cancel();
			}
			if (++attempts < 60) frame = requestAnimationFrame(land);
			else cancel();
		};
		void tick().then(() => {
			if (cancelFocus === cancel) frame = requestAnimationFrame(land);
		});
	}

	/** Start the tint after scrolling settles. A jump to a row already
	 * in view may never fire scrollend. The same index can belong to a
	 * different chat or message by the time the fallback fires. */
	function pulse(index: number) {
		cancelPulse?.();
		const chatId = host.view.id;
		const messageId = host.view.messages[index]?.id;
		if (closed || !messageId) return;
		const box = host.box;
		const scroller = box && "onscrollend" in box ? box : null;
		const timer = window.setTimeout(start, scroller ? 600 : 450);
		function cancel() {
			window.clearTimeout(timer);
			scroller?.removeEventListener("scrollend", start);
			cancelPulse = undefined;
		}
		function start() {
			cancel();
			if (
				host.view.id !== chatId ||
				host.view.messages[index]?.id !== messageId
			)
				return;
			const el = article(index);
			if (!el) return;
			el.classList.remove("landed");
			void el.offsetWidth;
			el.classList.add("landed");
			el.addEventListener("animationend", () => el.classList.remove("landed"), {
				once: true
			});
		}
		cancelPulse = cancel;
		scroller?.addEventListener("scrollend", start);
	}

	function reveal(index: number, block: "start" | "center", highlight = true) {
		if (closed) return;
		article(index)?.scrollIntoView({ block, behavior: "smooth" });
		if (highlight) pulse(index);
		else cancelPulse?.();
	}

	function move(destination: ScrollDestination) {
		if (!destination) return;
		if (destination === "enter-scroll") return enterAtViewport();
		if (destination === "enter-edit") return edit();
		if (destination === "exit-scroll") return exit();
		// Both gg and a waypoint can point above the trim marker.
		selected = Math.max(destination.index, trimPointIndex(host.view), 0);
		reveal(selected, "start", destination.pulse);
	}

	return {
		get mode(): "edit" | "scroll" {
			return origin === null ? "edit" : "scroll";
		},
		get fromPrompt() {
			return origin === "prompt";
		},
		get selected() {
			return selected;
		},
		enterScroll,
		markEditing,
		edit,
		clear,
		escape() {
			if (origin === "thread") exit();
		},
		move,
		pulse,
		reveal,
		centerIndex,
		destroy() {
			closed = true;
			cancelFocus?.();
			cancelPulse?.();
		}
	};
}
