import { BADGE_HOLD_DELETE_MS } from "./annotations";

interface BadgeHold {
	readonly enabled: boolean;
	readonly scrollTop: number;
	canDelete: (id: string) => boolean;
	remove: (id: string) => void;
}

/** A filed annotation can disappear or change while a finger is down.
 * Recheck it at the deadline and suppress the resulting mouse press only
 * for the badge that was removed. */
export function watchBadgeHold(signal: AbortSignal, env: BadgeHold) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let start: { id: number; x: number; y: number } | undefined;
	let removed: { id: string; at: number } | undefined;

	function cancel() {
		clearTimeout(timer);
		start = undefined;
	}

	function begin(event: TouchEvent) {
		cancel();
		if (!env.enabled || event.touches.length !== 1) return;
		const finger = event.touches[0];
		if (!finger || !(event.target instanceof Element)) return;
		const id = event.target
			.closest("[data-ann-badge]")
			?.getAttribute("data-ann-badge");
		if (!id || !env.canDelete(id)) return;
		const top = env.scrollTop;
		start = { id: finger.identifier, x: finger.clientX, y: finger.clientY };
		timer = setTimeout(() => {
			start = undefined;
			if (!env.enabled || env.scrollTop !== top || !env.canDelete(id)) return;
			env.remove(id);
			removed = { id, at: Date.now() };
		}, BADGE_HOLD_DELETE_MS);
	}

	function move(event: TouchEvent) {
		if (!start) return;
		const touch = event.touches[0];
		if (
			!touch ||
			event.touches.length !== 1 ||
			touch.identifier !== start.id ||
			Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 12
		)
			cancel();
	}

	const options = { passive: true, signal };
	window.addEventListener("touchstart", begin, options);
	window.addEventListener("touchmove", move, options);
	window.addEventListener("touchend", cancel, options);
	window.addEventListener("touchcancel", cancel, options);
	signal.addEventListener("abort", cancel, { once: true });

	return (id: string) => removed?.id === id && Date.now() - removed.at < 1500;
}
