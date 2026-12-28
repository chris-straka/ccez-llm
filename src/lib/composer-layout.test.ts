// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { createComposerLayout } from "./composer-layout";

afterEach(() => vi.unstubAllGlobals());

it("reserves space for a growing draft without pulling a reader away from older messages", () => {
	const main = document.createElement("main");
	const box = document.createElement("section");
	const card = document.createElement("div");
	card.className = "prompt";
	main.append(box, card);
	let height = 50;
	vi.spyOn(card, "getBoundingClientRect").mockImplementation(
		() => new DOMRect(0, 0, 300, height)
	);
	Object.defineProperties(box, {
		scrollHeight: { value: 900 },
		clientHeight: { value: 400 }
	});
	const scrollTo = vi.fn();
	box.scrollTo = scrollTo;
	const disconnect = vi.fn();
	let resize: () => void = () => {};
	vi.stubGlobal(
		"ResizeObserver",
		class {
			constructor(sync: () => void) {
				resize = sync;
			}
			observe() {}
			disconnect = disconnect;
		}
	);
	const env = {
		emptyChat: false,
		welcome: false,
		phone: false,
		holding: false
	};
	const stop = createComposerLayout(env).observe(card, box);
	expect(box.style.paddingBottom).toBe("104px");
	height += 35;
	resize();
	expect(box.style.paddingBottom).toBe("139px");
	expect(scrollTo).not.toHaveBeenCalled();
	box.scrollTop = 425;
	height += 20;
	resize();
	expect(scrollTo).toHaveBeenCalledExactlyOnceWith({
		top: 900,
		behavior: "instant"
	});
	env.holding = true;
	height += 20;
	resize();
	expect(scrollTo).toHaveBeenCalledTimes(1);
	stop?.();
	expect(disconnect).toHaveBeenCalledOnce();
});
