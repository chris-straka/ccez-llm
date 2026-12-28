// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newChatMsgId } from "./chat";
import { createQuoteNavigation } from "./quote-navigation";

function setup() {
	const box = document.createElement("section");
	box.className = "messages";
	box.innerHTML =
		'<article id="msg-0"><p class="rendered">first second</p></article>';
	const prompt = document.createElement("div");
	prompt.className = "prompt";
	const panel = document.createElement("div");
	panel.className = "ann-wrap";
	const review = document.createElement("div");
	review.className = "review";
	panel.append(review);
	document.body.append(box, prompt, panel);
	box.getBoundingClientRect = () => new DOMRect(0, 0, 500, 600);
	prompt.getBoundingClientRect = () => new DOMRect(0, 500, 500, 100);
	review.getBoundingClientRect = () => new DOMRect(0, 450, 500, 50);
	const scrollBy = vi.fn();
	box.scrollBy = scrollBy;
	const pulse = vi.fn();
	const navigation = createQuoteNavigation({
		indexOf: () => 0,
		reviewOpen: () => true,
		pulse,
		hoverBadge: vi.fn()
	});
	return { navigation, pulse, scrollBy };
}

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.useRealTimers();
	document.body.replaceChildren();
});

describe("quote navigation", () => {
	it("scrolls only when the composer or review would cover the quote", () => {
		const { navigation, scrollBy } = setup();
		navigation.reveal(new DOMRect(0, 400, 80, 20));
		expect(scrollBy).not.toHaveBeenCalled();
		navigation.reveal(new DOMRect(0, 445, 80, 20));
		expect(scrollBy).toHaveBeenCalledExactlyOnceWith({
			top: 445 - (600 - 100 - 50 - 16) * 0.3,
			behavior: "smooth"
		});
	});

	it("falls back to the message when the words are folded away", () => {
		const { navigation, pulse } = setup();
		const article = document.querySelector("article");
		if (!article) throw new Error("Missing message");
		const center = vi.fn();
		article.scrollIntoView = center;
		navigation.jump(newChatMsgId(), "missing");
		expect(center).toHaveBeenCalledWith({
			block: "center",
			behavior: "smooth"
		});
		expect(pulse).toHaveBeenCalledWith(0);
	});

	it("replaces a pending jump and releases the highlight on teardown", () => {
		const { navigation } = setup();
		const text = document.querySelector(".rendered")?.firstChild;
		if (!text) throw new Error("Missing text");
		const locate = (start: number, end: number) => {
			const range = document.createRange();
			range.setStart(text, start);
			range.setEnd(text, end);
			range.getBoundingClientRect = () => new DOMRect(0, 800, 80, 20);
			return range;
		};
		const old = vi.fn(() => locate(0, 5));
		navigation.flash(old);
		navigation.flash(() => locate(6, 12));
		window.dispatchEvent(new Event("scroll"));
		vi.advanceTimersByTime(149);
		expect(document.querySelector("mark")).toBeNull();
		vi.advanceTimersByTime(1);
		expect(document.querySelector("mark")?.textContent).toBe("second");
		expect(old).toHaveBeenCalledOnce();
		navigation.destroy();
		expect(document.querySelector("mark")).toBeNull();
		expect(document.querySelector(".rendered")?.textContent).toBe(
			"first second"
		);
		expect(vi.getTimerCount()).toBe(0);
	});
});
