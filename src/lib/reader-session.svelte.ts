import { consumeEvent } from "./events";
import {
	phraseIndexAtOffset,
	readerKeyAction,
	readerPhrases,
	readerStep,
	startReader,
	type ReaderEvent,
	type ReaderState
} from "./reader";
import type { AppSettings } from "./settings";

type Language = string | ((sentence: string) => string);

interface ReaderVoice {
	language: (text: string) => Promise<Language>;
	speak: (text: string, lang: string, onEnd: () => void) => void;
	stop: () => void;
}

/** Owns one big-word reading session. A delayed voice lookup can outlive
 * the request to open, and a native end event can outlive its phrase. */
export function createReaderSession(
	settings: () => Pick<AppSettings, "readerMode" | "readerWords">,
	voice: ReaderVoice
) {
	let state = $state<ReaderState | null>(null);
	let language: Language = "en-US";
	let opening = 0;
	let utterance = 0;

	async function open(text: string, offset = 0) {
		const { readerMode, readerWords } = settings();
		if (readerMode === "off") return;
		const phrases = readerPhrases(text, undefined, readerWords);
		if (!phrases.length) return;
		const request = ++opening;
		const resolved = await voice.language(text);
		if (request !== opening) return;
		language = resolved;
		state = startReader(
			phrases,
			readerMode,
			phraseIndexAtOffset(text, phrases, offset)
		);
		speak();
	}

	function speak() {
		const phrase = state?.phrases[state.index];
		if (!phrase) return;
		const id = ++utterance;
		const lang =
			typeof language === "function" ? language(phrase.sentence) : language;
		voice.speak(phrase.text, lang, () => {
			if (id === utterance) step("spoken");
		});
	}

	function close() {
		opening++;
		utterance++;
		state = null;
		voice.stop();
	}

	function step(event: ReaderEvent) {
		if (!state) return;
		const next = readerStep(state, event);
		state = next.state;
		if (next.effects.close) return close();
		if (next.effects.stop) {
			utterance++;
			voice.stop();
		}
		if (next.effects.speak) speak();
	}

	/** Modified chords can reach the browser. No key reaches the chat behind the reader. */
	function handleKey(event: KeyboardEvent) {
		const action = readerKeyAction(event);
		if (action === "pass") return;
		consumeEvent(event);
		if (action === "close") close();
		else if (action !== "swallow") step(action);
	}

	return {
		get state() {
			return state;
		},
		open,
		close,
		step,
		handleKey
	};
}
