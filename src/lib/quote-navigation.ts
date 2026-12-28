import type { ChatMsgId } from "./chat";
import { clearLandingDelta, rectInClear } from "./viewport";
import {
	quoteRange,
	rangesExcludingReadings,
	wrapRangeExcludingBadges,
	unwrapMark,
	invalidateWashPaint
} from "./annotations-stamp";
import {
	ANN_FLASH_NAME,
	clearAnnotationWash,
	flashFadeSchedule,
	highlightsSupported,
	paintAnnotationWash,
	prefersReducedMotion
} from "./annHighlights";
import { startBlink, startHighlightFade, startMarkFade } from "./blink";
import { badgeHover } from "./hoverWash";
import { tauriBackendAvailable } from "./secrets";

/**
 * Search, find and annotations share the same destination highlight.
 * A new jump replaces any pending scroll wait or running fade. Look up
 * the range again before each paint since streaming can replace the DOM.
 */
export function createQuoteNavigation(env: {
	indexOf: (messageId: ChatMsgId) => number;
	reviewOpen: () => boolean;
	hoverBadge: (id: string | null) => void;
	pulse: (index: number) => void;
}) {
	let stopJumpFlash: (() => void) | null = null;
	function clearFlashGrades(): void {
		clearAnnotationWash(ANN_FLASH_NAME);
		for (const grade of flashFadeSchedule()) clearAnnotationWash(grade);
	}

	function cancel(): void {
		stopJumpFlash?.();
		stopJumpFlash = null;
	}

	// Use the same dock clearance to choose a scroll target and decide
	// when it is visible enough to start the highlight.
	function coveredQuote(rect: DOMRect) {
		const scroller = document.querySelector(".messages");
		if (!(scroller instanceof HTMLElement)) return null;
		const area = scroller.getBoundingClientRect();
		const prompt =
			document.querySelector(".prompt")?.getBoundingClientRect().height ?? 0;
		const review = env.reviewOpen()
			? (document.querySelector(".ann-wrap .review")?.getBoundingClientRect()
					.height ?? 0)
			: 0;
		const dock = prompt + review + 16;
		if (rectInClear(rect.top, rect.bottom, area.top, area.bottom, dock))
			return null;
		return {
			scroller,
			top: clearLandingDelta(rect.top, area.top, area.height, dock)
		};
	}

	function scrollRectIntoClear(rect: DOMRect): void {
		const landing = coveredQuote(rect);
		if (landing)
			landing.scroller.scrollBy({ top: landing.top, behavior: "smooth" });
	}

	function jumpToQuotedText(messageId: ChatMsgId, quote: string): void {
		const index = env.indexOf(messageId);
		const locate = (): Range | null => {
			const article =
				index >= 0 ? document.querySelector(`#msg-${index}`) : null;
			const root = article?.querySelector(".rendered") ?? article;
			return root instanceof HTMLElement ? quoteRange(root, quote) : null;
		};
		const range = locate();
		if (range) {
			scrollRectIntoClear(range.getBoundingClientRect());
			flashJumpMark(locate);
		} else if (index >= 0) {
			// No words to flash (folded, or the quote spans markup):
			// tint the whole message instead.
			const article = document.querySelector(`#msg-${index}`);
			if (article instanceof HTMLElement) {
				article.scrollIntoView({ block: "center", behavior: "smooth" });
				env.pulse(index);
			}
		}
	}

	/**
	 * Unwrap every destination flash mark (re-jump pre-clear and
	 * expiry share it; a re-render that already dropped them no-ops).
	 */
	function clearJumpMarks(): void {
		try {
			document
				.querySelectorAll("mark.ccez-ann-flash")
				.forEach((m) => unwrapMark(m as HTMLElement));
		} catch {
			// Cosmetic: never break the jump.
		}
	}

	// Wait for a quiet scroll interval before starting an offscreen flash.
	// The initial timeout also handles a scroll that never produces events.
	function flashJumpMark(locate: () => Range | null): void {
		cancel();
		const first = locate();
		if (!first || !coveredQuote(first.getBoundingClientRect())) {
			flashJumpMarkNow(locate);
			return;
		}
		let done = false;
		let timer: ReturnType<typeof setTimeout> | null = null;
		const finish = (): void => {
			if (done) return;
			done = true;
			if (timer !== null) clearTimeout(timer);
			window.removeEventListener("scroll", onScroll, true);
			flashJumpMarkNow(locate);
		};
		const onScroll = (): void => {
			if (done) return;
			if (timer !== null) clearTimeout(timer);
			timer = setTimeout(finish, 150);
		};
		window.addEventListener("scroll", onScroll, true);
		timer = setTimeout(finish, 2000);
		stopJumpFlash = () => {
			done = true;
			if (timer !== null) clearTimeout(timer);
			window.removeEventListener("scroll", onScroll, true);
			stopJumpFlash = null;
		};
	}

	function flashJumpMarkNow(locate: () => Range | null): void {
		cancel();
		clearJumpMarks();
		// One landing, one highlight: a hover wash alive under the
		// cursor (the jump scrolled the message beneath it) would
		// twin the flash with offset edges. Route the clear through
		// the shared machine so a later re-hover still reports.
		badgeHover(env.hoverBadge, null);
		// Registry fade everywhere but the shell: its overlay only
		// repaints on forced frames, so grades never show there.
		if (highlightsSupported() && !tauriBackendAvailable()) {
			clearFlashGrades();
			let root: HTMLElement | null = null;
			const rootOf = (range: Range): HTMLElement | null => {
				const el =
					range.startContainer instanceof Element
						? range.startContainer
						: range.startContainer.parentElement;
				const found = el?.closest(".rendered") ?? null;
				return found instanceof HTMLElement ? found : null;
			};
			const paintFresh = (): boolean => {
				const range = locate();
				if (!range) return false;
				root = rootOf(range);
				return paintAnnotationWash(
					rangesExcludingReadings(range),
					ANN_FLASH_NAME
				);
			};
			const nudgeLiveRoot = (): void => {
				// Resolve the root fresh: a re-render mid-scroll
				// (scroll-driven state swaps the text nodes) can
				// detach the root captured at paint time, and
				// nudging a detached tree repaints nothing — the
				// flash pixels stick. Fall back to the capture.
				const live = locate();
				const target = (live ? rootOf(live) : null) ?? root;
				if (target) invalidateWashPaint(target);
			};
			const release = (): void => {
				clearFlashGrades();
				nudgeLiveRoot();
			};
			if (!paintFresh()) return;
			// Reduced motion keeps the old blink-off; everyone else
			// gets hold-then-fade, never an instant vanish.
			if (prefersReducedMotion()) {
				stopJumpFlash = startBlink(paintFresh, release, { phases: 2 });
				return;
			}
			stopJumpFlash = startHighlightFade({
				locate,
				paint: (range, name) => {
					paintAnnotationWash(rangesExcludingReadings(range), name);
				},
				clear: (name) => clearAnnotationWash(name),
				full: ANN_FLASH_NAME,
				grades: flashFadeSchedule(),
				holdMs: 700,
				stepMs: 50,
				// Force a repaint for engines that skip registry-only changes.
				onStep: nudgeLiveRoot,
				onDone: release
			});
			return;
		}
		// DOM fade for the shell (and engines without Highlights):
		// the shell's highlight overlay ignores registry writes
		// between forced repaints, so graded registry fades show
		// only their hold and snap off — real marks with a plain
		// CSS fade display on every engine. Badge carve-out: a
		// whole-range extract would drag the mid-quote anchor
		// into the mark and back out, shaking the marker.
		const range = locate();
		if (!range) return;
		const parts = wrapRangeExcludingBadges(range, "ccez-ann-flash");
		if (parts.length === 0) return;
		stopJumpFlash = startMarkFade({
			marks: parts,
			holdMs: 700,
			fadeMs: prefersReducedMotion() ? 0 : 250,
			onDone: clearJumpMarks
		});
	}

	return {
		jump: jumpToQuotedText,
		flash: flashJumpMark,
		reveal: scrollRectIntoClear,
		destroy() {
			cancel();
			clearJumpMarks();
			clearFlashGrades();
		}
	};
}
