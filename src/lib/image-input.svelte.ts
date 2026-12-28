import { errorMessage } from "./errors";
import { tauriBackendAvailable } from "./secrets";
import type { Attachment } from "./attachments";
import {
	captureSourceFor,
	capturePixels,
	friendlyCaptureError,
	isScreenRecordingDenial,
	openScreenRecordingSettings,
	shouldStageCapture,
	captureSupported,
	type CaptureOneShot
} from "./nativeCapture";
import {
	watchCaptureShortcuts,
	openAreaPicker,
	showMainWindow
} from "./desktop";

import type { AppSettings } from "./settings";
import type { AttachmentFeedback } from "./editor-attachments.svelte";
import type { PromptEditor } from "./textarea-editor";
import { readImage } from "./image-recognition";

interface ImageHost {
	readonly settings: AppSettings;
	readonly language: string | null;
	readonly editor: Pick<PromptEditor, "focus" | "insertText"> | null;
	attachments: AttachmentFeedback;
	progress(): () => void;
	file(text: string): void;
	persist(): void;
	toast(message: string): void;
	error(message: string, action?: () => void): void;
}

/** An image attachment inserts editable text. Screen captures file a
 * message directly, with a confirmation step for low confidence reads. */
export function createImageInput(host: ImageHost) {
	let busyId = $state<string | null>(null);
	let captureBusy = false;
	let available = $state(false);
	let menu = $state({ open: false });
	let staged = $state<{ text: string; confidence: number } | null>(null);

	async function recognize(att: Attachment) {
		if (busyId !== null || att.kind !== "image" || !att.dataUrl) return;
		// Claim the attachment before even the asynchronous support probe.
		busyId = att.id;
		host.attachments.clearError();
		const finish = host.progress();
		try {
			const result = await readImage(att.dataUrl, host.language, "attachment");
			if (!result.ok) return host.attachments.error(result.message);
			if (!result.text) return host.error("No text found in this image.");
			host.editor?.insertText(result.text + " ");
			host.toast("Recognized text inserted");
		} finally {
			finish();
			busyId = null;
		}
	}

	function closeMenu() {
		menu = { open: false };
	}
	function toggleMenu() {
		if (host.settings.captureEnabled) menu = { open: !menu.open };
	}
	function choose(source: CaptureOneShot) {
		closeMenu();
		void capture(source);
	}
	function confirm(text: string) {
		const checked = staged;
		staged = null;
		if (checked && text.trim()) host.file(text);
	}
	function dismiss() {
		staged = null;
		host.editor?.focus();
	}

	async function openCaptureSettings(): Promise<void> {
		if (!tauriBackendAvailable()) return;
		try {
			await openScreenRecordingSettings();
			// macOS may open the pane without scrolling to the row.
			host.toast(
				"Screen Recording row: Privacy & Security → Screen Recording."
			);
		} catch {
			host.toast(
				"Screen Recording lives in System Settings → Privacy & Security."
			);
		}
	}

	async function pickArea(): Promise<void> {
		if (!tauriBackendAvailable()) {
			host.error("Area picking needs the desktop app.");
			return;
		}
		if (!host.settings.captureEnabled) return;
		const opened = await openAreaPicker();
		if (!opened) host.error("Area picking needs the desktop app.");
	}

	async function takePixels(oneShot?: CaptureOneShot) {
		const settings = host.settings;
		const source = captureSourceFor(oneShot, settings.captureArea, {
			windowId: null,
			savedWindowId: settings.captureSourceId,
			fullscreen: settings.captureFullscreen
		});
		try {
			// A saved area can be captured while the chat window stays hidden.
			if (source.kind === "window" && !oneShot) await showMainWindow();
			return await capturePixels(source);
		} catch (error) {
			const raw = errorMessage(error);
			const action = isScreenRecordingDenial(raw)
				? () => void openCaptureSettings()
				: undefined;
			host.error(friendlyCaptureError(raw), action);
			return null;
		}
	}

	async function capture(oneShot?: CaptureOneShot) {
		if (captureBusy || !host.settings.captureEnabled) return;
		captureBusy = true;
		let finish: (() => void) | undefined;
		try {
			const pixels = await takePixels(oneShot);
			if (pixels === null) return; // Includes cancellation in the OS picker.
			finish = host.progress();
			const result = await readImage(
				`data:image/png;base64,${pixels}`,
				host.language,
				"capture"
			);
			if (!result.ok) return host.error(result.message);
			const { text, confidence } = result;
			if (!text) return host.error("No text found in this capture.");
			if (shouldStageCapture(text, confidence)) staged = { text, confidence };
			else host.file(text);
		} finally {
			finish?.();
			captureBusy = false;
		}
	}

	function watch(signal: AbortSignal) {
		void captureSupported().then((ok) => {
			if (!signal.aborted) available = ok;
		});
		watchCaptureShortcuts(signal, {
			capture: () => void capture(),
			pick: () => void pickArea(),
			change(area) {
				host.settings.captureArea = area;
				host.persist();
				host.toast(area ? "Capture area saved." : "Capture area cleared.");
			}
		});
	}
	return {
		get busyId() {
			return busyId;
		},
		get available() {
			return available;
		},
		get menu() {
			return menu;
		},
		get staged() {
			return staged;
		},
		recognize,
		capture,
		watch,
		closeMenu,
		toggleMenu,
		choose,
		confirm,
		dismiss,
		pickArea
	};
}
