// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { newChatMsgId } from "./chat";
import { furiganaHtml } from "./furigana";
import { rangeForQuote, selectedQuoteStart } from "./reading-panel-layout";
import { createReadingPanels } from "./reading-panels.svelte";

vi.mock("./furigana", () => ({ furiganaHtml: vi.fn() }));

const messageId = newChatMsgId();
const messages = [{ id: messageId }];
const korean = { messageId, quote: "漢字", context: "한국어로 漢字를 읽다." };

function select(quote: string, occurrence = 0) {
	const range = rangeForQuote(messages, messageId, quote, occurrence);
	if (!range) throw new Error("Missing quote");
	Object.defineProperty(range, "getBoundingClientRect", {
		value: () => new DOMRect(100, 100, 50, 18)
	});
	window.getSelection()?.removeAllRanges();
	window.getSelection()?.addRange(range);
	return range;
}

function setup(quote = korean) {
	let current: typeof quote | null = quote;
	select(quote.quote);
	const panels = createReadingPanels({
		currentQuote: () => current,
		messages: () => messages,
		replyCode: () => null,
		refocus: vi.fn()
	});
	return {
		panels,
		change: (next: typeof quote | null) => {
			current = next;
			window.getSelection()?.removeAllRanges();
			if (next) select(next.quote);
			panels.selectionChanged();
		}
	};
}

beforeEach(() => {
	document.body.innerHTML =
		'<article id="msg-0"><div class="rendered"><p>漢字と<strong>漢</strong>字</p></div></article>';
	vi.stubGlobal("requestAnimationFrame", () => 1);
});

afterEach(() => {
	window.getSelection()?.removeAllRanges();
	document.body.replaceChildren();
	vi.unstubAllGlobals();
});

describe("reading anchors", () => {
	it("finds the selected occurrence even across formatting boundaries", () => {
		const range = select("漢字", 1);
		expect(range.toString()).toBe("漢字");
		expect(range.startContainer.parentElement?.tagName).toBe("STRONG");
		expect(selectedQuoteStart("漢字と漢字", "漢字")).toBe(3);
	});
	it("does not measure a different message or text that has been edited away", () => {
		expect(rangeForQuote(messages, newChatMsgId(), "漢字")).toBeNull();
		expect(rangeForQuote(messages, messageId, "東京")).toBeNull();
	});
});

describe("selection readings", () => {
	it("keeps pinned readings through focus loss but dismisses them on a different message", async () => {
		const { panels, change } = setup();
		expect(await panels.show(korean, true)).toBe("한자");
		change(null);
		expect(panels.pinyin?.html).toBe("한자");
		change({ ...korean, messageId: newChatMsgId() });
		expect(panels.pinyin).toBeNull();
	});

	it("clears a temporary reading when its selection collapses", async () => {
		const { panels, change } = setup();
		await panels.show(korean);
		expect(panels.pinyin?.html).toBe("한자");
		change(null);
		expect(panels.pinyin).toBeNull();
	});

	it("discards a late Japanese reading after the highlight moves", async () => {
		const japanese = { messageId, quote: "漢字", context: "漢字と漢字" };
		const { panels, change } = setup(japanese);
		vi.mocked(furiganaHtml).mockResolvedValueOnce(
			"<ruby>漢字<rt>かんじ</rt></ruby>と漢字"
		);
		const reading = panels.showFurigana(japanese);
		expect(panels.pinyin?.html).toBe("…");
		change({ ...japanese, quote: "と" });
		expect(await reading).toBeNull();
		expect(panels.pinyin).toBeNull();
		expect(panels.furigana).toBeNull();
	});
});
