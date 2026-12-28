import { nativeTtsSupported } from "./nativeTts";
import {
	currentPlatform,
	isAndroidUserAgent,
	isIOSUserAgent,
	micButtonsShown
} from "./platform";
import { tauriBackendAvailable } from "./secrets";
import {
	hasSavedPromptTimeout,
	loadSettings,
	PROMPT_IDLE_NEVER,
	systemLocale,
	type AppSettings,
	type KeyValueStore
} from "./settings";
import { ensureReplyNotificationPermissionAsync } from "./studyMedia";
import { micAvailable } from "./voice";

/** Read the timeout before the first autosave can fill in a missing default.
 * A new window always starts quietly with the chat list closed. */
export function loadLaunchSettings(store?: KeyValueStore) {
	const idleTimeoutCustomized = hasSavedPromptTimeout(store);
	const settings = loadSettings(store);
	settings.sidebarCollapsed = true;
	settings.voice = false;
	return { settings, idleTimeoutCustomized };
}

interface Launch {
	readonly settings: AppSettings;
	touch: boolean;
	idleTimeoutCustomized: boolean;
	replyLang: string | null;
	persist(): void;
	revealPrompt(): void;
}

/** Run once the layout and launch chat are known. Keep the speech probe
 * asynchronous so a slow native bridge cannot hold up the editor. */
export function applyLaunchSettings(signal: AbortSignal, launch: Launch) {
	const { settings } = launch;
	const shell = tauriBackendAvailable();
	const { isMac } = currentPlatform();
	const ua = navigator.userAgent;

	// Touch users cannot rely on a hardware shortcut to summon the prompt.
	if (launch.touch && !launch.idleTimeoutCustomized) {
		settings.promptIdleSec = PROMPT_IDLE_NEVER;
		launch.persist();
		launch.revealPrompt();
	}

	void nativeTtsSupported().then((supported) => {
		if (signal.aborted) return;
		const engine = supported ? "native" : "web";
		if (launch.settings.voiceEngine !== engine) {
			launch.settings.voiceEngine = engine;
			launch.persist();
		}
	});

	if (!settings.voiceLangPinned && !launch.replyLang) {
		const fallback = systemLocale();
		if (settings.voiceLang !== fallback) {
			settings.voiceLang = fallback;
			launch.persist();
		}
	}
	if (settings.replyNotifications)
		void ensureReplyNotificationPermissionAsync({ shell });
	return {
		isMac,
		canMic: micButtonsShown(
			micAvailable(),
			shell,
			isMac,
			isAndroidUserAgent(ua),
			isIOSUserAgent(ua)
		)
	};
}
