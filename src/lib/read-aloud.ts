import type { ChatMsg } from "./chat";
import {
	quoteLangFor,
	quoteLangForContext,
	sentenceForQuote,
	sentenceLangsFor
} from "./nativeTts";
import type { AppSettings } from "./settings";
import type { createSpeechPlayback } from "./speech-playback.svelte";
import {
	effectiveSpeechLang,
	isMessageSpeaking,
	latinFallback,
	messageSpeakableFor,
	punjabiSpeechText,
	speakTitleFor,
	speechAttemptable,
	speechText,
	voiceSampleFor
} from "./voice";

interface ReadAloudOptions {
	readonly settings: Pick<
		AppSettings,
		"voiceLang" | "voiceEngine" | "readerMode"
	>;
	openReader: (text: string) => void;
	hideMenu: () => void;
	error: (message: string) => void;
}

const SAMPLE = "voice-test";

/** Resolve the language before starting an utterance. Stop, delete and
 * subsequent reads can all happen while the OS is identifying the text. */
export function createReadAloud(
	player: ReturnType<typeof createSpeechPlayback>,
	env: ReadAloudOptions
) {
	function messageSpeaking(msg: ChatMsg) {
		return isMessageSpeaking(msg.id, player.id, player.selection);
	}

	function messageSpeakable(msg: ChatMsg) {
		const { voiceEngine, voiceLang } = env.settings;
		return messageSpeakableFor(
			voiceEngine,
			msg.content,
			voiceLang,
			player.voices()
		);
	}

	function testVoice() {
		if (player.id === SAMPLE) return player.stop();
		const lang = latinFallback(env.settings.voiceLang);
		player.start(SAMPLE, voiceSampleFor(lang), lang);
	}

	async function speakReply(
		msg: ChatMsg,
		quiet = false,
		onNaturalEnd?: () => void,
		onFailure?: () => void
	): Promise<boolean> {
		const text = speechText(msg.content);
		if (!text) return false;
		const { voiceEngine, voiceLang, readerMode } = env.settings;
		const fallback = latinFallback(voiceLang);
		const voices = player.voices();
		if (!messageSpeakableFor(voiceEngine, msg.content, fallback, voices)) {
			if (!quiet) env.error("No voice for this language.");
			return false;
		}
		const speakable = punjabiSpeechText(text, voices);
		const stripped = speakable.replace(/```[\s\S]*?```/g, " ");
		if (!quiet && readerMode !== "off") {
			env.openReader(stripped);
			return true;
		}
		const current = player.prepare(msg.id);
		const seed = await quoteLangFor(stripped, fallback);
		if (!current()) return false;
		const lang = await sentenceLangsFor(stripped, seed, voices, fallback);
		return (
			current() &&
			player.start(msg.id, speakable, lang, { quiet, onNaturalEnd, onFailure })
		);
	}

	/** A short Han selection inherits its sentence's language. A reading
	 * panel can also supply the exact voice chosen for its transcription. */
	async function speakQuote(
		quote: string,
		source: string,
		keepMenu = false,
		context = quote,
		langHint?: string
	) {
		quote = quote.replace(/^[〜～~\s]+|[〜～~\s]+$/gu, "");
		if (!quote) return;
		const current = player.prepare(source);
		const voices = player.voices();
		const fallback = latinFallback(env.settings.voiceLang);
		quote = punjabiSpeechText(quote, voices);
		context = punjabiSpeechText(context, voices);
		const probe = sentenceForQuote(context, quote) ?? context;
		const lang = effectiveSpeechLang(
			langHint ?? (await quoteLangForContext(probe, context, fallback)),
			voices
		);
		if (!current()) return;
		if (!speechAttemptable(env.settings.voiceEngine, lang, voices)) {
			env.hideMenu();
			env.error("No voice for this language.");
			return;
		}
		if (!keepMenu) env.hideMenu();
		// Context supplies complete sentences when the quote starts mid-word.
		const languages = await sentenceLangsFor(
			quote,
			lang,
			voices,
			fallback,
			context
		);
		if (current())
			player.start("selection", quote, languages, { selection: source });
	}

	return {
		messageSpeaking,
		messageSpeakable,
		speakTitle: (msg: ChatMsg) => speakTitleFor(messageSpeaking(msg)),
		speakReply,
		speakQuote,
		testVoice,
		get testing() {
			return player.id === SAMPLE;
		}
	};
}
