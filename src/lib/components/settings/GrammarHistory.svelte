<script lang="ts">
	import {
		grammarHistory,
		onGrammarChange,
		setGrammarHidden,
		type HistoryRow
	} from "$lib/grammarHistory";
	import { replyLanguageFor } from "$lib/languages";

	let open = $state(false);
	let rows = $state.raw<HistoryRow[]>([]);
	let language = $state("");
	let error = $state("");
	const languages = $derived([...new Set(rows.map((r) => r.lang))]);
	const entries = $derived(rows.filter((r) => r.lang === language));
	const dates = new Intl.DateTimeFormat(undefined, {
		day: "numeric",
		month: "short"
	});

	function refresh() {
		rows = grammarHistory();
		if (!languages.includes(language)) language = languages[0] ?? "";
	}
	$effect(() => {
		if (!open) return;
		const stop = onGrammarChange(refresh);
		return stop;
	});

	function toggle(row: HistoryRow) {
		error = "";
		try {
			setGrammarHidden(row.lang, row.pattern, !row.hidden);
		} catch {
			error = "Couldn’t save this change.";
		}
	}
</script>

<details
	bind:open
	ontoggle={(event) => {
		if (event.currentTarget.open) refresh();
	}}
>
	<summary>Practice history</summary>
	{#if open}
		{#if !rows.length}
			<p>No grammar history in the last 60 days.</p>
		{:else}
			<div class="tools">
				<select aria-label="Practice language" bind:value={language}>
					{#each languages as code (code)}
						<option value={code}>{replyLanguageFor(code)?.name ?? code}</option>
					{/each}
				</select>
				<span>Last 60 days</span>
			</div>
			{#if error}<p role="alert">{error}</p>{/if}
			<ul>
				{#each entries as row (row.lang + ":" + row.pattern)}
					<li class:hidden-rule={row.hidden}>
						<div>
							<strong>{row.pattern}</strong>
							<div class="evidence">
								{#if row.hidden}<span>Hidden</span>
								{:else if row.score === 0}<span>Out of rotation</span>
								{:else if row.score > 1}<span>Higher priority</span>{/if}
								{#if row.interest}<span
										>Study interest · {dates.format(row.interest)}</span
									>{/if}
								{#if row.mistake}<span
										>Correction · {dates.format(row.mistake)}</span
									>{/if}
								{#if row.correct}<span class="correct"
										>Used correctly · {dates.format(row.correct)}</span
									>{/if}
								{#if row.exposed}<span
										>In a reply · {dates.format(row.exposed)}</span
									>{/if}
								{#if !row.interest && !row.mistake && !row.correct && row.at}<span
										>Imported · {dates.format(row.at)}</span
									>{/if}
							</div>
						</div>
						{#if row.hidden || row.score > 0}
							<button
								type="button"
								aria-label={(row.hidden ? "Restore " : "Hide ") + row.pattern}
								onclick={() => toggle(row)}
								>{row.hidden ? "Restore" : "Hide"}</button
							>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	{/if}
</details>

<style>
	details {
		border-top: 1px solid var(--line-soft);
		color: var(--strong);
		font-size: 0.94rem;
		line-height: 1.35;
	}
	summary {
		cursor: pointer;
		font-weight: 550;
		padding: 0.85rem 0 0.35rem;
		color: var(--focus);
	}
	p,
	.tools,
	.evidence {
		font-size: 0.82rem;
		color: var(--muted);
	}
	.tools,
	li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.55rem;
		flex-wrap: wrap;
	}
	.tools {
		margin: 0.5rem 0 0.75rem;
	}
	.tools select {
		width: auto;
		max-width: 100%;
		margin: 0;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		padding: 0.8rem 0;
		border-top: 1px solid var(--line-soft);
	}
	li > div {
		min-width: 0;
		flex: 1 1 10rem;
		overflow-wrap: anywhere;
	}
	strong {
		display: block;
		font-weight: 550;
	}
	strong::first-letter {
		text-transform: uppercase;
	}
	.hidden-rule strong {
		color: var(--muted);
	}
	.evidence {
		margin-top: 0.25rem;
		display: grid;
		gap: 0.1rem;
	}
	.correct {
		color: var(--focus);
	}
</style>
