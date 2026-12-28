import type { createReadAloud } from "./read-aloud";
import type { createReadingPanels } from "./reading-panels.svelte";
import {
	cjkWordRangeAtPoint,
	selectionHitsPoint,
	wordUnderCursor
} from "./word-at-point";
import { type ChatMsg, type ChatMsgId } from "./chat";
import { panelVoice } from "./hanja";
import { type Annotation, type StoryAnchor } from "./annotations";
import { pressExpandedSelection } from "./sel-geometry";
import type { AnnotateMode } from "./annotate-mode.svelte";
import { isHanChar } from "./inspect";
import { joinSlicesWithBlocks, scopeSlices } from "./selTint";
import { closestFromTarget, isFieldTarget } from "./events";
import { sentenceBounds, paragraphBounds, extractWordAt } from "./reading";
import { speechText } from "./voice";
import { sentenceForQuote } from "./nativeTts";

/** A message and every note anchored to it share speech ownership.
 * News headlines use their story link because they lack a message row. */
export function quoteSpeechKey(source: {
	messageId?: ChatMsgId | null;
	story?: StoryAnchor;
}) {
	return source.messageId ?? `story:${source.story?.link ?? ""}`;
}

type SelectionMode = Pick<AnnotateMode, "currentQuote" | "placeSelMenu">;
type Quote = NonNullable<ReturnType<SelectionMode["currentQuote"]>>;
interface Host {
	readonly phone: boolean;
	readonly readerEnabled: boolean;
	readonly messages: readonly ChatMsg[];
	readonly visibleMessages: readonly ChatMsg[];
	readonly answer: Annotation | undefined;
	mode: SelectionMode;
	readings: Pick<ReturnType<typeof createReadingPanels>, "language" | "show">;
	voice: Pick<
		ReturnType<typeof createReadAloud>,
		"speakQuote" | "messageSpeakable"
	>;
	openReader: (text: string, offset: number) => void;
	markTouch: () => void;
	deny: () => void;
}

// Code and display math own right-click on their content. Leave their
// controls alone so a press there never folds the surrounding block.
function toggleFold(target: Element, body: Element) {
	function flip(block: HTMLElement) {
		if (block.dataset.folded === "1") block.removeAttribute("data-folded");
		else block.dataset.folded = "1";
		return true;
	}
	const code = closestFromTarget(target, ".ccez-code");
	if (
		code &&
		body.contains(code) &&
		!target.closest("[data-code-copy], [data-code-run]")
	)
		return flip(code);
	const math = closestFromTarget(target, "[data-math-index]");
	if (
		math &&
		body.contains(math) &&
		math.classList.contains("ccez-math") &&
		!target.closest(".ccez-math-copy, .ccez-math-tex")
	)
		return flip(math);
	return false;
}

export function createPointerSpeech(host: Host) {
	const {
		mode,
		readings,
		voice: { speakQuote, messageSpeakable }
	} = host;

	// Keyboard speech follows the visible thread, including sidebar previews.
	// Read block boundaries from the same slices as the highlight.
	function speakUnitAtPoint(
		clientX: number,
		clientY: number,
		unit: "word" | "sentence" | "paragraph"
	): void {
		let range: Range | null = null;
		try {
			if (typeof document.caretRangeFromPoint === "function")
				range = document.caretRangeFromPoint(clientX, clientY);
		} catch {
			range = null;
		}
		const node = range?.startContainer ?? null;
		const holder =
			node instanceof Text
				? (node.parentElement?.closest(".rendered") ?? null)
				: null;
		const article = holder?.closest('article[id^="msg-"]') ?? null;
		const msg =
			article && holder
				? host.visibleMessages[Number(article.id.slice(4))]
				: undefined;
		if (!msg || !holder || !messageSpeakable(msg)) return;
		const slices = scopeSlices(holder);
		const hit = slices.find((s) => s.node === node);
		if (!hit || !node) {
			host.deny();
			return;
		}
		// Block-aware flatten: a blank line separates rendered
		// blocks so paragraph/sentence speech stops at the visible
		// paragraph instead of fusing adjacent blocks.
		const { full, at } = joinSlicesWithBlocks(
			slices,
			holder,
			hit,
			range?.startOffset ?? 0
		);
		const [paraStart, paraEnd] = paragraphBounds(full, at);
		const paragraph = full.slice(paraStart, paraEnd);
		let quote: string;
		if (unit === "word") quote = extractWordAt(full, at);
		else if (unit === "sentence") {
			const [s, e] = sentenceBounds(full, at);
			quote = full.slice(s, e);
		} else quote = paragraph;
		if (!quote.trim()) {
			host.deny();
			return;
		}
		// Reader on: read from this sentence to the end of the message.
		if (host.readerEnabled) {
			host.openReader(full, at);
			return;
		}
		void speakQuote(quote, msg.id, false, paragraph);
	}

	// Prefer a card's explicit language. A quoted word otherwise inherits
	// its original sentence, while explanatory text uses its own paragraph.
	function speakAnswerWord(event: MouseEvent, answerBody: Element): void {
		const word = wordUnderCursor(event, answerBody);
		if (!word) return;
		const ann = host.answer;
		if (!ann) return;
		const key = quoteSpeechKey(ann);
		const at = event.target instanceof Element ? event.target : answerBody;
		const tagged = at.closest("[lang]");
		const cardLang =
			tagged && answerBody.contains(tagged)
				? tagged.getAttribute("lang")
				: null;
		if (cardLang) {
			void speakQuote(word, key, false, word, cardLang);
			return;
		}
		const msg = ann.messageId
			? host.messages.find((m) => m.id === ann.messageId)
			: undefined;
		const source = msg ? speechText(msg.content) : ann.quote;
		if (sentenceForQuote(source, word) !== null) {
			void speakQuote(word, key, false, source);
			return;
		}
		const block = at.closest("p, li") ?? answerBody;
		void speakQuote(word, key, false, block.textContent ?? word);
	}

	function speakWord(
		event: MouseEvent,
		msg: ChatMsg,
		word: string,
		quoted: Quote | null
	) {
		// Repoint the highlight to the complete CJK word under the pointer.
		const wordRange = cjkWordRangeAtPoint(event.clientX, event.clientY);
		try {
			const live = window.getSelection();
			if (wordRange) {
				live?.removeAllRanges();
				live?.addRange(wordRange);
			} else if (quoted) {
				live?.removeAllRanges();
			}
		} catch {
			// A streamed replacement can detach the range before selection.
		}

		// Wait for a sentence reading only if it describes this exact word.
		// Otherwise a slow panel must not delay speech.
		const fresh = mode.currentQuote();
		const panel = fresh?.messageId ? readings.language(fresh) : null;
		const waits =
			fresh !== null &&
			fresh.quote === word &&
			(panel === "ja" ||
				(panel === "ko" && [...word].some((ch) => isHanChar(ch))));
		if (!waits) void speakQuote(word, msg.id, false, speechText(msg.content));
		if (fresh?.messageId) {
			const reading = readings.show({
				...fresh,
				messageId: fresh.messageId
			});
			if (waits)
				void reading.then((kana) =>
					speakQuote(
						kana ?? word,
						msg.id,
						false,
						speechText(msg.content),
						panelVoice(panel)
					)
				);
		}
	}

	async function speakSelection(quoted: Quote) {
		const kana = quoted.messageId
			? await readings.show({
					...quoted,
					messageId: quoted.messageId
				})
			: null;
		const panel = quoted.messageId ? readings.language(quoted) : null;
		void speakQuote(
			kana ?? quoted.quote,
			quoteSpeechKey(quoted),
			false,
			quoted.context,
			panelVoice(panel, quoted.quote)
		);
	}

	function contextMenu(event: MouseEvent, downText: string) {
		const target = event.target instanceof Element ? event.target : null;
		const body = target?.closest(".messages .rendered, .news-card-title");
		if (host.phone) {
			// A long press summons the menu without starting playback or
			// disturbing the native selection handles.
			if (body) {
				event.preventDefault();
				if (mode.currentQuote()) {
					mode.placeSelMenu(event.clientX, event.clientY);
					host.markTouch();
				}
			}
			return;
		}
		if (!isFieldTarget(event.target)) event.preventDefault();
		if (!target) return;
		const answerBody = target.closest(".ann-answer-body");
		if (answerBody) {
			if (!target.closest("button, input, textarea, a"))
				speakAnswerWord(event, answerBody);
			return;
		}

		if (!body || toggleFold(target, body)) return;
		const quoted = mode.currentQuote();
		if (target.closest("button, input, textarea, a, summary") && !quoted?.story)
			return;

		// WebKit can expand a prior selection during a right press. Treat the
		// expansion as a fresh point pick rather than reading the extra text.
		const expanded =
			quoted !== null && pressExpandedSelection(downText, quoted.quote);
		const clickInSelection =
			quoted !== null &&
			!expanded &&
			selectionHitsPoint(event.clientX, event.clientY);
		const article = body.closest('article[id^="msg-"]');
		const msg = article
			? host.messages[Number(article.id.slice(4))]
			: undefined;
		if (msg && !clickInSelection) {
			if (host.readerEnabled)
				return speakUnitAtPoint(event.clientX, event.clientY, "sentence");
			const word = wordUnderCursor(event, body);
			if (word) return speakWord(event, msg, word, quoted);
		}
		if (quoted) void speakSelection(quoted);
	}
	return { contextMenu, speakUnitAtPoint };
}
