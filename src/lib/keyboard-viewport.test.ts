// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watchKeyboardViewport } from "./keyboard-viewport";

function setup(phone = true) {
	const viewport = Object.assign(new EventTarget(), { height: 900 });
	vi.stubGlobal("visualViewport", viewport);
	vi.stubGlobal("innerHeight", 900);
	const root = document.createElement("main");
	const onSettled = vi.fn();
	const stop = watchKeyboardViewport({
		phoneRoot: () => (phone ? root : undefined),
		onSettled
	});
	const resize = (height: number, event = "resize") => {
		viewport.height = height;
		viewport.dispatchEvent(new Event(event));
	};
	return { root, resize, stop, onSettled };
}

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe("keyboard viewport", () => {
	it("waits for stable geometry to pin, tracks movement and releases immediately on close", () => {
		const { root, resize, onSettled, stop } = setup();
		resize(720);
		vi.advanceTimersByTime(200);
		resize(600);
		vi.advanceTimersByTime(200);
		expect(root.style.height).toBe("");
		vi.advanceTimersByTime(50);
		expect(root.style.height).toBe("600px");
		expect(root.style.getPropertyValue("--kb-height")).toBe("300px");
		expect(onSettled).toHaveBeenCalledOnce();
		resize(620, "scroll");
		expect(root.style.height).toBe("620px");
		resize(900);
		expect(root.style.height).toBe("");
		expect(root.style.getPropertyValue("--kb-height")).toBe("0px");
		stop();
	});
	it("lets native layout resizing handle the keyboard when both viewports shrink", () => {
		const { root, resize, onSettled, stop } = setup();
		vi.stubGlobal("innerHeight", 700);
		resize(550);
		vi.advanceTimersByTime(250);
		expect(onSettled).toHaveBeenCalledOnce();
		expect(root.style.height).toBe("");
		stop();
	});
	it("remeasures desktop editors without changing height and cancels pending work on teardown", () => {
		const { root, resize, onSettled, stop } = setup(false);
		resize(500);
		vi.advanceTimersByTime(250);
		expect(root.style.height).toBe("");
		resize(550);
		stop();
		resize(600, "scroll");
		resize(650);
		vi.advanceTimersByTime(500);
		expect(onSettled).toHaveBeenCalledOnce();
	});
});
