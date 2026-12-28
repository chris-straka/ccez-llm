// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { newChatMsgId, type ChatMsg } from "./chat";
import { newAnnotationId, type Annotation } from "./annotations";
import { createPointerSpeech } from "./pointer-speech";
import * as hit from "./word-at-point";

function setup() {
	document.body.innerHTML = `<textarea></textarea><main class="messages"><article id="msg-0"><div class="rendered">
 <p>Bonjour Marie.</p><div class="ccez-code"><button data-code-run>Run</button></div>
 <div class="ccez-math" data-math-index="1"><button class="ccez-math-copy">Copy</button></div>
 </div></article></main><div class="ann-answer-body"><span lang="de">Wort</span></div>`;
	const msg: ChatMsg = {
		id: newChatMsgId(),
		role: "assistant",
		content: "Bonjour Marie.",
		usage: null,
		error: null
	};
	const quote = { messageId: msg.id, context: msg.content, quote: "Bonjour" };
	const currentQuote = vi.fn<
		Parameters<typeof createPointerSpeech>[0]["mode"]["currentQuote"]
	>(() => null);
	const speakQuote = vi.fn(async () => {});
	const host = {
		phone: false,
		readerEnabled: false,
		messages: [msg],
		visibleMessages: [msg],
		answer: undefined as Annotation | undefined,
		mode: { currentQuote, placeSelMenu: vi.fn() },
		readings: { show: vi.fn(async () => null), language: vi.fn(() => null) },
		voice: { messageSpeakable: () => true, speakQuote },
		openReader: vi.fn(),
		markTouch: vi.fn(),
		deny: vi.fn()
	};
	const speech = createPointerSpeech(host);
	function press(selector: string, prior = "") {
		const target = document.querySelector(selector)!;
		target.addEventListener(
			"contextmenu",
			(event) => speech.contextMenu(event as MouseEvent, prior),
			{ once: true }
		);
		const event = new MouseEvent("contextmenu", {
			cancelable: true,
			clientX: 25,
			clientY: 48
		});
		target.dispatchEvent(event);
		return event;
	}
	return { msg, quote, currentQuote, host, speakQuote, press };
}
afterEach(() => {
	document.body.replaceChildren();
	vi.restoreAllMocks();
});

it("preserves native field menus and toggles code and display math without speaking or folding on a control", () => {
	const { press, speakQuote } = setup();
	expect(press("textarea").defaultPrevented).toBe(false);
	for (const selector of [".ccez-code", ".ccez-math"]) {
		const block = document.querySelector(selector)!;
		expect(press(selector).defaultPrevented).toBe(true);
		expect(block.getAttribute("data-folded")).toBe("1");
		press(selector + " button");
		expect(block.getAttribute("data-folded")).toBe("1");
		press(selector);
		expect(block.hasAttribute("data-folded")).toBe(false);
	}
	expect(speakQuote).not.toHaveBeenCalled();
});

it("opens a phone selection menu without speech", () => {
	const { host, press, currentQuote, quote, speakQuote } = setup();
	host.phone = true;
	currentQuote.mockReturnValue(quote);
	expect(press("p").defaultPrevented).toBe(true);
	expect(host.mode.placeSelMenu).toHaveBeenCalledExactlyOnceWith(25, 48);
	expect(host.markTouch).toHaveBeenCalledOnce();
	expect(speakQuote).not.toHaveBeenCalled();
});

it("reads a card word with the language on the tagged part of the answer", () => {
	const { host, press, msg, speakQuote } = setup();
	host.answer = {
		id: newAnnotationId(),
		quote: "Bonjour",
		messageId: msg.id,
		comment: ""
	};
	vi.spyOn(hit, "wordUnderCursor").mockReturnValue("Wort");
	press("[lang]");
	expect(speakQuote).toHaveBeenCalledExactlyOnceWith(
		"Wort",
		msg.id,
		false,
		"Wort",
		"de"
	);
});

it("reads the clicked word when WebKit extended an earlier selection under the pointer", () => {
	const { press, currentQuote, quote, speakQuote, msg } = setup();
	currentQuote
		.mockReturnValueOnce({ ...quote, quote: "Bonjour Marie" })
		.mockReturnValue(null);
	vi.spyOn(hit, "selectionHitsPoint").mockReturnValue(true);
	vi.spyOn(hit, "wordUnderCursor").mockReturnValue("Marie");
	vi.spyOn(hit, "cjkWordRangeAtPoint").mockReturnValue(null);
	press("p", "Bonjour");
	expect(speakQuote).toHaveBeenCalledExactlyOnceWith(
		"Marie",
		msg.id,
		false,
		msg.content
	);
});

it("waits for an intentional selection's reading before speaking", async () => {
	const { press, currentQuote, quote, speakQuote, host } = setup();
	currentQuote.mockReturnValue(quote);
	vi.spyOn(hit, "selectionHitsPoint").mockReturnValue(true);
	press("p", quote.quote);
	expect(host.readings.show).toHaveBeenCalledWith(quote);
	expect(speakQuote).not.toHaveBeenCalled();
	await Promise.resolve();
	expect(speakQuote.mock.calls[0]).toMatchObject([
		quote.quote,
		quote.messageId,
		false,
		quote.context,
		undefined
	]);
});
