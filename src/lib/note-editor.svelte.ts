import { tick } from "svelte";
import { effectiveChatWidth, type AppSettings } from "./settings";
import { isImeKey } from "./editContext";
import type { AnnotationId } from "./annotations";
import { touchPastSlop } from "./platform";
import {
	annPopBlurAction,
	annPopWidth,
	placeAnnAnswer,
	placeAnnCard,
	type NoteAnchor
} from "./annPop";

export interface OpenNote {
	id: AnnotationId;
	x: number;
	y: number;
	fresh: boolean;
	note?: NoteAnchor;
}

interface NoteHost {
	readonly phone: boolean;
	readonly thread: HTMLElement | undefined;
	readonly settings: Pick<AppSettings, "fontScale" | "chatWidth">;
	anchor(
		id: AnnotationId,
		fallback: NoteAnchor["anchor"]
	): NoteAnchor | undefined;
	commit(note: OpenNote, draft: string): void;
	discard(note: OpenNote): void;
	focusComposer(): void;
	opened(): void;
	hidden(): void;
}

/** The floating note owns its field, positioning and dismissal. Filing a
 * draft and switching between the answer and the note stay with the host. */
export function createNoteEditor(host: NoteHost) {
	let current = $state<OpenNote | null>(null);
	let scrollTopAtOpen = 0;
	let opening = 0;
	/** Pill fade-out in flight (unmounts when the ramp ends). */
	let closing = $state(false);
	let fadeTimer: ReturnType<typeof setTimeout> | null = null;
	let draftText = $state("");
	let box: HTMLTextAreaElement | undefined = $state();

	// An Enter that filed a note must not send the composer too. A pointer
	// press starts a separate gesture, even inside the guard window.
	let sendGuardUntil = 0;

	function beginGesture() {
		sendGuardUntil = 0;
	}

	// Keep both the phone card and the desktop quote in document coordinates.
	function trackScroll() {
		const thread = host.thread;
		if (!current || closing || !thread) return;
		const dy = thread.scrollTop - scrollTopAtOpen;
		if (!dy) return;
		scrollTopAtOpen = thread.scrollTop;
		const y = current.y - dy;
		const note = current.note;
		if (note) {
			current = {
				...current,
				y,
				note: {
					...note,
					anchor: {
						...note.anchor,
						top: note.anchor.top - dy,
						bottom: note.anchor.bottom - dy
					},
					clearTop: note.clearTop - dy
				}
			};
		} else current = { ...current, y };
	}
	function show(note: OpenNote, draft: string) {
		cancelFade();
		draftText = draft;
		current = note;
		scrollTopAtOpen = host.thread?.scrollTop ?? 0;
		const opened = ++opening;
		// Some WebViews pan the thread on focus despite preventScroll.
		const pin =
			host.phone && note.fresh
				? {
						x: window.scrollX,
						y: window.scrollY,
						box: host.thread,
						top: scrollTopAtOpen
					}
				: null;
		void tick().then(() => {
			if (opened !== opening || !current || closing) return;
			if (host.phone && !note.fresh) refitAndroidCard(note.id);
			box?.focus({ preventScroll: true });
			if (pin) {
				window.scrollTo(pin.x, pin.y);
				if (pin.box) pin.box.scrollTop = pin.top;
			}
		});
		host.opened();
	}

	function create(
		id: AnnotationId,
		x: number,
		y: number,
		draft: string,
		note?: NoteAnchor
	) {
		show(
			{ id, x, y, fresh: true, ...(note && !host.phone ? { note } : {}) },
			draft
		);
	}

	function edit(id: AnnotationId, comment: string) {
		const quoteRect = document
			.querySelector(`[data-ann-badge="${id}"]`)
			?.parentElement?.getBoundingClientRect();
		const width = widthForCard();
		// Same below-quote placement as the answer card it morphs
		// from (click anchor unknown: center on the quote); phones
		// keep the centered card (keyboard geometry).
		const placed =
			!host.phone && quoteRect
				? placeAnnAnswer({
						viewportWidth: window.innerWidth,
						menuX: quoteRect.left + quoteRect.width / 2,
						highlightLeft: quoteRect.left,
						highlightWidth: quoteRect.width,
						highlightBottom: quoteRect.bottom,
						width,
						fontScale: host.settings.fontScale
					})
				: placeAnnCard({
						anchorX: quoteRect
							? quoteRect.left + quoteRect.width / 2
							: window.innerWidth / 2,
						anchorY: quoteRect ? quoteRect.bottom : window.innerHeight / 2,
						width,
						viewportWidth: window.innerWidth,
						viewportHeight: window.innerHeight,
						// Refit Android cards after the first layout.
						cardHeight: 240
					});

		const note =
			!host.phone && quoteRect ? host.anchor(id, quoteRect) : undefined;
		show({ id, ...placed, fresh: false, ...(note ? { note } : {}) }, comment);
	}

	function close(id?: string | null) {
		if (id != null && current?.id !== id) return;
		cancelFade();
		current = null;
	}
	/** Filing is synchronous. Only the editor and its highlight fade out. */
	function fadeOut(): void {
		if (!current || closing) return;
		closing = true;
		if (fadeTimer) clearTimeout(fadeTimer);
		fadeTimer = setTimeout(() => {
			fadeTimer = null;
			current = null;
			closing = false;
			// The highlight lives only while a textbox is open.
			host.hidden();
		}, 160);
	}

	/** Restore the caret after an asynchronous readings panel moves focus. */
	function refocus(): void {
		if (!current || closing || !box) return;
		if (document.activeElement === box) return;
		box.focus({ preventScroll: true });
	}

	/** Opening (or teardown) cancels a fade-out in flight. */
	function cancelFade(): void {
		if (fadeTimer) clearTimeout(fadeTimer);
		fadeTimer = null;
		closing = false;
	}

	function save(fromEnter = false): void {
		if (!current || closing) return;

		host.commit(current, draftText);
		fadeOut();
		// Only the Enter key needs the anti-double-send guard: a click-away
		// save involves no Enter that could leak into a send.
		if (fromEnter) sendGuardUntil = Date.now() + 500;
		host.focusComposer();
	}

	function finish() {
		if (!current || closing) return;
		if (annPopBlurAction(draftText) === "cancel") cancel();
		else save();
	}
	/** Blur discards an empty draft. Enter can file an empty question. */
	function blur(): void {
		if (!current || closing) return;
		// A scroll stroke just blurred the box: keep the draft open
		// for the return tap instead of canceling or filing it.
		if (Date.now() - lastScrollAt < 800) return;
		// Phones: typed text closes only on a tap away (see lastTapAt).
		if (host.phone && draftText.trim() !== "" && Date.now() - lastTapAt > 800)
			return;

		finish();
	}

	function cancel() {
		if (!current || closing) return;
		const note = current;
		fadeOut();
		host.discard(note);
		host.focusComposer();
	}

	function cancelFor(id: string) {
		if (!current || closing || current.id !== id) return false;
		cancel();
		return true;
	}

	function key(event: KeyboardEvent): void {
		if (isImeKey(event)) return;
		if (event.key === "Enter" && !event.shiftKey) {
			event.preventDefault();
			save(true);
		} else if (event.key === "Escape") {
			event.preventDefault();
			cancel();
		}
	}
	/**
	 * Scroll-stroke tracking for the annotation pill: a scroll blurs
	 * its textbox exactly like a tap-away does, but only a real
	 * tap-away (which also dismisses the phone keyboard) may cancel
	 * or save — scrolling around keeps the draft as left.
	 */
	let start: { x: number; y: number } | null = null;
	let moved = false;
	let lastScrollAt = 0;
	// Hiding the phone keyboard blurs the field without a tap away.
	let lastTapAt = 0;

	function onTouchStart(event: TouchEvent): void {
		const t = event.changedTouches[0];
		start = t ? { x: t.clientX, y: t.clientY } : null;
		moved = false;
	}

	function onTouchMove(event: TouchEvent): void {
		const t = event.changedTouches[0];
		const s = start;
		if (!t || !s) return;
		if (touchPastSlop(s.x, s.y, t.clientX, t.clientY, 12)) {
			lastScrollAt = Date.now();
			moved = true;
		}
	}

	function onTouchEnd(event: TouchEvent): void {
		if (moved) return;
		lastTapAt = Date.now();
		// A tap away from a typed note whose box already lost focus
		// (kept open by a scroll or the keyboard's hide key): no blur
		// will come, so it saves here.
		const target = event.target instanceof Element ? event.target : null;
		if (
			host.phone &&
			current &&
			!closing &&
			draftText.trim() !== "" &&
			document.activeElement !== box &&
			!target?.closest(".ann-pop")
		)
			save();
	}

	function watchTouches() {
		window.addEventListener("touchstart", onTouchStart, {
			passive: true
		});
		window.addEventListener("touchmove", onTouchMove, {
			passive: true
		});
		window.addEventListener("touchend", onTouchEnd, {
			passive: true
		});

		return () => {
			window.removeEventListener("touchstart", onTouchStart);
			window.removeEventListener("touchmove", onTouchMove);
			window.removeEventListener("touchend", onTouchEnd);
		};
	}

	function widthForCard(): number {
		return annPopWidth({
			chatWidthRem: effectiveChatWidth(
				host.phone,
				host.settings.fontScale,
				host.settings.chatWidth ?? 36
			),
			viewportWidth: window.innerWidth
		});
	}

	/**
	 * Refit the open Android edit card to its measured height: the
	 * open-time estimate overshoots short cards (daylight above bottom
	 * badges) and collapses to the top whenever the keyboard shortens
	 * the viewport. Re-reads the live badge anchor, so scrolls and
	 * keyboard transitions re-land the card instead of stranding the
	 * estimate. y-only: x rides the known width already. No-op unless
	 * this exact card is still open. (The answer card places itself.)
	 */
	function refitAndroidCard(id: string): void {
		if (!host.phone) return;
		const width = widthForCard();
		const open = current;
		if (!open || open.id !== id || closing) return;
		const card = document.querySelector(".ann-pop");
		if (!(card instanceof HTMLElement)) return;
		const height = card.getBoundingClientRect().height;
		if (!(height > 0)) return;
		const badge = document.querySelector(`[data-ann-badge="${id}"]`);
		const rect = badge?.getBoundingClientRect();
		if (!rect) return;
		const y = placeAnnCard({
			anchorX: open.x + width / 2,
			anchorY: rect.bottom,
			width,
			viewportWidth: window.innerWidth,
			viewportHeight: window.innerHeight,
			cardHeight: height
		}).y;
		if (current) current = { ...current, y };
	}

	/** Resizing moves the article column and the line boxes around the quote. */
	function reanchorNote(): void {
		const open = current;
		if (!open?.note || closing) return;

		const note = host.anchor(open.id, open.note.anchor);
		if (!note) return;
		current = { ...open, note };
		scrollTopAtOpen = host.thread?.scrollTop ?? 0;
	}
	return {
		get open() {
			return current;
		},
		get closing() {
			return closing;
		},
		get guardingSend() {
			return Date.now() < sendGuardUntil;
		},
		get draft() {
			return draftText;
		},
		set draft(value: string) {
			draftText = value;
		},
		get box() {
			return box;
		},
		set box(value: HTMLTextAreaElement | undefined) {
			box = value;
		},
		create,
		edit,
		close,
		cancelFor,
		finish,
		beginGesture,
		watchTouches,
		trackScroll,
		refitAndroidCard,
		reanchorNote,
		refocus,
		width: widthForCard,
		save,
		cancel,
		blur,
		key
	};
}
