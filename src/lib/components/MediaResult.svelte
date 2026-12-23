<script lang="ts">
	import type { Snippet } from "svelte";
	import { formatDuration } from "$lib/listen";

	interface Props {
		item: { title: string; thumbnail: string; duration: number };
		kind: "row" | "video";
		current?: boolean;
		disabled?: boolean;
		unavailable?: boolean;
		onclick: () => void;
		children: Snippet;
	}
	let {
		item,
		kind,
		current = false,
		disabled = false,
		unavailable = false,
		onclick,
		children
	}: Props = $props();
	let failed = $state("");
</script>

<button
	type="button"
	class={kind}
	class:current
	class:unavailable
	{disabled}
	{onclick}
	aria-current={current ? "true" : undefined}
>
	<span class="thumb">
		{#if item.thumbnail && failed !== item.thumbnail}
			<img
				src={item.thumbnail}
				alt=""
				loading="lazy"
				draggable="false"
				onerror={() => (failed = item.thumbnail)}
			/>
		{/if}
		<span class="play"
			><svg viewBox="0 0 16 16" aria-hidden="true"
				><path fill="currentColor" d="M5 2.7v10.6L13 8z" /></svg
			></span
		>
		{#if item.duration > 0}
			<span class="duration">{formatDuration(item.duration)}</span>
		{/if}
	</span>
	<span class="details">
		<span class="name" dir="auto">{item.title}</span>
		<span class="byline">{@render children()}</span>
	</span>
</button>

<style>
	button {
		display: flex;
		align-items: center;
		gap: clamp(0.7rem, 0.8em, 1.25rem);
		font: inherit;
		font-size: calc(1rem * var(--font-scale, 1));
		padding: 0.6rem;
		width: 100%;
		text-align: left;
		background: transparent;
		border: none;
		border-radius: 0.8rem;
		color: var(--ink);
		cursor: pointer;
		transition: background-color 0.15s;
	}
	button:disabled {
		cursor: default;
	}
	button.unavailable {
		opacity: 0.55;
	}
	button:hover:enabled,
	button:focus-visible {
		background: var(--hover-wash);
	}
	.current .name {
		color: var(--accent);
	}
	.thumb {
		position: relative;
		flex: none;
		width: min(31%, max(7.75rem, 6.2em));
		aspect-ratio: 16/9;
		background: var(--bg-wash);
		border-radius: 0.6rem;
		overflow: hidden;
	}
	img,
	.play {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.play {
		display: grid;
		place-items: center;
		color: white;
		background: rgb(0 0 0 / 0.22);
	}
	.play svg {
		width: min(30%, 2rem);
		height: auto;
	}
	img + .play {
		opacity: 0;
	}
	button:hover:enabled .play,
	button:focus-visible .play {
		opacity: 1;
	}
	.duration {
		position: absolute;
		inset: auto 0.28rem 0.28rem auto;
		padding: 0.12em 0.38em;
		background: rgb(0 0 0 /0.8);
		color: white;
		border-radius: 0.3em;
		font-size: clamp(0.75rem, 0.68em, 1.1rem);
		font-variant-numeric: tabular-nums;
		line-height: 1.22;
	}
	.details {
		display: grid;
		min-width: 0;
		gap: 0.22em;
		overflow-wrap: anywhere;
	}
	.name {
		font-weight: 600;
		line-height: 1.26;
		font-size: 0.94em;
	}
	.byline {
		font-size: max(0.88rem, 0.77em);
		line-height: 1.35;
		color: var(--muted);
	}
	.byline:empty {
		display: none;
	}
	@container (width < 16em) {
		button {
			flex-direction: column;
			align-items: flex-start;
			padding: 0.5rem 0;
		}
		.thumb {
			width: min(100%, max(10rem, 7em));
		}
	}
</style>
