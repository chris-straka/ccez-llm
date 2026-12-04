import type { ChatMessage, ChatProvider } from "./providers/types";
import { annRefsFor } from "./annotation-block";
import { escapeHtml } from "./render-math";
import { partialReading } from "./kanjiSplit";
import {
	dictionaryPromptLines,
	knownFacts,
	knownParts,
	type DictHit,
	type JaPiece,
	cardFromDictionary,
	oneBaseWord
} from "./dict-card";
import {
	buildWordCardMessages,
	cleanWordCard,
	isWordQuote,
	looksLikeJson,
	modelWordLang,
	parseWordCard,
	wordCardLang,
	withPieceNotes,
	wordCardText,
	WORD_PROFILES,
	type WordCard
} from "./word-card";

/**
 * Reading aids + speech, generalized across languages (A6).
 *
 * Two separate concerns live here:
 * - Reading aids: only scripts whose orthography hides readings get a ruby
 *   aid (Chinese pinyin, Japanese furigana). Anything the app cannot compute
 *   locally goes through the generic model-aid path (tashkeel is the first
 *   entry, not a special case).
 * - Speech: every word in any language resolves to a voice locale via
 *   Unicode script. Latin script cannot self-identify (French vs German vs
 *   English look alike), so callers pass the user's learning-language
 *   fallback from settings.
 */

/** Scripts with a dedicated ruby reading aid. */
export type AidScript = "zh" | "ja" | "ar";

/**
 * Characters that can carry ruby: kana plus Han (kanji are Han), with
 * the CJK iteration mark. Marks which rendered paragraphs reserve
 * ruby's vertical room — English paragraphs never do, so their text
 * selection stays tight.
 */
export const RUBY_SCRIPT_RE =
	/[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u3040-\u309F\u30A0-\u30FF\u3005]/;
/** Kept for existing import sites. */
export type DetectedScript = AidScript;

/**
 * Every aid script present in the text, in aid priority order. Arabic
 * and kana are message-wide signals, but Han is shared: kanji are Han
 * characters, so a Han run only counts as Chinese on a line with no
 * kana. Pure Japanese (kana mixed through every line) reports just
 * `ja`, while a message with its own Chinese section reports both —
 * so the row can offer furigana and pinyin side by side.
 */
const KANA_RE = /[\u3040-\u309F\u30A0-\u30FF]/;

/**
 * Lines tagged code-aware: ``` fence lines toggle fenced runs, and
 * fenced runs (plus their fences) never convert. Fences own the whole
 * rest on unclosed input, exactly like the markdown renderer.
 */
export function codeAwareLines(
	text: string
): Array<{ line: string; code: boolean }> {
	const out: Array<{ line: string; code: boolean }> = [];
	let fenced = false;
	for (const line of text.split("\n")) {
		if (/^\s*```/.test(line)) {
			fenced = !fenced;
			out.push({ line, code: true });
			continue;
		}
		out.push({ line, code: fenced });
	}
	return out;
}

/**
 * Detection text for aid buttons: fenced code blocks are out, and
 * inline code spans read as empty, so Japanese/Chinese living only in
 * code never summons the pinyin/furigana buttons. Pure and unit-tested.
 */
export function stripCodeForDetection(text: string): string {
	return codeAwareLines(text)
		.filter((entry) => !entry.code)
		.map((entry) => entry.line.replace(/`[^`\n]*`/g, ""))
		.join("\n");
}

export function detectScripts(text: string): AidScript[] {
	const scripts: AidScript[] = [];
	if (/[\u0600-\u06FF\u0750-\u077F]/.test(text)) scripts.push("ar");
	if (KANA_RE.test(text)) scripts.push("ja");
	if (
		text
			.split("\n")
			.some((line) => /\p{Script=Han}/u.test(line) && !KANA_RE.test(line))
	) {
		scripts.push("zh");
	}
	return scripts;
}

/**
 * Which local aid owns one rendered line: kana lines read as Japanese,
 * anything else converts nothing. A Han-only line is genuinely
 * ambiguous — kanji are Han characters in both languages — so the
 * chat's reply language breaks the tie when one is set, and Chinese
 * wins by default exactly as before. Kana is unambiguous: no pill
 * ever overrides it. Dual-aid rendering applies each aid only to its
 * own lines, so pinning both reads a mixed message end to end.
 */
export function classifyAidLine(
	line: string,
	preferred: LocalAid | null = null
): LocalAid | null {
	if (KANA_RE.test(line)) return "furigana";
	if (/\p{Script=Han}/u.test(line)) return preferred ?? "pinyin";
	return null;
}

/**
 * True when the text holds a Han-only line (Han, no kana): the lines
 * no script test can own, where the reply-language pill decides.
 */
export function hasAmbiguousAidLine(text: string): boolean {
	return text
		.split("\n")
		.some((line) => /\p{Script=Han}/u.test(line) && !KANA_RE.test(line));
}

// --- Han character overlay language (components overlay) ---

/**
 * Overlay reading locale for a Han selection: kana present means
 * Japanese, anything else defaults to Chinese — the same rule as
 * `ttsLangFor` (kana → ja-JP, Han → zh-CN) and `classifyAidLine`
 * (kana lines → furigana, Han-only → pinyin).
 */
export type HanOverlayLang = "ja" | "zh";

/** BCP-47 tag per overlay locale (matches `ttsLangFor` outputs). */
export const HAN_OVERLAY_LANG_TAG: Record<HanOverlayLang, string> = {
	ja: "ja-JP",
	zh: "zh-CN"
};

/** Kana present = Japanese, else Chinese default. */
export function hanOverlayLangFor(text: string): HanOverlayLang {
	return KANA_RE.test(text) ? "ja" : "zh";
}

/**
 * True when the guess is uncertain: the text holds Han but no kana,
 * so kanji and hanzi are indistinguishable and the overlay offers a
 * small JP/中文 toggle to flip a wrong prediction.
 */
export function isHanOverlayLangUncertain(text: string): boolean {
	return (
		/[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/.test(text) &&
		!KANA_RE.test(text)
	);
}

/**
 * The chat reply pill's local aid, if it has one: Japanese owns
 * kanji-only lines, Chinese and Cantonese keep the default. Anything
 * else (and no pill) leaves ownership untouched.
 */
export function preferredLocalAid(code: string | null): LocalAid | null {
	if (code === "ja") return "furigana";
	if (code === "zh" || code === "yue") return "pinyin";
	return null;
}

/** Arabic first (its block is distinct), then kana, then Han. */
export function detectScript(text: string): DetectedScript | null {
	return detectScripts(text)[0] ?? null;
}

export const SCRIPT_LABEL: Record<DetectedScript, string> = {
	zh: "中文",
	ja: "日本語",
	ar: "العربية"
};

export const AID_LABEL: Record<DetectedScript, string> = {
	zh: "pinyin",
	ja: "furigana",
	ar: "tashkeel"
};

const WORD_BREAK =
	/[\s，。！？、；：「」『』（）［］【】《》〈〉…—–·,.!?;:"'()[\]{}<>・、。؟؛،«»‹›„“”‘’\n\r\t]/;

export function isWordChar(char: string | undefined): boolean {
	return char !== undefined && char !== "" && !WORD_BREAK.test(char);
}

/** Expand `offset` to the full word (maximal run of word chars). */
export function extractWordAt(text: string, offset: number): string {
	if (offset < 0 || offset >= text.length || !isWordChar(text[offset]))
		return "";
	let start = offset;
	while (start > 0 && isWordChar(text[start - 1])) start--;
	let end = offset;
	while (end < text.length && isWordChar(text[end])) end++;
	return text.slice(start, end);
}

/** Minimal word-segment view (Intl.Segmenter when present). */
interface WordSegment {
	index: number;
	segment: string;
	isWordLike: boolean;
}
interface WordSegmenter {
	segment(text: string): Iterable<WordSegment>;
}

function loadWordSegmenter(): WordSegmenter | null {
	try {
		const Ctor = (
			Intl as unknown as {
				Segmenter?: new (
					locales?: string | string[],
					options?: { granularity?: string }
				) => WordSegmenter;
			}
		).Segmenter;
		if (!Ctor) return null;
		return new Ctor(undefined, { granularity: "word" });
	} catch {
		return null;
	}
}

/** Han, kana, and Hangul (same classes as the page's CJK word gate). */
const CJK_CHAR_RE =
	/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/** True for one CJK char (iteration marks included — callers exempt them). */
export function isCjkChar(char: string | undefined): boolean {
	return char !== undefined && char !== "" && CJK_CHAR_RE.test(char);
}

/** Iteration marks glue to their neighbors (々 in 時々): they never
 * stand alone, so the CJK single-char fallback below skips them and
 * they keep the maximal run (right-click TTS still speaks it). */
const CJK_ITERATION_RE = /[々ゝゞヽヾ〻]/;

/**
 * Word span holding `offset` (a UTF-16 index into `text`) for
 * double-tap select: Intl.Segmenter word bounds — the same ICU word
 * segmentation browsers use, so CJK taps take a word-like segment
 * instead of nothing. Needed because `touch-action: manipulation`
 * (on html/body, against zoom jumps) eats the native double-tap
 * gesture for touch; mouse double-click is unaffected. A caret on
 * whitespace or punctuation yields null — nothing to select. Without
 * a segmenter (or a non-word-like claim), the span expands over word
 * chars instead — except CJK, which falls back to the single char
 * under the tap (native double-tap takes a word or one hanzi, never
 * the whole unspaced run, whose handles land off-screen). Pure.
 */
export function wordBoundsAt(
	text: string,
	offset: number
): [number, number] | null {
	const at = Math.max(0, Math.min(offset, text.length));
	if (text.length === 0) return null;
	try {
		const segmenter = loadWordSegmenter();
		if (segmenter) {
			const idx = at >= text.length && at > 0 ? at - 1 : at;
			for (const part of segmenter.segment(text)) {
				const start = part.index;
				const end = start + part.segment.length;
				if (idx >= start && idx < end) {
					if (part.isWordLike) return [start, end];
					// Claimed but not word-like (a locale's idea of a
					// boundary): a real word char still falls through
					// to the expansion below instead of silence —
					// whitespace and punctuation yield null there.
					break;
				}
			}
		}
	} catch {
		// Fall through to the word-char expansion below.
	}
	const idx = at >= text.length && at > 0 ? at - 1 : at;
	if (!isWordChar(text[idx])) return null;
	// Single CJK char under the tap (astral-safe: astral Han spans
	// two UTF-16 units). Iteration marks keep the maximal run —
	// they never stand alone.
	const point = String.fromCodePoint(text.codePointAt(idx) ?? 0);
	if (isCjkChar(point) && !CJK_ITERATION_RE.test(point))
		return [idx, idx + point.length];
	let start = idx;
	while (start > 0 && isWordChar(text[start - 1])) start--;
	let end = idx;
	while (end < text.length && isWordChar(text[end])) end++;
	return [start, end];
}

const SENTENCE_END = /[.!?。！？．]/;

/**
 * Sentence span containing `offset`: from after the previous
 * sentence-ending mark (plus its trailing spaces) through the next
 * one. Western and CJK terminators both end a sentence; a caret
 * parked past the final mark selects the last sentence, never an
 * empty span. Pure — backs triple-tap sentence select.
 */
export function sentenceBounds(text: string, offset: number): [number, number] {
	const at = Math.min(Math.max(offset, 0), text.length);
	let end = text.length;
	for (let i = at; i < text.length; i++) {
		if (SENTENCE_END.test(text[i] ?? "")) {
			end = i + 1;
			break;
		}
	}
	let start = 0;
	for (let i = at - 1; i >= 0; i--) {
		if (SENTENCE_END.test(text[i] ?? "")) {
			start = i + 1;
			break;
		}
	}
	while (start < end && /\s/.test(text[start] ?? "")) start++;
	if (start >= end) return sentenceBounds(text, at - 1);
	return [start, end];
}

/**
 * Paragraph span containing `offset`: a maximal run of non-blank
 * lines, edges trimmed. Single newlines never split (soft wraps
 * carry no newline in rendered text); a caret inside a blank run
 * reads the paragraph after it, trailing blanks never strand an
 * empty span, and empty text reads [0, 0]. Pure — backs keyboard
 * paragraph speech.
 */
export function paragraphBounds(
	text: string,
	offset: number
): [number, number] {
	const at = Math.min(Math.max(offset, 0), text.length);
	const blocks: Array<[number, number]> = [];
	let i = 0;
	while (i < text.length) {
		// Skip one blank run: newlines and whitespace-only lines.
		while (i < text.length) {
			if (text[i] === "\n") {
				i++;
				continue;
			}
			if (text[i] === " " || text[i] === "\t") {
				let j = i;
				while (j < text.length && (text[j] === " " || text[j] === "\t")) j++;
				if (j >= text.length || text[j] === "\n") {
					i = j;
					continue;
				}
			}
			break;
		}
		if (i >= text.length) break;
		const start = i;
		while (i < text.length) {
			if (text[i] !== "\n") {
				i++;
				continue;
			}
			let j = i + 1;
			while (j < text.length && (text[j] === " " || text[j] === "\t")) j++;
			if (j >= text.length || text[j] === "\n") break;
			i++;
		}
		blocks.push([start, i]);
	}
	const trim = (start: number, end: number): [number, number] => {
		while (start < end && (text[start] === " " || text[start] === "\t"))
			start++;
		while (end > start && (text[end - 1] === " " || text[end - 1] === "\t"))
			end--;
		return [start, end];
	};
	if (blocks.length === 0) return [0, 0];
	for (const [start, end] of blocks) {
		if (at >= start && at <= end) return trim(start, end);
	}
	// Inside a blank run: the paragraph after it, else the last.
	for (const [start, end] of blocks) {
		if (start > at) return trim(start, end);
	}
	const last = blocks[blocks.length - 1] ?? [0, 0];
	return trim(last[0] ?? 0, last[1] ?? 0);
}

// --- Speech locale: Unicode script → BCP-47, Latin falls back ---

/** Non-Latin scripts map to a voice locale; order matters (check callers). */
const SCRIPT_LOCALE: Array<{ test: (word: string) => boolean; lang: string }> =
	[
		{
			test: (w) => /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(w),
			lang: "ar-SA"
		},
		{ test: (w) => /[\u3040-\u309F\u30A0-\u30FF]/.test(w), lang: "ja-JP" },
		{ test: (w) => /\p{Script=Hangul}/u.test(w), lang: "ko-KR" },
		{ test: (w) => /\p{Script=Han}/u.test(w), lang: "zh-CN" },
		{ test: (w) => /\p{Script=Cyrillic}/u.test(w), lang: "ru-RU" },
		{ test: (w) => /\p{Script=Greek}/u.test(w), lang: "el-GR" },
		{ test: (w) => /\p{Script=Hebrew}/u.test(w), lang: "he-IL" },
		{ test: (w) => /\p{Script=Thai}/u.test(w), lang: "th-TH" },
		{ test: (w) => /\p{Script=Devanagari}/u.test(w), lang: "hi-IN" },
		{ test: (w) => /\p{Script=Gurmukhi}/u.test(w), lang: "pa-IN" },
		{ test: (w) => /\p{Script=Armenian}/u.test(w), lang: "hy-AM" },
		{ test: (w) => /\p{Script=Georgian}/u.test(w), lang: "ka-GE" }
	];

/**
 * BCP-47 voice locale for a word. Non-Latin scripts resolve by Unicode
 * script; Latin-script words (French, German, English, …) use `fallback`,
 * which callers take from the user's voice-language setting.
 */
export function ttsLangFor(word: string, fallback = "en-US"): string {
	for (const { test, lang } of SCRIPT_LOCALE) {
		if (test(word)) return lang;
	}
	return fallback;
}

/**
 * Simplified-only characters: in neither Traditional nor Japanese
 * (each differs from both, e.g. 说 vs 説/說, 读 vs 読/讀). Curated
 * conservatively — kokuji and shared shinjitai (国, 会, 発, 学)
 * stay out, so Japanese text never trips it.
 */
const SIMPLIFIED_ONLY =
	"语说读听汉适节观现规设证识访译络绝统线练组织众优质际产严买" +
	"车门问间长马鸟风飞饮饭馆头为务认让边达过进远运还这么对发" +
	"华电脑视别圣云气";
/**
 * Traditional-only characters: in neither Simplified nor Japanese
 * (e.g. 說 vs 说/説, 讀 vs 读/読). Same conservative curation —
 * shared forms (車, 語, 門, 頭) stay out.
 */
const TRADITIONAL_ONLY = "國學們麼這廣說讀聽龜觀廠應舉關麥黃點臉兒邊來條帶";

/** Han characters in `text` (UTF-16 length is irrelevant — code points). */
function hanLength(text: string): number {
	let n = 0;
	for (const ch of text) if (/\p{Script=Han}/u.test(ch)) n++;
	return n;
}

/**
 * Whether a Han fragment identifies as Chinese on its own characters:
 * at least six Han characters (two shared kanji identify nothing —
 * short highlights keep their surrounding voice) with a
 * simplified-only or traditional-only form among them. Pure.
 */
export function hasDistinctiveChinese(text: string): boolean {
	if (hanLength(text) < 6) return false;
	for (const ch of text) {
		if (SIMPLIFIED_ONLY.includes(ch) || TRADITIONAL_ONLY.includes(ch))
			return true;
	}
	return false;
}

/**
 * Script-run key for one character: Latin letters report `"latin"`;
 * kana and Han share `"han"` (a kanji mid-Japanese must not split the
 * run — kana presence already decides Japanese at the sentence
 * level); every other non-Latin script keeps its own key; anything
 * scriptless (space, punctuation, digits, emoji) reports `"other"`
 * for callers to glue onto the current run.
 */
export function scriptRunKey(ch: string): string {
	if (/\p{Script=Latin}/u.test(ch)) return "latin";
	const lang = ttsLangFor(ch, "");
	if (lang === "ja-JP" || lang === "zh-CN") return "han";
	return lang === "" ? "other" : lang;
}

/**
 * Whether `text` carries Hanyu pinyin tone marks: the caron vowels
 * (ǎ ǐ ǒ ǔ ě) and the u-umlaut series (ǖ ǘ ǚ ǜ), in either case. Those
 * marks occur in no other Latin orthography — Vietnamese, the closest
 * lookalike, uses acute/grave/hook/tilde/dot but never caron or
 * diaeresis-u — so toned pinyin is unambiguously Mandarin. Apple's
 * language recognizer disagrees (it reads a toned-pinyin sentence as
 * Vietnamese at ~0.98), so callers check this before the bridge and
 * route pinyin to the Chinese voice. Toneless pinyin stays genuinely
 * ambiguous Latin and is left alone. Pure.
 */
export function hasPinyinTones(text: string): boolean {
	return /[ǎǍǐǏǒǑǔǓěĚǖǘǚǜǕǗǙǛ]/.test(text);
}

export interface SpeakResult {
	spoken: boolean;
	lang: string;
}

// --- Gurmukhi → Devanagari (Punjabi speech fallback) ---

/**
 * Mechanical Gurmukhi → Devanagari map: both scripts share the Brahmi
 * phonetic grid, so nearly every letter has a 1:1 counterpart. Apple
 * ships no Punjabi TTS voice, and the default voice renders Gurmukhi
 * as ~0.01s of silence (proven with `say` Sep 2026) — so Punjabi
 * speech falls back to the Hindi voice over transliterated text
 * (see `punjabiSpeechText` in voice.ts). Non-Gurmukhi chars pass
 * through untouched, so callers transliterate whole utterances.
 * Addak (ੱ) is not in the table: it doubles the next consonant,
 * which the function below expands (ਪੱਤਾ → पत्ता). Pure.
 */
const GURMUKHI_TO_DEVANAGARI: Record<string, string> = {
	ੳ: "ऑ",
	ਅ: "अ",
	ਆ: "आ",
	ਇ: "इ",
	ਈ: "ई",
	ਉ: "उ",
	ਊ: "ऊ",
	ਏ: "ए",
	ਐ: "ऐ",
	ਓ: "ओ",
	ਔ: "औ",
	ਕ: "क",
	ਖ: "ख",
	ਗ: "ग",
	ਘ: "घ",
	ਙ: "ङ",
	ਚ: "च",
	ਛ: "छ",
	ਜ: "ज",
	ਝ: "झ",
	ਞ: "ञ",
	ਟ: "ट",
	ਠ: "ठ",
	ਡ: "ड",
	ਢ: "ढ",
	ਣ: "ण",
	ਤ: "त",
	ਥ: "थ",
	ਦ: "द",
	ਧ: "ध",
	ਨ: "न",
	ਪ: "प",
	ਫ: "फ",
	ਬ: "ब",
	ਭ: "भ",
	ਮ: "म",
	ਯ: "य",
	ਰ: "र",
	ਲ: "ल",
	ਵ: "व",
	ਸ਼: "श",
	ਸ: "स",
	ਹ: "ह",
	ਖ਼: "ख़",
	ਗ਼: "ग़",
	ਜ਼: "ज़",
	ੜ: "ड़",
	ਫ਼: "फ़",
	ੴ: "इक ओंकार",
	"ੵ": "्य",
	"ਁ": "ँ",
	// Bindi (U+0A02) and tippi (U+0A70) render identically — escapes
	// keep them distinct. Both nasalize like Devanagari anusvara.
	"\u0A02": "ं",
	"\u0A70": "ं",
	"ਃ": "ः",
	"਼": "़",
	"ਾ": "ा",
	"ਿ": "ि",
	"ੀ": "ी",
	"ੁ": "ु",
	"ੂ": "ू",
	"ੇ": "े",
	"ੈ": "ै",
	"ੋ": "ो",
	"ੌ": "ौ",
	"੍": "्",
	"ੑ": "॑",
	"੦": "०",
	"੧": "१",
	"੨": "२",
	"੩": "३",
	"੪": "४",
	"੫": "५",
	"੬": "६",
	"੭": "७",
	"੮": "८",
	"੯": "९"
};

/** Gurmukhi runs read as Devanagari; everything else passes through. Pure. */
export function transliterateGurmukhi(text: string): string {
	if (!/\p{Script=Gurmukhi}/u.test(text)) return text;
	const chars = [...text];
	let out = "";
	for (let i = 0; i < chars.length; i++) {
		const ch = chars[i] ?? "";
		// Addak (ੱ) geminates the next consonant: ੱਤ closes the
		// previous syllable with the consonant plus a halant, and
		// the consonant itself still maps next (ਪੱਤਾ → पत्ता).
		// A bare halant here would voice the wrong conjunct instead.
		if (ch === "ੱ") {
			const next = chars[i + 1];
			const mapped =
				next === undefined ? undefined : GURMUKHI_TO_DEVANAGARI[next];
			out += mapped === undefined ? "्" : `${mapped}्`;
			continue;
		}
		out += GURMUKHI_TO_DEVANAGARI[ch] ?? ch;
	}
	return out;
}

// --- Model-assisted reading aids (tashkeel first, not special) ---

export interface ModelAid {
	id: string;
	label: string;
	button: string;
	title: string;
	/** Revert control once applied, in the aid's own script. */
	revert: string;
	/** Tooltip for the revert control. */
	revertTip: string;
	instruction: string;
}

export const MODEL_AIDS: Record<string, ModelAid> = {
	tashkeel: {
		id: "tashkeel",
		label: "tashkeel",
		button: "تشكيل",
		title: "Add tashkeel",
		revert: "إبداعي",
		revertTip: "Back to the original text",
		instruction:
			"Add full Arabic diacritics (tashkeel) to the following text. " +
			"Reply with the vocalized text only, one line per input line, no explanations."
	}
};

/** Lines carrying Arabic script: the only lines tashkeel may touch. */
const ARABIC_LINE_RE = /[\u0600-\u06FF\u0750-\u077F]/;

/**
 * Readings-load failure toast: the reason ships in the copy — a bare
 * failure gives nothing to report back when it only reproduces on a
 * phone. Pure and unit-tested.
 */
export function aidFailureToast(reason?: string): string {
	return reason
		? `Couldn't load the readings for this message (${reason}).`
		: "Couldn't load the readings for this message.";
}

export function aidTargetLines(text: string): number[] {
	const indexes: number[] = [];
	text.split("\n").forEach((line, i) => {
		if (ARABIC_LINE_RE.test(line)) indexes.push(i);
	});
	return indexes;
}

/**
 * Model-aid input for a message: the targeted lines joined when they
 * are a strict subset of the text (the rest never crosses to the
 * model — faster, cheaper), else the full text. The caller splices
 * partial results back with spliceAidResult. Pure and unit-tested.
 */
export function selectAidInput(
	full: string,
	targets: number[]
): { input: string; partial: boolean } {
	const lines = full.split("\n");
	const partial = targets.length > 0 && targets.length < lines.length;
	return {
		input: partial ? targets.map((i) => lines[i] ?? "").join("\n") : full,
		partial
	};
}

/**
 * Splice vocalized lines back into the original line structure, so a
 * model aid on a multilingual message replaces only its own script —
 * Japanese/Chinese/English paragraphs stay byte-identical, and the
 * model call itself carries (and bills) only the Arabic. Null when
 * the shape doesn't fit (one result line per sent line), so callers
 * fall back to the whole-text replace rather than scrambling.
 */
export function spliceAidResult(
	original: string,
	indexes: number[],
	result: string
): string | null {
	const out = result.split("\n");
	if (out.length !== indexes.length) return null;
	const lines = original.split("\n");
	indexes.forEach((lineIdx, k) => {
		const replacement = out[k];
		if (lineIdx < lines.length && replacement !== undefined)
			lines[lineIdx] = replacement;
	});
	return lines.join("\n");
}

/** Aid-script → model-aid id. Local-compute aids (pinyin, furigana) map to null. */
export const MODEL_AID_FOR_SCRIPT: Record<AidScript, string | null> = {
	zh: null,
	ja: null,
	ar: "tashkeel"
};

/** Locally computed ruby rendering (message body changes when the aids
toggle flips). Model-aid scripts (Arabic tashkeel) render identically
either way until their aid button is applied — the toggle only reveals
the button. */
export type LocalAid = "pinyin" | "furigana";

/** Native-script labels for the per-message local-aid buttons. */
export const LOCAL_AID_BUTTON: Record<LocalAid, string> = {
	pinyin: "拼音",
	furigana: "読み仮名"
};

/** "Show original" in the aid's own script (button state after pinning). */
export const LOCAL_AID_SHOW_ORIGINAL: Record<LocalAid, string> = {
	pinyin: "显示原件",
	furigana: "オリジナルを表示"
};

/** English titles for the per-message local-aid buttons. */
export const LOCAL_AID_ADD_TITLE: Record<LocalAid, string> = {
	pinyin: "Add pinyin",
	furigana: "Add furigana"
};

/** Local aids for every script present: furigana before pinyin, matching
 * detectScripts priority. Arabic (model aid) contributes none. */
export function localAidsFor(scripts: AidScript[]): LocalAid[] {
	const aids: LocalAid[] = [];
	if (scripts.includes("ja")) aids.push("furigana");
	if (scripts.includes("zh")) aids.push("pinyin");
	return aids;
}

/**
 * Which local-aid kinds a message body renders: pinned kinds it still
 * offers (edited text may offer fewer), plus a hover-peeked kind
 * previewed alongside them. Pure — the caller memoizes the reference
 * (see createRefMemo): the render effect subscribes to the array
 * identity, so a fresh array per parent render (every hover near an
 * aid button) rebuilt every body and re-stamped its badges, flickering
 * the text whenever several marks were mounted.
 */
export function resolveAidKinds(
	offered: LocalAid[],
	pinned: LocalAid[],
	peek: LocalAid | null
): LocalAid[] {
	if (offered.length === 0) return [];
	const kept = pinned.filter((kind) => offered.includes(kind));
	if (peek !== null && offered.includes(peek) && !kept.includes(peek)) {
		return [...kept, peek];
	}
	return kept;
}

/**
 * Text the reading aids see: baked annotation blocks are metadata, not
 * prose — detecting or converting them would reserve ruby's room for
 * hidden text and grow annotated history.
 */
export function aidDisplayText(content: string): string {
	return annRefsFor(content)?.text ?? content;
}

/**
 * Local aids a message offers: every script's own aid, plus the chat
 * reply pill's aid when the text holds kanji-only lines no script test
 * can own (preferred first — it names the chat's language). Without a
 * pill, or without ambiguous lines, this is exactly the script-only
 * list as before.
 */
export function offeredLocalAids(
	text: string,
	replyCode: string | null
): LocalAid[] {
	// Code never summons reading aids: detection reads the prose
	// with fenced blocks and inline spans stripped out.
	const prose = stripCodeForDetection(text);
	const kinds = localAidsFor(detectScripts(prose));
	const preferred = preferredLocalAid(replyCode);
	if (preferred && hasAmbiguousAidLine(prose) && !kinds.includes(preferred))
		kinds.unshift(preferred);
	return kinds;
}

const aidCache = new Map<string, string>();

export function buildAidMessages(
	aidId: string,
	text: string
): Array<{ role: string; content: string }> {
	const aid = MODEL_AIDS[aidId];
	if (!aid) throw new Error(`Unknown reading aid: ${aidId}.`);
	return [
		{ role: "system", content: aid.instruction },
		{ role: "user", content: text }
	];
}

/** Run a model-assisted reading aid, cached by aid + exact input. */
export async function runModelAid(
	provider: ChatProvider,
	aidId: string,
	text: string,
	signal?: AbortSignal
): Promise<string> {
	const trimmed = text.trim();
	if (!trimmed) throw new Error("Nothing to vocalize.");
	const key = `${aidId}:${trimmed}`;
	const cached = aidCache.get(key);
	if (cached !== undefined) return cached;
	const result = await provider.chat(
		buildAidMessages(aidId, trimmed) as Array<{
			role: "system" | "user" | "assistant";
			content: string;
		}>,
		{ signal }
	);
	const aided = result.content.trim();
	if (!aided) throw new Error("Empty aid result.");
	aidCache.set(key, aided);
	return aided;
}

/** Floor for the equivalent: a word or short phrase gets this much. */
export const ANNOTATION_GLOSS_WORDS = 8;
/** Room for the one note after the equivalent. */
export const ANNOTATION_NOTE_WORDS = 20;
/** Room past the equivalent when a question is typed. */
export const ANNOTATION_QUESTION_WORDS = 60;

/**
 * Words the equivalent may take: the floor, or half again the quote's
 * length so a whole sentence translates in full. Han and kana count a
 * word per two characters (no spaces to split on).
 */
export function annotationGlossWords(quote: string): number {
	const spaced = quote.trim().split(/\s+/).filter(Boolean).length;
	const cjk = quote.match(
		/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu
	);
	const words = Math.max(spaced, Math.ceil((cjk?.length ?? 0) / 2));
	return Math.max(ANNOTATION_GLOSS_WORDS, Math.ceil(words * 1.5));
}

/** One annotation question: the quote, the comment, and its paragraph. */
export interface AnnotationQuestion {
	quote: string;
	question: string;
	context: string;
	/** The passage's language, when the chat or story knows it. */
	lang?: string | null;
}

/**
 * One-shot messages answering an annotation in its original context.
 * The reader highlights what they don't understand, so every answer
 * opens with the quote's equivalent for the sense it has there, the
 * way a bilingual dictionary lists it ("Escalation.", "Pounds
 * (sterling).", "Crossed (franchir)."): a translation sized to the
 * quote, never a definition or a retelling of the passage. With no
 * question, at most one note follows, on the piece that most likely
 * stopped the reader, written so they can reuse it; a typed question
 * gets answered instead. Capped to fit the popup.
 */
export function buildAnnotationAnswerMessages(
	q: AnnotationQuestion,
	opts: { inPassageLang?: boolean } = {}
): Array<{ role: string; content: string }> {
	const quote = q.quote.trim();
	const asked = q.question.trim();
	const glossWords = annotationGlossWords(quote);
	const equivalent = opts.inPassageLang
		? `Write in the passage's own language, in plain words an ` +
			`intermediate learner reads easily. Open with a common synonym ` +
			`or the plainest few words for the quote's sense in this ` +
			`passage`
		: `Write in English, whatever language the passage is in. Open ` +
			`with the English equivalent of the quote for the sense it has ` +
			`in this passage, the word or short phrase a bilingual ` +
			`dictionary lists for that sense ("Escalation.", "Pounds ` +
			`(sterling).", "Unions."), or for a clause or sentence a ` +
			`close translation in full: keep the passage's word order and ` +
			`word choices wherever English allows, so the learner can map ` +
			`each piece back to the original; never a polished or ` +
			`reworded English version`;
	const gloss =
		`The learner is reading the passage right now, so never retell ` +
		`or explain it. ${equivalent}: never a definition, never a ` +
		`preamble such as "Here it means", and never the quote restated. ` +
		`When the quote is a single inflected verb or participle whose ` +
		`infinitive looks different, add the infinitive in parentheses: ` +
		`"Crossed (franchir)." Skip it when it is the quote with only the ` +
		`ending changed (prend, prendre). If a note cites the passage, ` +
		`keep its words as they are. Name a tense, mood or form the way ` +
		`English-language courses for the language name it, with how ` +
		`it is built ("passé composé: avoir + past participle", ` +
		`"Perfekt", "te-form"), never a generic "past tense".`;
	const user = `Paragraph:\n${q.context}\n\nQuoted: "${quote}"`;
	if (asked) {
		return [
			{
				role: "system",
				content:
					`You answer a language learner's question about a quoted ` +
					`word or phrase. ${gloss} Put it alone on the first line, ` +
					`then answer the question directly on the lines below, in ` +
					`plain connected sentences. No markdown. At most ` +
					`${glossWords + ANNOTATION_QUESTION_WORDS} words.`
			},
			{ role: "user", content: `${user}\n\nQuestion: ${asked}` }
		];
	}
	return [
		{
			role: "system",
			content:
				`You gloss a quoted word or phrase for a language learner who ` +
				`highlighted it because something in it stopped them. ${gloss} ` +
				`Then at most one short note, on the single piece of the quote ` +
				`that most likely stopped them, written so they can reuse it: ` +
				`a construction ("accepter de + infinitive"), a reference word ` +
				`("ce dernier = the latter; feminine cette dernière"), an ` +
				`idiom, a tense or mood, or a false friend. Give the pattern, ` +
				`not a grammar lesson. When the equivalent already says it ` +
				`all, as for a plain word, stop after it. Never a second note. ` +
				`Put the equivalent alone on the first line and the note on ` +
				`the line below it. No markdown. At most ${glossWords + ANNOTATION_NOTE_WORDS} words.`
		},
		{ role: "user", content: user }
	];
}

/** Room for a follow-up answer in the card's thread. */
export const ANNOTATION_FOLLOW_UP_WORDS = 90;

/**
 * Messages for a follow-up in an answer card's thread: the original
 * ask and answer replayed, then each earlier reply and its answer, then
 * the new reply. The model answers just what the reply asks (never a
 * walk through the whole sentence), checks a push-back against the
 * passage, and says so plainly when the learner is right. Pure.
 */
export function buildAnnotationFollowUpMessages(
	q: AnnotationQuestion,
	answer: string,
	thread: ReadonlyArray<{ q: string; a?: string }>,
	reply: string,
	opts: { inPassageLang?: boolean } = {}
): Array<{ role: string; content: string }> {
	const [system, user] = buildAnnotationAnswerMessages(q, opts);
	const followUp =
		`The learner may reply to your answer, with a question or to push ` +
		`back. Answer exactly what the reply asks, about the quoted word ` +
		`or the words the reply names, and stop: never translate or walk ` +
		`through the rest of the sentence unless the reply asks about it. ` +
		`Against a push-back, check the passage itself, and if the learner ` +
		`is right, say so plainly and correct yourself. Plain connected ` +
		`sentences, no markdown, as short as the answer allows, at most ` +
		`${ANNOTATION_FOLLOW_UP_WORDS} words per reply.`;
	const out: Array<{ role: string; content: string }> = [
		{ role: "system", content: `${system?.content ?? ""} ${followUp}` },
		...(user ? [user] : []),
		{ role: "assistant", content: answer }
	];
	for (const turn of thread) {
		if (!turn.a) continue;
		out.push({ role: "user", content: turn.q });
		out.push({ role: "assistant", content: turn.a });
	}
	out.push({ role: "user", content: reply.trim() });
	return out;
}

/** Ask one follow-up in an answer card's thread (see
buildAnnotationFollowUpMessages). Never linked to the chat. */
export async function annotationFollowUp(
	provider: ChatProvider,
	q: AnnotationQuestion,
	answer: string,
	thread: ReadonlyArray<{ q: string; a?: string }>,
	reply: string,
	signal?: AbortSignal,
	opts: { inPassageLang?: boolean } = {}
): Promise<string> {
	if (!reply.trim()) throw new Error("Nothing to reply.");
	const result = await provider.chat(
		buildAnnotationFollowUpMessages(q, answer, thread, reply, opts) as Array<{
			role: "system" | "user" | "assistant";
			content: string;
		}>,
		{ signal }
	);
	const text = result.content.trim();
	if (!text) throw new Error("Empty reply.");
	return text;
}

/** An annotation's answer: the note's text, plus the word card it
was rendered from when the quote was one word. */
export interface AnnotationReply {
	answer: string;
	card?: WordCard;
}

/** Dictionary hits for a one-word quote in a language (with its
Japanese analysis), or null when no pack is installed for it. */
export type WordLookup = (
	quote: string,
	lang: string
) => Promise<{
	hits: DictHit[];
	japanese: JaPiece[];
	/** The lookup form the hits came from. */
	form?: string;
} | null>;

/** Longest the model request waits on a dictionary lookup (ms). */
export const LOOKUP_WAIT_MS = 1200;

/**
 * Ask the model one annotation question: a separate request, never
 * linked to the main prompt or chat history. No cache — every filing
 * asks fresh (14 small questions stay current). One word with no
 * question asks for a word card (see word-card.ts); a reply that
 * isn't a card but reads as prose still files, and broken JSON falls
 * back to the prose ask. `lang` is the passage's language when the
 * chat or story knows it.
 */
export async function annotationAnswer(
	provider: ChatProvider,
	q: AnnotationQuestion,
	signal?: AbortSignal,
	opts: {
		inPassageLang?: boolean;
		lang?: string | null;
		/** Dictionary hits for a word (installed packs only). */
		lookup?: WordLookup;
		/** The dictionary's instant card, before the model's lands. */
		onPartial?: (reply: AnnotationReply) => void;
		/** The model's thinking level for the card (the provider's own ids). */
		thinking?: string;
		/** Ask the quick first answer too, at this thinking level (the provider's own ids). */
		quickThinking?: string;
		/** An earlier finished card for this word in this sense (`sense` from the
		 * quick answer): it stands, and the full card isn't asked for. */
		sameSense?: (lang: string, sense: string) => AnnotationReply | null;
	} = {}
): Promise<AnnotationReply> {
	if (!q.quote.trim()) throw new Error("Nothing to answer about.");
	if (!q.question.trim() && isWordQuote(q.quote)) {
		const lang = wordCardLang(q.quote, opts.lang);
		const lookup =
			lang && opts.lookup ? opts.lookup(q.quote, lang).catch(() => null) : null;
		// A first lookup can load a whole pack (or the Japanese
		// tokenizer): the model never waits long on it, and a late
		// result still shows its instant card while the model works.
		const found = lookup
			? await Promise.race([
					lookup,
					new Promise<null>((resolve) =>
						setTimeout(() => resolve(null), LOOKUP_WAIT_MS)
					)
				])
			: null;
		let modelDone = false;
		// Two answers come before the model's card: the dictionary's (at
		// once) and a quick one-line meaning in this sentence (a short
		// question at the lowest thinking, a couple of seconds). Each shows
		// as it lands; the quick line sits on the dictionary card.
		let instantCard: WordCard | null = null;
		let quick: string | null = null;
		const publish = (): void => {
			if (modelDone || (!instantCard && !quick)) return;
			const card: WordCard = instantCard
				? {
						...instantCard,
						...(quick ? { inSentence: quick, sense: quick } : {}),
						partial: true
					}
				: {
						meaning: quick ?? "",
						parts: [],
						facts: [],
						sense: quick ?? "",
						...(lang ? { lang } : {}),
						partial: true
					};
			opts.onPartial?.({ answer: wordCardText(card), card });
		};
		const showInstant = (hits: Awaited<ReturnType<WordLookup>>): void => {
			if (!hits || !lang || modelDone) return;
			// Two base words (le parent, or parer's "they adorn"): the
			// instant card could show the wrong one, so the model's
			// card, which reads the sentence, is the first one shown.
			if (!oneBaseWord(hits.hits)) return;
			const instant = cardFromDictionary(
				q.quote,
				hits.hits,
				lang,
				hits.japanese,
				hits.form
			);
			if (instant) {
				instantCard = instant;
				publish();
			}
		};
		// One signal for both requests: a card that stands from before ends the slow one.
		const inner = new AbortController();
		signal?.addEventListener("abort", () => inner.abort(), { once: true });
		// Asked for (notes set `quickThinking`); other callers keep one request.
		const quickAnswer: Promise<string | null> =
			opts.quickThinking === undefined
				? Promise.resolve(null)
				: provider
						.chat(buildQuickMeaningMessages(q, opts), {
							signal: inner.signal,
							thinking: opts.quickThinking
						})
						.then((r) => cleanQuickMeaning(r.content))
						.catch(() => null);
		void quickAnswer.then((text) => {
			if (!text) return;
			quick = text;
			publish();
		});
		if (found) showInstant(found);
		else if (lookup) void lookup.then(showInstant);
		const dictionary = found ? dictionaryPromptLines(q.quote, found.hits) : "";
		// The dictionary's certain split stands; the model only writes
		// the notes. Scripts whose pieces want readings (Arabic vowels,
		// pinyin) still ask, except Japanese, whose analysis has them.
		const known =
			found && lang && (lang === "ja" || !WORD_PROFILES[lang]?.reading)
				? knownParts(q.quote, found.hits, lang, found.japanese, found.form)
				: [];
		let reply: Awaited<ReturnType<ChatProvider["chat"]>>;
		try {
			const full = provider.chat(
				buildWordCardMessages(q, lang, {
					...opts,
					...(dictionary ? { dictionary } : {}),
					...(known.length > 0
						? {
								knownParts: true,
								knownPieces: known.map((p) => p.text),
								openPieces: known.filter((p) => p.unsettled).map((p) => p.text)
							}
						: {})
				}) as Array<{
					role: "system" | "user" | "assistant";
					content: string;
				}>,
				{ signal: inner.signal, thinking: opts.thinking }
			);
			// The same word in the same sense explained before: that card
			// stands once the quick answer names the sense, and the slow
			// request ends.
			const earlier = quickAnswer.then((text) =>
				text && lang ? (opts.sameSense?.(lang, text) ?? null) : null
			);
			const first = await Promise.race([
				full.then((r) => ({ reply: r, standing: null })),
				earlier.then((c) =>
					c ? { reply: null, standing: c } : new Promise<never>(() => undefined)
				)
			]);
			if (first.standing) {
				inner.abort();
				full.catch(() => undefined);
				const was = first.standing.card;
				if (!was) return { answer: first.standing.answer };
				// What the other sentence said about its own words stays there.
				const card: WordCard = { ...was };
				delete card.phrase;
				delete card.construction;
				delete card.inSentence;
				delete card.here;
				const sense = quick ?? was.sense;
				if (sense) card.sense = sense;
				return { answer: wordCardText(card), card };
			}
			reply = first.reply!;
		} finally {
			modelDone = true;
		}
		const parsed = parseWordCard(reply.content, q.quote);
		if (parsed) {
			// The dictionary's split and gender stand; cleaned again so a
			// base their labels already name drops out.
			const facts =
				found && lang
					? knownFacts(
							q.quote,
							found.hits,
							lang,
							known.length > 0 ? known : parsed.parts
						)
					: [];
			const withParts =
				((known.length > 0 || facts.length > 0) &&
					cleanWordCard(
						{
							...parsed,
							...(known.length > 0
								? { parts: withPieceNotes(known, parsed.parts) }
								: {}),
							...(facts.length > 0 ? { facts } : {})
						},
						q.quote
					)) ||
				parsed;
			// The dictionary's part of speech stays on the model's card (a tag at the top).
			const pos =
				found && lang && oneBaseWord(found.hits)
					? cardFromDictionary(
							q.quote,
							found.hits,
							lang,
							found.japanese,
							found.form
						)?.pos
					: undefined;
			const typed = pos ? { ...withParts, pos } : withParts;
			// No passage language known: the model names the word's own,
			// so the card can still be starred into the word list.
			const named = lang ?? modelWordLang(typed.lang);
			const withLang: WordCard = { ...typed };
			if (named) withLang.lang = named;
			else delete withLang.lang;
			// The quick answer's sense, kept for a later note on this word.
			const sense =
				quick ?? (await Promise.race([quickAnswer, Promise.resolve(null)]));
			const card = sense ? { ...withLang, sense } : withLang;
			return { answer: wordCardText(card), card };
		}
		if (!looksLikeJson(reply.content)) {
			const answer = tidyAnnotationAnswer(reply.content, q.quote);
			if (answer) return { answer };
		}
	}
	// A phrase with no question: a quick one-line meaning first, then the full answer.
	let phraseDone = false;
	if (
		!q.question.trim() &&
		opts.onPartial &&
		opts.quickThinking !== undefined
	) {
		void provider
			.chat(buildQuickMeaningMessages(q, opts), {
				...(signal ? { signal } : {}),
				thinking: opts.quickThinking
			})
			.then((r) => {
				const text = cleanQuickMeaning(r.content);
				if (text && !phraseDone) opts.onPartial?.({ answer: text });
			})
			.catch(() => undefined);
	}
	const result = await provider.chat(
		buildAnnotationAnswerMessages(q, opts) as Array<{
			role: "system" | "user" | "assistant";
			content: string;
		}>,
		{ signal, thinking: opts.thinking }
	);
	phraseDone = true;
	const answer = tidyAnnotationAnswer(result.content, q.quote);
	if (!answer) throw new Error("Empty annotation answer.");
	return { answer };
}

/** Two quick answers name the same sense ("to retreat" and "retreat, move
back"): one's wording and one of the other's (commas and "or" part them)
share most of their words, little words aside. A longer sense that only
contains the other ("to pass away", "not happy") is another sense. */
export function senseMatch(a: string, b: string): boolean {
	const small = new Set([
		"to",
		"a",
		"an",
		"the",
		"of",
		"be",
		"is",
		"in",
		"on",
		"for",
		"with",
		"or",
		"and",
		"something",
		"someone",
		"sth",
		"sb"
	]);
	const words = (t: string) =>
		new Set(
			t
				.toLowerCase()
				.split(/[^\p{L}\p{N}]+/u)
				.filter((w) => w && !small.has(w))
		);
	const alternatives = (t: string) =>
		t
			.split(/[,;/]|\bor\b/i)
			.map(words)
			.filter((w) => w.size > 0);
	const same = (x: Set<string>, y: Set<string>) => {
		let both = 0;
		for (const w of x) if (y.has(w)) both++;
		return both / Math.max(x.size, y.size) >= 0.6;
	};
	const ys = alternatives(b);
	return alternatives(a).some((x) => ys.some((y) => same(x, y)));
}

/** The quick first answer: what the quote means in its sentence, in a few words. */
export function buildQuickMeaningMessages(
	q: AnnotationQuestion,
	opts: { inPassageLang?: boolean } = {}
): ChatMessage[] {
	const words = isWordQuote(q.quote) ? "six" : "twelve";
	const inLang = opts.inPassageLang
		? "in the sentence's own language"
		: "in English";
	return [
		{
			role: "system",
			content: `Say what the quoted words mean in this sentence, ${inLang}, in at most ${words} words. Only the meaning: no quotes, no explanation.`
		},
		{ role: "user", content: `Sentence: ${q.context}\nQuote: ${q.quote}` }
	];
}

/** A quick answer as one short line: its first line, without quotes or a closing full stop. */
export function cleanQuickMeaning(text: string): string | null {
	const line = (text.trim().split(/\n/)[0] ?? "")
		.replace(/^["'\u201c\u00ab\s]+|["'\u201d\u00bb\s]+$/g, "")
		.replace(/\.$/, "")
		.trim();
	return line && line.length <= 120 ? line : null;
}

/** Compare forms: case, curly apostrophes, quote marks and edge
punctuation never make two spellings differ. */
function sameForm(text: string): string {
	return text
		.toLowerCase()
		.replace(/[\u2018\u2019\u02bc]/g, "'")
		.replace(/["\u201c\u201d\u00ab\u00bb\u2039\u203a]/g, "")
		.replace(/^[\s'.,:;!?\u2014\u2013-]+|[\s'.,:;!?\u2014\u2013-]+$/g, "")
		.replace(/\s+/g, " ");
}

/**
 * Strip what repeats the highlighted quote from an answer: the reader
 * is already looking at the word, so a line that only restates it
 * ("\"s'en prend\"") goes, a leading restatement before a colon or
 * dash goes, and a parenthesized infinitive that is just the quote
 * with its ending changed ("Attacks (s'en prendre)." for "s'en
 * prend") goes. Differing infinitives ("Was (être).") stay. A gloss
 * run into its note on one line gets its own line back (see
 * splitGlossLine). Pure.
 */
export function tidyAnnotationAnswer(answer: string, quote: string): string {
	const q = sameForm(quote);
	if (!q) return splitGlossLine(answer.trim());
	const esc = quote
		.trim()
		.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
		.replace(/['\u2019]/g, "['\u2019]");
	const lead = new RegExp(
		`^["\u201c\u00ab\u2018']?\\s*${esc}\\s*["\u201d\u00bb\u2019']?\\s*[:\u2014\u2013-]\\s+`,
		"i"
	);
	const nearQuote = (inner: string): boolean => {
		const f = sameForm(inner);
		return f === q || (f.startsWith(q) && f.length - q.length <= 3);
	};
	const tidy = answer
		.split("\n")
		.map((line) =>
			line
				.replace(lead, "")
				.replace(/\s*\(([^()]*)\)/g, (m, inner: string) =>
					nearQuote(inner) ? "" : m
				)
				.trim()
		)
		.filter((line) => sameForm(line) !== "" && sameForm(line) !== q)
		.join("\n")
		.trim();
	// Never tidy a reply away entirely: an answer that was nothing
	// but the quote still shows as the model wrote it.
	return splitGlossLine(tidy || answer.trim());
}

/**
 * The gloss leads the card as its headline, so it needs a line of its
 * own. Models often run it into the note ("Making ironic remarks
 * about. present participle in -ant = verb-ing."): a short first
 * sentence followed by one starting lowercase (a pattern, never a
 * sentence) splits there. Abbreviations ("e.g. sterling") stay whole:
 * the stop must close a word of two letters or a bracket. Pure.
 */
export function splitGlossLine(answer: string): string {
	const nl = answer.indexOf("\n");
	const first = nl === -1 ? answer : answer.slice(0, nl);
	const rest = nl === -1 ? "" : answer.slice(nl);
	const m = /^(.{1,80}?(?:\p{L}{2}|[)\]»"”'’])[.!?])\s+(?=\p{Ll})/u.exec(first);
	if (!m?.[1]) return answer;
	return `${m[1]}\n${first.slice(m[0].length)}${rest}`;
}

/**
 * Readings alone from ruby markup: the characters are right there in
 * the highlight, so the overlay carries only their pronunciations
 * (pinyin space-joined, furigana run together). Pure over strings
 * (parses, never touches live DOM). The result is always inert —
 * `escapeHtml` over textContent, or null when nothing matches — so
 * overlay `{@html}` sinks stay XSS-clean by construction.
 */
export function readingsOnly(
	html: string,
	joiner: string,
	selector: string
): string | null {
	let doc: Document;
	try {
		doc = new DOMParser().parseFromString(html, "text/html");
	} catch {
		return null;
	}
	const parts = [...doc.querySelectorAll(selector)]
		.map((el) => el.textContent?.trim() ?? "")
		.filter((part) => part !== "");
	return parts.length > 0 ? escapeHtml(parts.join(joiner)) : null;
}

/** One annotated run for the selection popup: a kanji slice with its
contextual reading, or plain text (okurigana repeats uncolored). */
export interface AnnotatedRun {
	text: string;
	reading: string | null;
}

/**
 * Split ruby HTML into annotated runs for the selection popup: each
 * `.frb` span becomes a kanji run with its `.frt` reading, every
 * other element is transparent (real converter output wraps runs in
 * paragraphs), and text passes through as plain runs. Returns null
 * when no kanji run carries a reading — the popup stays shut, same
 * as the flat path. Parsing (not string-splitting) keeps hostile
 * markup inert: only span text is ever read out, and the Svelte
 * renderer escapes it again on the way in.
 */
/** One annotated run plus its plain-text span: `start`/`end` index
into the concatenated run texts (reading/`rt` text excluded). */
export interface AnnotatedRunWithOffsets extends AnnotatedRun {
	start: number;
	end: number;
}

/**
 * Ruby HTML parsed into annotated runs with plain-text offsets: each
 * run carries its `start`/`end` into the concatenated run texts, so a
 * full-sentence conversion can be sliced down to a highlight. Reading
 * (`rt`/`.frt`) text never advances the offsets — only base/plain
 * text counts. Same parse and null contract as `annotatedRuns`
 * (null when no kanji run carries a reading); strings only, so
 * hostile markup stays inert.
 */
export function annotatedRunsWithOffsets(
	html: string
): AnnotatedRunWithOffsets[] | null {
	let doc: Document;
	try {
		doc = new DOMParser().parseFromString(html, "text/html");
	} catch {
		return null;
	}
	const out: AnnotatedRunWithOffsets[] = [];
	let found = false;
	let cursor = 0;
	const plain = (text: string): void => {
		if (text !== "") {
			out.push({
				text,
				reading: null,
				start: cursor,
				end: cursor + text.length
			});
			cursor += text.length;
		}
	};
	// Same walk as `annotatedRuns`: plain elements are transparent,
	// only .frb is special; offsets advance on emitted text alone.
	const walk = (node: Node): void => {
		if (node.nodeType === Node.TEXT_NODE) {
			plain(node.textContent ?? "");
			return;
		}
		if (node instanceof Element && node.classList.contains("frb")) {
			const reading = node.querySelector(".frt")?.textContent?.trim() ?? "";
			const base = [...node.childNodes]
				.filter((kid) => kid.nodeType === Node.TEXT_NODE)
				.map((kid) => kid.textContent ?? "")
				.join("");
			if (base !== "" && reading !== "") {
				out.push({
					text: base,
					reading,
					start: cursor,
					end: cursor + base.length
				});
				cursor += base.length;
				found = true;
			} else {
				plain(node.textContent ?? "");
			}
			return;
		}
		node.childNodes.forEach(walk);
	};
	doc.body.childNodes.forEach(walk);
	return found ? out : null;
}

/** One popup's kanji: back-to-back reading runs share a panel, and
colors run continuously across the highlight (no per-group restart),
so every popup links its own color to its document tint. Kana/plain
runs split groups and never render. `start`/`end` index into the
concatenated run texts (the highlight), so panels anchor and tint by
span. A lone single-run highlight renders plain (no color, no tint):
with nothing to disambiguate, color is noise. Pure over runs. */
export interface GroupedRun extends AnnotatedRun {
	group: number;
	color: number;
	start: number;
	end: number;
}
export function groupRuns(runs: AnnotatedRun[], size = 4): GroupedRun[] {
	const out: GroupedRun[] = [];
	let group = -1;
	let color = 0;
	let open = false;
	let cursor = 0;
	for (const run of runs) {
		const len = run.text.length;
		if (run.reading === null) {
			open = false;
		} else {
			if (!open) {
				group += 1;
				open = true;
			}
			out.push({
				text: run.text,
				reading: run.reading,
				group,
				color,
				start: cursor,
				end: cursor + len
			});
			color = (color + 1) % size;
		}
		cursor += len;
	}
	return out;
}

/**
 * Sub-runs covering a highlight's first occurrence in a converted
 * sentence: locate `quote` in `sentencePlain` (the concatenated
 * sentence run texts) and clip overlapping `sentenceRuns` to that
 * span, preserving each run's reading on its clipped slice. Null
 * when the quote is empty, unfound, or covers no runs.
 *
 * NOTE (first-occurrence limitation): `indexOf` finds the quote's
 * FIRST occurrence, so a phrase repeated in the sentence always
 * slices that first span — never a later selected instance. The
 * +page wiring must pass the sentence containing the selection, and
 * callers needing occurrence choice must resolve the offset first.
 * Pure over strings; hostile markup stays inert (strings only, no
 * elements).
 */
/**
 * Start of the selected instance of `quote` in `plain`: every
 * occurrence scores by left-context overlap with the document text
 * around the highlight, so a repeated word slices the selected
 * instance (夜 picked from 夜間…夜 reads よる, not the first span's
 * やかん) instead of always the first. Ties and misses return -1 —
 * callers keep the historical first match. Pure.
 */
export function quoteStartForContext(
	plain: string,
	quote: string,
	leftCtx: string
): number {
	if (!plain || !quote) return -1;
	let best = -1;
	let bestScore = -1;
	let from = 0;
	for (;;) {
		const at = plain.indexOf(quote, from);
		if (at < 0) break;
		from = at + 1;
		const back = plain.slice(Math.max(0, at - 24), at);
		const ctx = leftCtx.slice(-24);
		let score = 0;
		while (
			score < back.length &&
			score < ctx.length &&
			back[back.length - 1 - score] === ctx[ctx.length - 1 - score]
		)
			score++;
		if (score > bestScore) {
			bestScore = score;
			best = at;
		}
		if (from >= plain.length) break;
	}
	return best;
}

export function sliceRunsForQuote(
	sentenceRuns: AnnotatedRunWithOffsets[] | null,
	sentencePlain: string,
	quote: string,
	quoteStart: number | null = null
): AnnotatedRun[] | null {
	if (!sentenceRuns || quote === "") return null;
	const qStart =
		quoteStart !== null &&
		quoteStart >= 0 &&
		sentencePlain.startsWith(quote, quoteStart)
			? quoteStart
			: sentencePlain.indexOf(quote);
	if (qStart < 0) return null;
	const qEnd = qStart + quote.length;
	const out: AnnotatedRun[] = [];
	for (const run of sentenceRuns) {
		const lo = Math.max(run.start, qStart);
		const hi = Math.min(run.end, qEnd);
		if (lo < hi) {
			const from = lo - run.start;
			const to = hi - run.start;
			out.push({
				text: run.text.slice(from, to),
				// Part of a compound reads its share of the word
				// (露 out of 露軍 ろぐん is ろ).
				reading:
					run.reading === null
						? null
						: partialReading(run.text, run.reading, from, to)
			});
		}
	}
	return out.length > 0 ? out : null;
}

/**
 * Spoken kana for a highlight, for speech assembly only. Speaks
 * exactly the selection: slice readings joined, trimmed at both
 * ends — a highlight ending strictly inside a run whose remainder
 * is all kana sheds that okurigana tail from the reading (心地 cut
 * from 心地よい speaks ここち, not ここちよい), and one starting
 * inside a run sheds the uncovered head the same way (a reading-less
 * run contributes only its covered text, so "This book - その本"
 * never rides in front of その). Nothing crosses a run boundary, so
 * trailing particles never ride along (味覚が speaks みかく). A cut
 * on non-kana keeps the full token reading (best effort: mora
 * alignment is unknowable). Popup ruby and tints keep the untrimmed
 * slice. Pure.
 */
export function speechKanaForQuote(
	sentenceRuns: AnnotatedRunWithOffsets[] | null,
	sentencePlain: string,
	quote: string,
	quoteStart: number | null = null
): string | null {
	if (!sentenceRuns || quote === "") return null;
	const qStart =
		quoteStart !== null &&
		quoteStart >= 0 &&
		sentencePlain.startsWith(quote, quoteStart)
			? quoteStart
			: sentencePlain.indexOf(quote);
	if (qStart < 0) return null;
	const qEnd = qStart + quote.length;
	const allKana = (text: string): boolean =>
		text !== "" && /^[\p{Script=Hiragana}\p{Script=Katakana}]+$/u.test(text);
	let kana = "";
	for (const run of sentenceRuns) {
		if (run.end <= qStart) continue;
		if (run.start >= qEnd) break;
		const from = Math.max(run.start, qStart) - run.start;
		const to = Math.min(run.end, qEnd) - run.start;
		if (run.reading === null) {
			kana += run.text.slice(from, to);
			continue;
		}
		// Kanji picked out of a compound speak their share of the
		// word reading (露 out of 露軍 ろぐん speaks ろ).
		let reading = partialReading(run.text, run.reading, from, to);
		if (reading !== run.reading) {
			kana += reading;
			continue;
		}
		// The quote starts strictly inside this run: an all-kana
		// uncovered head comes off the front of the reading.
		const head = run.text.slice(0, from);
		if (allKana(head) && reading.length >= head.length)
			reading = reading.slice(head.length);
		// The quote ends strictly inside this run: an all-kana
		// remainder (okurigana) comes off the end.
		const rest = run.text.slice(to);
		if (allKana(rest) && reading.length >= rest.length)
			reading = reading.slice(0, reading.length - rest.length);
		kana += reading;
	}
	return kana === "" ? null : kana;
}

export function annotatedRuns(html: string): AnnotatedRun[] | null {
	let doc: Document;
	try {
		doc = new DOMParser().parseFromString(html, "text/html");
	} catch {
		return null;
	}
	const out: AnnotatedRun[] = [];
	let found = false;
	const plain = (text: string): void => {
		if (text !== "") out.push({ text, reading: null });
	};
	// Recursive: real converter output wraps runs in paragraphs, so
	// plain elements are transparent — only .frb is special.
	const walk = (node: Node): void => {
		if (node.nodeType === Node.TEXT_NODE) {
			plain(node.textContent ?? "");
			return;
		}
		if (node instanceof Element && node.classList.contains("frb")) {
			const reading = node.querySelector(".frt")?.textContent?.trim() ?? "";
			const base = [...node.childNodes]
				.filter((kid) => kid.nodeType === Node.TEXT_NODE)
				.map((kid) => kid.textContent ?? "")
				.join("");
			if (base !== "" && reading !== "") {
				out.push({ text: base, reading });
				found = true;
			} else {
				plain(node.textContent ?? "");
			}
			return;
		}
		node.childNodes.forEach(walk);
	};
	doc.body.childNodes.forEach(walk);
	return found ? out : null;
}

/**
 * Local-aid kinds a message renders: pinned kinds that
 * the message still offers (edited text filters the rest out), plus
 * a hover-peeked kind alongside them; empty renders the original.
 * Offer computation is shared with hotkeys and vocalize; the page
 * memos the array by message so bodies keep identity.
 */
export function messageAidKinds(
	text: string,
	replyCode: string | null,
	peek: LocalAid | null,
	pinned: LocalAid[]
): LocalAid[] {
	const kinds = offeredLocalAids(aidDisplayText(text), replyCode);
	return resolveAidKinds(kinds, pinned, peek);
}
