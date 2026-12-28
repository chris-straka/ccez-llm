import { closestFromTarget } from "./events";
import { AMBIENT_GAP_MS, PRESS_SELECTOR, STEP_GAP_MS } from "./uiHaptics";

/** Capture even clicks that the control stops. Let the control's own
 * handler buzz first so the ambient beat can observe its quiet period. */
export function watchControlHaptics(
	signal: AbortSignal,
	beat: (kind: "tap" | "step", gap: number) => void
) {
	document.addEventListener(
		"click",
		(event) => {
			const control = closestFromTarget(event.target, PRESS_SELECTOR);
			if (!control || control.matches(":disabled")) return;
			setTimeout(() => {
				if (!signal.aborted) beat("tap", AMBIENT_GAP_MS);
			}, 0);
		},
		{ capture: true, signal }
	);
	document.addEventListener(
		"input",
		(event) => {
			const el = event.target;
			if (el instanceof HTMLInputElement && el.type === "range")
				beat("step", STEP_GAP_MS);
		},
		{ signal }
	);
}

/** Secondary panes fade separately. The thread manages its own scrollbar
 * because it also tracks whether a streaming reply should stay in view. */
export function watchFadingScrollbars(
	signal: AbortSignal,
	thread: () => HTMLElement | undefined
) {
	const timers = new Map<HTMLElement, number>();
	window.addEventListener(
		"scroll",
		(event) => {
			const box = closestFromTarget(event.target, "[data-fade-scroll]");
			if (!box || box === thread()) return;
			box.classList.add("scrolling");
			window.clearTimeout(timers.get(box));
			timers.set(
				box,
				window.setTimeout(() => {
					box.classList.remove("scrolling");
					timers.delete(box);
				}, 120)
			);
		},
		{ capture: true, signal }
	);
	signal.addEventListener(
		"abort",
		() => {
			for (const [box, timer] of timers) {
				window.clearTimeout(timer);
				box.classList.remove("scrolling");
			}
			timers.clear();
		},
		{ once: true }
	);
}
