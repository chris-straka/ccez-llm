import {
	isThreeFingerTap,
	pinchZoomStep,
	threeFingerSwipeDir,
	twoFingerSlideDir,
	twoFingerSwipeDir,
	type FingerTrack
} from "./platform";

type Pair = [FingerTrack, FingerTrack];
interface TwoFingers {
	kind: "pair";
	start: Pair;
	end: Pair;
	tapAt: number | null;
	pinch: {
		baseline: number;
		initial: number;
		moved: boolean;
		stepped: boolean;
	} | null;
}
interface ThreeFingers {
	kind: "trio";
	lead: FingerTrack;
	end: FingerTrack;
	moved: number;
	at: number;
}
type Track = TwoFingers | ThreeFingers;
type Release =
	| { type: "settings" | "chats" | "toggle-sidebar" | "top" | "bottom" }
	| { type: "step-chat"; direction: -1 | 1; feedback: boolean }
	| { type: "delete-message"; x: number; y: number };

export type MultiTouchAction =
	| Release
	| { type: "switcher" | "delete-chat" | "show-size" }
	| { type: "scale"; step: -1 | 1 };

interface Environment {
	readonly phone: boolean;
	readonly ios: boolean;
	readonly settingsOpen: boolean;
	readonly switcherOpen: boolean;
	readonly reading: boolean;
	readonly modalOpen: boolean;
	dispatch: (action: MultiTouchAction) => void;
}

const point = (t: Touch): FingerTrack => ({
	id: t.identifier,
	x: t.clientX,
	y: t.clientY
});
const distance = (a: FingerTrack, b: FingerTrack) =>
	Math.hypot(a.x - b.x, a.y - b.y);
const spread = (pair: Pair) => distance(pair[0], pair[1]);
const travel = (pair: TwoFingers) =>
	Math.max(
		distance(pair.start[0], pair.end[0]),
		distance(pair.start[1], pair.end[1])
	);
const SLOP = 12;

// Identifiers survive reversed touch lists and fingers lifting separately.
function updatePair(pair: TwoFingers, touches: TouchList): void {
	for (const touch of Array.from(touches)) {
		const slot = pair.end.find((f) => f.id === touch.identifier);
		if (slot) {
			slot.x = touch.clientX;
			slot.y = touch.clientY;
		}
	}
}

interface ReleaseFacts {
	phone: boolean;
	ios: boolean;
	settingsOpen: boolean;
	selection: boolean;
	now: number;
}

function pairRelease(
	track: TwoFingers,
	facts: ReleaseFacts
): Release | "tap" | null {
	if (track.pinch?.moved) return null;
	const { start, end, tapAt } = track;
	const dir = twoFingerSwipeDir(start, end);
	// A short left stroke is enough to open Settings. All other swipes
	// keep their full threshold, including a left swipe with Settings open.
	if (
		facts.phone &&
		!facts.settingsOpen &&
		(dir === -1 || (dir === null && twoFingerSwipeDir(start, end, 64) === -1))
	)
		return { type: "settings" };
	if (facts.phone && dir === 1) return { type: "chats" };
	if (dir !== null)
		return { type: "step-chat", direction: dir, feedback: false };
	if (
		facts.ios &&
		tapAt !== null &&
		travel(track) <= SLOP &&
		facts.now - tapAt <= 400 &&
		!facts.selection
	)
		return "tap";
	const slide = facts.phone ? twoFingerSlideDir(start, end) : null;
	return slide ? { type: slide } : null;
}

function trioRelease(track: ThreeFingers, facts: ReleaseFacts): Release | null {
	const { lead, end, moved, at } = track;
	const dir = facts.phone
		? threeFingerSwipeDir(lead.x, lead.y, end.x, end.y)
		: null;
	if (dir !== null)
		return { type: "step-chat", direction: dir === 1 ? -1 : 1, feedback: true };
	if (facts.selection || !isThreeFingerTap(3, moved, facts.now - at))
		return null;
	return { type: "delete-message", x: end.x, y: end.y };
}

/**
 * Each touch sequence has one owner. Starting a third finger replaces
 * the pair and cancels its timer. A hold consumes the eventual release.
 * The page alone applies changes to chat data, settings and focus.
 */
export function watchMultiTouch(env: Environment): () => void {
	let active: Track | null = null;
	let hold: ReturnType<typeof setTimeout> | null = null;
	let held = false;
	let lastTap: number | null = null;

	function stopHold(): void {
		if (hold !== null) clearTimeout(hold);
		hold = null;
	}
	function cancel(): void {
		stopHold();
		active = null;
		held = false;
	}

	function start(event: TouchEvent): void {
		cancel();
		const touches = event.touches;
		if (
			!env.phone ||
			env.reading ||
			(touches.length !== 2 && touches.length !== 3)
		)
			return;
		const a = touches[0],
			b = touches[1];
		if (!a || !b) return;
		const target = event.target instanceof Element ? event.target : null;
		// Controls can start drawer swipes. Only a press on the surrounding
		// surface can start a tap or a hold.
		const clean = !target?.closest(
			"input, textarea, select, [contenteditable='true'], button, aside, .settings-panel, .modal, .sel-menu"
		);
		if (touches.length === 3) {
			if (!clean) return;
			const trio: ThreeFingers = {
				kind: "trio",
				lead: point(a),
				end: point(a),
				moved: 0,
				at: Date.now()
			};
			active = trio;
			hold = setTimeout(() => {
				hold = null;
				if (active !== trio || trio.moved > SLOP) return;
				held = true;
				env.dispatch({ type: "delete-chat" });
			}, 600);
			return;
		}
		if (env.modalOpen) return;
		const initial = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
		const pair: TwoFingers = {
			kind: "pair",
			start: [point(a), point(b)],
			end: [point(a), point(b)],
			tapAt: clean ? Date.now() : null,
			pinch:
				target && !target.closest("input, textarea, select")
					? { baseline: initial, initial, moved: false, stepped: false }
					: null
		};
		active = pair;
		if (clean && !env.switcherOpen) {
			hold = setTimeout(() => {
				hold = null;
				if (active !== pair || travel(pair) > SLOP) return;
				held = true;
				env.dispatch({ type: "switcher" });
			}, 500);
		}
	}

	function move(event: TouchEvent): void {
		const track = active;
		if (!track) return;
		if (track.kind === "trio") {
			const lead = Array.from(event.touches).find(
				(t) => t.identifier === track.lead.id
			);
			if (!lead) return;
			track.end = point(lead);
			// Returning to the original point cannot re-arm a destructive hold.
			track.moved = Math.max(track.moved, distance(track.lead, track.end));
			if (track.moved > SLOP) stopHold();
			return;
		}
		updatePair(track, event.touches);
		if (travel(track) > SLOP) stopHold();
		const pinch = track.pinch;
		if (!pinch || event.touches.length !== 2) return;
		const current = spread(track.end);
		if (Math.abs(current - pinch.initial) > SLOP) pinch.moved = true;
		const step = pinchZoomStep(pinch.baseline, current);
		if (step !== 0) {
			pinch.baseline = current;
			pinch.stepped = true;
			env.dispatch({ type: "scale", step });
		}
	}

	function end(event: TouchEvent): void {
		stopHold();
		const track = active;
		if (!track) return;
		if (track.kind === "pair") {
			updatePair(track, event.changedTouches);
			if (event.touches.length !== 0) return;
		} else {
			// A trio must lift together. A partial lift disarms both deletions.
			if (event.touches.length !== 0) {
				cancel();
				return;
			}
			const lead = Array.from(event.changedTouches).find(
				(t) => t.identifier === track.lead.id
			);
			if (lead) track.end = point(lead);
		}
		active = null;
		if (held) return;
		const facts: ReleaseFacts = {
			phone: env.phone,
			ios: env.ios,
			settingsOpen: env.settingsOpen,
			selection: window.getSelection()?.isCollapsed === false,
			now: Date.now()
		};
		const action =
			track.kind === "pair"
				? pairRelease(track, facts)
				: trioRelease(track, facts);
		if (action === "tap") {
			if (lastTap !== null && facts.now - lastTap < 600) {
				lastTap = null;
				env.dispatch({ type: "toggle-sidebar" });
			} else lastTap = facts.now;
		} else if (action) env.dispatch(action);
		if (track.kind === "pair" && track.pinch?.stepped)
			env.dispatch({ type: "show-size" });
	}

	const controller = new AbortController();
	const { signal } = controller;
	const passive = { passive: true, signal };
	window.addEventListener("touchstart", start, passive);
	window.addEventListener("touchmove", move, passive);
	// Keep the tracking listener passive. Only a font pinch suppresses
	// browser zoom. iOS delivers that gesture through a separate event.
	window.addEventListener(
		"touchmove",
		(event) => {
			if (active?.kind === "pair" && active.pinch && event.touches.length === 2)
				event.preventDefault();
		},
		{ passive: false, signal }
	);
	document.addEventListener(
		"gesturestart",
		(event) => {
			if (active?.kind === "pair" && active.pinch) event.preventDefault();
		},
		{ signal }
	);
	window.addEventListener("touchend", end, passive);
	window.addEventListener("touchcancel", cancel, passive);
	return () => {
		cancel();
		controller.abort();
	};
}
