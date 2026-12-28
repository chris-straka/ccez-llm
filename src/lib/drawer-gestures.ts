import {
	contentSwipeTarget,
	edgeSwipeTarget,
	type EdgePanel,
	type FlickZone
} from "./platform";

interface SwipeOrigin {
	x: number;
	y: number;
	clean: boolean;
	rowSwipe: boolean;
	codeSwipe: boolean;
	chipSwipe: boolean;
	msgId: string | null;
}

interface DrawerFacts {
	width: number;
	phone: boolean;
	switcher: boolean;
	overlay: boolean;
	selected: boolean;
	foldOnSwipe: boolean;
}

/** The action row, code, math, and the news rail have their own horizontal
 * scroll. A mid-screen swipe also yields to text selection and open overlays. */
export function touchDrawerTarget(
	start: SwipeOrigin,
	end: Pick<Touch, "clientX" | "clientY">,
	facts: DrawerFacts
): EdgePanel | null {
	if (facts.switcher || start.rowSwipe || start.codeSwipe || start.chipSwipe)
		return null;
	const { x, y } = start;
	const { clientX, clientY } = end;
	// A thumb in a phone case needs a wider edge than a mouse pointer.
	let target = edgeSwipeTarget(x, y, clientX, clientY, facts.width, 48, 64);
	if (
		!target &&
		facts.phone &&
		start.clean &&
		!facts.overlay &&
		!facts.selected
	)
		target = contentSwipeTarget(x, y, clientX, clientY);
	// A short edge stroke on a foldable message may miss the fold threshold.
	if (target === "settings" && facts.phone && start.msgId && facts.foldOnSwipe)
		return null;
	return target;
}

/** Desktop mouse drags share drawer outcomes with touch. A text selection,
 * form control, or browser tab owns its drag even if it starts at an edge. */
export function watchDrawerDrag(
	signal: AbortSignal,
	phone: () => boolean,
	apply: (target: EdgePanel) => void
) {
	let start: { x: number; y: number; selection: string } | null = null;
	const selection = () => window.getSelection()?.toString() ?? "";
	window.addEventListener(
		"pointerdown",
		(event) => {
			if (phone() || event.pointerType !== "mouse" || event.button !== 0)
				return;
			start = null;
			if (
				event.target instanceof Element &&
				event.target.closest(
					"input, textarea, select, [contenteditable='true'], button, a, aside.browser"
				)
			)
				return;
			start = { x: event.clientX, y: event.clientY, selection: selection() };
		},
		{ signal }
	);
	window.addEventListener(
		"pointercancel",
		() => {
			start = null;
		},
		{ signal }
	);
	window.addEventListener(
		"pointerup",
		(event) => {
			const origin = start;
			start = null;
			if (
				!origin ||
				phone() ||
				event.pointerType !== "mouse" ||
				event.button !== 0
			)
				return;
			if (origin.selection !== selection()) return;
			const target = edgeSwipeTarget(
				origin.x,
				origin.y,
				event.clientX,
				event.clientY,
				window.innerWidth
			);
			if (target) apply(target);
		},
		{ signal }
	);
}

interface EmptyTap {
	x: number;
	y: number;
	at: number;
	scrollTop: number;
	zone: FlickZone;
	promptHadFocus: boolean;
}

const PAIR_MS = 400;

/** Android focuses an empty chat immediately. A nearby second tap hands
 * control to the switcher and undoes focus only if this gesture gave it. */
export function createEmptySpaceTaps() {
	let last: { x: number; y: number; at: number } | undefined;
	let focusUntil = 0;

	function release(
		start: EmptyTap,
		end: Pick<Touch, "clientX" | "clientY">,
		facts: {
			now: number;
			scrollTop: number;
			selected: boolean;
			emptyChat: boolean;
			languageMenu: boolean;
			sidebar: boolean;
		}
	): "focus" | "switch" | "blur-and-switch" | null {
		const { clientX: x, clientY: y } = end;
		const { now } = facts;
		if (
			start.zone !== "empty" ||
			facts.selected ||
			now - start.at > 300 ||
			Math.hypot(x - start.x, y - start.y) > 12 ||
			Math.abs(facts.scrollTop - start.scrollTop) > 10
		)
			return null;

		if (
			last &&
			now - last.at < PAIR_MS &&
			Math.hypot(x - last.x, y - last.y) < 32
		) {
			last = undefined;
			const blur = now < focusUntil;
			focusUntil = 0;
			return blur ? "blur-and-switch" : "switch";
		}
		last = { x, y, at: now };
		// A dismissing tap must not call the keyboard straight back.
		if (
			!facts.emptyChat ||
			start.promptHadFocus ||
			facts.languageMenu ||
			facts.sidebar
		)
			return null;
		focusUntil = now + PAIR_MS;
		return "focus";
	}

	return {
		release,
		cancelFocus() {
			focusUntil = 0;
		}
	};
}
