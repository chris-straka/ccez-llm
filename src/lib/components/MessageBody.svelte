<script lang="ts">
	import { ui } from "$lib/ui.svelte";
	import {
		learningIn,
		markStreaming,
		readThrough,
		stampLearning,
		tappedWord,
		wasStreamed
	} from "$lib/learningMarks";
	import { chatLanguage } from "$lib/weakSpots";
	import { hyphenationLang } from "$lib/langId";
	import { tick, untrack } from "svelte";
	import { SvelteSet } from "svelte/reactivity";
	// KaTeX stylesheet (fonts bundle relative to it, so math renders offline).
	import "katex/dist/katex.min.css";
	import {
		createAidLoadingReporter,
		furiganaRequestKey
	} from "$lib/aidLoading";
	import { detectScripts, localAidsFor, type LocalAid } from "$lib/reading";
	import { aidHtml, aidPinyinHtml, type AidHtmlMode } from "$lib/aidHtml";
	import {
		renderMessage,
		isOurRunButton,
		renderMarkdown,
		applyPasteFolds,
		applyHighlightFragments,
		highlightFragments,
		highlightRendered,
		type RenderedMessage
	} from "$lib/render";
	import { mathCopyText, foldPreviewText } from "$lib/render-math";
	import { codeRunBody, runCodeBlock } from "$lib/coderun";
	import { closestFromTarget } from "$lib/events";
	import { badgeHover } from "$lib/hoverWash";
	import type { AttachTagModel, SentTagAction } from "$lib/attachments";
	import type { ChatMsg, ChatMsgId } from "$lib/chat";
	import { type AnnotationMark, type AnnotationId } from "$lib/annotations";
	import { annRefsFor } from "$lib/annotation-block";
	import { applyMarks, deferStampWhileSelected } from "$lib/annotations-stamp";
	import { isAndroidUserAgent } from "$lib/platform";
	import { inkForQuote, type RepeatInk } from "$lib/ann-repeats";
	import {
		clearRepeatInks,
		paintRepeatInks,
		repaintInks
	} from "$lib/ann-repeat-paint";
	import { placeLookups } from "$lib/inline-gloss";

	interface Props {
		message: ChatMsg;
		/** True while this message's reply is still streaming in. */
		streaming: boolean;
		/** True when the user asked for sources (keeps Sources sections). */
		sourcesWanted: boolean;
		/** Whole-message fold state (owned by the parent). */
		folded: boolean;
		/**
		 * Folded-preview text override: refs-only messages preview their
		 * quotes (the stored content is just the baked block). Null keeps
		 * the content's first sentence.
		 */
		foldPreview?: string | null;
		/** Annotation badges to stamp onto this message's quoted spans. */
		marks?: AnnotationMark[];
		/** Annotated quotes to ink here, repeats included (ann-repeats.ts). */
		repeats?: RepeatInk[];
		/**
		 * The one annotation (by id) whose quote also gets the yellow wash:
		 * the annotation whose comment box is currently open. Saved
		 * annotations keep their numbered badge but no wash, so finishing
		 * one clears its highlight instead of leaving it painted on.
		 */
		washId?: string | null;
		/** Badge click (opens the edit popover at the badge). */
		onBadgeClick?: (id: AnnotationId, anchor: { x: number; y: number }) => void;
		/**
		 * History tag popup action (Copy/OCR buttons in the raw `{@html}`
		 * card carry data attributes, not Svelte handlers). Undefined
		 * leaves the buttons inert.
		 */
		onAttachAction?: (action: SentTagAction, id: string) => void;
		/**
		 * Expanded attachment-tag ids for this message (fold-open):
		 * `${message.id}:${attachment.id}` keys owned by the parent.
		 * Empty keeps every tag collapsed.
		 */
		expandedTags?: string[];
		/**
		 * Collapsed tag / collapse-bracket press (raw `{@html}` carries
		 * `data-sent-toggle`, not Svelte handlers). Undefined leaves
		 * tags stuck in their current fold.
		 */
		onTagToggle?: (id: string) => void;
		/**
		 * Toast text for chrome feedback the body owns (math/code copy
		 * outcome): the parent flashes it. Undefined stays silent.
		 */
		onToast?: (message: string) => void;
		/** Paste-fold marker click (parent replaces the message). */
		onFoldToggle?: (index: number) => void;
		/**
		 * Folded-preview click: the preview is the unfold affordance (a
		 * folded equation leaves nothing else clickable). Undefined keeps
		 * the preview inert.
		 */
		onUnfold?: () => void;
		/** Badge hover (paints the quote wash while pointed at). Null on leave. */
		onBadgeHover?: (id: string | null) => void;
		/**
		 * Per-message aid overrides: pinned or hover-peeked local aids
		 * render them (both at once on mixed messages, each on its own
		 * lines); empty renders the original (aids are per-message only).
		 */
		aidKinds?: LocalAid[] | undefined;
		/**
		 * The chat reply pill's local aid: kanji-only lines (Han, no
		 * kana) belong to it instead of defaulting to pinyin. Null
		 * keeps the script-only default.
		 */
		aidPreferred?: LocalAid | null;
		/** Reports furigana dictionary loads so the button can show it. */
		onAidLoadingChange?: (loading: boolean) => void;
		/**
		 * Furigana conversion failed (worker or dictionary): the caller
		 * releases the pin so the button falls back to the aid name instead
		 * of a "show original" with nothing applied. Carries the short
		 * failure reason for the toast — swallowed errors can't be fixed.
		 */
		onAidError?: (id: ChatMsgId, reason?: string) => void;
		/** Model-aid text replacing the message body when present. */
		textOverride?: string | null;
		/**
		 * Pre-redacted body (sent-message annotation blocks collapsed to
		 * a count pill by the parent): renders instead of the stored
		 * content, paste folds included. Never affects aid mode.
		 */
		contentOverride?: string | null;
		/**
		 * True when textOverride is a hover preview rather than a pin:
		 * render it in place with no remount, so peeking can't flash the
		 * body or shift the row out from under a stationary cursor (which
		 * left :hover paint stuck on assistant rows).
		 */
		aidPreview?: boolean;
		/**
		 * True when the whole chat is a sidebar hover preview: mount
		 * settled (no aid-swap entrance fade), so chrome over the body
		 * never visibly stirs while glancing at another chat.
		 */
		preview?: boolean;
		/**
		 * Correction diff HTML for under a user message (see
		 * correctionHtmlFor): escaped at build, null when none.
		 * Inside .rendered so it annotates like any text.
		 */
		correction?: string | null;
	}

	let {
		message,
		streaming,
		sourcesWanted,
		folded,
		foldPreview = null,
		marks = [],
		repeats = [],
		washId = null,
		onBadgeClick,
		onAttachAction,
		expandedTags = [],
		onTagToggle,
		onToast,
		onFoldToggle,
		onUnfold,
		onBadgeHover,
		textOverride = null,
		contentOverride = null,
		correction = null,
		aidPreview = false,
		preview = false,
		aidKinds = undefined,
		aidPreferred = null,
		onAidLoadingChange,
		onAidError
	}: Props = $props();
	/** Android draws selection handles only for a selection the user
	made: stamps there wait for a live selection (see
	deferStampWhileSelected). */
	const touchSelections =
		typeof navigator !== "undefined" && isAndroidUserAgent(navigator.userAgent);
	/** Hyphenation dictionary for giant type (see .app[data-hyphenate]):
	settled replies only, so streaming never re-scores every token. */
	const bodyLang = $derived(
		streaming ? undefined : hyphenationLang(message.content)
	);

	let html = $state("");
	let bodyEl: HTMLElement | undefined = $state();

	// Markdown renders to sanitized HTML. Change only the controls we
	// add to it, without replacing the user's selection or annotations.
	$effect(() => {
		if (!bodyEl || !html.includes("<button")) return;
		const controls = [
			[".ccez-code-copy", "Copy code block", "Copy"],
			[".ccez-code-run", "Run code block", "Run locally"],
			[".ccez-math-copy", "Copy equation", "Copy"],
			[".ccez-math-tex", "Show math source", "Show source"],
			[".sent-icobtn[data-sent-action]", "Copy attachment", "Copy attachment"],
			[".sent-icobtn[data-sent-toggle]", "Close preview", "Close preview"],
			[
				".paste-fold-bracket",
				"Collapse pasted content",
				"Collapse pasted content"
			]
		] as const;
		for (const [selector, label, title] of controls) {
			for (const button of bodyEl.querySelectorAll<HTMLButtonElement>(
				"button" + selector
			)) {
				button.setAttribute("aria-label", ui(label));
				button.title = ui(title);
			}
		}
	});
	/**
	 * The Learning words in this reply (surface form → headword), once it
	 * has settled: underlined after every render (learningMarks.ts).
	 */
	let learning: { lang: string; forms: Map<string, string> } | null = null;
	$effect(() => {
		if (streaming) {
			markStreaming(String(message.id));
			return;
		}
		if (message.role !== "assistant") return;
		const text = message.content;
		const lang = chatLanguage(text);
		if (!lang || lang.toLowerCase().startsWith("en")) return;
		const id = String(message.id);
		const fresh = wasStreamed(id);
		let cancelled = false;
		void learningIn(text, lang).then((forms) => {
			if (cancelled) return;
			learning = { lang, forms };
			if (bodyEl) stampLearning(bodyEl, forms, lang);
			if (fresh && forms.size) readThrough(id, lang, forms.values());
		});
		return () => {
			cancelled = true;
		};
	});
	/** Captured Code Run output per block index (re-stamped after each render). */
	let runOutputs = $state<Record<number, string>>({});
	/** Block indexes with a run in flight (stamped as Running). */
	let runningBlocks = $state<Record<number, boolean>>({});
	let rendered: RenderedMessage | null = null;
	let highlightRun = 0;
	let aidRun = 0;
	/**
	 * Raw-toggled math blocks, by data-math-index: async html swaps
	 * (shiki enhance, aid conversion) rebuild the DOM and would snap
	 * raw TeX back to rendered — stamp re-applies the toggle after
	 * every swap. Instance state (resets with the message); nothing
	 * subscribes to it, the Set is only read by stamp.
	 */
	const rawMaths = new SvelteSet<number>();
	/**
	 * Key of the furigana conversion whose ruby is shown (or loading).
	 * Spurious re-runs (new marks array, new callback identity from the
	 * parent) carry the same key: they re-stamp, never reconvert, so
	 * completion's busy-false can't restart the work it just finished.
	 */
	let furiganaKey: string | null = null;
	/**
	 * Parent busy reports, deduplicated: completion must not bounce the
	 * parent when nothing changed, or its re-render restarts this effect.
	 * Callbacks go through untrack so their per-render identities never
	 * subscribe the effect either.
	 */
	const reportAidLoading = createAidLoadingReporter((loading: boolean) => {
		untrack(() => onAidLoadingChange)?.(loading);
	});
	/**
	 * Aid mode drives the swap animation key: it changes only when aids
	 * turn on/off (never per token while streaming), so each transition
	 * fades exactly once. Local kinds render independently — one, the
	 * other, or both on mixed messages.
	 */
	const aidKindList = $derived(aidKinds ?? []);
	/** Displayed text: contentOverride redacts baked annotation blocks,
	which are metadata, never prose. Paste-fold offsets still apply —
	redaction only ever trims the trailing block, so prefix offsets hold. */
	const displayBase = $derived(contentOverride ?? message.content);
	/** Aid-visible text: the baked block stripped even when unfolded for
	reading (an unfolded refs-only message shows its block, but aids
	still ignore metadata — matching the row's buttons, which key off
	the same redacted text). Model-aid text (e.g. tashkeel) composes
	with local kinds: ruby lands on the shown text, so the base follows
	the override when one is pinned. */
	const aidBase = $derived(
		annRefsFor(textOverride ?? displayBase)?.text ?? textOverride ?? displayBase
	);
	/** Scripts with a local aid always reserve ruby's vertical room, so
	hovering or pinning one never shoves the message down — any script
	in the text counts, not just the first, since each kind renders its
	own lines. Keyed off the aid-visible text, so hidden refs can't
	reserve room (or grow history). */
	const aidSpace = $derived(localAidsFor(detectScripts(aidBase)).length > 0);
	/** Tall leading follows the rendered readings: on while ruby is in
	the DOM, off when aids toggle off. Toggling on can step the lines
	twice (toggle, then readings landing) — accepted: stuck-tall after
	off was worse. Keyed off rendered kinds, not the toggle, so failed
	readings never reserve room. */
	let aidTall = $state(false);

	/* Ink changes alone repaint without re-rendering the body; the
	stamp below repaints after every render. Annotated quotes here
	underline solid, their repeats dotted. */
	$effect(() => {
		const skip = streaming || folded;
		const inks = skip ? [] : repeats;
		const quotes = skip ? [] : marks;
		void tick().then(() => {
			if (bodyEl) paintRepeatInks(bodyEl, inks, quotes);
		});
	});
	$effect(() => {
		const el = bodyEl;
		return () => {
			if (el) clearRepeatInks(el);
		};
	});
	// A rewrap can bring badges together (or apart): re-measure them.
	// Any body changing size moves text under the underlines: repaint.
	$effect(() => {
		const el = bodyEl;
		if (!el || typeof ResizeObserver !== "function") return;
		const observer = new ResizeObserver(() => {
			placeLookups(el, marks);
			repaintInks();
		});
		observer.observe(el);
		// The message around it too: a clip's video folding away
		// resizes the message, not its text.
		const article = el.closest("article");
		if (article) observer.observe(article);
		return () => observer.disconnect();
	});

	$effect(() => {
		// Paste folds splice before render (reading aids keep full text).
		// A redacted body renders with folds like the stored one: fold
		// ranges only ever shrink, and out-of-range folds are ignored.
		const plainBase = displayBase;
		const content =
			textOverride ?? applyPasteFolds(plainBase, message.pasteFolds);
		// Read synchronously so the effect re-runs when badges change.
		const items = marks;
		const wash = washId;
		const skipMarks = streaming || folded;
		// Aid-visible source: the refs block stays redacted (a pinned
		// aid can't resurrect metadata); folds stay aligned — redaction
		// only ever trims the trailing block, so prefix offsets hold.
		const aidContent =
			textOverride ?? applyPasteFolds(aidBase, message.pasteFolds);
		// Aids render onto the real markdown HTML (code and math blocks
		// survive pinning); model-aid text (e.g. tashkeel) arrives via
		// textOverride and composes with pinned local kinds, each
		// converting its own prose nodes onto it.
		const localAids = !streaming && aidKindList.length > 0 ? aidKindList : [];
		// Tall leading tracks the rendered readings (not the prop flip
		// mid-stream, where nothing renders yet): off collapses back
		// to tight.
		aidTall = localAids.length > 0;
		// Sent tags pair against this message's attachments (Nth of a
		// kind to Nth of a kind); assistant output carries none, so an
		// echoed literal there stays plain text.
		const tagModels = (): AttachTagModel[] | undefined => {
			if (message.role !== "user" || !message.attachments?.length)
				return undefined;
			return message.attachments.map((att) => ({
				id: att.id,
				kind: att.kind,
				name: att.name,
				tokens: att.tokens,
				open: expandedTags.includes(`${message.id}:${att.id}`),
				dataUrl: att.dataUrl,
				text: att.text
			}));
		};
		const renderBaseSnapshot = (source: string): RenderedMessage =>
			message.role === "assistant"
				? renderMessage(source, sourcesWanted)
				: renderMarkdown(source, tagModels());
		// Shiki enhance sharing the caller's aid run: null when a newer
		// render superseded it (or the enhance itself failed, falling
		// back to the unenhanced HTML instead of hanging on loading).
		const enhanceBase = (
			snapshot: RenderedMessage,
			run: number
		): Promise<string | null> => {
			if (streaming || snapshot.codes.length === 0)
				return Promise.resolve(snapshot.html);
			const highlight = ++highlightRun;
			const fresh = (): boolean => run === aidRun && highlight === highlightRun;
			return highlightRendered(snapshot).then(
				(enhanced) => (fresh() ? enhanced : null),
				() => (fresh() ? snapshot.html : null)
			);
		};
		// Code bodies highlight in place once the plain HTML is in the
		// DOM: only code nodes change, so math chrome, badges, and a
		// live selection elsewhere keep their nodes (a whole-html swap
		// rebuilt the body ~100ms after first paint). `fresh` drops a
		// superseded render; failures keep the plain code.
		const paintCode = (
			snapshot: RenderedMessage,
			fresh: () => boolean
		): Promise<void> =>
			highlightFragments(snapshot).then(
				async (fragments) => {
					if (!fragments || !fresh()) return;
					await tick();
					if (!fresh() || !bodyEl) return;
					applyHighlightFragments(bodyEl, fragments);
				},
				() => {}
			);
		const furigana = localAids.includes("furigana");
		const pinyin = localAids.includes("pinyin");
		// Marks apply after Svelte flushes the new HTML (see applyMarks).
		const stamp = (): void =>
			void tick().then(() => {
				if (!bodyEl) return;
				// A touch selection in this message keeps its handles:
				// the stamp waits until the selection leaves.
				if (deferStampWhileSelected(bodyEl, stamp, touchSelections)) {
					// A deleted note's badge still goes now: removing the
					// button leaves the selected text's nodes alone.
					for (const badge of bodyEl.querySelectorAll("[data-ann-badge]")) {
						const id = (badge as HTMLElement).dataset.annBadge;
						if (!items.some((m) => m.id === id)) badge.remove();
					}
					return;
				}
				applyMarks(bodyEl, items, skipMarks, wash);
				// Fresh text nodes need fresh ink ranges.
				const inks = skipMarks ? [] : untrack(() => repeats);
				paintRepeatInks(bodyEl, inks, skipMarks ? [] : items);
				// Each badge rings in its quote's ink: badge and
				// underline read as one pair.

				for (const badge of bodyEl.querySelectorAll("[data-ann-badge]")) {
					if (!(badge instanceof HTMLElement)) continue;

					const item = items.find((m) => m.id === badge.dataset.annBadge);
					const ink = item ? inkForQuote(inks, item.quote) : null;
					if (ink === null) delete badge.dataset.ink;
					else badge.dataset.ink = String(ink);
				}
				// Quotes ending together never stack their badges.
				placeLookups(bodyEl, items);
				stampRunOutputs();
				if (learning) stampLearning(bodyEl, learning.forms, learning.lang);
				for (const wrap of bodyEl.querySelectorAll("[data-math-index]")) {
					if (!(wrap instanceof HTMLElement)) continue;
					const index = Number(wrap.dataset.mathIndex ?? "-1");
					// "1", matching the toggle below (presence alone would
					// desync its value check).
					if (rawMaths.has(index)) wrap.setAttribute("data-math-raw", "1");
					else wrap.removeAttribute("data-math-raw");
				}
			});
		if (pinyin && !furigana) {
			const snapshot = renderBaseSnapshot(aidContent);
			rendered = snapshot;
			furiganaKey = null;
			reportAidLoading(false);
			// Ruby stamps onto the rendered HTML (sync, no worker), so
			// code and math blocks stay blocks; ruby never enters code
			// (aidTextNodes skips it), so the shiki pass paints code
			// bodies in place without reconverting. Its own run: a
			// furigana pass still out mustn't land over the pinyin.
			const run = ++aidRun;
			html = aidPinyinHtml(snapshot.html, aidPreferred);
			if (streaming || snapshot.codes.length === 0) {
				stamp();
				return;
			}
			const highlight = ++highlightRun;
			void paintCode(
				snapshot,
				() => run === aidRun && highlight === highlightRun
			).then(stamp);
			return;
		}
		if (furigana) {
			const mode: AidHtmlMode = pinyin ? "dual" : "furigana";
			// The kinds join the key: furigana-only and dual share text
			// and folds but render differently, so switching between them
			// must reconvert, never replay the other's HTML.
			const key = furiganaRequestKey(
				`${[...localAids].sort().join("+")}\n${aidBase}`,
				message.pasteFolds
			);
			if (key === furiganaKey) {
				// Same conversion already shown or loading: badges may
				// have changed, so re-stamp, but never reconvert and
				// never touch parent busy state.
				stamp();
				return;
			}
			furiganaKey = key;
			reportAidLoading(true);
			const run = ++aidRun;
			const snapshot = renderBaseSnapshot(aidContent);
			rendered = snapshot;
			void enhanceBase(snapshot, run)
				.then((base) => {
					if (run !== aidRun || base === null) return;
					return aidHtml(base, mode, aidPreferred).then(
						(aided) => {
							if (run !== aidRun) return;
							html = aided;
							stamp();
						},
						(error: unknown) => {
							// Conversion failed: unpin via the caller. The
							// two-arg form keeps stamp() errors out of here.
							// Async reads never subscribe the effect, so the
							// callback identity is safe to touch here.
							if (run !== aidRun) return;
							console.warn("[furigana] conversion failed:", error);
							const first =
								error instanceof Error
									? error.message.split("\n")[0]
									: String(error);
							onAidError?.(
								message.id,
								(first ?? "").slice(0, 140) || undefined
							);
						}
					);
				})
				.finally(() => {
					if (run === aidRun) reportAidLoading(false);
				});
			return;
		}
		if (furiganaKey !== null) furiganaKey = null;
		reportAidLoading(false);
		aidRun++; // invalidate any in-flight furigana conversion
		const snapshot = renderBaseSnapshot(content);
		rendered = snapshot;
		html = snapshot.html;
		if (!streaming && snapshot.codes.length > 0) {
			const run = ++highlightRun;
			void paintCode(snapshot, () => run === highlightRun).then(() => {
				if (run === highlightRun) stamp();
			});
		} else {
			stamp();
		}
	});

	function badgeIdOf(target: EventTarget | null): string | null {
		return (
			closestFromTarget(target, "[data-ann-badge]")?.dataset.annBadge ?? null
		);
	}

	/**
	 * Hovering a badge previews its yellow wash. Keyboard focus stays
	 * wash-free on purpose: Tab reaches the markers, never the highlights.
	 */
	/**
	 * Wash-clear hysteresis, in ms: a hand trembles at the badge's
	 * edge, and every over/out crossing repaints instantly — rapid
	 * paint/clear reads as the marker flickering. The hysteresis lives
	 * once for all bodies (see hoverWash): a per-body null timer lets
	 * a gapped badge-to-badge slide clobber the fresh wash, reading
	 * as flicker on multi-annotation chats.
	 */
	function onBadgeOver(event: MouseEvent): void {
		const id = badgeIdOf(event.target);
		// Pointed at plain text: a pending clear owns the null
		// report (mouseout always lands before this mouseover, so
		// the timer is already armed) — reporting here too would
		// clear inside the hysteresis window it just opened.
		badgeHover((wash) => onBadgeHover?.(wash), id);
	}

	function onBadgeOut(event: MouseEvent): void {
		const to = closestFromTarget(event.relatedTarget, "[data-ann-badge]");
		badgeHover((wash) => onBadgeHover?.(wash), null, { toBadge: to !== null });
	}

	/** Press point for the unfold below: a drag that ends on a folded
	block selected its label — unfolding would detach the highlight
	(only true clicks unfold). Keyboard clicks carry no press point
	(detail 0) and always unfold. */
	let chromeDown: { x: number; y: number } | null = null;
	/** A live highlight inside this block owns the click: unfolding
	would detach it (label drags end selected), so clicks over a
	highlight keep selecting and only selection-free clicks unfold. */
	function blockHoldsHighlight(block: Element): boolean {
		try {
			const live = window.getSelection();
			if (!live || live.isCollapsed || live.toString() === "") return false;
			const anchor = live.anchorNode;
			const focus = live.focusNode;
			return (
				(!!anchor && block.contains(anchor)) ||
				(!!focus && block.contains(focus))
			);
		} catch {
			return false;
		}
	}
	function onBodyClick(event: MouseEvent): void {
		// A Learning word tapped (its card opens as before): a miss for
		// its review, and no pass for it in this reply.
		const learned = closestFromTarget(event.target, ".ccez-learning");
		if (learned && learning)
			tappedWord(
				String(message.id),
				learning.lang,
				learned.dataset.head ?? learned.textContent ?? ""
			);
		const unfoldedDrag =
			event.detail > 0 &&
			chromeDown !== null &&
			Math.hypot(event.clientX - chromeDown.x, event.clientY - chromeDown.y) >
				4;
		// History tag popup: buttons act (delegated Copy/OCR — raw
		// {@html} carries no Svelte handlers), the collapsed tag and
		// the X toggle the popup. Buttons win over the toggle; both
		// stay below in the article, which ignores tag presses
		// entirely (click-away and ESC close from the parent).
		const sentButton = closestFromTarget(event.target, "[data-sent-action]");
		if (sentButton) {
			onAttachAction?.(
				(sentButton.dataset.sentAction ?? "copy") as SentTagAction,
				sentButton.dataset.attachId ?? ""
			);
			return;
		}
		const sentToggle = closestFromTarget(event.target, "[data-sent-toggle]");
		if (sentToggle) {
			onTagToggle?.(sentToggle.dataset.sentToggle ?? "");
			return;
		}
		const badge = closestFromTarget(event.target, "[data-ann-badge]");
		if (badge) {
			const rect = badge.getBoundingClientRect();
			// Stamped from AnnotationMark ids (applyMarks); dataset erases
			// the brand, so cast it back at this boundary.
			onBadgeClick?.((badge.dataset.annBadge ?? "") as AnnotationId, {
				x: rect.left + rect.width / 2,
				y: rect.bottom
			});
			return;
		}
		const fold = closestFromTarget(event.target, "[data-paste-fold]");
		if (fold) {
			onFoldToggle?.(Number(fold.dataset.pasteFold ?? -1));
			return;
		}
		// Display math chrome: `$` flips rendered/raw, the copy icon
		// copies the TeX, and a left click on a folded block unfolds it
		// (right-click toggles the fold).
		const mathWrap = closestFromTarget(event.target, "[data-math-index]");
		if (mathWrap && rendered) {
			const index = Number(mathWrap.dataset.mathIndex ?? -1);
			const entry = rendered.maths[index];
			// Entry lookup stays: copy needs the TeX.
			if (!entry) return;
			if (closestFromTarget(event.target, ".ccez-math-tex")) {
				// Recorded alongside the toggle: stamp re-applies it
				// after async html swaps (shiki, aids) rebuild the DOM.
				if (mathWrap.dataset.mathRaw === "1") {
					mathWrap.removeAttribute("data-math-raw");
					rawMaths.delete(index);
				} else {
					mathWrap.dataset.mathRaw = "1";
					rawMaths.add(index);
				}
				return;
			}
			if (closestFromTarget(event.target, ".ccez-math-copy")) {
				if (!navigator.clipboard) onToast?.("Couldn't copy to the clipboard.");
				else
					void navigator.clipboard
						.writeText(mathCopyText(entry.tex, entry.kind))
						.then(
							() => onToast?.("Copied"),
							() => onToast?.("Couldn't copy to the clipboard.")
						);
				return;
			}
			if (
				mathWrap.classList.contains("ccez-math") &&
				mathWrap.dataset.folded === "1"
			) {
				// A drag ending here selected the folded label: unfolding
				// would detach that highlight (see chromeDown above).
				if (unfoldedDrag || blockHoldsHighlight(mathWrap)) return;
				mathWrap.removeAttribute("data-folded");
				return;
			}
			// Bodies never copy: rendered and raw TeX are plain
			// I-beam selection surfaces (annotatable like any text),
			// and the copy icon is the only clipboard path (inline
			// wraps `$`, display `$$`).
			return;
		}
		// Headless code chrome: the pre is a native selection surface,
		// so clicks there never copy. Copy lives on the icon button
		// alone (folding rides `data-folded`, wired elsewhere). A left
		// click on a folded block unfolds it; right-click toggles.
		const codeBlock = closestFromTarget(event.target, ".ccez-code");
		if (!codeBlock || !rendered) return;
		if (codeBlock.dataset.folded === "1") {
			if (unfoldedDrag || blockHoldsHighlight(codeBlock)) return;
			codeBlock.removeAttribute("data-folded");
			return;
		}
		const copyButton = closestFromTarget(event.target, "[data-code-copy]");
		const runButton = closestFromTarget(event.target, "[data-code-run]");
		if (runButton) {
			// Only the app's own button runs anything (render.ts RUN_KEY).
			if (isOurRunButton(runButton))
				onRunBlock(Number(runButton.dataset.codeRun ?? -1));
			return;
		}
		if (!copyButton) {
			// Plain clicks on code select normally; code is never
			// edited in place.
			return;
		}
		const index = Number(copyButton.dataset.codeCopy ?? -1);
		const entry = rendered.codes[index];
		if (!entry) return;
		if (!navigator.clipboard) onToast?.("Couldn't copy to the clipboard.");
		else
			void navigator.clipboard.writeText(entry.code).then(
				() => onToast?.("Copied"),
				() => onToast?.("Couldn't copy to the clipboard.")
			);
	}

	/**
	 * Local Code Run output stamping: captured stdout/stderr live in
	 * component state (the sanitized HTML owns the block, not Svelte),
	 * so every post-flush stamp re-attaches them after re-renders
	 * (e.g. Shiki enhancement) wipe the DOM. Text-only, never HTML.
	 */
	function stampRunOutputs(): void {
		if (!bodyEl) return;
		for (const block of bodyEl.querySelectorAll(".ccez-code")) {
			const run = block.querySelector("[data-code-run]");
			const index = Number(run?.getAttribute("data-code-run") ?? -1);
			if (Number.isNaN(index) || index < 0) continue;
			const output = runOutputs[index];
			if (runningBlocks[index] !== true && output === undefined) continue;
			if (output === "") {
				// Silent run: no tray at all (a re-run clears a stale one).
				block.querySelector(":scope > .ccez-code-output")?.remove();
				continue;
			}
			let out = block.querySelector<HTMLElement>(":scope > .ccez-code-output");
			if (!out) {
				out = document.createElement("div");
				out.className = "ccez-code-output";
				out.dataset.codeOutput = String(index);
				block.appendChild(out);
			}
			const text = output ?? ui("Running…");
			if (out.textContent !== text) out.textContent = text;
		}
	}

	/**
	 * Run-button click (user-initiated only): executes the block
	 * locally via the backend, or stamps the disabled/no-runner
	 * reason where no shell exists. Never throws into teardown.
	 */
	function onRunBlock(index: number): void {
		const entry = rendered?.codes[index];
		if (!entry || runningBlocks[index] === true) return;
		runningBlocks[index] = true;
		stampRunOutputs();
		void runCodeBlock(entry.lang, entry.code).then((outcome) => {
			delete runningBlocks[index];
			runOutputs[index] = codeRunBody(outcome);
			stampRunOutputs();
		});
	}
</script>

{#if folded}
	<button
		type="button"
		class="folded-preview"
		aria-label={ui("Unfold this message")}
		title={ui("Unfold this message")}
		onclick={() => onUnfold?.()}
		>{foldPreviewText(message.content, foldPreview)}</button
	>
{:else}
	<!-- Delegated in-block code copy buttons live inside the sanitized HTML. -->
	<!-- The key swaps only for pinned model-aid text: previews and local
	ruby render in place (readings fading in) so hovering never flashes
	the body or moves the row. -->
	{#key textOverride && !aidPreview ? "model" : "plain"}
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions, a11y_mouse_events_have_key_events -->
		<!-- Badge wash is hover-only by decision (see onBadgeOver): Tab reaches markers, never highlights. -->
		<div
			class="rendered"
			lang={bodyLang}
			class:aid-swap={!preview}
			class:aid-space={aidSpace}
			class:aid-tall={aidSpace && aidTall}
			bind:this={bodyEl}
			onmousedown={(e) => (chromeDown = { x: e.clientX, y: e.clientY })}
			onclick={onBodyClick}
			onmouseover={onBadgeOver}
			onmouseout={onBadgeOut}
		>
			<!-- eslint-disable-next-line svelte/no-at-html-tags -- html is DOMPurify-sanitized in render.ts -->
			{@html html}
			{#if correction}
				<!-- Correction diff under the user's own words: deleted
				runs strike, inserted runs underline. Tokens are escaped
				in correction.ts, so no sanitizer runs here. -->
				<!-- eslint-disable-next-line svelte/no-at-html-tags -- escaped in correction.ts, spans only -->
				<div class="correction">{@html correction}</div>
			{/if}
		</div>
	{/key}
{/if}

<style>
	/* Learning words: their own underline colour, the text as it is (as in the owner's other apps). */
	:global(.ccez-learning) {
		text-decoration: underline;
		text-decoration-color: #fa8c73;
		text-decoration-thickness: 1.5px;
		text-underline-offset: 3px;
	}
	.rendered {
		word-break: break-word;
		font-size: calc(0.92rem * var(--font-scale, 1));
		/* Line spacing slider (Settings → Messages), never automatic. */
		line-height: var(--msg-line-height, 1.5);
		/* The one selectable surface in the article (see article's
		user-select: none): I-beam lives here and only here. */
		user-select: text;
		-webkit-user-select: text;
		cursor: text;
	}
	/* Correction diff under the user's own words: small, separated
	by a hairline, quiet enough to scan past. Deleted runs strike in
	the quiet voice, inserted runs underline in the ok color. */
	.correction {
		margin-top: 0.45rem;
		padding-top: 0.35rem;
		border-top: 1px solid #e5e5ea;
		border-top: 1px solid var(--line);
		font-size: 0.85em;
		color: #6e6e73;
		color: var(--muted);
	}
	.correction :global(.corr-del) {
		text-decoration: line-through;
	}
	.correction :global(.corr-ins) {
		text-decoration: underline;
		color: #1f7a4d;
		color: var(--ok);
	}
	.folded-preview {
		display: block;
		background: none;
		border: 0;
		padding: 0;
		/* Phones truncate folded messages to ~three words: the full
		first line is a paragraph on a 360px column. Desktop keeps
		the whole line under its ellipsis. */
		:global(.app[data-android]) & {
			max-width: 22ch;
		}
		font-family: inherit;
		color: #6e6e73;
		color: var(--muted);
		font-size: 0.85rem;
		text-align: left;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		/* Cap at the container: as a flex item the button sized to
		its nowrap content and ran past the article (long CJK first
		lines reached full screen width) instead of clipping. */
		max-width: 100%;
		cursor: pointer;
	}
	/* Injected paste-fold marker (sanitized HTML): the composer's tag
	look (body ink bold on light, muted bold on dark), never a pill
	and never link blue — it reads as message text that happens to
	click. Collapse brackets keep their blue (they frame expanded
	text, a different signal). */
	.rendered :global(button.paste-fold) {
		font: inherit;
		font-weight: 700;
		color: #1c1c1e;
		color: var(--ink);
		background: none;
		border: 0;
		padding: 0;
		cursor: pointer;
	}
	:global(html[data-theme="dark"])
		.rendered
		:global(button.paste-fold:not(.paste-fold-bracket)) {
		color: #98989f;
		color: var(--muted);
	}
	/* Collapse brackets ride a hair high: the tall bracket glyphs
	otherwise sit bottom-heavy beside x-height text. em-based, so
	font scaling carries the nudge. Blue stays, and bold like the
	tags: brackets frame expanded text, unlike the collapsed tags
	above, but at body size regular blue reads washed out. */
	.rendered :global(button.paste-fold-bracket) {
		position: relative;
		top: -0.07em;
		font-weight: 700;
		color: #007aff;
		color: var(--accent);
	}
	/* Aid swaps fade the incoming body in, and fresh readings fade in
	where they land: the model key remounts on tashkeel flips, while
	local ruby renders in place so the base text never flashes. */
	@keyframes aid-swap {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}
	.rendered.aid-swap {
		animation: aid-swap 0.18s ease;
	}
	/* Aid-space marks blocks that can carry ruby (marked cjk at render,
	including list items now that aids keep list structure). An English
	paragraph in a mixed message keeps its normal leading, so its
	selection highlight hugs the text instead of spanning the ruby
	void above.
	WebKit sizes in-flow ruby annotations by glyphs (no line-height
	trick contains them), so the tall reservation itself must cover
	base plus annotation once readings land: 2.7 swallows the measured
	overhang with headroom for other stacks. aid-tall tracks the
	rendered readings, so toggling off collapses back to tight. */
	.rendered.aid-space :global(p.cjk),
	.rendered.aid-space :global(li.cjk) {
		/* pretty rebalances CJK lines short and uneven across
		paragraphs (kinsoku + ruby spans confuse it): fill the column
		with plain wrapping like before. */
		text-wrap: auto;
	}
	.rendered.aid-tall :global(p.cjk),
	.rendered.aid-tall :global(li.cjk) {
		line-height: 2.7;
	}
	.rendered.aid-space :global(p.cjk) {
		/* Tall lines swallow the base 0.4em gap, so CJK paragraphs get
		a fuller break plus the standard 1em first-line indent (字下げ):
		three paragraphs read as three even before ruby loads. */
		margin: 0.9em 0;
		text-indent: 1em;
	}
	.rendered.aid-space :global(p.cjk:last-child) {
		/* The break belongs between paragraphs, not between the last
		line and the action row (outranks the rule above). */
		margin-bottom: 0;
	}
	/* The native selection callout stays enabled over message text:
	Apple gives apps no way to extend it, so our Annotate button
	floats above the highlight while the system bubble (Copy /
	Translate) keeps its below slot. Selection itself is unaffected:
	handles, drags, and JS ranges all still work. */
	/* Reading base: inline span, breaking between tokens exactly like
	unannotated text in every engine (native ruby reserves the
	annotation's width per base — and WebKit ignores out-of-flow
	positioning on rt entirely — pushing characters down a line).
	Relative only as the positioning context for its reading. */
	.rendered :global(.frb) {
		position: relative;
		/* Atomic: a multi-kanji base must never fragment across a line
		break — an absolutely positioned reading centers against the
		fragmented box and lands shifted right of its kanji. Whole
		tokens wrap to the next line instead. */
		white-space: nowrap;
	}
	/* Readings are overlay, never layout: absolutely positioned above
	the base, centered, painting into the aid-space leading reserved
	on cjk paragraphs — vertical rhythm unchanged, breaking matches
	plain text exactly, and quote extraction strips them as before. */
	.rendered :global(.frt) {
		position: absolute;
		bottom: 100%;
		left: 50%;
		transform: translateX(-50%);
		/* Optical: readings sit right of their kanji, so pull back
		(absolute, never layout). Em, not px: the pull scales with
		the reading on every client (see the per-OS lines below). */
		margin-left: -0.3em;
		white-space: nowrap;
		font-size: 0.62em;
		line-height: 1.2;
		color: #6e6e73;
		color: var(--muted);
		pointer-events: none;
	}
	/* Entrance fade everywhere except iOS, where it breaks the reveal
	(visible flicker/shift). .app carries data-ios, outside this
	component, hence the leading :global. */
	:global(.app:not([data-ios])) .rendered :global(.frt) {
		animation: frt-in 0.18s ease;
	}
	/* Per-platform nudge: kana bearings differ per OS font (Hiragino
	on iOS needs a stronger pull than desktop). Scoped so each
	platform keeps its own tuned value — every pull rides em so it
	scales with the reading at any font size. */
	:global(.app[data-ios]) .rendered :global(.frt) {
		margin-left: -0.9em;
	}
	/* Same leftward pull on Android (eyeballed on-device to match
	iOS), in em like the rest. data-android is also set on iPhones
	(any phone), so iOS is excluded — it keeps its own line above. */
	:global(.app[data-android]:not([data-ios])) .rendered :global(.frt) {
		margin-left: -0.9em;
	}
	/* Same pull on macOS desktop: its kana also renders in Hiragino
	with the same left bearing. Calibrated in-browser at 16–48px
	base: the natural offset is exactly 0.5x the base size right,
	so the pull rides `em` (.frt is 0.62em: -0.8em ≈ -0.5x base) and
	stays centered at any font scale — a fixed px value undershoots
	huge type and overshoots small type. data-mac is also set on
	iPads in desktop mode — iOS keeps its own line above. */
	:global(.app[data-mac]:not([data-ios])) .rendered :global(.frt) {
		margin-left: -0.8em;
	}
	@keyframes frt-in {
		from {
			opacity: 0;
		}
		to {
			opacity: 1;
		}
	}
	.rendered :global(p) {
		margin: 0.4em 0;
	}
	.rendered :global(p:first-child) {
		margin-top: 0;
	}
	.rendered :global(p:last-child) {
		margin-bottom: 0;
	}
	.rendered :global(pre) {
		background: #f1f1f4;
		background: var(--bg-wash);
		border-radius: 8px;
		padding: 0.6rem 0.8rem;
		overflow-x: auto;
		font-size: 0.82rem;
		line-height: 1.45;
	}
	.rendered :global(pre),
	.rendered :global(code) {
		font-family:
			"Fira Code", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
	}
	.rendered :global(:not(pre) > code) {
		background: #f1f1f4;
		background: var(--bg-wash);
		border-radius: 5px;
		padding: 0.05rem 0.3rem;
		font-size: 0.85em;
	}
	.rendered :global(table) {
		/* Keep the selected text size. Wrap at word boundaries and let
		wide tables scroll without widening the whole conversation. */
		display: block;
		overflow-x: auto;
		word-break: normal;
		border-collapse: collapse;
		font-size: inherit;
	}
	.rendered :global(th),
	.rendered :global(td) {
		border: 1px solid #c7c7cc;
		border: 1px solid var(--line);
		padding: 0.25rem 0.6rem;
	}
	/* Quoted passages are reading material (translations, cited
	text), not metadata: body ink, with the bar as the quote signal.
	Muting them washed out long passages on light theme. The 4px bar
	plus airy margins sets the passage apart as a block — no wash, no
	accent bar, no italics (they degrade CJK). */
	/* Messages read left-aligned, but an RTL list's markers and an
	RTL quote's bar sit on the right: these align to their start so
	the marker or bar stays beside its text, not across the column. */
	.rendered :global(:is(ul, ol, li, blockquote):dir(rtl)) {
		text-align: start;
	}
	/* An item whose direction differs from its list's (one Arabic
	line in an English list) keeps its marker inside the box: outside,
	it would hang past the list's other edge, off the column. */
	.rendered :global(:is(ul, ol):dir(ltr) > li:dir(rtl)),
	.rendered :global(:is(ul, ol):dir(rtl) > li:dir(ltr)) {
		list-style-position: inside;
	}
	.rendered :global(blockquote) {
		margin: 0.6em 0;
		padding-inline-start: 0.9rem;
		border-inline-start: 4px solid #8e8e93;
		border-color: var(--line-hover);
		color: #1c1c1e;
		color: var(--ink);
	}
	.rendered :global(.ccez-code code) {
		cursor: text;
	}
	.rendered :global(.ccez-code) {
		position: relative;
		margin: 0.5em 0;
		border: 1px solid #e5e5ea;
		border: 1px solid var(--line-soft);
		border-radius: 8px;
		overflow: hidden;
		/* Hug the code instead of filling the column: short snippets
		read as blocks, long lines still scroll inside the pre. */
		width: fit-content;
		max-width: 100%;
		min-width: min(12rem, 100%);
	}
	/* Headless code chrome: the pre is a native selection surface
	(I-beam, selectable text, never copy-on-click). Copy lives on the
	icon button alone — ghosted like the message-button copy control,
	pinned top-right inside the block. */
	.rendered :global(.ccez-code-copy) {
		position: absolute;
		top: 0.3rem;
		right: 0.3rem;
		display: inline-flex;
		align-items: center;
		border: 0;
		background: none;
		padding: 0.15rem;
		line-height: 0;
		color: #6e6e73;
		color: var(--muted);
		cursor: pointer;
	}
	.rendered :global(.ccez-code-copy:hover) {
		color: #1c1c1e;
		color: var(--ink);
	}
	.rendered :global(.ccez-code-copy .action-glyph),
	.rendered :global(.ccez-code-run .action-glyph) {
		height: 1rem;
		width: 1rem;
	}
	/* Code Run: play-icon button pinned top-right beside copy (top-left
	stays a clean selection surface for drag-selects), plus the
	captured-output tray under the pre. */
	.rendered :global(.ccez-code-run) {
		position: absolute;
		top: 0.3rem;
		right: 1.7rem;
		display: inline-flex;
		align-items: center;
		border: 0;
		background: none;
		padding: 0.15rem;
		line-height: 0;
		color: #6e6e73;
		color: var(--muted);
		cursor: pointer;
	}
	.rendered :global(.ccez-code-run:hover) {
		color: #1c1c1e;
		color: var(--ink);
	}
	.rendered :global(.ccez-code-output) {
		border-top: 1px solid #e5e5ea;
		border-top: 1px solid var(--line-soft);
		background: #f7f7f8;
		background: var(--panel);
		padding: 0.4rem 0.6rem;
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		font-size: 0.75rem;
		line-height: 1.45;
		white-space: pre-wrap;
		word-break: break-word;
		max-height: 16rem;
		overflow: auto;
	}
	.rendered :global(.ccez-code pre) {
		margin: 0;
		border-radius: 0;
		background: #fff;
		background: var(--field);
		/* Right gutter clears the run + copy icons pinned top-right,
		so code never slides underneath them. */
		padding: 0.4rem 3.4rem 0.4rem 0.6rem;
		cursor: text;
		user-select: text;
		-webkit-user-select: text;
	}
	/* Folded code swaps the pre for its collapsed label
	(`python · 13 LOC`), so the fold still reads as code. */
	.rendered :global(.ccez-code-foldedlabel) {
		display: none;
		padding: 0.4rem 0.6rem;
		background: #fff;
		background: var(--field);
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		font-size: 0.75rem;
		color: #6e6e73;
		color: var(--muted);
		white-space: nowrap;
		/* Folded labels are chrome, not content: quoting
		`python · N LOC` annotates nothing, and a badge stamped on
		the label orphans on unfold — so labels never select
		(clicks still unfold), and picks start in the unfolded
		body instead. */
		user-select: none;
		-webkit-user-select: none;
	}
	/* Folded code is label-only: no 12rem floor, so no dead space
	sits right of the LOC. The whole folded block is one affordance
	(left-click unfolds), so it reads pointer, not the I-beam. */
	.rendered :global(.ccez-code[data-folded="1"]) {
		min-width: 0;
		cursor: pointer;
	}
	.rendered :global(.ccez-code[data-folded="1"] pre) {
		display: none;
	}
	.rendered :global(.ccez-code[data-folded="1"] .ccez-code-foldedlabel) {
		display: block;
	}
	/* Folded code is label-only: the copy and Run buttons belong to
	the body, so they hide with the pre instead of floating over the
	collapsed label. */
	.rendered :global(.ccez-code[data-folded="1"] .ccez-code-copy),
	.rendered :global(.ccez-code[data-folded="1"] .ccez-code-run) {
		display: none;
	}
	/* No local runner in the Android shell, so runnable fences keep
	copy alone there: display:none drops the button from taps, tabs,
	and the accessibility tree alike. iOS keeps it (browser fallback
	stamps the no-runner reason instead of breaking). */
	:global(.app[data-android]:not([data-ios]))
		.rendered
		:global(.ccez-code-run) {
		display: none;
	}
	/* LaTeX math (main chat only): display blocks carry copy + `$`
	chrome, fold into a `latex · N LOC` label, and clicking the body
	copies the TeX with its delimiters. Inline math renders bare. */
	.rendered :global(.ccez-math) {
		position: relative;
		margin: 0.5em 0;
		border: 1px solid #e5e5ea;
		border: 1px solid var(--line-soft);
		border-radius: 8px;
		overflow: hidden;
		width: fit-content;
		max-width: 100%;
		min-width: min(12rem, 100%);
	}
	/* Folded math is label-only: no 12rem floor and no buttons, so no
	dead space sits right of the LOC. Same single affordance as
	folded code: pointer, not the I-beam. */
	.rendered :global(.ccez-math[data-folded="1"]) {
		min-width: 0;
		cursor: pointer;
	}
	.rendered :global(.ccez-math-copy),
	.rendered :global(.ccez-math-tex) {
		position: absolute;
		top: 0.3rem;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		/* One shared box: the copy glyph brings its own 1rem height
		while `$` is bare text, so equal height (not line-height
		games — a zero line box collapses the button and the glyph
		overflows upward) is what centers them on each other. Exact
		equal widths too, so the centered pair below is truly centered. */
		height: 1.3rem;
		width: 1.3rem;
		box-sizing: border-box;
		border: 0;
		background: none;
		padding: 0.15rem;
		line-height: 1;
		color: #6e6e73;
		color: var(--muted);
		cursor: pointer;
	}
	/* Top-centered pair: chrome position never depends on the
	equation's width, so buttons sit still across renders instead
	of riding the block's right edge. */
	.rendered :global(.ccez-math-copy) {
		left: calc(50% + 0.2rem);
		line-height: 0;
	}
	/* Upright `$`: italic skewed the mark off the copy icon. Bold,
	so the thin monospace mark reads at the copy glyph's weight
	instead of washing out beside it. */
	.rendered :global(.ccez-math-tex) {
		right: calc(50% + 0.2rem);
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		font-size: 0.85rem;
		font-style: normal;
		font-weight: 700;
	}
	/* Chrome buttons never join a text selection: dragging across a
	block would otherwise bake `$` and icon-button text into the
	highlight and the quote. Clicks still work — this only opts out
	of selection. */
	.rendered :global(.ccez-math-tex),
	.rendered :global(.ccez-math-copy),
	.rendered :global(.ccez-code-copy),
	.rendered :global(.ccez-code-run) {
		user-select: none;
		-webkit-user-select: none;
	}
	/* … nor paint selected: a range crossing into the next block
	paints its highlight rect over these buttons too (user-select
	only keeps them out of the copied text), so their selection
	paints transparent. */
	.rendered :global(.ccez-math-tex::selection),
	.rendered :global(.ccez-math-copy::selection),
	.rendered :global(.ccez-code-copy::selection),
	.rendered :global(.ccez-code-run::selection) {
		background: transparent;
	}
	.rendered :global(.ccez-math-copy:hover),
	.rendered :global(.ccez-math-tex:hover) {
		color: #1c1c1e;
		color: var(--ink);
	}
	.rendered :global(.ccez-math-copy .action-glyph) {
		height: 1rem;
		width: 1rem;
	}
	.rendered :global(.ccez-math-foldedlabel) {
		display: none;
		padding: 0.4rem 0.6rem;
		background: #fff;
		background: var(--field);
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		font-size: 0.75rem;
		color: #6e6e73;
		color: var(--muted);
		white-space: nowrap;
		/* Same as code above: folded labels are chrome, never
		selectable text (clicks unfold; picks start unfolded). */
		user-select: none;
		-webkit-user-select: none;
	}
	.rendered :global(.ccez-math[data-folded="1"] .ccez-math-foldedlabel) {
		display: block;
	}
	.rendered :global(.ccez-math[data-folded="1"] .ccez-math-body),
	.rendered :global(.ccez-math[data-folded="1"] .ccez-math-raw),
	.rendered :global(.ccez-math[data-folded="1"] .ccez-math-copy),
	.rendered :global(.ccez-math[data-folded="1"] .ccez-math-tex) {
		display: none;
	}
	.rendered :global(.ccez-math-body) {
		/* Top room clears the centered `$` + copy pair, so equations
		never slide underneath them — and no right gutter, so the
		block's width is the equation's own. */
		padding: 2.2rem 0.8rem 0.6rem;
		background: #fff;
		background: var(--field);
		overflow-x: auto;
		cursor: text;
		user-select: text;
		-webkit-user-select: text;
	}
	/* Raw source view (`$` toggle): the rendered body hides and the
	TeX shows as selectable text. */
	.rendered :global(.ccez-math-raw) {
		display: none;
		margin: 0;
		/* Same top room as the body: the chrome pair stays put when
		`$` flips rendered to source. */
		padding: 2.2rem 0.8rem 0.6rem;
		background: #fff;
		background: var(--field);
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		font-size: 0.8rem;
		white-space: pre-wrap;
		word-break: break-word;
		cursor: text;
		user-select: text;
		-webkit-user-select: text;
	}
	.rendered :global(.ccez-math[data-math-raw="1"] .ccez-math-body) {
		display: none;
	}
	.rendered :global(.ccez-math[data-math-raw="1"] .ccez-math-raw) {
		display: block;
	}
	/* Folded wins over the raw-source view: folding a `$`-toggled
	block leaves the label only, like any other fold (the raw-view
	rule above would otherwise out-order the fold). */
	.rendered
		:global(.ccez-math[data-folded="1"][data-math-raw="1"] .ccez-math-raw) {
		display: none;
	}
	/* Inline math renders bare — no bar mid-sentence — so the line
	keeps its rhythm; KaTeX inherits the message color and scale. */
	.rendered :global(.ccez-math-inline) {
		display: inline-flex;
		align-items: baseline;
		border: 1px solid #e5e5ea;
		border: 1px solid var(--line-soft);
		border-radius: 6px;
		padding: 0 0.3rem;
		background: #fff;
		background: var(--field);
		/* One equation, one line: an inline run must never split
		after a relation onto a second line. */
		white-space: nowrap;
	}
	.rendered :global(.ccez-math-inline .ccez-math-body) {
		padding: 0;
		background: none;
		overflow: visible;
		cursor: text;
	}
	/* Inline chrome rides the line: static pair after the equation
	(no absolute top bar mid-sentence), cap-height so the row keeps
	its rhythm. Same muted voice as the block pair, same no-select
	and hover-ink treatment above. */
	.rendered :global(.ccez-math-inline .ccez-math-copy),
	.rendered :global(.ccez-math-inline .ccez-math-tex) {
		position: static;
		height: 1em;
		width: 1em;
		padding: 0 0.1em;
		margin-left: 0.25em;
		line-height: 1;
		/* The row aligns on the equation's baseline, but the `$`
		text button and the svg copy button baseline differently —
		self-centering both boxes puts the pair on each other while
		the equation keeps the line's rhythm. */
		align-self: center;
	}
	.rendered :global(.ccez-math-inline .ccez-math-copy .action-glyph) {
		height: 0.85em;
		width: 0.85em;
	}
	.rendered :global(.ccez-math-inline .ccez-math-tex) {
		font-size: 0.85em;
	}
	/* Inline raw source: hidden until `$` flips it, then monospace
	in place of the rendered equation (no block padding mid-line). */
	.rendered :global(.ccez-math-inline .ccez-math-raw) {
		display: none;
		padding: 0;
		margin: 0;
		background: none;
		font-size: 0.85em;
		white-space: normal;
		word-break: break-word;
	}
	.rendered :global(.ccez-math-inline[data-math-raw="1"] .ccez-math-body) {
		display: none;
	}
	.rendered :global(.ccez-math-inline[data-math-raw="1"] .ccez-math-raw) {
		display: inline;
	}
	/* KaTeX inherits the theme ink and is never colorized: a second
	math palette would fight the theme and hurt readability, so
	equations follow the message color in both themes for free. */
	.rendered :global(.ccez-math .katex),
	.rendered :global(.ccez-math-inline .katex) {
		color: inherit;
	}
	/* Ruby base text paints the selection tint explicitly: without
	this some phone WebViews leave ruby-annotated CJK highlights
	invisible (the readings themselves stay unselectable by design). */
	.rendered :global(ruby::selection) {
		background: var(--sel-tint);
	}
	/* Reading-aid text is overlay, not content: never selectable,
	so it stays out of selections and selection-copies. */
	.rendered :global(.frt) {
		user-select: none;
		-webkit-user-select: none;
	}
	/* Pinyin rides native ruby instead of overlay spans: the engine
	expands each base to fit its own annotation exactly, so space
	appears only where a reading overflows its Hanzi — neighbors never
	collide and fitting readings cost nothing. (Furigana keeps overlay
	spans: kana readings fit their bases, and overlay keeps them out of
	layout and selection entirely.) */
	.rendered :global(ruby) {
		ruby-align: center;
	}
	.rendered :global(rt) {
		font-size: 0.62em;
		/* Readings are paint, never picks: keep the touch landing
		on the Hanzi like the furigana overlay (pointer-events
		there), or Android long-press snaps to the reading with
		handles and no highlight. */
		pointer-events: none;
		-webkit-touch-callout: none;
		/* Zero strut: the annotation's line box contributes nothing, so
		no engine grows the line for it — glyphs paint into the
		aid-space leading reserved above. No entrance fade: it read as
		flicker on reveal. (iOS 26.5 sizes the annotation by glyphs past
		the zero strut and clears the reservation by ~1px anyway — the
		iOS override below fits it back. Pinning then moves nothing.) */
		line-height: 0;
		color: #6e6e73;
		color: var(--muted);
		/* Keeps readings out of drag-select copies on engines that
		honor it (Chromium); the Copy button reads message source, so
		it never sees readings either way. */
		user-select: none;
		-webkit-user-select: none;
	}
	/* Per-platform fit: iOS WebKit sizes in-flow ruby annotations by
	glyphs, and at 0.62em their extents clear the 2.7 aid-space strut
	by ~1px — pinning grows the line and drops the base, the buttons,
	and everything below (measured +1px block / +1px base on iPhone
	WebKit 26.5, zero on desktop). 0.6em fits the tallest stacks
	(nǚ lǜ zhuāng chuāng) with the rightward spread untouched;
	desktop and Android keep 0.62 (Android gets its line here once
	it's eyeballed on-device). */
	:global(.app[data-ios]) .rendered :global(rt) {
		font-size: 0.6em;
	}
	/* Shiki emits light colors inline + dark variants as CSS variables. */
	/* Dark theme, gated on the resolved scheme (<html data-theme>)
	instead of the OS query, so the settings switch can pin it. */
	:global(html[data-theme="dark"]) .folded-preview {
		color: #98989f;
		color: var(--muted);
	}
	:global(html[data-theme="dark"]) .rendered :global(pre) {
		background: #1c1c1e;
		background: var(--bg-raised);
	}
	:global(html[data-theme="dark"]) .rendered :global(th),
	:global(html[data-theme="dark"]) .rendered :global(td) {
		border-color: #48484a;
		border-color: var(--line);
	}
	:global(html[data-theme="dark"]) .rendered :global(blockquote) {
		border-color: #636366;
		border-color: var(--line-hover);
		color: #f2f2f7;
		color: var(--ink);
	}
	:global(html[data-theme="dark"]) .rendered :global(.ccez-code) {
		border-color: #38383a;
		border-color: var(--line-soft);
	}
	:global(html[data-theme="dark"]) .rendered :global(.ccez-code-copy) {
		color: #98989f;
		color: var(--muted);
	}
	:global(html[data-theme="dark"]) .rendered :global(.ccez-code-copy:hover) {
		color: #f2f2f7;
		color: var(--ink);
	}
	:global(html[data-theme="dark"]) .rendered :global(.ccez-code-run) {
		color: #98989f;
		color: var(--muted);
	}
	:global(html[data-theme="dark"]) .rendered :global(.ccez-code-run:hover) {
		color: #f2f2f7;
		color: var(--ink);
	}
	:global(html[data-theme="dark"]) .rendered :global(.ccez-code-output) {
		border-color: #38383a;
		border-color: var(--line-soft);
		background: #101013;
		background: var(--field);
	}
	:global(html[data-theme="dark"]) .rendered :global(.ccez-math),
	:global(html[data-theme="dark"]) .rendered :global(.ccez-math-inline) {
		border-color: #38383a;
		border-color: var(--line-soft);
	}
	:global(html[data-theme="dark"]) .rendered :global(.ccez-math-body),
	:global(html[data-theme="dark"]) .rendered :global(.ccez-math-inline) {
		background: #101013;
		background: var(--field);
	}
	:global(html[data-theme="dark"]) .rendered :global(.ccez-math-copy),
	:global(html[data-theme="dark"]) .rendered :global(.ccez-math-tex) {
		color: #98989f;
		color: var(--muted);
	}
	:global(html[data-theme="dark"]) .rendered :global(.ccez-math-copy:hover),
	:global(html[data-theme="dark"]) .rendered :global(.ccez-math-tex:hover) {
		color: #f2f2f7;
		color: var(--ink);
	}
	:global(html[data-theme="dark"]) .rendered :global(.ccez-math-foldedlabel),
	:global(html[data-theme="dark"]) .rendered :global(.ccez-math-raw) {
		background: #101013;
		background: var(--field);
		color: #98989f;
		color: var(--muted);
	}
	:global(html[data-theme="dark"]) .rendered :global(.ccez-code pre) {
		background: #101013;
		background: var(--field);
	}
	:global(html[data-theme="dark"]) .rendered :global(.ccez-code-foldedlabel) {
		background: #101013;
		background: var(--field);
		color: #98989f;
		color: var(--muted);
	}
	/* Inline code pills: the light background has no dark twin, so
	filenames read white-on-white without this. */
	:global(html[data-theme="dark"]) .rendered :global(:not(pre) > code) {
		background: #2c2c2e;
		background: var(--bg-wash);
		color: #f2f2f7;
		color: var(--ink);
	}
	:global(html[data-theme="dark"]) .rendered :global(.shiki),
	:global(html[data-theme="dark"]) .rendered :global(.shiki span) {
		color: var(--shiki-dark) !important;
		background-color: var(--shiki-dark-bg) !important;
		font-style: var(--shiki-dark-font-style) !important;
		font-weight: var(--shiki-dark-font-weight) !important;
		text-decoration: var(--shiki-dark-text-decoration) !important;
	}
	/* Giant type (>= 300%): break long words at syllables with a
	hyphen instead of at a bare letter. Needs the body's lang (set for
	identified Latin-script replies); code and links never hyphenate. */
	:global(.app[data-hyphenate]) .rendered {
		-webkit-hyphens: auto;
		hyphens: auto;
	}
	:global(.app[data-hyphenate]) .rendered :global(:is(pre, code, a)) {
		-webkit-hyphens: manual;
		hyphens: manual;
	}
</style>
