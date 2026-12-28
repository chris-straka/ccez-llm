<script lang="ts">
	import { tick } from "svelte";
	import { ui } from "$lib/ui.svelte";
	import type { ChatState } from "$lib/chat";
	import type { AppSettings } from "$lib/settings";
	import {
		exportHistory,
		parseBackup,
		recoveryFiles,
		restoreHistory,
		withHistory,
		type HistoryBackup
	} from "$lib/history-backup";
	import { nativeSaveText } from "$lib/nativeExport";
	import { tauriBackendAvailable } from "$lib/secrets";
	import SettingRow from "./SettingRow.svelte";

	let {
		state: chatState,
		settings,
		open
	}: { state: ChatState; settings: AppSettings; open: boolean } = $props();
	let preview = $state.raw<HistoryBackup | null>(null);
	let files = $state.raw<ReturnType<typeof recoveryFiles>>({});
	let apply = $state(false);
	let busy = $state(false);
	let status = $state("");
	let failure = $state("");
	let picker: HTMLInputElement;
	let choose: HTMLButtonElement;
	let cancel = $state<HTMLButtonElement>();
	const previewId = $props.id();

	$effect(() => {
		if (!open) {
			preview = null;
			status = "";
			failure = "";
			files = {};
			return;
		}
		try {
			files = recoveryFiles(localStorage);
		} catch {
			failure = ui("Local storage is unavailable.");
		}
	});

	async function run(action: () => Promise<void>) {
		if (busy) return;
		busy = true;
		failure = "";
		status = "";
		try {
			await action();
		} catch (error) {
			failure =
				error instanceof SyntaxError
					? ui("This file is incomplete or unreadable.")
					: error instanceof Error
						? ui(error.message)
						: ui("Unable to access the file.");
		} finally {
			busy = false;
		}
	}
	async function download(raw?: string, kind?: string) {
		const text =
			raw ?? (await withHistory(() => exportHistory(localStorage, settings)));
		const name =
			"ccez-" +
			(kind ? "recovery-" + kind : "backup") +
			"-" +
			new Date().toISOString().slice(0, 10) +
			".json";
		const native = await nativeSaveText(name, text, {
			name: "JSON",
			extensions: ["json"]
		});
		if (native === "dismissed") return;
		if (native === "saved") {
			status = ui("File saved.");
			return;
		}
		if (tauriBackendAvailable())
			throw new Error("The file picker is unavailable.");
		const url = URL.createObjectURL(
			new Blob([text], { type: "application/json" })
		);
		const link = document.createElement("a");
		link.download = name;
		link.href = url;
		document.body.appendChild(link);
		link.click();
		link.remove();
		setTimeout(() => URL.revokeObjectURL(url), 30000);
		status = ui("Download started.");
	}
	async function inspect(file: File) {
		preview = null;
		apply = false;
		const data = parseBackup(await file.text());
		if (!open) return;
		preview = data;
		await tick();
		cancel?.focus();
	}
	function dismiss() {
		preview = null;
		failure = "";
		void tick().then(() => choose.focus());
	}
	async function restore() {
		const data = preview;
		if (!data) return;
		const count = await withHistory(() =>
			restoreHistory(localStorage, chatState, settings, data, apply)
		);
		status = ui("Restored {0} chats. Open the chat list to view them.", count);
		dismiss();
	}
</script>

<SettingRow name={ui("Backup")}>
	<button
		type="button"
		class="set-action"
		disabled={busy || !!preview || chatState.sending}
		onclick={() => run(() => download())}>{ui("Download")}</button
	>
	<button
		type="button"
		class="set-action"
		bind:this={choose}
		disabled={busy || !!preview}
		onclick={() => picker.click()}>{ui("Restore…")}</button
	>
	<input
		aria-label={ui("Backup file")}
		bind:this={picker}
		type="file"
		hidden
		accept=".json,application/json"
		onchange={() => {
			const file = picker.files?.[0];
			picker.value = "";
			if (file) void run(() => inspect(file));
		}}
	/>
	{#snippet below()}
		<p class="note">
			{ui(
				"The file contains saved chats, attachments, notes and preferences in plain text. Keep it private. API keys stay on this device."
			)}
		</p>
		{#each Object.entries(files) as [kind, raw] (kind)}
			<button
				type="button"
				class="set-action"
				disabled={busy}
				onclick={() => run(() => download(raw, kind))}
				>{kind === "chats"
					? ui("Download damaged chat file")
					: ui("Download damaged notes file")}</button
			>
		{/each}
		{#if preview}
			{@const count = Object.values(preview.notes).reduce(
				(n, list) => n + list.length,
				0
			)}
			<div class="preview" role="group" aria-labelledby={previewId}>
				<strong id={previewId}
					>{ui(
						"Add {0} chats and {1} notes?",
						preview.chats.length,
						count
					)}</strong
				>
				<p class="note">
					{ui(
						"Existing chats stay in place. Imported chats become new copies. Only restore files you trust."
					)}
				</p>
				{#if settings.keepRecentOnly && preview.chats.length}
					<p class="note">
						{ui(
							"Restoring turns off the five-message limit so older messages are kept."
						)}
					</p>
				{/if}
				<label class="check"
					><input type="checkbox" bind:checked={apply} />{ui(
						"Also restore preferences and the system prompt"
					)}</label
				>
				<div class="choices">
					<button
						type="button"
						class="set-action"
						bind:this={cancel}
						onclick={dismiss}>{ui("Cancel")}</button
					>
					<button
						type="button"
						class="set-action"
						disabled={busy || chatState.sending}
						onclick={() => run(restore)}>{ui("Restore copies")}</button
					>
				</div>
			</div>
		{/if}
		{#if chatState.sending}<p class="note">
				{ui("Wait for replies to finish before saving or restoring a backup.")}
			</p>{/if}
		{#if status}<p class="note" role="status">{status}</p>{/if}
		{#if failure}<p class="error" role="alert">{failure}</p>{/if}
	{/snippet}
</SettingRow>

<style>
	input[hidden] {
		display: none;
	}
	.preview {
		display: grid;
		gap: 0.65rem;
		border: 1px solid var(--line);
		border-radius: 1rem;
		padding: 1rem;
		overflow-wrap: anywhere;
	}
	.choices {
		display: flex;
		gap: 0.75rem;
		flex-wrap: wrap;
		justify-content: flex-end;
	}
</style>
