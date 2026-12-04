import { Marked, type Renderer, type Tokens } from "marked";
import DOMPurify from "dompurify";
import { createHighlighter, type Highlighter } from "shiki";
import { RUBY_SCRIPT_RE } from "./reading";
import { runnerFor } from "./coderun";
import { redactedCopyText } from "./annotation-block";
import { extractCorrection } from "./correction";
import {
	ATTACH_TAG_RE,
	FILE_MARKER,
	IMAGE_MARKER,
	extractAttachmentTags,
	fileExcerpt,
	formatTokenCount,
	type AttachTagModel
} from "./attachments";
import {
	CODE_COPY_GLYPH,
	escapeHtml,
	extractMath,
	foldedCodeLabel,
	MATH_PLACEHOLDER_RE,
	mathHtml,
	mathPlaceholder,
	stripLatexFenceDupes,
	stripOuterDisplayDelimiters,
	type MathEntry
} from "./render-math";
export { escapeHtml } from "./render-math";

/**
 * Message rendering: markdown → sanitized HTML with code chrome, collapsed
 * model thoughts, and sources-section stripping. Code highlighting (Shiki)
 * runs as a separate async pass so streaming text renders instantly.
 */

const THINK_OPEN = /<think>/i;
const THINK_FULL = /<think>([\s\S]*?)<\/think>/gi;

/** Split `<think>…</think>` reasoning out of model output. Unclosed tags
 * (mid-stream) treat the rest of the message as thoughts. */
export function extractThoughts(markdown: string): {
	thoughts: string | null;
	body: string;
} {
	const full = [...markdown.matchAll(THINK_FULL)];
	if (full.length > 0) {
		const thoughts = full
			.map((m) => (m[1] ?? "").trim())
			.filter(Boolean)
			.join("\n\n");
		const body = markdown.replace(THINK_FULL, "").trim();
		return { thoughts: thoughts || null, body };
	}
	const open = markdown.search(THINK_OPEN);
	if (open >= 0) {
		const tag = markdown.match(THINK_OPEN)![0];
		const thoughts = markdown.slice(open + tag.length).trim();
		return { thoughts: thoughts || null, body: markdown.slice(0, open).trim() };
	}
	return { thoughts: null, body: markdown };
}

const SOURCES_HEADING = /^#{1,4}\s+sources(\s+(and|&)\s+citations)?\s*$/im;

/** Drop a trailing "Sources" section unless the user asked for sources. */
export function stripSourcesIfUnasked(
	body: string,
	sourcesAsked: boolean
): string {
	if (sourcesAsked) return body;
	const match = body.search(SOURCES_HEADING);
	if (match < 0) return body;
	return body.slice(0, match).trimEnd();
}

/** True when any user text mentions sources (i.e. the user asked for them). */
export function sourcesAsked(userTexts: string[]): boolean {
	return userTexts.some((t) => /source/i.test(t));
}

/** Rough token estimate for plain text; defined beside the attachments
 * that consume it (re-exported here so existing import sites hold). */
export { estimateTextTokens } from "./attachments";

/** Copy body for a message: thoughts, correction blocks, and unasked
 * sources stripped for assistants, raw content otherwise. */
export function plainBody(
	content: string,
	role: string,
	sourcesWanted: boolean
): string {
	if (role !== "assistant") return content;
	const { body } = extractThoughts(content);
	const { body: uncorrected } = extractCorrection(body);
	return stripSourcesIfUnasked(uncorrected, sourcesWanted);
}

export interface RenderedMessage {
	html: string;
	/** Raw code per fenced block, in document order (for copy + highlight). */
	codes: Array<{ lang: string; code: string }>;
	/** Raw TeX per math block, in document order (for copy). Same shared
	 * index space as `codes` across thoughts and body. */
	maths: MathEntry[];
}

/** Copy glyph for the popup footer (same strokes as the composer's
 * pill button — raw `{@html}` carries no Svelte components). */
const SENT_COPY_GLYPH =
	'<svg class="sent-glyph" viewBox="0 0 16 16" fill="none" stroke="currentColor" ' +
	'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
	'<rect x="6" y="6" width="7" height="7" rx="1.5" />' +
	'<path d="M9.5 6V4.2A1.2 1.2 0 0 0 8.3 3H4.2A1.2 1.2 0 0 0 3 4.2v4.1a1.2 1.2 0 0 0 1.2 1.2H6" />' +
	"</svg>";

/** Close glyph for the popup footer (same strokes as `close`). */
const SENT_CLOSE_GLYPH =
	'<svg class="sent-glyph" viewBox="0 0 16 16" fill="none" stroke="currentColor" ' +
	'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
	'<path d="M4 4l8 8M12 4l-8 8" />' +
	"</svg>";

/**
 * Sent-message tag: collapsed it is the same blue fold button as
 * pasted content (body-size text, aligned with the line); expanded it
 * floats the composer-pill card above the tag (thumbnail or excerpt,
 * name and compact token count, copy icon plus OCR for images, X to
 * close) — an overlay, so opening never moves message content, and
 * the tag stays visible right below it. Clicking away or ESC closes
 * it. History stays read-only, so X only closes. No model (more
 * literals than attachments, e.g. hand-typed): the plain marker text.
 * Pure and unit-tested.
 */
export function attachTagHtml(
	model: AttachTagModel | null,
	kindLetter: string
): string {
	const label = kindLetter === "f" ? FILE_MARKER : IMAGE_MARKER;
	if (!model) return escapeHtml(label);
	if (!model.open) {
		return (
			`<span class="sent-wrap"><button type="button" class="paste-fold sent-fold" data-sent-toggle="${model.id}">` +
			`${escapeHtml(label)}</button></span>`
		);
	}
	const visual =
		model.kind === "image" && model.dataUrl?.startsWith("data:image/")
			? `<img class="sent-img" src="${model.dataUrl}" alt="">`
			: model.kind === "text" && model.text !== null
				? `<span class="sent-excerpt">${escapeHtml(fileExcerpt(model.text))}</span>`
				: "";
	if (!visual) return escapeHtml(label);
	const ocr =
		model.kind === "image"
			? `<button type="button" class="sent-btn" data-sent-action="ocr" data-attach-id="${model.id}">OCR</button>`
			: "";
	return (
		`<span class="sent-wrap">` +
		`<button type="button" class="paste-fold sent-fold" data-sent-toggle="${model.id}">` +
		`${escapeHtml(label)}</button>` +
		`<span class="sent-open">` +
		`<span class="sent-card">${visual}` +
		`<span class="sent-foot"><span class="sent-name">${escapeHtml(model.name)}</span>` +
		`<span class="sent-tok" title="${model.tokens} tokens">${formatTokenCount(model.tokens)}</span>` +
		`<button type="button" class="sent-icobtn" data-sent-action="copy" data-attach-id="${model.id}" aria-label="Copy attachment" title="Copy attachment">${SENT_COPY_GLYPH}</button>` +
		ocr +
		`<button type="button" class="sent-icobtn" data-sent-toggle="${model.id}" aria-label="Close preview" title="Close preview">${SENT_CLOSE_GLYPH}</button>` +
		`</span></span></span></span>`
	);
}

/** Synchronous render: markdown → sanitized HTML with plain (unhighlighted)
 * code blocks. Safe to call on every streamed token. `attachModels`
 * rebuilds attachment-tag literals as preview links (paired by kind
 * order); omitted, literals render as plain text. */
export function renderMarkdown(
	markdownText: string,
	attachModels?: AttachTagModel[]
): RenderedMessage {
	const rendered: RenderedMessage = { html: "", codes: [], maths: [] };
	rendered.html = sanitize(
		renderInto(markdownText, rendered.codes, rendered.maths, attachModels)
	);
	return rendered;
}

/** Render a full assistant message: thoughts stripped, body only. */
export function renderMessage(
	markdownText: string,
	sourcesWanted: boolean,
	attachModels?: AttachTagModel[]
): RenderedMessage {
	// Thoughts and correction blocks never display; extraction still
	// strips them (and unasked sources) so only the answer renders.
	// Copy uses the same strip. The correction diffs under the user's
	// message instead (see correctionHtmlFor).
	const { body } = extractThoughts(markdownText);
	const { body: uncorrected } = extractCorrection(body);
	const clean = stripSourcesIfUnasked(uncorrected, sourcesWanted);
	const rendered: RenderedMessage = { html: "", codes: [], maths: [] };
	rendered.html = sanitize(
		renderInto(clean, rendered.codes, rendered.maths, attachModels)
	);
	return rendered;
}

/**
 * LaTeX math in MAIN CHAT messages only (never the composer prompt, which
 * stays plain textarea text): display `$$…$$` and inline `\(…\)` / `$…$`
 * render via KaTeX (bundled, offline). Unknown/invalid math keeps its plain
 * source rendering, never fatal. Unclosed delimiters (mid-stream) stay
 * literal. Fenced code blocks and inline code spans never become math.
 */

/**
 * Shared-code-array render so `data-code-index` attributes stay unique even
 * when thoughts and body are rendered separately.
 */
/**
 * Blocks whose base direction follows their own text: without this an
 * Arabic paragraph inherits the app's LTR, so its first line starts at
 * the left and a top-right drag begins mid-text instead of at the
 * start. Code keeps its own direction (mixed-direction source must not
 * reorder); thoughts chrome is app UI, not message text.
 */
const DIR_AUTO_BLOCKS = /<(p|li|h[1-6]|blockquote|td|th)(?=[\s>])/g;

/**
 * Play triangle for the Code Run button: same 16px box as the copy
 * glyph, filled (a stroked triangle reads mushy at 1rem).
 */
/**
 * A key the app's own Run buttons carry, made fresh each launch and never
 * shown to a model: a reply's own HTML could build a button that looks
 * like Run (and once ran a hidden bash block with one click; review,
 * 2026-11-13). A click runs code only when the key matches.
 */
export const RUN_KEY: string =
	typeof crypto !== "undefined" && "randomUUID" in crypto
		? crypto.randomUUID()
		: Math.random().toString(36).slice(2) + Date.now().toString(36);

/** The Run button the app made itself (not one a reply's HTML built). */
export function isOurRunButton(el: Element | null): boolean {
	return !!el && el.getAttribute("data-code-key") === RUN_KEY;
}

const CODE_RUN_GLYPH =
	`<svg class="action-glyph" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">` +
	`<path d="M5 3.2v9.6L12.2 8z" />` +
	`</svg>`;

function renderInto(
	markdownText: string,
	codes: Array<{ lang: string; code: string }>,
	maths: MathEntry[],
	attachModels?: AttachTagModel[]
): string {
	// Attachment tags leave first (code fences/spans excluded there),
	// so marked never splits a literal and the preview HTML below never
	// passes through it — same extract-then-substitute shape as math.
	const extracted = extractAttachmentTags(markdownText);
	// A ```latex fence duplicating its neighboring `$$` block goes first
	// (the display block stays), so each equation renders exactly once.
	// Math leaves the source next (code fences/spans excluded there), so
	// marked never sees the delimiters and KaTeX tags never pass through it.
	const base = maths.length;
	const { stripped, maths: found } = extractMath(
		stripLatexFenceDupes(extracted.stripped)
	);
	for (const entry of found) maths.push(entry);
	const instance = new Marked({ breaks: true });
	instance.use({
		renderer: {
			// Paragraphs that can carry ruby reserve its vertical room
			// (see aid-space): English paragraphs stay tight so their
			// selection highlight hugs the text. Lists get the same mark
			// on the item (body renders exactly like the default — task
			// checkboxes and loose-list wrapping untouched), or toggling
			// furigana jumps line-height normal-to-tall on every item.
			paragraph(this: Renderer, { tokens }: Tokens.Paragraph): string {
				// Block tokens arrive unparsed: inline markup (bold, code
				// spans) still needs the parser before detection.
				const inner = this.parser.parseInline(tokens);
				const bare = inner.replace(/<[^>]*>/g, "");
				const cls = RUBY_SCRIPT_RE.test(bare) ? ` class="cjk"` : "";
				return `<p${cls}>${inner}</p>\n`;
			},
			listitem(this: Renderer, item: Tokens.ListItem): string {
				// marked v18 default is `<li>${parse(tokens)}</li>`: same
				// body, plus the ruby-room mark the aid path already adds.
				const body = this.parser.parse(item.tokens);
				const bare = body.replace(/<[^>]*>/g, "");
				const cls = RUBY_SCRIPT_RE.test(bare) ? ` class="cjk"` : "";
				return `<li${cls}>${body}</li>\n`;
			},
			code({ text, lang }: { text: string; lang?: string }): string {
				const language = (lang ?? "").trim() || "text";
				// A lone ```latex fence is math, not code: it renders
				// through KaTeX like a display block (a fence sitting next
				// to an identical `$$` block was already dropped by
				// stripLatexFenceDupes, so each equation shows once).
				if (language === "latex") {
					maths.push({
						kind: "display",
						tex: stripOuterDisplayDelimiters(text),
						raw: text
					});
					return mathPlaceholder(maths.length - 1 - base);
				}
				const index = codes.length;
				codes.push({ lang: language, code: text });
				// Headless code block: no fold bar, no copy-on-click —
				// the pre is a native selection surface (user-select and
				// I-beam come from the stylesheet), so drags never touch
				// the clipboard. Copy lives on the icon button alone
				// (clicks delegate in MessageBody); folding swaps the pre
				// for the collapsed label via `data-folded` (wired
				// elsewhere). Per-language logos stay out: no glyph set
				// exists and Shiki already colors blocks apart, so
				// artwork per language isn't cheap.
				const loc = text.split("\n").length;
				// Run lives only on runnable fences (runnerFor's allowlist):
				// prose, output samples, and unknown languages get copy
				// alone — never a button that only explains itself.
				const runButton =
					runnerFor(language) !== null
						? `<button type="button" class="ccez-code-run" data-code-run="${index}" data-code-key="${RUN_KEY}" data-code-lang="${escapeHtml(language)}" aria-label="Run code block" title="Run locally">${CODE_RUN_GLYPH}</button>`
						: "";
				return (
					`<div class="ccez-code" data-code-index="${index}">` +
					`<button type="button" class="ccez-code-copy" data-code-copy="${index}" ` +
					`aria-label="Copy code block" title="Copy">${CODE_COPY_GLYPH}</button>` +
					runButton +
					`<span class="ccez-code-foldedlabel">${escapeHtml(foldedCodeLabel(language, loc))}</span>` +
					`<pre><code data-code-index="${index}">${escapeHtml(text)}</code></pre></div>`
				);
			}
		}
	});
	const html = instance.parse(stripped) as string;
	const withMath = html.replace(MATH_PLACEHOLDER_RE, (_match, num: string) => {
		const index = base + Number(num);
		const entry = maths[index];
		// Placeholders are ours alone; a missing entry keeps the raw marker.
		if (!entry) return _match;
		return mathHtml(entry, index);
	});
	// Tag placeholders resolve against the message's attachments (Nth
	// of a kind to Nth of a kind); without models — or past the end
	// of them — the literal stays, exactly as before tags existed.
	const models = attachModels ?? [];
	const seen = { image: 0, text: 0 };
	const withTags = withMath.replace(ATTACH_TAG_RE, (_match, kind: string) => {
		const isFile = kind === "f";
		const index = isFile ? seen.text++ : seen.image++;
		const model =
			models.filter((m) => (isFile ? m.kind === "text" : m.kind === "image"))[
				index
			] ?? null;
		return attachTagHtml(model, kind);
	});
	return withTags.replace(DIR_AUTO_BLOCKS, '<$1 dir="auto"');
}

/** Hebrew, Arabic, Syriac, Thaana, NKo, and their presentation forms. */
const RTL_CHAR = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const RTL_CHARS = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/g;

/**
 * A block's base direction by majority of strong letters, not by the
 * first one (what `dir="auto"` does): "مَا is what" is an English
 * sentence about an Arabic word, and first-strong made it RTL, so it
 * read "is what مَا". Marks (harakat) and digits don't count. Null
 * when the text has no letters (the block keeps `dir="auto"`). Pure.
 */
export function bidiDirection(text: string): "ltr" | "rtl" | null {
	const rtl =
		text.match(RTL_CHARS)?.filter((c) => /\p{L}/u.test(c)).length ?? 0;
	const letters = text.match(/\p{L}/gu)?.length ?? 0;
	const ltr = letters - rtl;
	if (rtl === 0 && ltr === 0) return null;
	return rtl > ltr ? "rtl" : "ltr";
}

/**
 * Settle every `dir="auto"` block (and the lists holding them) by
 * `bidiDirection`. Lists get a direction too, so an Arabic list's
 * indent and markers sit on the right instead of hanging off the
 * column's right edge. Only runs on markup with RTL letters in it.
 */
function resolveBidi(html: string): string {
	if (!RTL_CHAR.test(html)) return html;
	const box = document.createElement("template");
	box.innerHTML = html;
	for (const el of box.content.querySelectorAll<HTMLElement>(
		'[dir="auto"], ul, ol'
	)) {
		if (el.hasAttribute("dir") && el.getAttribute("dir") !== "auto") continue;
		const dir = bidiDirection(el.textContent ?? "");
		if (dir) el.setAttribute("dir", dir);
		else if (el.localName === "ul" || el.localName === "ol")
			el.setAttribute("dir", "auto");
	}
	return box.innerHTML;
}

/**
 * An address that loads from another site: http(s) or protocol-relative,
 * anything but this app's own (asset:, data:, blob:, relative paths).
 */
export function remoteUrl(value: string): boolean {
	const v = value.trim().toLowerCase();
	if (!/^(https?:)?\/\//.test(v) && !/,\s*(https?:)?\/\//.test(v)) return false;
	if (typeof location !== "undefined") {
		try {
			const u = new URL(value.trim(), location.href);
			if (u.origin === location.origin) return false;
		} catch {
			return true;
		}
	}
	return !/^https?:\/\/(asset|tauri)\.localhost\//.test(v);
}

let purifier: ReturnType<typeof DOMPurify> | null = null;

export function sanitize(dirty: string): string {
	if (typeof window === "undefined") {
		// Non-DOM context (SSR/prerender): escape everything, no markup.
		return `<p dir="auto">${escapeHtml(dirty)}</p>`;
	}
	if (!purifier) {
		purifier = DOMPurify(window);
		// A reply is text to read: no checkbox but a task list's, and no
		// inline style that pins something over the app (a fake "enter
		// your key" box).
		purifier.addHook("uponSanitizeElement", (node, data) => {
			if (
				data.tagName === "input" &&
				(node as Element).getAttribute("type") !== "checkbox"
			)
				node.parentNode?.removeChild(node);
		});
		purifier.addHook("uponSanitizeAttribute", (node, data) => {
			if (
				data.attrName === "style" &&
				/position\s*:\s*(fixed|absolute|sticky)|z-index|url\s*\(|image-set|@import/i.test(
					data.attrValue
				)
			)
				data.keepAttr = false;
			// Nothing in a reply loads from another site on its own: an
			// image's address could carry the chat out the moment it shows
			// (a fetched page can tell the model to write one; review,
			// 2026-11-13). Links still work, on a click.
			if (
				(data.attrName === "src" ||
					data.attrName === "srcset" ||
					data.attrName === "poster" ||
					data.attrName === "background") &&
				remoteUrl(data.attrValue)
			)
				data.keepAttr = false;
			// SVG loads by href too (<image>, <feImage>, a pattern's or
			// gradient's), and by url() in its paint and filter attributes.
			if (
				(data.attrName === "href" || data.attrName === "xlink:href") &&
				node.localName !== "a" &&
				remoteUrl(data.attrValue)
			)
				data.keepAttr = false;
			if (
				data.attrName !== "style" &&
				/url\s*\(\s*['"]?\s*(https?:)?\/\//i.test(data.attrValue)
			)
				data.keepAttr = false;
		});
	}
	return resolveBidi(
		purifier.sanitize(dirty, {
			ADD_TAGS: ["details", "summary", "button", "ruby", "rt", "rp"],
			ADD_ATTR: [
				"open",
				"class",
				"style",
				"aria-hidden",
				"aria-label",
				"aria-expanded",
				"data-code-copy",
				"data-code-run",
				"data-code-key",
				"data-code-lang",
				"data-code-output",
				"data-code-index",
				"data-math-index",
				"data-paste-fold",
				"type",
				"dir"
			],
			// A reply restyling the app or asking for anything: never.
			FORBID_TAGS: ["style", "form", "textarea", "select", "option"],
			FORBID_ATTR: ["id", "name", "action", "formaction"]
		})
	);
}

/** One visible run: body text, a closed-fold marker button, or an
 * open fold's text (renderers frame it in collapse brackets). */
export type FoldSegment =
	| { kind: "text"; text: string }
	| { kind: "marker"; index: number; chars: number }
	| { kind: "open"; index: number; chars: number; text: string };

/** Marker button HTML (same label as the composer). Chars/index are numbers — nothing to escape. */
export function pasteFoldButton(index: number, chars: number): string {
	return `<button type="button" class="paste-fold" data-paste-fold="${index}">[Pasted ${chars} chars]</button>`;
}

/**
 * Split content into visible runs: open folds merge into the surrounding
 * text, closed folds become marker segments. Invalid or overlapping folds
 * are ignored, never fatal. Pure and unit-tested.
 */
export function foldSegments(
	content: string,
	folds:
		| Array<{ start: number; end: number; chars: number; open?: boolean }>
		| undefined
): FoldSegment[] {
	if (!folds || folds.length === 0) return [{ kind: "text", text: content }];
	const ordered = folds
		.map((fold, index) => ({ ...fold, index }))
		.filter(
			(fold) =>
				fold.start >= 0 && fold.end <= content.length && fold.start < fold.end
		)
		.sort((a, b) => a.start - b.start || a.end - b.end);
	const segments: FoldSegment[] = [];
	let run = "";
	let cursor = 0;
	const flush = () => {
		if (run) {
			segments.push({ kind: "text", text: run });
			run = "";
		}
	};
	for (const fold of ordered) {
		if (fold.start < cursor) continue; // overlapping: keep the earliest
		run += content.slice(cursor, fold.start);
		if (fold.open) {
			flush();
			segments.push({
				kind: "open",
				index: fold.index,
				chars: fold.chars,
				text: content.slice(fold.start, fold.end)
			});
		} else {
			flush();
			segments.push({ kind: "marker", index: fold.index, chars: fold.chars });
		}
		cursor = fold.end;
	}
	run += content.slice(cursor);
	flush();
	return segments;
}

/**
 * Collapse bracket for an expanded run (paste fold or attachment):
 * blue like the marker, clicking contracts back to the tag. Pure and
 * unit-tested.
 */
export function foldBracket(
	index: number,
	toggleAttr: string,
	bracket: "[" | "]"
): string {
	return (
		`<button type="button" class="paste-fold paste-fold-bracket" ${toggleAttr}="${index}" ` +
		`title="Collapse pasted content">${bracket}</button>`
	);
}

/**
 * Splice paste folds into display text: closed folds become a
 * `<button data-paste-fold>` marker carrying the composer's
 * `[Pasted N chars]` label; open folds render inline framed by blue
 * collapse brackets (clicking either contracts). Clicks delegate in
 * MessageBody like code-block buttons. Pure and unit-tested.
 */
export function applyPasteFolds(
	content: string,
	folds:
		| Array<{ start: number; end: number; chars: number; open?: boolean }>
		| undefined
): string {
	return foldSegments(content, folds)
		.map((segment) => {
			if (segment.kind === "text") return segment.text;
			if (segment.kind === "marker")
				return pasteFoldButton(segment.index, segment.chars);
			return (
				foldBracket(segment.index, "data-paste-fold", "[") +
				segment.text +
				foldBracket(segment.index, "data-paste-fold", "]")
			);
		})
		.join("");
}

/** Plain-text copy of rendered HTML (for "copy as text"). */
export function htmlToText(html: string): string {
	if (typeof window === "undefined" || typeof document === "undefined") {
		return html.replace(/<[^>]*>/g, "");
	}
	const el = document.createElement("div");
	el.innerHTML = html;
	return el.innerText ?? el.textContent ?? "";
}

// --- Shiki highlighting (async enhancement pass) ---

const PRELOAD_LANGS = [
	"javascript",
	"typescript",
	"tsx",
	"python",
	"rust",
	"go",
	"java",
	"c",
	"cpp",
	"csharp",
	"bash",
	"sh",
	"json",
	"yaml",
	"toml",
	"markdown",
	"html",
	"css",
	"sql",
	"diff",
	"text",
	"plaintext"
];

let highlighterPromise: Promise<Highlighter> | null = null;

/**
 * Shiki fragment cache: `codeToHtml` output depends only on
 * (language, code) — the themes are fixed and the singleton never
 * loads more languages after creation — so repeat mounts (every chat
 * switch re-renders the entering thread) replay instead of
 * re-tokenizing. Bounded and memory-only: reloads start cold, and
 * oversized blocks skip the cache to bound retained bytes.
 */
const HIGHLIGHT_CACHE_MAX = 200;
const HIGHLIGHT_CACHE_CODE_MAX = 65536;
const highlightCache = new Map<string, string | null>();

/** Lazily loaded singleton — Shiki's WASM/TextMate grammars are heavy. */
export function getHighlighter(): Promise<Highlighter> {
	highlighterPromise ??= createHighlighter({
		themes: ["github-light", "github-dark"],
		langs: PRELOAD_LANGS
	});
	return highlighterPromise;
}

/**
 * Shiki-highlighted body per code block, indexed like `rendered.codes`
 * (dual light/dark CSS variables; the stylesheet picks by media query).
 * A null entry keeps that block's plain rendering (unknown language
 * grammar failure); null overall when the highlighter can't load.
 */
export async function highlightFragments(
	rendered: RenderedMessage
): Promise<(string | null)[] | null> {
	if (rendered.codes.length === 0) return [];
	let highlighter: Highlighter;
	try {
		highlighter = await getHighlighter();
	} catch {
		return null;
	}
	const loaded = new Set(highlighter.getLoadedLanguages());
	// Synchronous throughout (codeToHtml is not async): no Promise.all.
	return rendered.codes.map(({ lang, code }) => {
		const language = loaded.has(lang) ? lang : "plaintext";
		const key = `${language}\n${code}`;
		const hit = highlightCache.get(key);
		if (hit !== undefined) return hit;
		let fragment: string | null;
		try {
			const full = highlighter.codeToHtml(code, {
				lang: language,
				themes: { light: "github-light", dark: "github-dark" }
			});
			const match = full.match(/<pre[^>]*>([\s\S]*)<\/pre>/);
			fragment = match
				? (match[1] ?? "").replace(/^<code[^>]*>|<\/code>$/g, "")
				: null;
		} catch {
			fragment = null;
		}
		if (code.length <= HIGHLIGHT_CACHE_CODE_MAX) {
			if (highlightCache.size >= HIGHLIGHT_CACHE_MAX) {
				const oldest = highlightCache.keys().next();
				if (!oldest.done) highlightCache.delete(oldest.value);
			}
			highlightCache.set(key, fragment);
		}
		return fragment;
	});
}

/**
 * Paint highlighted fragments into the `code[data-code-index]` blocks
 * under `root`, in place: only code bodies change, so the rest of the
 * message (math chrome, badges, a live selection outside code) keeps
 * its nodes. Blocks already painted are skipped — same markup means
 * same code, so a re-run never re-parses them. The `shiki` class
 * anchors the dark-mode CSS-variable override (the original pre.shiki
 * wrapper is not carried over).
 */
export function applyHighlightFragments(
	root: ParentNode,
	fragments: readonly (string | null)[]
): void {
	root.querySelectorAll("code[data-code-index]").forEach((el) => {
		if (el.classList.contains("shiki")) return;
		const fragment = fragments[Number(el.getAttribute("data-code-index"))];
		if (!fragment) return;
		el.innerHTML = fragment;
		el.classList.add("shiki");
	});
}

/**
 * The rendered HTML with every code block highlighted, as a string
 * (for passes that rewrite the whole body anyway, like furigana).
 * Unknown languages keep their plain rendering.
 */
export async function highlightRendered(
	rendered: RenderedMessage
): Promise<string> {
	const fragments = await highlightFragments(rendered);
	if (!fragments || fragments.length === 0) return rendered.html;
	if (typeof document === "undefined") return rendered.html;
	const template = document.createElement("template");
	template.innerHTML = rendered.html;
	applyHighlightFragments(template.content, fragments);
	const wrapper = document.createElement("div");
	wrapper.append(template.content.cloneNode(true));
	return wrapper.innerHTML;
}

/**
 * Copy body for a message: baked annotations are
 * metadata, not prose, so refs-only messages fall back to their
 * quotes, never "".
 */
export function messageCopyText(
	content: string,
	role: string,
	sourcesWanted: boolean
): string {
	return redactedCopyText(plainBody(content, role, sourcesWanted));
}
