import type { BrowserPane } from "./browser-pane.svelte";
import { windowsBrowserShortcut } from "./browser";
import { currentPlatform } from "./platform";
import { tauriBackendAvailable } from "./secrets";

const BROWSER_FLOATERS =
	".sel-menu, .ann-pop, .lang-list, [role='menu'], [role='listbox'], [role='dialog'], [role='alertdialog'], [role='tooltip']";
function browserCovered(): boolean {
	const pane = document.querySelector("aside.browser");
	if (!pane) return false;
	const p = pane.getBoundingClientRect();
	// Expanded, the pane sits over the chat (z-index 45): only what's
	// stacked above it reaches the page.
	const expanded = pane.classList.contains("expanded");
	const above = (el: Element): boolean => {
		for (let at: Element | null = el; at; at = at.parentElement) {
			const z = Number.parseInt(getComputedStyle(at).zIndex, 10);
			if (Number.isFinite(z)) return z > 45;
		}
		return false;
	};
	return [...document.querySelectorAll(BROWSER_FLOATERS)].some((el) => {
		if (pane.contains(el)) return false;
		// Faded out or hidden (a tooltip at rest) covers nothing.
		if (
			!el.checkVisibility({
				opacityProperty: true,
				visibilityProperty: true
			})
		)
			return false;
		const r = el.getBoundingClientRect();
		return (
			r.width > 0 &&
			r.height > 0 &&
			r.right > p.left &&
			r.left < p.right &&
			r.bottom > p.top &&
			r.top < p.bottom &&
			(!expanded || above(el))
		);
	});
}

/** The native browser page sits above the chat's HTML. Mirror focus and
 * menus between the two views, and hide the page behind floating cards. */
export function createBrowserHost(
	browser: BrowserPane,
	annotate: () => Promise<void>
) {
	let paneFocus = $state(false);
	let covered = $state(false);

	/** The browser pane's menu items (menu.rs; docs/design/browser-pane.md). */
	function menu(action: string): void {
		if (!browser.available) return;
		if (action === "browser-toggle") browser.toggle();
		else if (action === "browser-new-tab") browser.newTab();
		else if (!browser.open) return;
		else if (action === "browser-close-tab") browser.closeTab();
		else if (action === "browser-location") browser.locate++;
		else if (action === "browser-expand")
			browser.setExpanded(!browser.expanded);
		else if (action === "browser-back") browser.back();
		else if (action === "browser-forward") browser.forward();
		else if (action === "browser-reload") browser.reload();
		else if (action === "browser-next-tab") browser.step(1);
		else if (action === "browser-prev-tab") browser.step(-1);
		else if (action === "browser-find") browser.finding++;
		else if (action === "browser-actual-size") browser.zoom(null);
		else if (action === "browser-annotate") void annotate();
	}

	function keydown(event: KeyboardEvent): boolean {
		const action = windowsBrowserShortcut(event, {
			available: browser.available,
			windows: browser.available && currentPlatform().isWindows,
			open: browser.open,
			focused: paneFocus
		});
		if (!action) return false;
		event.preventDefault();
		event.stopPropagation();
		menu(action);
		return true;
	}

	function syncMenu() {
		if (!tauriBackendAvailable()) return;
		const open = browser.available && browser.open;
		const page = browser.focused;
		const pane = paneFocus;
		void import("@tauri-apps/api/core")
			.then(({ invoke }) => invoke("browser_menu", { open, page, pane }))
			.catch(() => {});
	}

	// On phones the native pane is unavailable, but article links must
	// still open externally so they cannot replace the app's WebView.
	function openLink(event: MouseEvent) {
		if (event.button !== 0 || !(event.target instanceof Element)) return;
		const link = event.target.closest("a[href]");
		if (
			!(link instanceof HTMLAnchorElement) ||
			!link.closest("article") ||
			!/^https?:/i.test(link.href)
		)
			return;
		event.preventDefault();
		if (browser.available && browser.open) {
			browser.newTab(link.href, { after: browser.active ?? undefined });
		} else {
			void import("@tauri-apps/api/core")
				.then(({ invoke }) =>
					invoke("plugin:opener|open_url", { url: link.href, with: null })
				)
				.catch(() => {});
		}
	}

	function mount(signal: AbortSignal) {
		if (!tauriBackendAvailable()) return;
		document.addEventListener("click", openLink, { capture: true, signal });
		if (!browser.available) return;
		void browser.start(signal).catch(() => {});
		const update = () => {
			paneFocus = !!document.activeElement?.closest("aside.browser");
		};
		let focusTimer: ReturnType<typeof setTimeout>;
		document.addEventListener("focusin", update, { signal });
		document.addEventListener(
			"focusout",
			() => {
				clearTimeout(focusTimer);
				focusTimer = setTimeout(update, 0);
			},
			{ signal }
		);

		// A child page takes focus when the host document loses it but
		// the desktop window stays focused. A late check cannot win it back.
		let revision = 0;
		let blurTimer: ReturnType<typeof setTimeout>;
		window.addEventListener(
			"blur",
			() => {
				if (!browser.open) return;
				const turn = ++revision;
				clearTimeout(blurTimer);
				blurTimer = setTimeout(() => {
					void import("@tauri-apps/api/window")
						.then(({ getCurrentWindow }) => getCurrentWindow().isFocused())
						.then((focused) => {
							if (
								turn === revision &&
								focused &&
								browser.open &&
								!document.hasFocus()
							)
								browser.focused = true;
						})
						.catch(() => {});
				}, 0);
			},
			{ signal }
		);
		window.addEventListener(
			"focus",
			() => {
				revision++;
				browser.focused = false;
			},
			{ signal }
		);

		let frame = 0;
		const observer = new MutationObserver(() => {
			if (!browser.open || frame) return;
			frame = requestAnimationFrame(() => {
				frame = 0;
				covered = browser.open && browserCovered();
			});
		});
		observer.observe(document.body, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ["class", "style", "hidden", "open"]
		});
		signal.addEventListener(
			"abort",
			() => {
				revision++;
				clearTimeout(focusTimer);
				clearTimeout(blurTimer);
				observer.disconnect();
				cancelAnimationFrame(frame);
			},
			{ once: true }
		);

		// Returning from the native page refreshes its temporary snapshot.
		let pointerAway = false;
		document.addEventListener(
			"mouseout",
			(event) => {
				if (!event.relatedTarget) pointerAway = true;
			},
			{ signal }
		);
		document.addEventListener(
			"mousemove",
			() => {
				if (!pointerAway) return;
				pointerAway = false;
				if (browser.open) void browser.snap();
			},
			{ passive: true, signal }
		);
	}

	return {
		mount,
		menu,
		keydown,
		syncMenu,
		get covered() {
			return covered;
		}
	};
}
