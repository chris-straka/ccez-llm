import { readyApk } from "./overlays.svelte";
import {
	APK_CHECK_KEY,
	AUTO_CHECK_KEY,
	autoCheckDue,
	fetchLatestApk,
	runAndroidAutoUpdate,
	runAutoUpdate,
	switchOverDue
} from "./updates";
import { currentPlatform } from "./platform";

import type { UpdateRoute, UpdaterUpdate } from "./updates";

interface Host {
	readonly busy: boolean;
	readonly typing: boolean;
	toast(message: string, action?: () => void, timeoutMs?: number): void;
}

/** Both Settings and the background watcher load native plugins only on desktop shells. */
export async function checkDesktopUpdate(): Promise<UpdaterUpdate | null> {
	const { check } = await import("@tauri-apps/plugin-updater");
	return check();
}

export async function relaunchDesktop(): Promise<void> {
	const { relaunch } = await import("@tauri-apps/plugin-process");
	await relaunch();
}

// Mark the attempt before starting the request. Focus and visibility events
// can arrive together, and failed checks should respect the same interval.
function claimCheck(key: string) {
	const now = Date.now();
	try {
		const raw = localStorage.getItem(key);
		if (!autoCheckDue(raw === null ? null : Number(raw) || null, now))
			return false;
		localStorage.setItem(key, String(now));
	} catch {
		// Storage may be unavailable. The in-flight guard still prevents overlap.
	}
	return true;
}

async function installApk(path: string, host: Host, signal: AbortSignal) {
	if (signal.aborted) return;
	try {
		const { invoke } = await import("@tauri-apps/api/core");
		if (signal.aborted) return;
		const status = await invoke<string>("update_install_apk", { path });
		if (!signal.aborted && status === "needs-approval")
			host.toast("Allow installs from LLM, then tap again");
	} catch {
		// Background failures are silent. Settings offers another attempt.
	}
}

function checkAndroid(host: Host, signal: AbortSignal) {
	return runAndroidAutoUpdate({
		currentVersion: async () => {
			const { getVersion } = await import("@tauri-apps/api/app");
			return getVersion();
		},
		latest: (current) => fetchLatestApk(fetch, current),
		download: async (url) => {
			const { invoke } = await import("@tauri-apps/api/core");
			return invoke<string>("update_download_apk", { url });
		},
		announce: (version, path) => {
			if (signal.aborted) return;
			readyApk.version = version;
			readyApk.path = path;
			// Android handles confirmation. Keep a retry action available
			// in case the user dismisses the installer.
			void installApk(path, host, signal);
			host.toast(
				`Version ${version.replace(/^v/, "")} is ready · tap to install`,
				() => void installApk(path, host, signal),
				30_000
			);
		}
	});
}

/** Check at launch and on return. Only desktop has an automatic restart,
 * and only after a real break with no active turns or unfinished prompt. */
export function watchBackgroundUpdates(route: UpdateRoute, host: Host) {
	if (route.kind !== "android" && route.kind !== "updater") return;
	const android = route.kind === "android";
	const lifetime = new AbortController();
	const { signal } = lifetime;
	let running = false;
	let restartReady: (() => Promise<void>) | null = null;
	let awaySince: number | null = null;

	function markAway() {
		awaySince ??= Date.now();
	}
	function checkDesktop() {
		return runAutoUpdate({
			checkForUpdate: checkDesktopUpdate,
			download: (update) => update.download(),
			install: (update) => update.install(),
			relaunchApp: relaunchDesktop,
			installNow: !currentPlatform().isWindows,
			announce(version, restart) {
				if (signal.aborted) return;
				restartReady = restart;
				host.toast(
					`Version ${version} is ready · click to restart`,
					() => void restart(),
					30_000
				);
			}
		});
	}

	function maybeCheck() {
		if (document.visibilityState !== "visible") {
			markAway();
			return;
		}
		const awayMs = awaySince === null ? 0 : Date.now() - awaySince;
		awaySince = null;
		if (restartReady) {
			if (
				switchOverDue({
					ready: true,
					awayMs,
					busy: host.busy,
					typing: host.typing
				})
			)
				void restartReady();
			return;
		}
		if (running || (android && readyApk.path)) return;
		if (!claimCheck(android ? APK_CHECK_KEY : AUTO_CHECK_KEY)) return;
		running = true;
		void (android ? checkAndroid(host, signal) : checkDesktop()).finally(() => {
			running = false;
		});
	}

	maybeCheck();
	if (!android) {
		window.addEventListener("focus", maybeCheck, { signal });
		window.addEventListener("blur", markAway, { signal });
	}
	document.addEventListener("visibilitychange", maybeCheck, { signal });
	return () => lifetime.abort();
}
