import {
	saveSettings,
	storedSettingsHaveKeys,
	createSettingsSaver
} from "./settings";
import { settingsFileEdit, settingsForFile } from "./settings-file";
import type { ProviderId } from "./providers/registry";
import { offlineTarget, onlineRestore } from "./offline";
import { persistSecrets } from "./secrets";
import { isIOSUserAgent, currentPlatform } from "./platform";
import { watchSettingsFile, writeSettingsFile } from "./desktop";

import type { AppSettings } from "./settings";

/** All save paths wait for secure storage to hydrate. The writer snapshots
 * when its turn starts, so even a save requested at launch sees live keys. */
export function createSettingsPersistence(
	getSettings: () => AppSettings,
	ready: Promise<void>
) {
	let parkedFrom: ProviderId | null = null;
	let timer: ReturnType<typeof setTimeout> | null = null;
	let initial = true;

	// iPads may request the desktop site but cannot run the Mac's local model.
	function onMac() {
		return currentPlatform().isMac && !isIOSUserAgent(navigator.userAgent);
	}
	function restoreTarget(settings: AppSettings) {
		return parkedFrom === null
			? null
			: onlineRestore(parkedFrom, settings.activeProviderId, onMac());
	}

	const save = createSettingsSaver(ready, async () => {
		const snapshot = $state.snapshot(getSettings());
		// Offline fallback is session-only. Use the same decision for the
		// on-disk copy and reconnect, including a manual switch while offline.
		const original = restoreTarget(snapshot);
		if (original) snapshot.activeProviderId = original;
		await persistSecrets(snapshot);
		saveSettings(snapshot);
		await writeSettingsFile(settingsForFile(snapshot));
	});

	function persist() {
		void save();
	}

	// Migrate keys saved by older builds even if no setting changes.
	if (storedSettingsHaveKeys()) persist();

	function cancel() {
		if (timer !== null) clearTimeout(timer);
		timer = null;
	}

	// Called from an effect. Read nested settings synchronously to subscribe.
	function watchChanges() {
		$state.snapshot(getSettings());
		if (initial) {
			initial = false;
			return;
		}
		cancel();
		timer = setTimeout(() => {
			timer = null;
			persist();
		}, 400);
		return cancel;
	}

	// A tab close or swipe away cannot wait for the debounce.
	function flush() {
		if (timer === null) return;
		cancel();
		persist();
	}

	function offline() {
		const settings = getSettings();
		const target = offlineTarget(settings.activeProviderId, onMac());
		if (!target) return;
		parkedFrom = settings.activeProviderId;
		settings.activeProviderId = target;
		persist();
	}
	function online() {
		const settings = getSettings();
		const target = restoreTarget(settings);
		parkedFrom = null;
		if (!target) return;
		settings.activeProviderId = target;
		persist();
	}
	function watchNetwork() {
		window.addEventListener("offline", offline);
		window.addEventListener("online", online);
		if (!navigator.onLine) offline();
		return () => {
			window.removeEventListener("offline", offline);
			window.removeEventListener("online", online);
		};
	}

	// Apply desktop edits to the live object so the same save path handles
	// command-line changes and changes from the settings panel.
	async function watchFile(signal: AbortSignal) {
		const apply = (raw: string) => {
			if (signal.aborted) return;
			const settings = getSettings();
			const edit = settingsFileEdit(raw, $state.snapshot(settings));
			if (edit) Object.assign(settings, edit);
		};
		await ready;
		if (signal.aborted) return;
		const watched = await watchSettingsFile(signal, apply);
		if (!watched || signal.aborted) return;
		if (watched.now !== null) apply(watched.now);
		persist();
	}
	return { persist, watchChanges, watchFile, watchNetwork, flush };
}
