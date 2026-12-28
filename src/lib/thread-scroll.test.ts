// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newChatId } from "./chat";
import { CHAT_SCROLL_KEY, parseChatScrolls } from "./chat-scroll";
import { createThreadScroll } from "./thread-scroll.svelte";

function setup() {
	const box = document.createElement("section");
	document.body.append(box);
	Object.defineProperties(box, {
		clientHeight: { value: 400 },
		scrollHeight: { value: 1000 }
	});
	const scrollTo = vi.fn(({ top }: ScrollToOptions) => {
		if (top !== undefined) box.scrollTop = Math.min(600, top);
	});
	Object.defineProperty(box, "scrollTo", { value: scrollTo });
	const activeId = newChatId();
	const env = {
		activeId,
		chatIds: [activeId],
		box,
		previewing: false,
		fontScale: 1
	};
	const scroll = createThreadScroll(env);
	return { scroll, env, box, scrollTo };
}
beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	document.body.replaceChildren();
	localStorage.removeItem(CHAT_SCROLL_KEY);
});

describe("thread scroll", () => {
	it("restores a saved reading position after a preview and clears it on deletion", () => {
		const { scroll, env, box } = setup();
		box.scrollTop = 180;
		scroll.save();
		env.previewing = true;
		box.scrollTop = 0;
		scroll.save();
		env.previewing = false;
		scroll.endPreview();
		expect(box.scrollTop).toBe(180);
		scroll.forget(env.activeId);
		box.scrollTop = 0;
		scroll.endPreview();
		expect(box.scrollTop).toBe(0);
	});

	it("keeps the first visible message at the same offset when earlier messages grow", () => {
		const { scroll, box } = setup();
		const message = document.createElement("article");
		message.id = "msg-0";
		box.append(message);
		let top = -60;
		vi.spyOn(message, "getBoundingClientRect").mockImplementation(
			() => new DOMRect(0, top, 300, 200)
		);
		box.scrollTop = 150;
		scroll.onScroll(vi.fn());
		top += 45;
		scroll.maintainPosition();
		expect(box.scrollTop).toBe(195);
		scroll.destroy();
	});

	it("follows stream growth only while pinned and leaves a held finger in control", () => {
		const { scroll, box, scrollTo } = setup();
		box.scrollTop = 600;
		scroll.onScroll(vi.fn());
		scroll.followStream(10);
		expect(scrollTo).toHaveBeenCalledExactlyOnceWith({
			top: 1000,
			behavior: "instant"
		});
		scroll.freeze();
		scrollTo.mockClear();
		scroll.followStream(20);
		box.scrollTop = 300;
		scroll.release();
		scroll.followStream(30);
		expect(scrollTo).not.toHaveBeenCalled();
		expect(scroll.stuck).toBe(false);
		scroll.destroy();
	});

	it("saves the latest position once on scroll rest and cancels pending work on teardown", () => {
		const { scroll, env, box } = setup();
		const onRest = vi.fn();
		scroll.onScroll(onRest);
		box.scrollTop = 288;
		scroll.onScroll(onRest);
		vi.advanceTimersByTime(120);
		expect(onRest).toHaveBeenCalledOnce();
		expect(
			parseChatScrolls(localStorage.getItem(CHAT_SCROLL_KEY), env.chatIds).get(
				env.activeId
			)?.top
		).toBe(288);
		scroll.onScroll(onRest);
		scroll.destroy();
		vi.advanceTimersByTime(500);
		expect(onRest).toHaveBeenCalledOnce();
	});
	it("ignores a superseded key frame and releases only the matching key", () => {
		const { scroll, box } = setup();
		const frames: FrameRequestCallback[] = [];
		vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) =>
			frames.push(run)
		);
		vi.stubGlobal("cancelAnimationFrame", vi.fn());
		const by = vi.fn();
		box.scrollBy = by;
		scroll.keys.start("k", -100, -50);
		scroll.keys.start("j", 100, 50);
		frames[0]?.(performance.now() + 16);
		expect(box.scrollTop).toBe(0);
		expect(frames).toHaveLength(2);
		scroll.keys.release(new KeyboardEvent("keyup", { key: "k" }));
		expect(box.style.scrollBehavior).toBe("auto");
		scroll.keys.release(new KeyboardEvent("keyup", { key: "j" }));
		expect(box.style.scrollBehavior).toBe("");
		expect(by).toHaveBeenCalledExactlyOnceWith({ top: 50, behavior: "smooth" });
	});
});
