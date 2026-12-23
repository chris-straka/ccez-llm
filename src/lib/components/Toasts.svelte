<script lang="ts">
	import { ui } from "$lib/ui.svelte";
	import { fade } from "svelte/transition";
	import {
		clearNotice,
		errorToastTimeoutFor,
		flashNotice,
		holdNotice,
		releaseNoticeLater,
		type NoticeState
	} from "$lib/notices";

	interface Props {
		/** Shared notice proxy (owned by the page): reads stay
		reactive, flashes go through `notices.ts` like the page. */
		notices: NoticeState;
		/** Tap action armed on the current toast generation
		(reply-ready navigation): tapping the toast runs it instead
		of copying. The generation pins the lifetime — an expired
		toast never fires a stale action. */
		toastAction: { seq: number; run: () => void } | null;
		/** Tap action armed on the current error-toast generation
		(Screen Recording denial → System Settings): same
		generation-pinned lifetime as the plain-toast action. */
		errorToastAction: { seq: number; run: () => void } | null;
		/** Phone gate: speech errors ride the error toast on phones
		(see setVoiceError), so the top notice is desktop-only. */
		android: boolean;
	}

	let {
		notices,
		toastAction = $bindable(),
		errorToastAction = $bindable(),
		android
	}: Props = $props();

	/** Plain-toast copy: silent on success (the toast is the
	confirmation); a failed write says so, guarded against clobbering
	a newer toast that landed meanwhile. */
	function copyToast(): void {
		const text = notices.toast.message;
		if (!text) return;
		if (!navigator.clipboard) {
			flashCopyFailure();
			return;
		}
		void navigator.clipboard.writeText(ui(text)).catch(() => {
			if (notices.toast.message === text) flashCopyFailure();
		});
	}

	function flashCopyFailure(): void {
		const message = "Couldn't copy to the clipboard.";
		flashNotice(notices, "errorToast", message, errorToastTimeoutFor(message));
	}

	/** Toast tap: an armed action (same generation) navigates;
	otherwise the tap copies the toast text. */
	function toastTap(): void {
		if (toastAction && toastAction.seq === notices.toast.seq) {
			const run = toastAction.run;
			toastAction = null;
			dismissToast();
			run();
			return;
		}
		copyToast();
	}

	function dismissToast(): void {
		clearNotice(notices, "toast");
	}

	/** Error toast tap: an armed action (same generation) opens the
	fix — Screen Recording denial → System Settings; otherwise the
	tap copies the failure text (bug reports, keys from 401s), then
	dismisses. A failed copy re-flashes red. */
	function errorToastTap(): void {
		if (errorToastAction && errorToastAction.seq === notices.errorToast.seq) {
			const run = errorToastAction.run;
			errorToastAction = null;
			dismissErrorToast();
			run();
			return;
		}
		const text = notices.errorToast.message;
		dismissErrorToast();
		if (!text) return;
		if (!navigator.clipboard) {
			flashCopyFailure();
			return;
		}
		void navigator.clipboard.writeText(ui(text)).catch(() => {
			flashCopyFailure();
		});
	}

	function dismissErrorToast(): void {
		clearNotice(notices, "errorToast");
	}

	/** Speech-error dismiss: clearing is the whole action (the page's
	setVoiceError(null) path) — silence still expires it. */
	function dismissVoiceError(): void {
		clearNotice(notices, "voice");
	}
</script>

<div class="notices">
	{#if notices.errorToast.message}
		<button
			type="button"
			class="toast error"
			title={errorToastAction && errorToastAction.seq === notices.errorToast.seq
				? ui("Open")
				: ui("Click to copy")}
			aria-live="polite"
			transition:fade={{ duration: 160 }}
			onpointerenter={() => holdNotice(notices, "errorToast")}
			onpointerleave={() => releaseNoticeLater(notices, "errorToast")}
			onclick={errorToastTap}>{ui(notices.errorToast.message)}</button
		>
	{:else if notices.toast.message}
		<button
			type="button"
			class="toast"
			title={toastAction && toastAction.seq === notices.toast.seq
				? ui("Open")
				: ui("Click to copy")}
			aria-live="polite"
			transition:fade={{ duration: 160 }}
			onpointerenter={() => holdNotice(notices, "toast")}
			onpointerleave={() => releaseNoticeLater(notices, "toast")}
			onclick={toastTap}>{ui(notices.toast.message)}</button
		>
	{/if}

	{#if notices.voice.message && !android}
		<!-- Top notice, not the bottom banner: speech errors arrive
	while the eyes are on the message, and a tap dismisses. -->
		<button
			type="button"
			class="voice-error"
			title={ui("Dismiss")}
			transition:fade={{ duration: 160 }}
			onpointerenter={() => holdNotice(notices, "voice")}
			onpointerleave={() => releaseNoticeLater(notices, "voice")}
			onclick={dismissVoiceError}
		>
			<span role="alert">{ui(notices.voice.message)}</span>
		</button>
	{/if}
</div>

<style>
	/* Keep the camera cutout clear. Only the notices receive taps, so
	the rest of the row stays usable. Speech failures can arrive while
	a confirmation is visible and must sit below its last line. */
	.notices {
		position: fixed;
		top: max(3.5rem, calc(0.5rem + env(safe-area-inset-top, 0px)));
		inset-inline: 1rem;
		z-index: 100;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.5rem;
		pointer-events: none;
	}
	.notices button {
		pointer-events: auto;
		cursor: pointer;
		box-sizing: border-box;
		width: fit-content;
		max-width: min(32em, 100%);
		min-height: 2.75rem;
		max-height: 30vh;
		max-height: 30dvh;
		overflow-y: auto;
		overflow-wrap: anywhere;
		overscroll-behavior: contain;
		font: inherit;
		/* Match the language controls at typical text sizes. Interface
		size scales the text and padding inside the viewport bounds. */
		font-size: calc(
			clamp(1rem, var(--control-font, 1rem), 1.25rem) * var(--ui-scale, 1)
		);
		font-weight: 500;
		line-height: 1.35;
		padding: 0.5em min(1em, 5vw);
		border: 1px solid var(--line-hover);
		/* Round short confirmations into pills. Wrapped messages retain
		the same corners regardless of the number of lines. */
		border-radius: 1.25em;
		box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
	}
	.toast {
		background: var(--bg-raised);
		color: var(--ink);
	}
	:global(html[data-theme="light"]) .toast:not(.error) {
		background: var(--bg-overlay);
		border-color: var(--line-overlay);
	}
	.toast.error {
		background: var(--error-bg);
		color: var(--error-ink);
		border-color: var(--error-line);
	}
	/* Always dark in both themes, as in docs/design/colors.md. */
	.notices .voice-error {
		background: #3d1008;
		color: #ffb4a2;
		border: 0;
		border-radius: 0.8em;
	}
</style>
