import type { BrowserPane } from "./browser-pane.svelte";
import { tauriBackendAvailable } from "./secrets";
import { listenOnPage } from "./shell-events";

/** Release builds have no drive_ready command. Only install the test
 * bridge when the native debug shell acknowledges the probe. */
export async function watchDrive(
	signal: AbortSignal,
	browser: BrowserPane
): Promise<void> {
	if (!tauriBackendAvailable()) return;
	try {
		const { invoke } = await import("@tauri-apps/api/core");
		await invoke("drive_ready");
		if (signal.aborted) return;
		const host = window as Window & { __ccezBrowser?: BrowserPane };
		host.__ccezBrowser = browser;
		signal.addEventListener(
			"abort",
			() => {
				if (host.__ccezBrowser === browser) delete host.__ccezBrowser;
			},
			{ once: true }
		);
		await listenOnPage<{ id: string; script: string; window?: string }>(
			signal,
			"drive-js",
			({ payload }) => {
				// Aimed at another window (drive.ts --window): theirs.
				if (payload.window && payload.window !== "main") return;
				void (async () => {
					let value: unknown;
					try {
						// Debug builds only (no drive_ready in release): running the script is the point.
						// eslint-disable-next-line @typescript-eslint/no-implied-eval
						const run = new Function(
							`return (async () => { ${payload.script} })()`
						) as () => Promise<unknown>;
						value = { ok: true, data: (await run()) ?? null };
					} catch (error) {
						value = { ok: false, error: String(error) };
					}
					await invoke("drive_result", { id: payload.id, value }).catch(
						() => {}
					);
				})();
			}
		);
	} catch {
		// No driver in this shell.
	}
}
