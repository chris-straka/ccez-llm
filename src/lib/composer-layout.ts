import { STICK_PX } from "./scrollkeys";

/**
 * Reserve space for the floating composer and the badges above it.
 * Cache across observer lifetimes so a new draft can move the tail
 * only when the reader was already at the bottom. Parking the composer
 * keeps its clearance and the reader's position.
 */
export function createComposerLayout(env: {
	readonly emptyChat: boolean;
	readonly welcome: boolean;
	readonly phone: boolean;
	readonly holding: boolean;
}) {
	let lastClearPx = -1;
	// Last written reserve values: the observer watches the card and
	// the box it writes to, so an unconditional write on every fire
	// feeds its own notifications (the "ResizeObserver loop" console
	// error). Identical values write nothing — the loop starves.
	let lastBoxPad = "";
	let lastMainPad = "";
	let lastSbw = "";

	function observe(
		promptEl: HTMLElement | undefined,
		scrollBox: HTMLElement | undefined
	) {
		const card = promptEl?.closest<HTMLElement>(".prompt") ?? null;
		const box = scrollBox;
		const mainEl = box?.closest<HTMLElement>("main") ?? null;
		if (!card || !box || !mainEl) return;
		const sync = (): void => {
			const cardH = Math.ceil(card.getBoundingClientRect().height);
			const clearPx = cardH + 54;
			// Thread clearance lives INSIDE the scroller: the thread
			// runs full-height behind the solid card, and the tail
			// still lands above it at the bottom. Empty chats keep
			// none: no tail to protect, hero owns the space — except
			// news mode, whose card list is a tail like any thread.
			const emptyChat = env.emptyChat;
			const boxPad = emptyChat ? "0px" : `${clearPx}px`;
			if (boxPad !== lastBoxPad) {
				box.style.paddingBottom = boxPad;
				lastBoxPad = boxPad;
			}
			// The error stays in main flow after the scroller:
			// main-level padding lifts it above the card while
			// rendered.
			// The desktop welcome field is in flow and reserves its own height.
			const chromeOpen =
				mainEl.querySelector(":scope > .attach-error") !== null;
			const mainPad =
				!env.welcome && (emptyChat || chromeOpen)
					? `calc(${clearPx}px + env(safe-area-inset-bottom, 0px))`
					: `env(safe-area-inset-bottom, 0px)`;
			if (mainPad !== lastMainPad) {
				mainEl.style.paddingBottom = mainPad;
				lastMainPad = mainPad;
			}
			// Scrollbar gutter the messages reserve (classic thin bar,
			// zero with overlay scrollbars): the floating card centers in
			// the full column, so it rides this much right of the
			// articles without compensation (see --sbw on .prompt). Set
			// on main, not the card.
			const sbw = `${Math.max(0, box.offsetWidth - box.clientWidth)}px`;
			if (sbw !== lastSbw) {
				mainEl.style.setProperty("--sbw", sbw);
				lastSbw = sbw;
			}
			// A lengthening draft grows the reserve under the card:
			// when stuck to the bottom, re-stick past it or the tail
			// slides under the solid card as you type. Stuckness reads
			// off the live gap, discounted by this growth: the stick
			// flag goes stale when no scroll event ever fired (fresh
			// load parked at the top), and trusting it yanks a
			// mid-thread reader to the end on the first keystroke. Park,
			// summon, and restores never change the reserve, so they
			// never move the thread; touch holds never move either;
			// phones keep their bottom-anchored card.
			if (
				!env.phone &&
				lastClearPx >= 0 &&
				clearPx > lastClearPx &&
				!env.holding &&
				box.scrollHeight - box.scrollTop - box.clientHeight <=
					STICK_PX + (clearPx - lastClearPx)
			) {
				box.scrollTo({ top: box.scrollHeight, behavior: "instant" });
			}
			if (clearPx !== lastClearPx)
				mainEl.style.setProperty("--tail-clear", `${clearPx}px`);
			lastClearPx = clearPx;
		};
		sync();
		const ro = new ResizeObserver(sync);
		ro.observe(card);
		ro.observe(box);
		return () => ro.disconnect();
	}
	return { observe };
}
