import { tick } from "svelte";
import { closestFromTarget } from "./events";
import {
	isAndroidUserAgent,
	isIOSUserAgent,
	isCoarsePointer,
	isTouchTablet
} from "./platform";

/** Desktop-mode Safari reports a Macintosh user agent on iPad. Touch
 * hardware can opt into the phone layout independently of the OS. */
export function configureMobileLayout(): { touch: boolean; ios: boolean } {
	const ua = navigator.userAgent;
	const android = isAndroidUserAgent(ua);
	const ios = isIOSUserAgent(ua);
	const touch =
		android ||
		ios ||
		isTouchTablet({
			ua,
			coarse: isCoarsePointer((q) => window.matchMedia(q)),
			maxTouchPoints: navigator.maxTouchPoints ?? 0,
			smallestScreenDim: Math.min(
				window.screen?.width ?? 0,
				window.screen?.height ?? 0
			)
		});
	if (touch) {
		// The native manifest already pins portrait. Browsers can require fullscreen.
		try {
			void window.screen.orientation?.lock?.("portrait").catch(() => {});
		} catch {
			// Some WebViews throw synchronously for an unsupported lock.
		}
	}
	if (android) {
		// Only Chromium understands this key. Pinches in the Android WebView
		// adjust text size in the app, leaving page zoom fixed.
		const meta = document.querySelector('meta[name="viewport"]');
		const content = meta?.getAttribute("content") ?? "";
		if (meta && !content.includes("interactive-widget")) {
			meta.setAttribute(
				"content",
				`${content}, maximum-scale=1, user-scalable=no, interactive-widget=resizes-content`
			);
		}
	}
	return { touch, ios };
}

interface Press {
	box: HTMLElement;
	top: number;
	x: number;
	y: number;
}

/**
 * A phone WebView can pan the whole page on focus even if the composer
 * was already visible. Capture before focus, then undo that pan only
 * when the field fits. Leave the browser free to reveal a hidden field.
 */
export function watchComposerFocus(
	signal: AbortSignal,
	env: {
		touch: boolean;
		readonly thread: HTMLElement | undefined;
		edit: () => void;
	}
): void {
	let press: Press | null = null;
	function remember(event: PointerEvent) {
		const box = env.thread;
		press =
			event.button === 0 && box && closestFromTarget(event.target, ".prompt")
				? { box, top: box.scrollTop, x: window.scrollX, y: window.scrollY }
				: null;
	}
	function focus(event: FocusEvent) {
		const field = closestFromTarget(event.target, ".ta-input");
		if (!field) return;
		env.edit();
		const saved = press;
		if (!saved || !field.closest(".prompt")) return;
		void tick().then(() => {
			// Another press, remount, or thread switch supersedes this pan.
			if (signal.aborted || saved !== press) return;
			press = null;
			const viewport = window.visualViewport;
			if (!viewport || env.thread !== saved.box || !field.isConnected) return;
			const r = field.getBoundingClientRect();
			if (
				r.top < 0 ||
				r.left < 0 ||
				r.bottom > viewport.height ||
				r.right > viewport.width
			)
				return;
			if (window.scrollX !== saved.x || window.scrollY !== saved.y)
				window.scrollTo(saved.x, saved.y);
			if (saved.box.scrollTop !== saved.top) saved.box.scrollTop = saved.top;
		});
	}
	window.addEventListener("focusin", focus, { signal });
	if (env.touch)
		window.addEventListener("pointerdown", remember, { capture: true, signal });
}
