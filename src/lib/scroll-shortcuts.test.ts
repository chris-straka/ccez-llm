// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createScrollShortcuts } from "./scroll-shortcuts";
import { SCROLLKEY_LINE_PX, SCROLLKEY_SKIP_PX } from "./scrollkeys";

function setup() {
	const motion = {
		by: vi.fn(),
		start: vi.fn(),
		stop: vi.fn(),
		release: vi.fn(),
		top: vi.fn(),
		bottom: vi.fn(),
		edge: vi.fn()
	};
	const box = document.createElement("section");
	Object.defineProperty(box, "clientHeight", { value: 501 });
	const handle = createScrollShortcuts(motion, { box, fontScale: 2 });
	const state: Parameters<typeof handle>[1] = {
		inEditor: false,
		inSidebar: false,
		inScrollMode: false,
		scrollFromPrompt: false,
		phone: false,
		shortcutsOpen: false,
		sheetOpen: false,
		settingsOpen: false,
		settingsEl: undefined,
		searchOpen: false,
		inspectOpen: false,
		findOpen: false,
		selectedIndex: 1,
		hoveredIndex: -1,
		visibleCount: 4,
		newestIndex: 3
	};
	function press(
		key: string,
		init: KeyboardEventInit = {},
		target: Element = document.body
	) {
		const event = new KeyboardEvent("keydown", {
			key,
			cancelable: true,
			...init
		});
		target.dispatchEvent(event);
		const destination = handle(event, state);
		return { destination, prevented: event.defaultPrevented };
	}
	return { state, motion, press };
}
afterEach(() => {
	vi.useRealTimers();
});

describe("scroll shortcut routing", () => {
	it("distinguishes a free scroll from a selected-message jump for gg", () => {
		vi.useFakeTimers();
		const { state, motion, press } = setup();
		expect(press("g").prevented).toBe(true);
		press("g");
		expect(motion.top).toHaveBeenCalledOnce();
		state.inScrollMode = true;
		expect(press("g").prevented).toBe(false);
		expect(press("g").destination).toEqual({ index: 0, pulse: true });
		expect(press("k").destination).toEqual({ index: 0, pulse: false });
		state.selectedIndex = 3;
		expect(press("j").destination).toBe("enter-edit");
	});
	it("expires an unfinished prefix and keeps it local to one viewport", () => {
		vi.useFakeTimers();
		const first = setup(),
			second = setup();
		first.press("g");
		second.press("g");
		vi.advanceTimersByTime(5000);
		first.press("g");
		expect(first.motion.top).not.toHaveBeenCalled();
		expect(second.motion.top).not.toHaveBeenCalled();
	});
	it("preserves focus on Ctrl+G according to how scroll mode was entered", () => {
		const { state, press } = setup();
		expect(press("g", { ctrlKey: true }).destination).toBe("enter-scroll");
		state.inScrollMode = true;
		expect(press("g", { ctrlKey: true }).destination).toBe("exit-scroll");
		state.scrollFromPrompt = true;
		expect(press("g", { ctrlKey: true }).destination).toBe("enter-edit");
	});
	it("scrolls the open settings panel and leaves its input alone", () => {
		const { state, motion, press } = setup();
		state.settingsEl = document.createElement("section");
		const scrollBy = vi.fn();
		state.settingsEl.scrollBy = scrollBy;
		state.settingsOpen = true;
		expect(press("j").prevented).toBe(true);
		expect(press("k", {}, document.createElement("input")).prevented).toBe(
			false
		);
		expect(scrollBy).toHaveBeenCalledExactlyOnceWith({
			top: SCROLLKEY_LINE_PX,
			behavior: "smooth"
		});
		expect(motion.start).not.toHaveBeenCalled();
	});
	it.each([false, true])(
		"scales a tap once, keeps the glide on repeat and uses the viewport for Ctrl+D (selected %s)",
		(selected) => {
			const { state, press, motion } = setup();
			state.inScrollMode = selected;
			press("d");
			press("d", { repeat: true });
			expect(motion.start).toHaveBeenCalledExactlyOnceWith(
				"d",
				expect.any(Number),
				2 * SCROLLKEY_SKIP_PX
			);
			press("d", { ctrlKey: true });
			expect(motion.by).toHaveBeenCalledExactlyOnceWith(250);
		}
	);
	it("routes empty-chat Enter to the composer while leaving native activations alone", () => {
		const { state, press } = setup();
		state.visibleCount = 0;
		expect(press("Enter", {}, document.createElement("button")).prevented).toBe(
			false
		);
		expect(press("Enter").destination).toBe("enter-edit");
		state.findOpen = true;
		expect(press("Enter").prevented).toBe(false);
	});
});
