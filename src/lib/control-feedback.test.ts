// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { watchControlHaptics, watchFadingScrollbars } from "./control-feedback";
import { AMBIENT_GAP_MS, STEP_GAP_MS } from "./uiHaptics";

let page: AbortController;
beforeEach(() => {
	page = new AbortController();
	vi.useFakeTimers();
});
afterEach(() => {
	page.abort();
	document.body.replaceChildren();
	vi.useRealTimers();
});

it("defers captured taps until after the control has handled its own click", () => {
	const beat = vi.fn();
	watchControlHaptics(page.signal, beat);
	const button = document.body.appendChild(document.createElement("button"));
	const icon = button.appendChild(document.createElement("span"));
	button.onclick = (event) => event.stopPropagation();
	icon.click();
	expect(beat).not.toHaveBeenCalled();
	vi.runAllTimers();
	expect(beat).toHaveBeenCalledExactlyOnceWith("tap", AMBIENT_GAP_MS);
	button.disabled = true;
	icon.dispatchEvent(new MouseEvent("click", { bubbles: true }));
	vi.runAllTimers();
	expect(beat).toHaveBeenCalledOnce();
});

it("handles sliders immediately and suppresses a queued tap after unmount", () => {
	const beat = vi.fn();
	watchControlHaptics(page.signal, beat);
	const input = document.body.appendChild(document.createElement("input"));
	input.dispatchEvent(new Event("input", { bubbles: true }));
	input.type = "range";
	input.dispatchEvent(new Event("input", { bubbles: true }));
	document.body.appendChild(document.createElement("button")).click();
	page.abort();
	vi.runAllTimers();
	expect(beat).toHaveBeenCalledExactlyOnceWith("step", STEP_GAP_MS);
});

it("resets each pane's own scroll timer, skips the thread and clears pending fades", () => {
	function pane() {
		const el = document.body.appendChild(document.createElement("div"));
		el.dataset.fadeScroll = "";
		return el;
	}
	const thread = pane(),
		first = pane(),
		second = pane();
	watchFadingScrollbars(page.signal, () => thread);
	for (const el of [thread, first, second])
		el.dispatchEvent(new Event("scroll"));
	expect(thread.classList.contains("scrolling")).toBe(false);
	expect(second.classList.contains("scrolling")).toBe(true);
	vi.advanceTimersByTime(90);
	first.dispatchEvent(new Event("scroll"));
	vi.advanceTimersByTime(30);
	expect(first.classList.contains("scrolling")).toBe(true);
	expect(second.classList.contains("scrolling")).toBe(false);
	page.abort();
	expect(first.classList.contains("scrolling")).toBe(false);
	expect(vi.getTimerCount()).toBe(0);
});
