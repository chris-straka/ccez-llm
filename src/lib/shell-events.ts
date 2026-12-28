import { listen, type EventCallback } from "@tauri-apps/api/event";
import { releaseOnAbort } from "./release-on-abort";
import { tauriBackendAvailable } from "./secrets";

/**
 * Register before draining any cold-start payloads. Tauri can still deliver
 * events while unsubscription crosses the bridge, including when the page
 * closed before listen() returned its unsubscribe function.
 */
export async function listenOnPage<T>(
	signal: AbortSignal,
	name: string,
	handle: EventCallback<T>
): Promise<void> {
	if (signal.aborted || !tauriBackendAvailable()) return;
	const stop = await listen<T>(name, (event) => {
		if (!signal.aborted) handle(event);
	});
	releaseOnAbort(signal, stop);
}
