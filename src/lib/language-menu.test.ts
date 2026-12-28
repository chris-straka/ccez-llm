// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { createLanguageMenu } from "./language-menu.svelte";
import { LANGUAGE_MENUS, menuOrder } from "./languages";

function setup() {
	const button = document.createElement("button");
	const pick = vi.fn();
	const menu = createLanguageMenu({
		composer: undefined,
		tap: vi.fn(),
		dismissToast: vi.fn(),
		pick
	});
	const key = (key: string, ctrlKey = false) =>
		menu.handleKey(new KeyboardEvent("keydown", { key, ctrlKey }));
	menu.toggle("europe", button);
	return { menu, key, pick, button };
}

it("wraps in display order and picks the highlighted language", () => {
	const { menu, key, pick } = setup();
	const order = menuOrder(LANGUAGE_MENUS.find((m) => m.id === "europe")!);
	expect(key("Enter")).toBe(false);
	key("ArrowUp");
	expect(menu.typed).toBe(order.at(-1)?.code);
	key("ArrowDown");
	key("Enter");
	expect(pick).toHaveBeenCalledExactlyOnceWith(order[0]);
});
it("leaves modifier keys alone and resets typing when changing family", () => {
	const { menu, key, button } = setup();
	expect(key("f", true)).toBe(false);
	key("f");
	key("r");
	expect(menu.typed).toBe("fr");
	menu.toggle("asia", button);
	expect(menu.typed).toBeNull();
	key("j");
	expect(menu.typed).toBe("ja");
});
it("drops stale geometry on resize until the page closes", () => {
	const { menu, button } = setup();
	const page = new AbortController();
	menu.watch(page.signal);
	expect(menu.anchor).not.toBeNull();
	window.dispatchEvent(new Event("resize"));
	expect(menu.open).toBeNull();
	expect(menu.anchor).toBeNull();
	page.abort();
	menu.toggle("asia", button);
	window.dispatchEvent(new Event("resize"));
	expect(menu.open).toBe("asia");
});
