import {
	builtin,
	getProviderDef,
	listProviders,
	platformDefaultProvider,
	BUILTIN_PROVIDER_IDS,
	type ProviderDef,
	type ProviderId
} from "./providers/registry";
import { replyLanguageFor } from "./languages";
import type { ListenChannel } from "./listen";
import {
	thinkingFor,
	resolveThinkingId,
	type ThinkingSupport
} from "./providers/thinking";
import { reportSaveFailure } from "./save-failure";
import { isDeepSeekProvider } from "./providers/deepseek";

export type VoiceEngine = "web" | "native";

/** Color-scheme override: follow the OS, or pin light/dark. */
export type ThemeMode = "system" | "light" | "dark";

/**
 * Own-message text color: hue family resolved per theme by the
 * `--own-*` tokens, or off for plain ink. A free `custom` hex rides
 * a second field later — this list stays the swatch order.
 */
export type OwnInkChoice =
	"pink" | "blue" | "green" | "amber" | "purple" | "white" | "off";

/** Swatch order in Settings → Appearance (also the heal allowlist). */
export const OWN_INK_CHOICES: readonly OwnInkChoice[] = [
	"pink",
	"blue",
	"green",
	"amber",
	"purple",
	"white",
	"off"
];

/** Light palette preset, applied as `<html data-light-style>`. */
export type LightStyle = "paper" | "mist" | "sepia" | "contrast";

/** Dark palette preset, applied as `<html data-dark-style>`. */
export type DarkStyle = "graphite" | "ink" | "warm" | "contrast";

/** Tile order in Settings → Appearance (also the heal allowlists). */
export const LIGHT_STYLES: readonly LightStyle[] = [
	"paper",
	"mist",
	"sepia",
	"contrast"
];
export const DARK_STYLES: readonly DarkStyle[] = [
	"graphite",
	"ink",
	"warm",
	"contrast"
];

/** A side of the scheme: which tiles a style press sets. */
export type SchemeSide = "light" | "dark";

/** The settings the color-scheme picker owns. */
export interface SchemeChoice {
	theme: ThemeMode;
	lightStyle: LightStyle;
	darkStyle: DarkStyle;
}

/**
 * A style tile press: the side's style becomes the tile, and a
 * pinned theme moves to that side (pressing a dark tile while light
 * shows means "use this").
 */
export function pickSchemeStyle(
	choice: SchemeChoice,
	side: SchemeSide,
	style: LightStyle | DarkStyle
): SchemeChoice {
	const next =
		side === "light"
			? { ...choice, lightStyle: style as LightStyle }
			: { ...choice, darkStyle: style as DarkStyle };
	return choice.theme === "system" ? next : { ...next, theme: side };
}

/** Resolved scheme for a mode: pins hold, system mirrors the OS. */
export function resolveTheme(
	mode: ThemeMode,
	systemDark: boolean
): "light" | "dark" {
	if (mode === "light") return "light";
	if (mode === "dark") return "dark";
	return systemDark ? "dark" : "light";
}

/**
 * Active provider entry. loadSettings backfills every listed id and clamps
 * activeProviderId to one of them, so a missing entry means corrupt state —
 * fail loud instead of scattering possibly-undefined through the panel.
 */
export function activeProviderSettings(s: AppSettings): ProviderSettings {
	const found = s.providers[s.activeProviderId];
	if (!found) throw new Error(`unknown provider ${s.activeProviderId}`);
	return found;
}

/**
 * Thinking support for the active provider + model (see
 * providers/thinking.ts): only the levels the model actually offers.
 */
export function activeThinkingSupport(settings: AppSettings): ThinkingSupport {
	const provider = settings.providers[settings.activeProviderId];
	return thinkingFor(settings.activeProviderId, provider?.model ?? "");
}

/** Saved thinking option for the active provider, clamped to its dial. */
export function activeThinkingId(settings: AppSettings): string {
	const support = activeThinkingSupport(settings);
	return resolveThinkingId(
		support,
		settings.thinking[settings.activeProviderId]
	);
}

export interface ProviderSettings {
	baseUrl: string;
	apiKey: string;
	model: string;
	/** Cached `/models` ids behind the Model picker's datalist. */
	models: string[];
}

export interface AppSettings {
	version: 3;
	activeProviderId: ProviderId;
	providers: Record<string, ProviderSettings>;
	/** User-added provider defs (Cline-style); settings live in `providers`. */
	customProviders: ProviderDef[];
	systemPrompt: string;
	/** Native thinking option id per provider (see providers/thinking.ts);
	 * missing entries resolve to that model's default. */
	thinking: Record<string, string>;
	/** Voice readback. Off unless toggled. */
	voice: boolean;
	/** Microphone dictation buttons (prompt + annotation drafts). On unless toggled. */
	micEnabled: boolean;
	/** Screen-capture OCR: the global chord and the composer capture
	button. On unless toggled — nothing fires until the user invokes
	it, so this is a kill-switch, not a permission. */
	captureEnabled: boolean;
	/** Game-line overlay window (desktop only): the last captured
	line with furigana, translation, and speak. Off unless opened —
	mirrors the window (closing it flips this back). */
	gameLine: boolean;
	/** Last capture source (window id from the source menu; null =
	frontmost window) and its fullscreen flag. The chord reuses the
	pick; a stale id falls back frontmost in the backend. */
	captureSourceId: number | null;
	captureFullscreen: boolean;
	/** Saved capture square in screen points, global display space
	(the set-area chord: `screencapture -R` takes points, never
	device pixels): null = no square, the chord screenshots
	the saved/frontmost window instead. */
	captureArea: { x: number; y: number; width: number; height: number } | null;
	voiceEngine: VoiceEngine;
	/**
	 * Explicit native voice (registry identifier from the voice picker);
	 * null = auto-pick the best installed voice per language.
	 */
	nativeVoiceId: string | null;
	/**
	 * Default voice locale for Latin-script text (French, German, English…),
	 * which cannot self-identify by script. BCP-47, e.g. "fr-FR". Follows
	 * the reply language when one is chosen.
	 */
	voiceLang: string;
	/** Reply-language code from the empty-state menus; null = default. */
	replyLang: string | null;
	/** Retired: vim motions left the prompt box. Kept so old profiles
	load unchanged; nothing reads it. */
	vim: boolean;
	/** Left chat-list sidebar collapsed. */
	sidebarCollapsed: boolean;
	/** Text-size multiplier for messages and the prompt (1 = default). */
	fontScale: number;
	/**
	 * Desktop-only chat-column width in rem (36 = the default).
	 * Phones always fill the viewport; the slider hides there.
	 */
	chatWidth: number;
	/** Prompt-only text-size multiplier (1 = default): ⌘[ / ⌘]
	 * resizes the composer without touching message text. */
	promptScale: number;
	/** Annotation-popup size multiplier (1 = default): rides on top
	 * of the message text size, so huge type does not force huge
	 * popups. The slider runs 10–200%. */
	annPopScale: number;
	/** Interface-size multiplier (1 = default): zooms the settings
	 * drawer, the chat list, dialogs, and toasts — never messages
	 * or the composer, which keep their own sliders. Runs 100–250%. */
	uiScale: number;
	/**
	 * Desktop-only composer width in rem (36 = the default):
	 * ⇧⌘[ / ⇧⌘] widens the prompt, never the column. Phones
	 * always fill the viewport; the slider hides there.
	 */
	promptWidth: number;
	/**
	 * The user explicitly picked the voice locale (voice-language field),
	 * so restarts must keep it. Unset when a reply pill overrides the
	 * voice: the next launch returns to the system default instead.
	 */
	voiceLangPinned: boolean;
	/** Shade the user's own messages like a bubble. Off = plain like replies. */
	ownBubble: boolean;
	/** Recolor the user's own message text (pink default). Off = plain ink. */
	ownInk: OwnInkChoice;
	/** My message action buttons appear only on hover/focus. Off = always shown. */
	hoverUserActions: boolean;
	/** AI message action buttons appear only on hover/focus. Off = always shown. */
	hoverAssistantActions: boolean;
	/** Message action buttons grow with the text-size setting. Off = fixed size. */
	scaleActionsWithFont: boolean;
	/** Trim each chat to `KEEP_RECENT` messages and delete notes attached
	to the discarded messages. */
	keepRecentOnly: boolean;
	/**
	 * Message action rows render at all, desktop and mobile alike.
	 * Off = keyboard shortcuts only (C copies, Shift+C branches,
	 * Shift+R speaks, F folds, X cuts, Shift+D deletes, E edits,
	 * A/M/N toggle aids).
	 */
	showMessageButtons: boolean;
	/** Gap between messages in rem (the Gap size slider); pair
	 * separation rides 0.1rem above whatever it holds. */
	messageGap: number;
	/** Unitless line height, adjustable independently of text size. */
	lineHeight: number;
	/**
	 * Big-word reader (reader.ts): "off" reads aloud as before;
	 * "follow" opens the full-screen phrase view and moves on with the
	 * voice; "tap" reads one phrase per tap. Applies to the read-aloud
	 * button and right-click / selection Speak. Default off.
	 */
	readerMode: "off" | "follow" | "tap";
	/** Reader words per screen: 1-3, or 0 for Auto (fit ~18 characters). */
	readerWords: number;
	/** Voice speed multiplier for every read-aloud (0.25-1.5, 1 = normal). */
	voiceSpeed: number;
	/** Read-aloud volume, 0-1 (1 = the voice's full level). */
	voiceVolume: number;
	/** Listening drill audio volume, 0-2 (1 = as the video has it; above
	 * 1 boosts a quiet track). */
	listenVolume: number;
	/**
	 * Seconds of no mouse/keyboard/touch input before the main prompt
	 * slides down out of view (any input restores it instantly).
	 */
	promptIdleSec: number;
	/** Color-scheme override (system follows the OS). */
	theme: ThemeMode;
	/** Light palette used whenever the resolved scheme is light. */
	lightStyle: LightStyle;
	/** Dark palette used whenever the resolved scheme is dark. */
	darkStyle: DarkStyle;
	/**
	 * Touch only: hide message bodies until tapped (tap reveals one
	 * message for 3s). The checkbox lives in Appearance on phones.
	 */
	hideMessages: boolean;
	/**
	 * Touch only: hide message action rows until tapped (tap reveals one
	 * row for 3s). On by default — a row on every message is redundant
	 * chrome on a phone. The checkbox lives in Messages on phones.
	 */
	hideButtons: boolean;
	/**
	 * Touch only: a leftward stroke over a message folds it. Off by
	 * default; check to fold, uncheck and the stroke opens settings
	 * instead (the row's fold button still folds). The checkbox
	 * lives in Messages on phones.
	 */
	foldOnSwipe: boolean;
	/** Fold each AI reply once a newer one exists (off by default). */
	autoFoldAssistant: boolean;
	/** Fold each of my messages once a newer one exists (off by default). */
	autoFoldOwn: boolean;
	/** Touch only: read a fresh text selection aloud on release. */
	autoSpeakSelection: boolean;
	/**
	 * Touch only: every haptic beat (send, first reply token,
	 * stream end, button taps). Checked by default — haptics are on.
	 * The checkbox lives in Messages on phones.
	 */
	hapticsEnabled: boolean;
	/**
	 * Ping when a finished reply lands while the window is backgrounded
	 * (hidden or unfocused). Off silences the finished-reply ping
	 * entirely — no notification, no permission ask. The checkbox lives
	 * in Messages.
	 */
	replyNotifications: boolean;
	/**
	 * Character Inspect: a single kanji/hanzi highlight gains an
	 * Inspect button (next to Annotate, desktop and mobile) opening
	 * the radicals/stroke/definition overlay. Off = no Inspect UI
	 * anywhere. Opt-in: older saves backfill false.
	 */
	inspectEnabled: boolean;
	/**
	 * Listening drills: the learner's own YouTube channels. Empty on
	 * every new install; nothing ships built in.
	 */
	listenChannels: ListenChannel[];
	/**
	 * Annotation answers in the passage's own language (plain, for a
	 * learner) instead of English. Off by default; Ctrl+⌥+L flips it.
	 */
	annotationAnswersInPassageLang: boolean;
	/**
	 * Download a language's dictionary (Wiktionary, JMdict) the first
	 * time a word in it is annotated, so word cards open at once. On
	 * by default; desktop and Android only.
	 */
	wordCardDictionaries: boolean;
	/**
	 * Languages whose dictionary was removed in Settings: they don't
	 * download again on their own, only from Settings.
	 */
	dictionarySkip: string[];
	/** What an empty chat in a language opens: news or listening. */
	emptyChatMode: "news" | "listen";
	/**
	 * Enable corrections by default when the user selects a reply
	 * language. Each chat can still override this choice.
	 */
	correctByDefault: boolean;
	/**
	 * Name each chat with one short model call after its first reply
	 * (renames always win). On by default; costs a few tokens per chat.
	 */
	aiTitles: boolean;
}

export const STORAGE_KEY = "ccez-llm-settings-v1";
/** Pre-rename key (ccez-studio era): read once, then saves move to STORAGE_KEY. */
const LEGACY_STORAGE_KEY = "ccez-studio-settings-v1";

export const DEFAULT_SYSTEM_PROMPT = "";

/**
 * Text-size multiplier bounds (persisted): 50–2000% on phones and
 * desktop alike — profiles roam across devices, so the stored range
 * fits the widest cap and each UI clamps to its own max.
 */
export const FONT_SCALE_MIN = 0.5;
export const FONT_SCALE_MAX = 20;

/** Annotation-popup size multiplier bounds: 10–200% of message text. */
export const ANN_POP_SCALE_MIN = 0.1;
export const ANN_POP_SCALE_MAX = 2;
/** Interface-size multiplier bounds: 100–250%, step 10. */
export const UI_SCALE_MIN = 1;
export const UI_SCALE_MAX = 2.5;
/** Desktop chat-column width in rem: 46 is the legacy fixed width. */
export const CHAT_WIDTH_DEFAULT = 36;
export const CHAT_WIDTH_MIN = 28;
export const CHAT_WIDTH_MAX = 120;
/**
 * Gap between messages in rem: 0.35 is the default (tighter than the
 * legacy 0.6); the Gap size slider runs 0–1.5, and pair separation
 * rides 0.1rem above whatever it holds.
 */
export const MESSAGE_GAP_DEFAULT = 0.35;
export const MESSAGE_GAP_MIN = 0;
export const MESSAGE_GAP_MAX = 1.5;
/** Message line spacing (unitless line-height): 1.5 is the historic value. */
export const LINE_HEIGHT_DEFAULT = 1.5;
export const LINE_HEIGHT_MIN = 1;
export const LINE_HEIGHT_MAX = 2.2;
/** Listening drill volume ceiling: 200%, for a track quieter than the voice. */
export const LISTEN_VOLUME_MAX = 2;
/** Voice speed multiplier (1 = the engine's normal pace). The floor
sits at a quarter pace: slow enough to shadow a sentence syllable by
syllable, and every engine still voices it (AVSpeech at 0.125, espeak
at 44 wpm, Android at 0.25). */
export const VOICE_SPEED_DEFAULT = 1;
export const VOICE_SPEED_MIN = 0.25;
export const VOICE_SPEED_MAX = 1.5;
/** Phone font scale at/above which the chat goes full-bleed (330%). */
export const FULLBLEED_FONT_SCALE = 3.3;
/** Absurdly wide column: min(100%, …) consumers read it as full width. */
export const CHAT_WIDTH_FULLBLEED_REM = 999;
/** Phone floor: the column never narrows past this, however small. */
export const CHAT_WIDTH_PHONE_MIN_REM = 46;
/** Composer's own width base (rem): independent of the chat slider. */
export const PROMPT_WIDTH_BASE_REM = 36;

/** Type scale at/above which message text hyphenates (300%). */
export const HYPHENATE_FONT_SCALE = 3;

/**
 * On desktop, the width slider and text scale are independent.
 * On phones, enforce a minimum touch width and use the full screen
 * once the text reaches `FULLBLEED_FONT_SCALE`.
 */
export function effectiveChatWidth(
	androidUI: boolean,
	fontScale: number,
	chatWidth: number
): number {
	if (!androidUI) return chatWidth;
	if (fontScale >= FULLBLEED_FONT_SCALE) return CHAT_WIDTH_FULLBLEED_REM;
	return Math.max(CHAT_WIDTH_PHONE_MIN_REM, chatWidth);
}

/**
 * Effective composer width (rem) for the --prompt-width var: the
 * prompt's own slider, capped by the column so the composer never
 * sticks out past the messages. Type scales ride their own sliders
 * only — never each other's widths. Pure.
 */
export function effectivePromptWidth(
	androidUI: boolean,
	fontScale: number,
	chatWidth: number,
	promptWidth?: number
): number {
	return Math.min(
		effectiveChatWidth(androidUI, fontScale, chatWidth),
		promptWidth ?? PROMPT_WIDTH_BASE_REM
	);
}

/** Stored idle-hide value meaning "never hide" (see `isPromptIdle`). */
export const PROMPT_IDLE_NEVER = 0;
/** Stored idle-hide value meaning "always hide when unfocused". */
export const PROMPT_IDLE_ALWAYS = -1;
/** Prompt idle-hide default: always hide when unfocused. Timed
 * hiding (2–10s) and "never" stay on the slider. */
export const PROMPT_IDLE_DEFAULT = PROMPT_IDLE_ALWAYS;
export const PROMPT_IDLE_MIN = 2;
export const PROMPT_IDLE_MAX = 10;

/**
 * Dev-time `.env` prefill, in `vite dev` only: a built app never has it
 * (spreading `import.meta.env` inlined every VITE_ value, keys included,
 * into production bundles). The installed app uses Settings → Keychain.
 * Recognized names, never commit: VITE_DEEPSEEK_API_KEY,
 *   VITE_DEEPSEEK_BASE_URL, VITE_OPENCODE_ZEN_API_KEY, ...
 */
function devEnv(): Record<string, string | undefined> {
	const fromProcess = (
		globalThis as unknown as {
			process?: { env?: Record<string, string | undefined> };
		}
	).process?.env;
	// Vite replaces DEV with false in a build, and the branch below goes
	// with it, so no key is ever in a built file.
	if (!import.meta.env.DEV) return { ...(fromProcess ?? {}) };
	return {
		...(fromProcess ?? {}),
		VITE_DEEPSEEK_API_KEY: import.meta.env.VITE_DEEPSEEK_API_KEY,
		VITE_DEEPSEEK_BASE_URL: import.meta.env.VITE_DEEPSEEK_BASE_URL,
		VITE_OPENCODE_ZEN_API_KEY: import.meta.env.VITE_OPENCODE_ZEN_API_KEY,
		VITE_OPENCODE_ZEN_BASE_URL: import.meta.env.VITE_OPENCODE_ZEN_BASE_URL
	};
}

const ENV_ALIASES: Record<string, string[]> = {
	deepseek: ["VITE_DEEPSEEK_API_KEY"],
	"opencode-zen": ["VITE_OPENCODE_ZEN_API_KEY", "OPENCODE_API_KEY"]
};

const BASE_URL_ALIASES: Record<string, string[]> = {
	deepseek: ["VITE_DEEPSEEK_BASE_URL"],
	"opencode-zen": ["VITE_OPENCODE_ZEN_BASE_URL"]
};

function firstSet(
	env: Record<string, string | undefined>,
	names: string[]
): string {
	for (const name of names) {
		if (env[name]) return env[name];
	}
	return "";
}

/** Pure env → provider defaults (tested with literal objects, never real env). */
export function envProviderDefaults(
	env: Record<string, string | undefined>
): Record<string, ProviderSettings> {
	const providers: Record<string, ProviderSettings> = {};
	for (const id of BUILTIN_PROVIDER_IDS) {
		const def = getProviderDef(id);
		providers[id] = {
			baseUrl: firstSet(env, BASE_URL_ALIASES[id] ?? []) || def.defaultBaseUrl,
			apiKey: firstSet(env, ENV_ALIASES[id] ?? []),
			model: def.defaultModel,
			models: []
		};
	}
	return providers;
}

/**
 * Fresh-install voice locale from the OS locale (navigator.language tracks
 * the system language/keyboard region). Browsers expose no keyboard-layout
 * locale — key labels only — so this is the closest signal. Stored profiles
 * keep their own value; this only shapes first boot.
 */
/**
 * True for a storable capture square: finite non-negative origin and
 * a positive size. Anything else (older saves predate it, corrupt
 * writes) falls back to null — no square. Pure and unit-tested.
 */
export function validCaptureArea(
	value: unknown
): value is { x: number; y: number; width: number; height: number } {
	if (typeof value !== "object" || value === null) return false;
	const area = value as Record<string, unknown>;
	for (const key of ["x", "y", "width", "height"] as const) {
		if (typeof area[key] !== "number" || !Number.isFinite(area[key]))
			return false;
	}
	const { x, y, width, height } = area as unknown as {
		x: number;
		y: number;
		width: number;
		height: number;
	};
	return x >= 0 && y >= 0 && width > 0 && height > 0;
}

export function systemLocale(): string {
	try {
		const tag = typeof navigator !== "undefined" ? navigator.language : "";
		if (/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(tag.trim()))
			return tag.trim();
	} catch {
		// No DOM (SSR/tests without jsdom): fall through to en-US.
	}
	return "en-US";
}

/** Saved references to these providers migrate to the platform default. */
export const RETIRED_PROVIDER_IDS = ["muse", "muse-login"] as const;

export function defaultSettings(): AppSettings {
	const providers = envProviderDefaults(devEnv());
	return {
		version: 3,
		activeProviderId: platformDefaultProvider(),
		providers,
		customProviders: [],
		systemPrompt: DEFAULT_SYSTEM_PROMPT,
		thinking: {},
		voice: false,
		micEnabled: true,
		captureEnabled: true,
		gameLine: false,
		captureSourceId: null,
		captureFullscreen: false,
		captureArea: null,
		// Native first: this is a Mac-first app, and every runtime without
		// system voices corrects itself back to web on the support probe.
		voiceEngine: "native",
		nativeVoiceId: null,
		voiceLang: systemLocale(),
		replyLang: null,
		vim: true,
		sidebarCollapsed: true,
		fontScale: 1,
		chatWidth: CHAT_WIDTH_DEFAULT,
		promptScale: 1,
		annPopScale: 1,
		uiScale: 1,
		promptWidth: PROMPT_WIDTH_BASE_REM,
		ownBubble: false,
		ownInk: "pink",
		hoverUserActions: true,
		hoverAssistantActions: true,
		scaleActionsWithFont: true,
		keepRecentOnly: false,
		showMessageButtons: true,
		messageGap: MESSAGE_GAP_DEFAULT,
		lineHeight: LINE_HEIGHT_DEFAULT,
		readerMode: "off",
		readerWords: 0,
		voiceSpeed: VOICE_SPEED_DEFAULT,
		voiceVolume: 1,
		listenVolume: 1,
		promptIdleSec: PROMPT_IDLE_DEFAULT,
		voiceLangPinned: false,
		theme: "system",
		lightStyle: "paper",
		darkStyle: "graphite",
		hideMessages: false,
		hideButtons: true,
		foldOnSwipe: false,
		autoFoldAssistant: false,
		autoFoldOwn: false,
		autoSpeakSelection: true,
		hapticsEnabled: true,
		replyNotifications: true,
		inspectEnabled: true,
		listenChannels: [],
		annotationAnswersInPassageLang: false,
		wordCardDictionaries: true,
		dictionarySkip: [],
		emptyChatMode: "news",
		correctByDefault: true,
		aiTitles: true
	};
}

/**
 * Lookup capability line: without it the model answers from training
 * habits ("I can't browse") and never touches the tool it was given.
 * Tool-capable (cloud) providers only — the on-device entry has no
 * tools, and telling it otherwise breeds hallucinated fetches.
 */
export const LOOKUP_CAPABILITY_HINT =
	"You can look up current information with the fetch_url tool instead of refusing: " +
	"fetch pages or feeds (RSS/Atom) and answer from what they return.";

/**
 * The same line for DeepSeek, which searches and reads pages itself
 * (its own web tools; no fetch_url to name).
 */
export const DEEPSEEK_LOOKUP_HINT =
	"You can search the web and read pages yourself instead of refusing: " +
	"do it when current or outside facts would answer better, and answer from what you find.";

/**
 * Correction-mode line: without it the model replies but never corrects.
 * Per-chat toggle only (see correctionPromptOn) — the corrected text
 * rides a ```correction block the render hides and diffs under the
 * user's message instead.
 */
export const CORRECTION_HINT =
	"Also correct the user's last message: append a ```correction fenced block " +
	"holding the corrected full text and nothing else (repeat it unchanged when " +
	"it needs no correction; ignore any 'Annotated selections:' block when correcting).";

/** Base prompt + thinking hint (generic providers only) + reply-language suffix. */
export function effectiveSystemPrompt(
	settings: AppSettings,
	replyCode?: string | null,
	lookupTools = false,
	correction = false
): string {
	const parts = [settings.systemPrompt.trim()];
	const hint = activeThinkingSupport(settings).promptHint(
		activeThinkingId(settings)
	);
	if (hint) parts.push(hint);
	const lang = replyLanguageFor(replyCode ?? settings.replyLang);
	if (lang) parts.push(lang.prompt);
	if (correction) parts.push(CORRECTION_HINT);
	if (lookupTools)
		parts.push(
			isDeepSeekProvider(settings.activeProviderId)
				? DEEPSEEK_LOOKUP_HINT
				: LOOKUP_CAPABILITY_HINT
		);
	return parts.filter(Boolean).join(" ");
}

/** Storage behind an interface so Tauri secure storage can replace it later. */
export interface KeyValueStore {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
}

const memory = new Map<string, string>();
export const memoryStore: KeyValueStore = {
	getItem: (k) => memory.get(k) ?? null,
	setItem: (k, v) => void memory.set(k, v)
};

function browserStore(): KeyValueStore | null {
	try {
		if (typeof localStorage === "undefined") return null;
		return localStorage;
	} catch {
		return null;
	}
}

/**
 * Drop retired keys from an older save (fresh defaults already filled
 * the replacements). The delete needs one record cast; spreading it
 * across every key would repeat that cast at each site.
 */
function dropRetiredKeys(merged: AppSettings, keys: string[]): void {
	const record = merged as unknown as Record<string, unknown>;
	for (const key of keys) delete record[key];
}

/** Settings from saved JSON, checked and clamped like a stored copy. */
export function parseSettings(raw: string): AppSettings {
	return loadSettings({
		getItem: (k) => (k === STORAGE_KEY ? raw : null),
		setItem: () => undefined
	});
}

/** Read before autosave populates missing settings on an older phone. */
export function hasSavedPromptTimeout(
	store?: Pick<KeyValueStore, "getItem">
): boolean {
	try {
		const backend = store ?? browserStore();
		if (!backend) return false;
		const raw =
			backend.getItem(STORAGE_KEY) ?? backend.getItem(LEGACY_STORAGE_KEY);
		return (
			!!raw &&
			typeof (JSON.parse(raw) as { promptIdleSec?: unknown }).promptIdleSec ===
				"number"
		);
	} catch {
		return false;
	}
}

export function loadSettings(store?: KeyValueStore): AppSettings {
	const backend = store ?? browserStore() ?? memoryStore;
	const raw =
		backend.getItem(STORAGE_KEY) ?? backend.getItem(LEGACY_STORAGE_KEY);
	if (!raw) return defaultSettings();
	try {
		const parsed = JSON.parse(raw) as Partial<AppSettings>;
		const fresh = defaultSettings();
		const merged: AppSettings = {
			...fresh,
			...parsed,
			version: 3,
			providers: { ...fresh.providers, ...(parsed.providers ?? {}) }
		};
		// Squares saved before v3 are in the wrong units: v1 stored
		// device pixels (a 4x region shifted down-right under
		// `screencapture -R`, which takes points), and v2 added the
		// overlay's reported window origin — which runs a display
		// height too high. Drop them once and the chord falls back
		// to window capture until the square is drawn again.
		if ((parsed as { version?: unknown }).version !== 3)
			merged.captureArea = null;
		// Drop the removed translate-target setting from older saves,
		// the retired iOS native-bubble toggle the same way (Apple's
		// callout now always stays, with Annotate above it), and the
		// retired overlay message-buttons pill (rows are always in
		// flow now).
		dropRetiredKeys(merged, [
			"translateTarget",
			"iosNativeCallout",
			"overlayActions",
			"bgOpacity",
			"composerOpacity"
		]);
		// Backfill user-added providers on older saves.
		if (!Array.isArray(merged.customProviders)) merged.customProviders = [];
		// The on-device pill renamed local-gemma → local-mlkit (ML Kit,
		// not Gemma): saves pointing at the old id follow it, including
		// the per-provider settings and thinking keys.
		if (merged.activeProviderId === "local-gemma") {
			merged.activeProviderId = builtin("local-mlkit");
		}
		// A damaged thinking record (null, a list) reads as none rather
		// than throwing the whole save away below.
		if (
			typeof merged.thinking !== "object" ||
			merged.thinking === null ||
			Array.isArray(merged.thinking)
		)
			merged.thinking = {};
		const legacyGemmaEntry = merged.providers["local-gemma"];
		if (legacyGemmaEntry && !merged.providers["local-mlkit"]) {
			merged.providers["local-mlkit"] = legacyGemmaEntry;
		}
		delete merged.providers["local-gemma"];
		if (
			typeof merged.thinking["local-gemma"] === "string" &&
			typeof merged.thinking["local-mlkit"] !== "string"
		) {
			merged.thinking["local-mlkit"] = merged.thinking["local-gemma"];
		}
		delete merged.thinking["local-gemma"];
		// Retired built-ins drop their entries (their thinking choices
		// drop below), and a save that was on one moves to this
		// platform's default provider. An active provider that no longer
		// exists (deleted custom) lands there too, never throwing in
		// getProviderDef.
		for (const retired of RETIRED_PROVIDER_IDS)
			delete merged.providers[retired];
		if (
			typeof merged.activeProviderId !== "string" ||
			!listProviders(merged.customProviders).some(
				(p) => p.id === merged.activeProviderId
			)
		) {
			merged.activeProviderId = fresh.activeProviderId;
		}
		// Backfill the model cache (provider entries from older saves
		// replace the fresh ones wholesale, so the field is missing).
		for (const id of Object.keys(merged.providers)) {
			const entry = merged.providers[id];
			if (!entry) continue;
			if (!Array.isArray(entry.models)) entry.models = [];
		}
		// Clamp the text-size multiplier (range inputs persist strings).
		// Up to 2000% everywhere (each UI clamps its own max; the
		// stored range fits the widest so roamed profiles keep
		// working).
		if (
			typeof merged.fontScale !== "number" ||
			!(
				merged.fontScale >= FONT_SCALE_MIN && merged.fontScale <= FONT_SCALE_MAX
			)
		) {
			merged.fontScale = 1;
		}
		// Backfill the desktop chat width on older saves; clamp strays
		// into range (rounded to whole rem, the slider's step).
		if (
			typeof merged.chatWidth !== "number" ||
			Number.isNaN(merged.chatWidth)
		) {
			merged.chatWidth = CHAT_WIDTH_DEFAULT;
		} else {
			merged.chatWidth = Math.min(
				CHAT_WIDTH_MAX,
				Math.max(CHAT_WIDTH_MIN, Math.round(merged.chatWidth))
			);
		}
		// Prompt text size rides the same 50–2000% clamp as the
		// global one; the prompt width rides the chat-width clamp
		// (same slider step, whole rem).
		if (
			typeof merged.promptScale !== "number" ||
			!(
				merged.promptScale >= FONT_SCALE_MIN &&
				merged.promptScale <= FONT_SCALE_MAX
			)
		) {
			merged.promptScale = 1;
		}
		// Annotation popups scale 10–200% of message text (range
		// inputs persist strings; out-of-range heals to 100%).
		if (
			typeof merged.annPopScale !== "number" ||
			!(
				merged.annPopScale >= ANN_POP_SCALE_MIN &&
				merged.annPopScale <= ANN_POP_SCALE_MAX
			)
		) {
			merged.annPopScale = 1;
		}
		// Interface chrome scales 100–250% (same string/out-of-range
		// healing as the popup slider above).
		if (
			typeof merged.uiScale !== "number" ||
			!(merged.uiScale >= UI_SCALE_MIN && merged.uiScale <= UI_SCALE_MAX)
		) {
			merged.uiScale = 1;
		}
		if (
			typeof merged.promptWidth !== "number" ||
			Number.isNaN(merged.promptWidth)
		) {
			merged.promptWidth = PROMPT_WIDTH_BASE_REM;
		} else {
			merged.promptWidth = Math.min(
				CHAT_WIDTH_MAX,
				Math.max(CHAT_WIDTH_MIN, Math.round(merged.promptWidth))
			);
		}
		// Theme pins from older saves predate the switch: anything that
		// isn't a known mode follows the OS.
		if (
			merged.theme !== "light" &&
			merged.theme !== "dark" &&
			merged.theme !== "system"
		) {
			merged.theme = "system";
		}
		// Scheme styles postdate older saves: unknown values heal to
		// the default palettes.
		if (!LIGHT_STYLES.includes(merged.lightStyle)) merged.lightStyle = "paper";
		if (!DARK_STYLES.includes(merged.darkStyle)) merged.darkStyle = "graphite";
		// Own-ink swatches postdate older saves the same way: unknown
		// values heal to pink.
		if (!OWN_INK_CHOICES.includes(merged.ownInk)) merged.ownInk = "pink";
		// Clamp the prompt idle-hide timeout (older saves predate it;
		// 0 = "never hide" is a legal stored value, everything else
		// outside 2–10s falls back to the default).
		if (
			typeof merged.promptIdleSec !== "number" ||
			Number.isNaN(merged.promptIdleSec) ||
			(merged.promptIdleSec !== PROMPT_IDLE_NEVER &&
				merged.promptIdleSec !== PROMPT_IDLE_ALWAYS &&
				(merged.promptIdleSec < PROMPT_IDLE_MIN ||
					merged.promptIdleSec > PROMPT_IDLE_MAX))
		) {
			merged.promptIdleSec = PROMPT_IDLE_DEFAULT;
		}
		if (typeof merged.scaleActionsWithFont !== "boolean")
			merged.scaleActionsWithFont = true;
		if (typeof merged.keepRecentOnly !== "boolean")
			merged.keepRecentOnly = false;
		// Touch-only toggles postdate older saves the same way.
		if (typeof merged.inspectEnabled !== "boolean")
			merged.inspectEnabled = true;
		if (typeof merged.aiTitles !== "boolean") merged.aiTitles = true;
		merged.listenChannels = Array.isArray(merged.listenChannels)
			? merged.listenChannels.filter(
					(c): c is ListenChannel =>
						!!c && typeof c.url === "string" && typeof c.name === "string"
				)
			: [];
		if (merged.emptyChatMode !== "news" && merged.emptyChatMode !== "listen")
			merged.emptyChatMode = "news";
		if (typeof merged.correctByDefault !== "boolean")
			merged.correctByDefault = true;
		if (typeof merged.annotationAnswersInPassageLang !== "boolean")
			merged.annotationAnswersInPassageLang = false;
		if (typeof merged.wordCardDictionaries !== "boolean")
			merged.wordCardDictionaries = true;
		merged.dictionarySkip = Array.isArray(merged.dictionarySkip)
			? merged.dictionarySkip.filter((l): l is string => typeof l === "string")
			: [];
		if (typeof merged.hideMessages !== "boolean") merged.hideMessages = false;
		if (typeof merged.micEnabled !== "boolean") merged.micEnabled = true;
		if (typeof merged.captureEnabled !== "boolean")
			merged.captureEnabled = true;
		if (typeof merged.gameLine !== "boolean") merged.gameLine = false;
		if (
			typeof merged.captureSourceId !== "number" &&
			merged.captureSourceId !== null
		)
			merged.captureSourceId = null;
		if (typeof merged.captureFullscreen !== "boolean")
			merged.captureFullscreen = false;
		if (!validCaptureArea(merged.captureArea)) merged.captureArea = null;
		if (typeof merged.hideButtons !== "boolean") merged.hideButtons = true;
		if (typeof merged.foldOnSwipe !== "boolean") merged.foldOnSwipe = false;
		if (typeof merged.autoFoldAssistant !== "boolean")
			merged.autoFoldAssistant = false;
		if (typeof merged.autoFoldOwn !== "boolean") merged.autoFoldOwn = false;
		if (typeof merged.autoSpeakSelection !== "boolean")
			merged.autoSpeakSelection = true;
		// The disable-worded `hapticsDisabled` is renamed to the
		// positive `hapticsEnabled`: an explicit old off stays off,
		// and legacy `vibration: false` stays off too. Fresh
		// defaults fill hapticsEnabled before healing, so the
		// parsed save (not the merged one) decides the migration.
		const parsedRecord = parsed as unknown as Record<string, unknown>;
		if (typeof parsedRecord["hapticsEnabled"] !== "boolean") {
			merged.hapticsEnabled =
				parsedRecord["hapticsDisabled"] !== true &&
				parsedRecord["vibration"] !== false;
		}
		dropRetiredKeys(merged, ["hapticsDisabled", "vibration"]);
		if (typeof merged.replyNotifications !== "boolean")
			merged.replyNotifications = true;
		if (typeof merged.showMessageButtons !== "boolean")
			merged.showMessageButtons = true;
		// Backfill the message gap on older saves; clamp strays into
		// range (the slider persists exact decimals, so no rounding).
		if (
			typeof merged.messageGap !== "number" ||
			Number.isNaN(merged.messageGap)
		) {
			merged.messageGap = MESSAGE_GAP_DEFAULT;
		} else {
			merged.messageGap = Math.min(
				MESSAGE_GAP_MAX,
				Math.max(MESSAGE_GAP_MIN, merged.messageGap)
			);
		}
		if (!["off", "follow", "tap"].includes(merged.readerMode))
			merged.readerMode = "off";
		if (![0, 1, 2, 3].includes(merged.readerWords)) merged.readerWords = 0;
		if (
			typeof merged.voiceSpeed !== "number" ||
			Number.isNaN(merged.voiceSpeed)
		)
			merged.voiceSpeed = VOICE_SPEED_DEFAULT;
		else
			merged.voiceSpeed = Math.min(
				VOICE_SPEED_MAX,
				Math.max(VOICE_SPEED_MIN, merged.voiceSpeed)
			);
		merged.voiceVolume =
			typeof merged.voiceVolume === "number" &&
			!Number.isNaN(merged.voiceVolume)
				? Math.min(1, Math.max(0, merged.voiceVolume))
				: 1;
		merged.listenVolume =
			typeof merged.listenVolume === "number" &&
			!Number.isNaN(merged.listenVolume)
				? Math.min(LISTEN_VOLUME_MAX, Math.max(0, merged.listenVolume))
				: 1;
		// Backfill line spacing on older saves; clamp strays into range.
		if (
			typeof merged.lineHeight !== "number" ||
			Number.isNaN(merged.lineHeight)
		)
			merged.lineHeight = LINE_HEIGHT_DEFAULT;
		else
			merged.lineHeight = Math.min(
				LINE_HEIGHT_MAX,
				Math.max(LINE_HEIGHT_MIN, merged.lineHeight)
			);
		// Retire the old "Be brief, no summaries." default: profiles that
		// never customized it inherit the new (empty) default instead.
		if (merged.systemPrompt === "Be brief, no summaries.") {
			merged.systemPrompt = DEFAULT_SYSTEM_PROMPT;
		}
		// Backfill blank keys from dev-time env so existing profiles pick
		// up `.env` keys without clobbering anything already saved.
		const env = devEnv();
		for (const id of Object.keys(merged.providers)) {
			const entry = merged.providers[id];
			if (!entry) continue;
			if (!entry.apiKey) {
				entry.apiKey = firstSet(env, ENV_ALIASES[id] ?? []);
			}
		}
		// The global reply pill is retired (pills live per chat and
		// persist across restarts). A leftover global code still clears,
		// and the voice it overrode comes back with it: a persisted voice
		// matching the dropped pill's voice is the override's
		// fingerprint. A deliberate pick (pinned, or a non-default voice
		// no pill explains) survives.
		const dropped = merged.replyLang
			? replyLanguageFor(merged.replyLang)
			: null;
		merged.replyLang = null;
		if (dropped && merged.voiceLang === dropped.voice) {
			merged.voiceLang = fresh.voiceLang;
		}
		if (!merged.voiceLangPinned) merged.voiceLang = fresh.voiceLang;
		// The single hover-actions toggle split in two: saves predating the
		// split carry the old key (fresh defaults already filled both new
		// ones, so read the parsed save, not the merge).
		const legacy = parsed as Partial<AppSettings> & { hoverActions?: unknown };
		if (typeof parsed.hoverUserActions !== "boolean") {
			merged.hoverUserActions = legacy.hoverActions === true;
		}
		if (typeof parsed.hoverAssistantActions !== "boolean") {
			merged.hoverAssistantActions = legacy.hoverActions === true;
		}
		// The global reading-aids toggle is gone too (per-message pins only).
		dropRetiredKeys(merged, ["hoverActions", "readingAids"]);
		// The shared low/medium/high dial became per-provider native ids
		// (DeepSeek's off/low/high/max). Saves that already carry the
		// record keep their strings (retired providers' entries drop);
		// anything else resolves to each model's default at read time.
		const savedThinking = (parsed as { thinking?: unknown }).thinking;
		if (
			typeof savedThinking === "object" &&
			savedThinking !== null &&
			!Array.isArray(savedThinking)
		) {
			merged.thinking = Object.fromEntries(
				Object.entries(savedThinking as Record<string, unknown>).filter(
					(entry): entry is [string, string] =>
						typeof entry[1] === "string" &&
						!(RETIRED_PROVIDER_IDS as readonly string[]).includes(entry[0])
				)
			);
		} else {
			const legacyLevel = (parsed as { thinkingLevel?: unknown }).thinkingLevel;
			merged.thinking =
				legacyLevel === "high" || legacyLevel === "medium"
					? { deepseek: "high" }
					: legacyLevel === "low"
						? { deepseek: "low" }
						: {};
		}
		dropRetiredKeys(merged, ["thinkingLevel"]);
		return merged;
	} catch {
		return defaultSettings();
	}
}

/** A slow keychain write must finish before the next save can check
the stored keys or replace the settings file. Read live settings inside
the queued callback so even a launch-time save sees the hydrated keys. */
export function createSettingsSaver(
	ready: Promise<void>,
	write: () => Promise<void>
): () => Promise<void> {
	let tail = ready;
	return () => {
		tail = tail.then(write).catch(() => reportSaveFailure());
		return tail;
	};
}

/** All preference exports use the same credential boundary, including
 * desktop file mirrors and the browser's local storage. */
export function serializeSettings(settings: AppSettings): string {
	return JSON.stringify(settings, (key, value: unknown) =>
		key === "apiKey" ? "" : value
	);
}

export function storedSettingsHaveKeys(): boolean {
	try {
		const store = browserStore();
		const raw =
			store?.getItem(STORAGE_KEY) ?? store?.getItem(LEGACY_STORAGE_KEY);
		if (!raw) return false;
		const parsed = JSON.parse(raw) as Partial<AppSettings>;
		return Object.values(parsed.providers ?? {}).some(
			(entry) => !!entry?.apiKey
		);
	} catch {
		return false;
	}
}

export function saveSettings(
	settings: AppSettings,
	store?: KeyValueStore
): void {
	const backend = store ?? browserStore() ?? memoryStore;
	try {
		backend.setItem(STORAGE_KEY, serializeSettings(settings));
		if (!store && backend === browserStore())
			localStorage.removeItem(LEGACY_STORAGE_KEY);
	} catch {
		reportSaveFailure();
	}
}

/** Masked display for a stored key: bullets plus the last 4 characters. */
export function maskKey(key: string): string {
	const trimmed = key.trim();
	if (!trimmed) return "";
	return trimmed.length <= MIN_KEY_CHARS ? "••••" : `••••${trimmed.slice(-4)}`;
}

/**
 * Minimum stored-key length: below it a blur keeps the field open
 * instead of loading a fragment (single fat-fingered chars 401 at
 * send time). Same floor maskKey displays under. Pure.
 */
export const MIN_KEY_CHARS = 8;

/**
 * True while the key field must stay open: empty, or a fragment too
 * short to be a real key. Pure.
 */
export function keyNeedsEditing(value: string): boolean {
	const trimmed = value.trim();
	return trimmed.length === 0 || trimmed.length < MIN_KEY_CHARS;
}

/**
 * UI text-scale step in 10% increments: 50–2000%
 * everywhere (the old 600% desktop cap had no layout reason —
 * badges and glyphs already scale at a dampened rate, see
 * layout.e2e.ts). The page no-ops (and skips the toast) when the
 * step lands back on the current value.
 */
export function stepFontScale(current: number, delta: number): number {
	return Math.min(
		FONT_SCALE_MAX,
		Math.max(FONT_SCALE_MIN, Math.round((current + delta) * 10) / 10)
	);
}

/**
 * Chat-column width step in 2rem: desktop only —
 * phones fix it at 46rem. The page toasts the limit when the step
 * lands back on the current value.
 */
export function stepChatWidth(current: number, delta: number): number {
	return Math.min(CHAT_WIDTH_MAX, Math.max(CHAT_WIDTH_MIN, current + delta));
}

/**
 * Prompt-width step from what the composer actually shows: the stored
 * width can sit past the column (the column narrowed under it), and
 * stepping that hidden value made ⇧⌘] toast widths nothing showed
 * and ⇧⌘[ take several presses to move. Starting from the visible
 * width and capping at the column keeps the two chords mirror
 * images. `cap` is the column's width in rem. Pure.
 */
export function stepPromptWidth(
	stored: number,
	cap: number,
	delta: number
): number {
	const max = Math.max(CHAT_WIDTH_MIN, Math.min(CHAT_WIDTH_MAX, cap));
	const shown = Math.min(stored, max);
	return Math.min(max, Math.max(CHAT_WIDTH_MIN, shown + delta));
}
