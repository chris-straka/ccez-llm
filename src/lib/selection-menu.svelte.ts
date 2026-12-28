import {
	menuYAbovePanel,
	menuBtnTouchAction,
	selMenuDragTarget
} from "./sel-geometry";
import type { AnnotateMode } from "./annotate-mode.svelte";
import { correctSelMenuX, selMenuIdleDecision } from "./selSlices";

const IDLE_MS = 6000;

type MenuState = Pick<AnnotateMode, "selMenu" | "selMenuHover">;
export function createSelectionMenu(env: {
	readonly mode: MenuState;
	readonly phone: boolean;
	readonly ios: boolean;
	readonly lastInputAt: number;
	readonly readingsAbove: boolean;
	pressed: () => void;
}) {
	let element = $state<HTMLElement | null>(null);

	/** Hover suspends dismissal. On touch, the selection itself keeps
	 * the menu alive until the reader has finished adjusting handles. */
	function watchIdle() {
		const { mode, phone } = env;
		if (!mode.selMenu) {
			mode.selMenuHover = false;
			return;
		}
		if (mode.selMenuHover) return;
		const delay = phone ? 4500 : IDLE_MS;
		let timer = setTimeout(check, delay);
		function check() {
			const decision = selMenuIdleDecision({
				android: phone,
				selectionLive: !!window.getSelection()?.toString(),
				hover: mode.selMenuHover,
				lastInputAt: env.lastInputAt,
				now: Date.now(),
				idleMs: IDLE_MS
			});
			if (decision === "rearm") timer = setTimeout(check, delay);
			else mode.selMenu = null;
		}
		return () => clearTimeout(timer);
	}
	/** Placement starts with an estimate until the buttons render at the
	 * current text scale. Recheck the right edge using the measured width. */
	function fit() {
		const menu = env.mode.selMenu;
		if (!menu || !element) return;
		const x = correctSelMenuX(
			menu,
			element.offsetWidth,
			window.innerWidth,
			env.phone && !env.ios
		);
		if (x !== null) env.mode.selMenu = { ...menu, x };
	}
	function liftAboveReadings() {
		if (!env.phone || !env.mode.selMenu || !env.readingsAbove) return;
		const quote = env.mode.selMenu.quote;
		requestAnimationFrame(() => {
			const tops: number[] = [];
			document.querySelectorAll(".sel-pinyin.above").forEach((el) => {
				if (el instanceof HTMLElement)
					tops.push(el.getBoundingClientRect().top);
			});
			const menu = element;
			const current = env.mode.selMenu;
			if (
				!(menu instanceof HTMLElement) ||
				current?.quote !== quote ||
				tops.length === 0
			)
				return;
			const mr = menu.getBoundingClientRect();
			if (mr.width === 0 || mr.height === 0) return;
			const y = menuYAbovePanel(Math.min(...tops), mr.height);
			if (y < current.y) env.mode.selMenu = { ...current, y };
		});
	}

	// A drag moves the menu with the finger. Its trailing button event must
	// not run the action that was under the original press.
	let menuBtnTouchStart: { x: number; y: number } | null = null;
	let selMenuDrag: { mx: number; my: number; x0: number; y0: number } | null =
		null;
	let selMenuDragging = $state(false);
	let menuDragSuppressAt = 0;
	function menuDragStart(event: TouchEvent): void {
		const t = event.changedTouches[0];
		if (!t || !env.mode.selMenu) return;
		selMenuDrag = {
			mx: t.clientX,
			my: t.clientY,
			x0: env.mode.selMenu.x,
			y0: env.mode.selMenu.y
		};
		selMenuDragging = true;
	}
	function menuDragMove(event: TouchEvent): void {
		const drag = selMenuDrag;
		const t = event.changedTouches[0];
		if (!drag || !t || !env.mode.selMenu) return;
		const at = selMenuDragTarget(
			drag,
			{ x: t.clientX, y: t.clientY },
			window.innerWidth,
			window.innerHeight
		);
		if (!at) return;
		menuDragSuppressAt = Date.now();
		env.mode.selMenu = { ...env.mode.selMenu, x: at.x, y: at.y };
	}
	function menuDragEnd(): void {
		selMenuDrag = null;
		selMenuDragging = false;
	}
	function noteMenuBtnTouch(event: TouchEvent): void {
		const t = event.changedTouches[0];
		menuBtnTouchStart = t ? { x: t.clientX, y: t.clientY } : null;
		env.pressed();
	}

	// The native selection handles can absorb click, so activate on touchend.
	function touch(run: () => void) {
		return (event: TouchEvent) => {
			const t = event.changedTouches[0];
			const action = menuBtnTouchAction({
				now: Date.now(),
				suppressAt: menuDragSuppressAt,
				start: menuBtnTouchStart,
				end: t ? { x: t.clientX, y: t.clientY } : null
			});
			menuBtnTouchStart = null;
			env.pressed();
			if (action !== "run") return;
			event.preventDefault();
			run();
		};
	}
	return {
		watchIdle,
		fit,
		liftAboveReadings,
		touch,
		get element() {
			return element;
		},
		set element(el: HTMLElement | null) {
			element = el;
		},
		get dragging() {
			return selMenuDragging;
		},
		dragStart: menuDragStart,
		dragMove: menuDragMove,
		dragEnd: menuDragEnd,
		press: noteMenuBtnTouch
	};
}
