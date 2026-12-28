import { errorMessage } from "./errors";
import { routeExternalText, type ExternalTextAction } from "./externalText";
import { filesFromNative } from "./imageIn";
import { consumeLaunchFiles, splitLaunchFiles } from "./launchFiles";
import { tauriBackendAvailable } from "./secrets";
import { listenOnPage } from "./shell-events";
import { drainPendingExternalAsync } from "./studyMedia";

/** ImageInsert.kt forwards keyboard pictures to the editor with the caret. */
export function watchKeyboardImages(
	signal: AbortSignal,
	paste: (files: File[]) => void
): void {
	const host = window as Window & { __ccezImagesIn?: (items: unknown) => void };
	const receive = (items: unknown) => {
		if (signal.aborted) return;
		const files = filesFromNative(items);
		if (files.length) paste(files);
	};
	host.__ccezImagesIn = receive;
	signal.addEventListener(
		"abort",
		() => {
			if (host.__ccezImagesIn === receive) delete host.__ccezImagesIn;
		},
		{ once: true }
	);
}

/** The same Android menu serves selections in this window and shares
 * from another app. Only a foreign selection belongs in the composer. */
export async function watchExternalText(
	signal: AbortSignal,
	prefill: (text: string) => void,
	selection: (action: ExternalTextAction) => void
): Promise<void> {
	if (!tauriBackendAvailable()) return;
	try {
		await listenOnPage<{ text: string | null; action: string | null }>(
			signal,
			"annotate-external",
			({ payload }) => {
				const text = payload?.text ?? null;
				const live = window.getSelection()?.toString() ?? "";
				const route = routeExternalText(payload?.action, text, live);
				if (route === "prefill") {
					if (text) prefill(text);
				} else selection(route);
			}
		);
		// On cold start Rust parks the share until the listener is ready.
		if (!signal.aborted) await drainPendingExternalAsync({ shell: true });
	} catch (error) {
		console.warn("External-text events unavailable:", errorMessage(error));
	}
}

/** Open Markdown in launch order, then attach the remaining files together. */
export function watchLaunchFiles(
	signal: AbortSignal,
	target: {
		append: (text: string) => void;
		opened: (message: string) => void;
		attach: (files: File[]) => Promise<void>;
		fail: (message: string) => void;
	}
): void {
	consumeLaunchFiles(
		window.launchQueue,
		async (files) => {
			const { markdown, rest } = splitLaunchFiles(files);
			for (const file of markdown) {
				try {
					const text = await file.text();
					if (signal.aborted) return;
					target.append(text);
				} catch (error) {
					if (signal.aborted) return;
					target.fail(errorMessage(error));
				}
			}
			if (markdown.length)
				target.opened(
					markdown.length === 1
						? "Opened file in the composer"
						: "Opened files in the composer"
				);
			if (rest.length) await target.attach(rest);
		},
		signal
	);
}
