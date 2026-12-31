<script lang="ts">
	import { ui } from "$lib/ui.svelte";
	import { dictionaryOwner } from "$lib/shared-words";
	import type { AppSettings } from "$lib/settings";
	import {
		DICT_LANGS,
		dictSummary,
		type InstalledDictionary
	} from "$lib/dict-manager";
	import {
		dictDownloads,
		dictManager,
		listDictionaries
	} from "$lib/dictionary.svelte";
	import SettingRow from "./SettingRow.svelte";

	interface Props {
		settings: AppSettings;
	}

	let { settings = $bindable() }: Props = $props();

	let installed: InstalledDictionary[] = $state([]);
	let shared = $state<boolean | undefined>();

	// Re-read the folder when a download starts or ends, and when the
	// manager closes (it may have removed some).
	$effect(() => {
		void Object.keys(dictDownloads).length;
		void dictManager.open;
		void listDictionaries().then((list) => (installed = list));
		void dictionaryOwner().then((owner) => {
			shared = !!owner;
		});
	});

	const downloading = $derived(Object.keys(dictDownloads).length);
</script>

<!-- Packs download per language on first use. With up to 49 of them
the list lives in the manager (a wide sheet); Settings keeps the
switch, a one-line summary and the way in. -->
<SettingRow name={ui("Dictionaries")} layout="stacked" class="dicts">
	{#if shared === false}
		<label class="check">
			<input type="checkbox" bind:checked={settings.wordCardDictionaries} />
			<span>{ui("Download dictionaries automatically")}</span>
		</label>
	{/if}
	<div class="dict-row">
		<span class="dict-sum"
			>{shared
				? "Words"
				: dictSummary(installed, DICT_LANGS.size, ui)}{downloading > 0
				? ui(" · {0} downloading", downloading)
				: ""}</span
		>
		<button
			type="button"
			class="set-action"
			onclick={() => (dictManager.open = true)}
			>{ui("Manage dictionaries")}</button
		>
	</div>
</SettingRow>

<style>
	.dict-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 1rem;
	}
	.dict-sum {
		font-size: 0.88rem;
		font-variant-numeric: tabular-nums;
		color: var(--muted);
	}
</style>
