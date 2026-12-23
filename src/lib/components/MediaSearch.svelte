<script lang="ts">
	import { ui } from "$lib/ui.svelte";
	import ActionIcon from "./ActionIcon.svelte";

	interface Props {
		label: string;
		placeholder: string;
		query: string;
		change: (value: string) => void;
		search: () => void;
		input?: HTMLInputElement | null;
	}
	let {
		label,
		placeholder,
		query,
		change,
		search,
		input = $bindable(null)
	}: Props = $props();

	function clear() {
		change("");
		input?.focus();
	}
</script>

<div class="media-search">
	<ActionIcon kind="search" />
	<input
		bind:this={input}
		type="search"
		aria-label={label}
		{placeholder}
		value={query}
		oninput={(event) => change(event.currentTarget.value)}
		onkeydown={(event) => {
			if (event.key === "Enter" && !event.isComposing) {
				event.preventDefault();
				search();
			} else if (event.key === "Escape" && query) {
				event.preventDefault();
				event.stopPropagation();
				clear();
			}
		}}
	/>
	{#if query}
		<button
			type="button"
			aria-label={ui("Clear search")}
			title={ui("Clear (Esc)")}
			onclick={clear}><ActionIcon kind="close" /></button
		>
	{/if}
</div>

<style>
	.media-search {
		display: flex;
		align-items: center;
		flex: 1;
		min-width: 0;
		font-size: var(--control-font);
		gap: 0.55em;
		min-height: max(3rem, 2.8em);
		padding: 0 0.35rem 0 0.85em;
		border-radius: 0.85rem;
		border: 1px solid var(--line);
		background: var(--bg-raised);
		color: var(--muted);
		transition: border-color 0.15s;
	}
	.media-search:focus-within {
		border-color: var(--accent);
	}
	.media-search :global(.action-glyph) {
		height: 1em;
		flex: none;
	}
	input {
		color: var(--ink);
		flex: 1;
		min-width: 0;
		align-self: stretch;
		background: transparent;
		outline: none;
		border: none;
		padding: 0;
		font: inherit;
	}
	input:placeholder-shown {
		text-overflow: ellipsis;
	}
	input::placeholder {
		color: var(--muted);
		opacity: 1;
	}
	input::-webkit-search-cancel-button {
		appearance: none;
		-webkit-appearance: none;
	}
	button {
		display: grid;
		place-items: center;
		color: inherit;
		background: transparent;
		font: inherit;
		cursor: pointer;
		border: none;
		border-radius: 50%;
		width: max(2.25rem, 1.8em);
		aspect-ratio: 1;
	}
	button:hover {
		background: var(--hover-wash);
		color: var(--ink);
	}
</style>
