import { ui } from "./ui.svelte";
import {
	langMenuAnchorFor,
	LANGUAGE_MENUS,
	menuOrder,
	typeaheadBuffer,
	typeaheadMatch,
	type LangMenuAnchor,
	type LanguageMenu,
	type ReplyLanguage
} from "./languages";

/** One family at a time. The keyboard cursor and fitted position belong
 * to that family and disappear together on close or resize. */
export function createLanguageMenu(env: {
	readonly composer: HTMLElement | undefined;
	pick: (lang: ReplyLanguage) => void;
	dismissToast: () => void;
	tap: () => void;
}) {
	let open = $state<LanguageMenu["id"] | null>(null);
	let anchor = $state<LangMenuAnchor | null>(null);
	let typed = $state<string | null>(null);
	let buffer = { query: "", at: 0 };
	function close() {
		open = null;
		anchor = null;
		typed = null;
		buffer = { query: "", at: 0 };
	}
	function toggle(id: LanguageMenu["id"], button: HTMLElement) {
		env.tap();
		const same = open === id;
		close();
		if (same) return;
		env.dismissToast();
		const r = button.getBoundingClientRect();
		open = id;
		anchor = langMenuAnchorFor({
			btnLeft: r.left,
			btnBottom: r.bottom,
			composerTop:
				env.composer?.getBoundingClientRect().top ?? window.innerHeight,
			viewportWidth: window.innerWidth
		});
	}
	function handleKey(event: KeyboardEvent): boolean {
		if (!open) return false;
		const menu = LANGUAGE_MENUS.find((m) => m.id === open);
		if (!menu || event.metaKey || event.ctrlKey || event.altKey) return false;
		const order = menuOrder(menu);
		const at = order.findIndex((l) => l.code === typed);
		if (event.key === "Enter") {
			const lang = order[at];
			if (!lang) return false;
			env.pick(lang);
			return true;
		}
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			const step = event.key === "ArrowDown" ? 1 : -1;
			const next =
				at < 0
					? step > 0
						? 0
						: order.length - 1
					: (at + step + order.length) % order.length;
			typed = order[next]?.code ?? null;
			return true;
		}
		if (event.key.length === 1 && /\p{L}/u.test(event.key)) {
			buffer = typeaheadBuffer(buffer, event.key, Date.now());
			const hit = typeaheadMatch(order, buffer.query, (lang) => ui(lang.name));
			if (hit !== null) typed = order[hit]?.code ?? null;
			return true;
		}
		return false;
	}

	return {
		get open() {
			return open;
		},
		get anchor() {
			return anchor;
		},
		get typed() {
			return typed;
		},
		close,
		toggle,
		handleKey,
		watch(signal: AbortSignal) {
			window.addEventListener("resize", close, { signal });
		}
	};
}
