<script lang="ts">
	import { ui } from "$lib/ui.svelte";

	/** Both players follow Video volume. Only listening drills support
	amplification. Preserve the unclamped value across mute/unmute. */
	let {
		volume,
		change,
		max
	}: { volume: number; change: (volume: number) => void; max: 1 | 2 } =
		$props();
	let unmuted = $state(1);
	const level = $derived(Math.min(max, volume));
</script>

<span class="volume">
	<button
		type="button"
		aria-label={level === 0 ? ui("Unmute") : ui("Mute")}
		title={ui("Volume {0}%", Math.round(level * 100))}
		onclick={(e) => {
			e.stopPropagation();
			if (volume > 0) {
				unmuted = volume;
				change(0);
			} else change(unmuted || 1);
		}}
	>
		<svg viewBox="0 0 16 16" aria-hidden="true"
			><path class="fill" d="M2.5 6h2.2L8 3.3v9.4L4.7 10H2.5z" />
			{#if level === 0}
				<path d="M10.5 6.2l3.4 3.6M13.9 6.2l-3.4 3.6" />
			{:else}
				<path d="M10.4 6.1a2.6 2.6 0 0 1 0 3.8" />
				{#if level > 0.6}<path d="M12.2 4.4a5 5 0 0 1 0 7.2" />{/if}
			{/if}</svg
		>
	</button>
	<input
		class="level"
		type="range"
		min="0"
		{max}
		step="0.05"
		value={level}
		aria-label={ui("Volume")}
		aria-valuetext={ui("Volume {0}%", Math.round(level * 100))}
		oninput={(e) => change(Number(e.currentTarget.value))}
		onchange={(e) => e.currentTarget.blur()}
		onclick={(e) => e.stopPropagation()}
	/>
</span>

<style>
	.volume {
		display: inline-flex;
		align-items: center;
		position: relative;
		flex: none;
		font-size: clamp(1rem, var(--control-font), 1.4rem);
	}
	button {
		display: grid;
		place-items: center;
		width: max(2.4rem, 2em);
		aspect-ratio: 1;
		border: none;
		border-radius: 50%;
		padding: 0;
		font: inherit;
		color: var(--muted);
		background: transparent;
		cursor: pointer;
	}
	button:hover,
	button:focus-visible {
		background: var(--hover-wash);
		color: var(--ink);
	}
	svg {
		width: 1.1em;
		height: 1.1em;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.fill {
		fill: currentColor;
		stroke: none;
	}
	.level {
		margin: 0;
		accent-color: var(--accent);
		width: 4.5rem;
		cursor: pointer;
		height: 2.25rem;
	}
	/* In compact players the slider floats above the button. Hovering
	or tabbing to it must not move the scrubber. */
	@container (width < 40rem) {
		.level {
			position: absolute;
			z-index: 2;
			bottom: 100%;
			right: 0;
			background: var(--bg-raised);
			width: min(6.5rem, 45cqw);
			box-sizing: content-box;
			padding: 0 0.7rem;
			border: 1px solid var(--line);
			border-radius: 0.6rem;
			box-shadow: 0 4px 16px rgb(0 0 0 / 0.15);
			visibility: hidden;
		}
		.volume:hover .level,
		.volume:focus-within .level {
			visibility: visible;
		}
	}
</style>
