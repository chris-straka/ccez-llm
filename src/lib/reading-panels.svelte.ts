import type { ChatMsg, ChatMsgId } from "./chat";
import { repaintLiveWash } from "./annotations-stamp";
import {
	selectionSlices,
	shrinkPanelToContent,
	spanRect,
	tintSelectionSpans,
	unwrapFuriganaTint
} from "./selTint";
import {
	clampPanelCenterX,
	highlightSteady,
	panelCenterMoved
} from "./sel-geometry";
import { isHanChar } from "./inspect";
import { sentenceForQuote } from "./nativeTts";
import { hanjaReading, quoteReadingLang, type QuoteReadingLang } from "./hanja";
import { romajaOf } from "./romaja";
import { escapeHtml } from "./render-math";
import { furiganaHtml } from "./furigana";
import { pinyinRuby } from "./pinyin";
import {
	offeredLocalAids,
	hanOverlayLangFor,
	readingsOnly,
	annotatedRunsWithOffsets,
	sliceRunsForQuote,
	speechKanaForQuote,
	groupRuns,
	type GroupedRun
} from "./reading";
import {
	panelXY,
	correctPanelWidths,
	rangeForQuote,
	rectForQuoteSpan,
	selectedQuoteStart
} from "./reading-panel-layout";

interface PanelQuote {
	quote: string;
	messageId: ChatMsgId;
	at?: number;
}
interface ReadingContext {
	quote: string;
	context: string;
}

/**
 * Keep the pronunciation, the document tint and the selection that owns
 * them together. A pinned annotation can outlive the live selection.
 * The route forwards selection and viewport events in browser event order.
 */
export function createReadingPanels(deps: {
	currentQuote: () => (ReadingContext & { messageId: ChatMsgId | null }) | null;
	messages: () => readonly Pick<ChatMsg, "id">[];
	replyCode: () => string | null;
	refocus: () => void;
}) {
	let selPinyin = $state<{
		x: number;
		y: number;
		above: boolean;
		quote: string;
		messageId: ChatMsgId;
		/** Quote occurrence for scroll re-anchoring (see rectForQuoteSpan). */
		at: number;
		html: string;
	} | null>(null);
	/** One furigana panel: a single back-to-back kanji group's
readings, anchored to that group's screen rect. `plain` is the
lone single-run highlight: with nothing to disambiguate it
renders in ink with no document tint. */
	interface FuriganaPanel {
		x: number;
		y: number;
		above: boolean;
		quote: string;
		messageId: ChatMsgId;
		/** Quote occurrence for scroll re-anchoring (see rectForQuoteSpan). */
		at: number;
		runs: GroupedRun[];
		plain: boolean;
		/** Resolved slice offsets (sentence offsets plus the quote
	shift) for scroll re-anchoring: the group re-measures
	against the live selection instead of its open-frame rect. */
		span: { start: number; end: number } | null;
	}
	let selFurigana = $state<FuriganaPanel[] | null>(null);
	/** Pinned panels belong to an open pill/answer, not the live
highlight: creating/answering steals focus (collapsing the
document selection), so the watcher must not dismiss them on
empty — only on a mismatched new highlight, or explicitly on
submit/cancel/close (dismissSelPanels resets this). */
	let panelsPinned = $state(false);
	/** Drop every selection overlay at once: the flat panel, the
furigana panels, and the document tint. Every dismiss site below
uses this — a bare selPinyin clear would strand tinted kanji. */
	function dismissSelPanels(): void {
		panelsPinned = false;
		selPinyin = null;
		selFurigana = null;
		unwrapFuriganaTint();
		// Unwrap surgery breaks live wash ranges the same way wraps
		// do (see above): repair a wash that outlives its panels.
		repaintLiveWash();
	}

	/**
	 * Readings panels track their highlight through scrolls like the
	 * menu does: a fixed panel placed against its open-frame rect
	 * drifts as replies stream and the thread moves under it (at
	 * large type the drift reads as "far away"). Each panel
	 * re-measures against the live selection while it still covers
	 * the panel's quote; moved-on or collapsed selections leave
	 * panels alone (the watcher dismisses those).
	 */
	function trackLiveSpans(): void {
		if (!selPinyin && !selFurigana) return;
		try {
			const selection = window.getSelection();
			const range =
				selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
			if (!range || range.collapsed) return;
			if (
				!document.contains(range.startContainer) ||
				!document.contains(range.endContainer)
			)
				return;
			const slices = selectionSlices(range);
			if (!slices) return;
			const walkText = slices
				.map((s) => (s.node.textContent ?? "").slice(s.start, s.end))
				.join("");
			if (selPinyin && walkText.includes(selPinyin.quote)) {
				const rect = range.getBoundingClientRect();
				if (rect.width > 0 || rect.height > 0) {
					const placed = panelXY(rect, 0);
					if (
						placed.x !== selPinyin.x ||
						placed.y !== selPinyin.y ||
						placed.above !== selPinyin.above
					)
						selPinyin = { ...selPinyin, ...placed };
				}
			}
			if (selFurigana) {
				const quote = selFurigana[0]?.quote;
				if (!quote || !walkText.includes(quote)) return;
				let moved = false;
				const next = selFurigana.map((panel, i) => {
					const rect = panel.span
						? spanRect(slices, panel.span.start, panel.span.end)
						: null;
					const placed = panelXY(rect ?? range.getBoundingClientRect(), i);
					if (
						placed.x !== panel.x ||
						placed.y !== panel.y ||
						placed.above !== panel.above
					)
						moved = true;
					return { ...panel, ...placed };
				});
				if (moved) selFurigana = next;
			}
		} catch {
			// Measurement races leave panels where they are.
		}
	}

	function placeSelPinyin(quoted: PanelQuote, html: string): void {
		const live = window.getSelection();
		const rect = live?.rangeCount
			? live.getRangeAt(0).getBoundingClientRect()
			: null;
		// A zero-area rect is a detached or hidden range (focus
		// collapse across engines, pill focus in the shell): placing
		// from it strands the panel at the viewport corner, so skip
		// instead — resolve re-anchors from the document below.
		if (!rect || (rect.width === 0 && rect.height === 0)) return;
		selPinyin = {
			...panelXY(rect),
			quote: quoted.quote,
			messageId: quoted.messageId,
			at: quoted.at ?? 0,
			html
		};
		requestAnimationFrame(() => {
			const node = document.querySelector(".sel-pinyin");
			const current = window.getSelection();
			const now = current?.rangeCount
				? current.getRangeAt(0).getBoundingClientRect()
				: null;
			if (!node || !now || !selPinyin) return;
			// Same highlight still live (not scrolled or changed)?
			if (!highlightSteady(now, rect)) return;
			const w = shrinkPanelToContent(node);
			const x = clampPanelCenterX(
				now.left + now.width / 2,
				w,
				window.innerWidth
			);
			if (panelCenterMoved(x, selPinyin.x)) selPinyin = { ...selPinyin, x };
		});
	}
	/**
	 * Japanese side of the overlay: furigana for just the highlight,
	 * converted from the whole sentence (worker) so readings match
	 * the context — an isolated kanji converts to its default, not
	 * its sentence reading. One panel per back-to-back kanji group,
	 * furigana only, anchored to its group; the selected kanji glow
	 * in their popup color. Returns the highlight's kana (readings +
	 * kana in order) for speech, or null when nothing showed. The
	 * pending mark lands at once — the dictionary load behind a cold
	 * worker takes seconds, and a silent wait reads as a dead click.
	 * Stale right-clicks never fill it: a moved-on highlight drops
	 * the result instead of showing it.
	 */
	async function showSelectionFurigana(
		quoted: PanelQuote,
		// Pinned callers (create/answer) pass the context outright:
		// their highlight is gone (focus collapse) by resolve time,
		// so the pending panel's own anchor stands in for the live
		// match below.
		explicitContext?: string
	): Promise<string | null> {
		dismissSelPanels();
		// Pinned callers (create/answer) resolve after pill focus
		// collapses the selection: re-pin past this clear, or the
		// loading panel dies on the next selectionchange before the
		// worker lands. Unpinned (right-click) stays unpinned.
		if (explicitContext !== undefined) panelsPinned = true;
		placeSelPinyin(quoted, "…");
		const live = deps.currentQuote();
		const context =
			live && live.messageId === quoted.messageId && live.quote === quoted.quote
				? live.context
				: (explicitContext ??
					(selPinyin?.quote === quoted.quote &&
					selPinyin.messageId === quoted.messageId
						? quoted.quote
						: null));
		if (!context) return null;
		// Convert the sentence, slice the highlight: isolated text
		// misreads (生 alone is せい, in 生まれる it is う).
		const sentence = sentenceForQuote(context, quoted.quote) ?? quoted.quote;
		let html: string;
		try {
			html = await furiganaHtml(sentence, "furigana");
		} catch {
			html = "";
		}
		const now = deps.currentQuote();
		const anchored =
			selPinyin?.quote === quoted.quote &&
			selPinyin.messageId === quoted.messageId;
		if (!now) {
			// No live highlight: unpinned resolves need one (drop),
			// pinned resolves re-anchor from the document below —
			// the submit/focus collapse took it, nobody moved on.
			if (!explicitContext) return null;
		} else if (
			now.messageId !== quoted.messageId ||
			now.quote !== quoted.quote
		) {
			// A moved-on highlight drops the async result — unless
			// the pending panel still addresses this quote (the
			// collapse is ours, not theirs).
			if (!(explicitContext && anchored)) return null;
		}
		const sentRuns = annotatedRunsWithOffsets(html);
		if (!sentRuns) {
			if (selPinyin?.quote === quoted.quote) selPinyin = null;
			return null;
		}
		const plain = sentRuns.map((run) => run.text).join("");

		const qStart = selectedQuoteStart(plain, quoted.quote);
		const sliced = sliceRunsForQuote(sentRuns, plain, quoted.quote, qStart);
		if (!sliced) {
			if (selPinyin?.quote === quoted.quote) selPinyin = null;
			return null;
		}
		const grouped = groupRuns(sliced);
		if (grouped.length === 0) {
			if (selPinyin?.quote === quoted.quote) selPinyin = null;
			return null;
		}
		// Anchor each group to its own screen span and tint the
		// document kanji. A dead highlight (focus collapse after the
		// pill opens, DOM surgery under the worker) re-locates the
		// quote in the document first: every group still measures its
		// own span instead of stacking all panels on one rect — only
		// a vanished quote strands the popup.
		const selection = window.getSelection();
		let range =
			selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
		if (!range || range.collapsed || !document.contains(range.startContainer)) {
			range =
				rangeForQuote(
					deps.messages(),
					quoted.messageId,
					quoted.quote,
					quoted.at ?? 0
				) ?? range;
		}
		const highlightRect = range?.getBoundingClientRect() ?? null;
		const slices = range ? selectionSlices(range) : null;
		// The live range can carry whitespace the trimmed quote
		// drops (drag handles): locate the quote inside the walked
		// text and shift spans onto it, or fall back to the single
		// highlight rect.
		const walkText = slices
			? slices
					.map((s) => (s.node.textContent ?? "").slice(s.start, s.end))
					.join("")
			: "";
		const qi = slices ? walkText.indexOf(quoted.quote) : -1;
		const exact = slices !== null && qi >= 0;
		const byGroup: GroupedRun[][] = [];
		for (const run of grouped) {
			const list = byGroup[run.group];
			if (list) list.push(run);
			else byGroup[run.group] = [run];
		}
		const panels: FuriganaPanel[] = [];
		const tintSpans: { start: number; end: number; color: number }[] = [];
		// Lone single-run highlight: one popup, one reading, nothing
		// to disambiguate — it renders plain with no document tint.
		const solo = grouped.length === 1;
		for (const runs of byGroup) {
			if (!runs) continue;
			const start = Math.min(...runs.map((run) => run.start)) + qi;
			const end = Math.max(...runs.map((run) => run.end)) + qi;
			const rect = exact ? spanRect(slices ?? [], start, end) : null;
			// No live highlight (focus collapse or DOM surgery took
			// it before the worker landed): re-anchor from the
			// document instead of dismissing — or stranding a panel
			// at the corner from a zero-area rect. Detached ranges
			// report zeros (truthy), so area-guard the live rects.
			const live = rect ?? highlightRect;
			const usable = live && (live.width > 0 || live.height > 0) ? live : null;
			const anchor =
				usable ??
				rectForQuoteSpan(
					deps.messages(),
					quoted.messageId,
					quoted.quote,
					quoted.at ?? 0
				);
			if (!anchor) {
				dismissSelPanels();
				return null;
			}
			panels.push({
				...panelXY(anchor),
				quote: quoted.quote,
				messageId: quoted.messageId,
				at: quoted.at ?? 0,
				runs,
				plain: solo,
				span: exact ? { start, end } : null
			});
			if (solo) continue;
			for (const run of runs) {
				tintSpans.push({
					start: run.start + qi,
					end: run.end + qi,
					color: run.color
				});
			}
		}
		// Tint wraps yank quoted text nodes out from under a live
		// registry wash (a removed endpoint collapses to its parent
		// and the paint goes blank): re-locate and repaint the live
		// wash off the post-surgery DOM. Unconditional: a failed
		// tint can still have partially wrapped, and the repair is a
		// no-op with no live wash or no resolvable quote. Unwrap
		// sites ride dismissSelPanels below, same repair.
		if (exact && slices && !solo) {
			tintSelectionSpans(slices, tintSpans);
			repaintLiveWash();
		}
		selPinyin = null;
		selFurigana = panels;
		// The create box must never need a click: the tint surgery
		// and WebKit's selection restore above can pull focus off a
		// Shift+A box opened over Japanese, so it takes focus back.
		deps.refocus();
		// True-width pass: placement only knows highlight centers,
		// so a wide panel near the right edge hangs off-screen —
		// nudge each back inside without collapsing them onto one x.
		correctPanelWidths(panels, (xs) => {
			if (selFurigana !== panels) return;
			selFurigana = panels.map((panel, i) => ({
				...panel,
				x: xs[i] ?? panel.x
			}));
		});
		// Speech says exactly the highlight: slice readings joined,
		// shedding an all-kana tail when the highlight ends inside a
		// run (心地 from 心地よい speaks ここち), never crossing a
		// run boundary (味覚が speaks みかく, no particle). Popup
		// ruby and tints stay on the highlight itself.
		return speechKanaForQuote(sentRuns, plain, quoted.quote, qStart);
	}
	// Readings panels for a Han quote (right-click, answer open,
	// create): local pinyin places at once; Japanese resolves
	// sentence-correct kana first (async). A silent extra — speech
	// stays with the caller, which awaits the kana when the voice
	// needs it. Placement reads the live rect, so the quote must be
	// selected at call time; pinned callers (create/answer) keep
	// their panels past the focus collapse that follows, with an
	// explicit context for the async resolve. Never throws.
	async function readingsForQuote(
		quoted: PanelQuote & ReadingContext,
		pin = false
	): Promise<string | null> {
		panelsPinned = pin;
		const lang = readingsLangFor(quoted);
		if (lang === "ko") {
			// Hangul earns its romaja the way Han earns pinyin: flat
			// panel, Revised Romanization, syllable by syllable. Hanja
			// in Korean text show (and speak) their Korean reading.
			const hanja = [...quoted.quote].some((ch) => isHanChar(ch));
			const korean = hanja ? hanjaReading(quoted.quote) : null;
			placeSelPinyin(quoted, escapeHtml(korean ?? romajaOf(quoted.quote)));
			if (pin && !selPinyin) panelsPinned = false;
			return korean;
		}
		if (lang === "zh") {
			const readings = readingsOnly(pinyinRuby(quoted.quote), " ", "rt");
			if (readings) placeSelPinyin(quoted, readings);
			if (pin && !selPinyin) panelsPinned = false;
			return null;
		}
		if (lang === "ja") {
			const kana = await showSelectionFurigana(
				quoted,
				pin ? quoted.context : undefined
			);
			if (pin && !selPinyin && !selFurigana) panelsPinned = false;
			return kana;
		}
		if (pin) panelsPinned = false;
		return null;
	}
	/** Which readings a quote earns (the call readingsForQuote
makes): ja furigana, zh pinyin, ko romaja or hanja readings, or
none. The voice follows this too, so the panel and the reading
never disagree (a pinyin panel over a Korean-script answer used to
read Korean; hanja in Korean text now show Korean instead). */
	function readingsLangFor(quoted: ReadingContext): QuoteReadingLang | null {
		const probe =
			sentenceForQuote(quoted.context, quoted.quote) ?? quoted.context;
		return quoteReadingLang(
			quoted.quote,
			probe,
			quoted.context,
			offeredLocalAids(quoted.quote, deps.replyCode()).includes("pinyin")
		);
	}

	/**
	 * Readings for a highlight in the popup by the selection (see
	 * speakSelection): sync pinyin, worker furigana. Long readings
	 * stay off the popup; a moved-on highlight drops the async
	 * result instead of showing it.
	 */
	async function popupSelectionReadings(
		quote: string,
		messageId: ChatMsgId,
		context: string
	): Promise<void> {
		const probe = sentenceForQuote(context, quote) ?? context;
		if (hanOverlayLangFor(probe) !== "ja") {
			if (!offeredLocalAids(quote, deps.replyCode()).includes("pinyin")) return;
			const readings = readingsOnly(pinyinRuby(quote), " ", "rt");
			if (readings && readings.length <= 140)
				placeSelPinyin({ quote, messageId }, readings);
			return;
		}
		await showSelectionFurigana({ quote, messageId });
	}

	/**
	 * Scroll re-anchor for pinned (create/answer) panels whose live
	 * highlight is gone (focus collapse, DOM surgery): every panel
	 * re-measures its own span in the document instead of stacking
	 * on one rect — an answer card's own scroll must not clear its
	 * readings. A vanished quote still dismisses.
	 */
	const reanchorSelPanels = (): void => {
		if (selFurigana) {
			let moved = false;
			const next = selFurigana.map((panel, i) => {
				const gtext = panel.runs.map((run) => run.text).join("");
				const qs = gtext ? panel.quote.indexOf(gtext) : -1;
				const rect =
					qs >= 0
						? rectForQuoteSpan(
								deps.messages(),
								panel.messageId,
								panel.quote,
								panel.at,
								qs,
								qs + gtext.length
							)
						: rectForQuoteSpan(
								deps.messages(),
								panel.messageId,
								panel.quote,
								panel.at
							);
				if (!rect) return panel;
				const placed = panelXY(rect, i);
				if (placed.y !== panel.y || placed.above !== panel.above) {
					moved = true;
					return { ...panel, ...placed };
				}
				return panel;
			});
			if (moved) selFurigana = next;
		}
		if (!selPinyin) return;
		const anchor = rectForQuoteSpan(
			deps.messages(),
			selPinyin.messageId,
			selPinyin.quote,
			selPinyin.at
		);
		if (!anchor) {
			dismissSelPanels();
			return;
		}
		const placed = panelXY(anchor, 0);
		if (
			selPinyin.y !== placed.y ||
			selPinyin.above !== placed.above ||
			panelCenterMoved(placed.x, selPinyin.x)
		)
			selPinyin = { ...selPinyin, ...placed };
	};
	const trackAnchor = (): void => {
		if (!selPinyin && !selFurigana) return;
		try {
			const live = window.getSelection();
			const range = live && live.rangeCount > 0 ? live.getRangeAt(0) : null;
			if (
				!range ||
				range.collapsed ||
				!document.contains(range.startContainer)
			) {
				// Unpinned panels die with the highlight; pinned ones
				// re-anchor (see above).
				if (!panelsPinned) {
					dismissSelPanels();
					return;
				}
				reanchorSelPanels();
				return;
			}
			if (selFurigana) {
				const slices = selectionSlices(range);
				const first = selFurigana[0];
				if (!slices || !first) {
					dismissSelPanels();
					return;
				}
				const walkText = slices
					.map((s) => (s.node.textContent ?? "").slice(s.start, s.end))
					.join("");
				const qi = walkText.indexOf(first.quote);
				if (qi < 0) {
					dismissSelPanels();
					return;
				}
				let moved = false;
				const next = selFurigana.map((panel, i) => {
					const runs = panel.runs;
					const start = Math.min(...runs.map((run) => run.start)) + qi;
					const end = Math.max(...runs.map((run) => run.end)) + qi;
					const rect = spanRect(slices, start, end);
					if (!rect) return panel;
					const placed = panelXY(rect, i);
					if (placed.y !== panel.y || placed.above !== panel.above) {
						moved = true;
						return { ...panel, ...placed };
					}
					return panel;
				});
				if (moved) selFurigana = next;
			}
			if (!selPinyin) return;
			const rect = range.getBoundingClientRect();
			const placed = panelXY(rect, 0);
			if (
				selPinyin.y !== placed.y ||
				selPinyin.above !== placed.above ||
				panelCenterMoved(placed.x, selPinyin.x)
			)
				selPinyin = { ...selPinyin, ...placed };
		} catch {
			dismissSelPanels();
		}
	};

	// Called after the drag has settled. The intermediate selection during
	// a drag can be empty even when both endpoints are still in our quote.
	function selectionChanged(): void {
		if (!selPinyin && !selFurigana) return;
		const now = deps.currentQuote();
		const anchor = selPinyin ?? selFurigana?.[0];
		if (
			!anchor ||
			(!now && !panelsPinned) ||
			(now &&
				(now.messageId !== anchor.messageId || now.quote !== anchor.quote))
		) {
			dismissSelPanels();
		}
	}

	return {
		get pinyin() {
			return selPinyin;
		},
		get furigana() {
			return selFurigana;
		},
		dismiss: dismissSelPanels,
		show: readingsForQuote,
		language: readingsLangFor,
		showFurigana: showSelectionFurigana,
		showPinyin: placeSelPinyin,
		preview: popupSelectionReadings,
		selectionChanged,
		track(this: void) {
			trackAnchor();
			trackLiveSpans();
		}
	};
}
