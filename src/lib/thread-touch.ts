import type { ChatMsgId } from "./chat";
import {
	holdSwipeOpensChats,
	messageFoldSwipe,
	switcherVeilStep
} from "./platform";
import { flickZoneOfTarget, isNewsChipsTarget } from "./events";

interface Contact {
	readonly scrollTop: number;
	readonly phone: boolean;
	readonly switcher: boolean;
	readonly blocked: boolean;
	readonly foldOnSwipe: boolean;
	articleOf: (target: Element) => Element | null;
	messageAt: (index: number) => ChatMsgId | undefined;
	canAnnotate: (id: ChatMsgId) => boolean;
}

function startOf(touch: Touch, target: EventTarget | null, env: Contact) {
	const el = target instanceof Element ? target : null;
	const article = el ? env.articleOf(el) : null;
	const index = article ? Number(article.id.slice(4)) : NaN;
	const msgId = Number.isInteger(index) ? (env.messageAt(index) ?? null) : null;
	// Local horizontal scrollers keep a pan even if it ends outside them.
	const codeSwipe = !!el?.closest(".ccez-code, .ccez-math");
	return {
		id: touch.identifier,
		x: touch.clientX,
		y: touch.clientY,
		at: Date.now(),
		scrollTop: env.scrollTop,
		clean: !el?.closest("input, textarea, select, [contenteditable='true']"),
		rowSwipe: !!el?.closest(".actions"),
		codeSwipe,
		chipSwipe: isNewsChipsTarget(target),
		msgId,
		zone: flickZoneOfTarget(target, () => article !== null),
		inSwitcher: !!el?.closest(".chat-switcher"),
		promptHadFocus: !!document.activeElement?.closest(".prompt"),
		canAnnotate:
			env.phone &&
			!!msgId &&
			!!el?.closest(".messages .rendered") &&
			!codeSwipe &&
			!el.closest("code, [role=button], [data-ann-badge]") &&
			window.getSelection()?.isCollapsed !== false &&
			env.canAnnotate(msgId)
	};
}
type Press = ReturnType<typeof startOf>;

/** The first movement time distinguishes a hold followed by a swipe
 * from a slow swipe. Once the hold opens the list, its lift is spent. */
export function createThreadTouch(env: Contact, openSwitcher: () => void) {
	let press: Press | null = null;
	let leftAt: number | null = null;
	let hold: ReturnType<typeof setTimeout> | undefined;
	function clearHold() {
		clearTimeout(hold);
		hold = undefined;
	}
	function cancel() {
		clearHold();
		press = null;
		leftAt = null;
	}
	function begin(event: TouchEvent) {
		cancel();
		// A second finger transfers the whole sequence to multi-touch.
		const finger = event.touches[0];
		if (event.touches.length !== 1 || !finger) return;
		const start = startOf(finger, event.target, env);
		press = start;
		if (
			!env.phone ||
			env.switcher ||
			start.zone !== "empty" ||
			window.getSelection()?.isCollapsed === false
		)
			return;
		hold = setTimeout(() => {
			hold = undefined;
			if (press === start && env.scrollTop === start.scrollTop) openSwitcher();
		}, 500);
	}
	function opensChats(event: TouchEvent): boolean {
		const finger = event.touches[0];
		if (
			!press ||
			event.touches.length !== 1 ||
			!finger ||
			finger.identifier !== press.id
		)
			return false;
		const { clientX: x, clientY: y } = finger;
		if (leftAt === null && Math.hypot(x - press.x, y - press.y) > 12) {
			leftAt = Date.now();
			clearHold();
		}
		if (
			!env.phone ||
			!press.clean ||
			press.rowSwipe ||
			press.codeSwipe ||
			press.chipSwipe ||
			press.inSwitcher ||
			env.blocked ||
			!holdSwipeOpensChats(press, leftAt, x, y)
		)
			return false;
		cancel();
		return true;
	}
	function end(event: TouchEvent) {
		const start = press ? { ...press, leftAt } : null;
		cancel();
		if (!start) return null;
		const ended = Array.from(event.changedTouches).find(
			(t) => t.identifier === start.id
		);
		if (!ended) return null;
		// The switcher consumes even a short flick. A fold takes precedence
		// over an edge swipe only while the browser has no live selection.
		if (start.inSwitcher)
			return {
				kind: "switcher",
				step: switcherVeilStep(start.x, start.y, ended.clientX, ended.clientY)
			} as const;
		if (
			env.phone &&
			env.foldOnSwipe &&
			start.msgId &&
			!start.rowSwipe &&
			!start.codeSwipe &&
			messageFoldSwipe(start.x, start.y, ended.clientX, ended.clientY) &&
			window.getSelection()?.isCollapsed !== false
		)
			return { kind: "fold", id: start.msgId } as const;
		return { kind: "release", start, ended } as const;
	}
	return { begin, opensChats, end, cancel };
}
