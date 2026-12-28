import type { ViewportState } from "./viewport";
import {
	SCROLLKEY_LINE_PX,
	holdGlideVelocity,
	holdIsTap,
	messageEdgeScrollTop,
	scaleScrollPx,
	clampTapDy,
	stepScrollTop,
	tapReleaseRest
} from "./scrollkeys";

/**
 * The keyboard dispatcher chooses an action. This module owns motion
 * * and cancels any outstanding frame when another key takes over.
 */
export function createScrollMotion(
	viewport: Pick<ViewportState, "hold" | "holdSeq" | "idleTimer">,
	env: { readonly box: HTMLElement | undefined; readonly fontScale: number }
) {
	function scrollChatBy(dy: number): void {
		env.box?.scrollBy({ top: dy, behavior: "smooth" });
	}
	/**
	 * Start a frame-paced glide: pixels accrue per rAF tick from the first
	 * frame, so holding never fires the cancel-and-restart stutter that
	 * per-keydown smooth scrollBy calls produce under key repeat — and a
	 * hold moves at once instead of sitting out the tap window. d/u
	 * ramps from j/k speed to peak over SCROLL_HOLD_RAMP_MS (see
	 * holdGlideVelocity) instead of kicking at full speed; j/k cruise.
	 * A tap still lands exactly its step total: the release lands only
	 * the remainder past accrued glide frames (see releaseScrollHold).
	 */
	function startScrollHold(
		key: string,
		velocity: number,
		tapDy?: number
	): void {
		stopScrollHold();
		if (!env.box) return;
		// The .messages column eases programmatic jumps (scroll-behavior:
		// smooth); per-frame glide sets need instant application, or the
		// box chases a moving target and lags several-fold behind.
		env.box.style.scrollBehavior = "auto";
		// The thumb stays up for the whole hold, not just while scroll
		// events stream: a hold clamped at an edge fires none, and a
		// stale fade timer must not strip it mid-hold.
		window.clearTimeout(viewport.idleTimer);
		env.box.classList.add("scrolling");
		// Generation check, not identity: the tick closes over the raw
		// hold while reads come back proxied, so only a primitive
		// distinguishes a superseded glide (see ViewportState.holdSeq).
		viewport.holdSeq += 1;
		const seq = viewport.holdSeq;
		viewport.hold = {
			key,
			velocity,
			tapDy: clampTapDy(
				tapDy ??
					Math.sign(velocity) * scaleScrollPx(SCROLLKEY_LINE_PX, env.fontScale),
				env.box.clientHeight
			),
			glided: 0,
			downAt: Date.now(),
			startT: performance.now(),
			glideT: null,
			lastT: performance.now(),
			raf: 0
		};
		const tick = (t: number) => {
			const hold = viewport.hold;
			if (!hold || viewport.holdSeq !== seq || !env.box) return;
			// Glide from the first frame: the ramp ages from motion
			// start (glideT), so the hold engages at ramp speed with
			// no dead window and no kick.
			if (hold.glideT === null) hold.glideT = t;
			const before = env.box.scrollTop;
			env.box.scrollTop = stepScrollTop(
				before,
				scaleScrollPx(
					holdGlideVelocity(hold.key, t - hold.glideT),
					env.fontScale
				),
				t - hold.lastT
			);
			hold.glided += env.box.scrollTop - before;
			hold.lastT = t;
			hold.raf = requestAnimationFrame(tick);
		};
		const first = viewport.hold;
		if (first) first.raf = requestAnimationFrame(tick);
	}
	/**
	 * Release a held key: taps land the step remainder past accrued
	 * glide (exact step totals, never glide plus the step); holds and
	 * slow releases (already past the step) just stop.
	 */
	function releaseScrollHold(event: KeyboardEvent): void {
		const hold = viewport.hold;
		if (!hold || event.key.toLowerCase() !== hold.key.toLowerCase()) return;

		stopScrollHold();
		if (holdIsTap(hold.downAt, Date.now()) && env.box) {
			const rest = tapReleaseRest(hold.tapDy, hold.glided);
			if (rest !== 0) scrollChatBy(rest);
		}
	}
	function stopScrollHold(): void {
		if (viewport.hold) cancelAnimationFrame(viewport.hold.raf);
		viewport.hold = null;
		env.box?.style.removeProperty("scroll-behavior");
		env.box?.classList.remove("scrolling");
	}
	function scrollChatTop(): void {
		env.box?.scrollTo({ top: 0, behavior: "smooth" });
	}
	function scrollChatBottom(): void {
		if (env.box)
			env.box.scrollTo({ top: env.box.scrollHeight, behavior: "smooth" });
	}
	function scrollHoveredEdge(hoveredIdx: number, edge: "start" | "end"): void {
		const el = document.getElementById(`msg-${hoveredIdx}`);
		const box = env.box;
		if (!el || !box) return;
		const boxRect = box.getBoundingClientRect();
		const elRect = el.getBoundingClientRect();
		// The floating card covers the box bottom: landing the message
		// end there slides it (buttons included — the row lives in the
		// article) underneath. Reserve the card plus a gap instead.
		const card = document.querySelector<HTMLElement>("main .prompt");
		const bottomReserve =
			edge === "end" && card
				? Math.ceil(card.getBoundingClientRect().height) + 8
				: 0;
		box.scrollTo({
			top: messageEdgeScrollTop({
				scrollTop: box.scrollTop,
				boxTop: boxRect.top,
				elTop: elRect.top,
				elHeight: elRect.height,
				viewH: box.clientHeight,
				edge,
				bottomReserve
			}),
			behavior: "smooth"
		});
	}

	return {
		by: scrollChatBy,
		start: startScrollHold,
		release: releaseScrollHold,
		stop: stopScrollHold,
		top: scrollChatTop,
		bottom: scrollChatBottom,
		edge: scrollHoveredEdge
	};
}
