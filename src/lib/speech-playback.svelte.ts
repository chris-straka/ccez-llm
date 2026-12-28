import {
	isMessageSpeaking,
	speakMultilingual,
	speakText,
	speechErrorStep,
	startSpeechError,
	stopSpeaking,
	webSpeechErrorCopy,
	type SpeakCallbacks
} from "./voice";
import {
	friendlyNativeError,
	speakNative,
	speakNativeMulti,
	stopNative
} from "./nativeTts";
import {
	acquireStudyWakeLock,
	releaseStudyWakeLock,
	type WakeLockRelease
} from "./studyMedia";
import type { AppSettings } from "./settings";

type Language = string | ((sentence: string) => string);
type VoiceSettings = Pick<AppSettings, "voiceEngine" | "nativeVoiceId">;

const engines = {
	web(text: string, lang: Language, callbacks: SpeakCallbacks) {
		return typeof lang === "function"
			? speakMultilingual(text, lang, callbacks)
			: speakText(text, lang, callbacks);
	},
	native(
		text: string,
		lang: Language,
		callbacks: SpeakCallbacks,
		voice: string | null
	) {
		return typeof lang === "function"
			? speakNativeMulti(text, lang, callbacks, voice)
			: speakNative(text, lang, callbacks, voice);
	},
	stop() {
		stopSpeaking();
		stopNative();
	},
	acquire: acquireStudyWakeLock
};

interface SpeechOptions {
	selection?: string;
	quiet?: boolean;
	onNaturalEnd?: (() => void) | undefined;
	onFailure?: (() => void) | undefined;
}

/** Reader phrases can share an ID, and every quote uses "selection".
 * The sequence identifies a single playback even when the ID is reused. */
export function createSpeechPlayback(
	settings: () => VoiceSettings,
	report: (message: string | null) => void,
	engine = engines
) {
	let id = $state<string | null>(null);
	let selection = $state<string | null>(null);
	let wakeLock: WakeLockRelease | null = null;
	let sequence = 0;
	let pending: { source: string } | null = null;

	/** Starting a lookup supersedes other lookups. Keep the current audio
	 * playing until the replacement is ready. */
	function prepare(source: string) {
		const request = { source };
		pending = request;
		return () => pending === request;
	}

	function stopMessage(source: string) {
		if (pending?.source === source) pending = null;
		if (isMessageSpeaking(source, id, selection)) stop();
	}

	let inventoryVersion = $state(0);

	function voices(): Array<{ lang: string }> {
		void inventoryVersion;
		try {
			return typeof speechSynthesis === "undefined"
				? []
				: speechSynthesis.getVoices();
		} catch {
			return [];
		}
	}

	/** WebViews can report an empty inventory until the first voiceschanged. */
	function watchVoices() {
		if (typeof speechSynthesis === "undefined") return;
		const changed = () => {
			inventoryVersion++;
		};
		try {
			speechSynthesis.addEventListener("voiceschanged", changed);
			if (voices().length) changed();
			return () =>
				speechSynthesis.removeEventListener("voiceschanged", changed);
		} catch {
			// Some WebViews expose only part of the speech synthesis API.
		}
	}

	function reset() {
		id = null;
		selection = null;
		releaseStudyWakeLock(wakeLock);
		wakeLock = null;
	}

	function stop() {
		// Both engines may call back synchronously while being cancelled.
		sequence++;
		pending = null;
		engine.stop();
		reset();
	}

	function start(
		owner: string,
		text: string,
		lang: Language,
		options: SpeechOptions = {}
	): boolean {
		stop();
		const current = sequence;
		report(null);
		id = owner;
		selection = options.selection ?? null;
		void engine.acquire().then((lock) => {
			if (current === sequence && id !== null) wakeLock = lock;
			else releaseStudyWakeLock(lock);
		});
		const { voiceEngine, nativeVoiceId } = settings();
		const useNative = voiceEngine === "native";
		const quiet = options.quiet ?? false;
		// A failed hands-free read must leave the speaking phase. The
		// microphone restarts only after a natural end.
		function fail() {
			sequence++;
			reset();
			options.onFailure?.();
		}
		let fellBack = false;
		function callbacks(native: boolean): SpeakCallbacks {
			// Once web fallback starts, the failed native attempt can no longer
			// finish this utterance or advance a hands-free conversation.
			const valid = () => current === sequence && !(native && fellBack);
			return {
				onEnd: () => {
					if (valid()) reset();
				},
				onNaturalEnd: () => {
					if (!valid()) return;
					sequence++;
					options.onNaturalEnd?.();
				},
				onError: (message) => {
					if (!valid() || id === null) return;
					if (speechErrorStep({ useNative, fellBack }) === "fallback") {
						fellBack = true;
						if (!quiet)
							report(
								`${friendlyNativeError(message)} Falling back to web voices.`
							);
						if (!engine.web(text, lang, callbacks(false))) fail();
						return;
					}
					if (!quiet)
						report(
							native
								? friendlyNativeError(message)
								: webSpeechErrorCopy(message, voices().length === 0)
						);
					fail();
				}
			};
		}

		const started = useNative
			? engine.native(text, lang, callbacks(true), nativeVoiceId)
			: engine.web(text, lang, callbacks(false));
		if (!started) {
			reset();
			const error = startSpeechError({
				quiet,
				useNative,
				inventoryEmpty: voices().length === 0
			});
			if (error !== null) report(error);
		}
		return started;
	}

	return {
		get id() {
			return id;
		},
		get selection() {
			return selection;
		},
		voices,
		watchVoices,
		start,
		stop,
		prepare,
		stopMessage
	};
}
