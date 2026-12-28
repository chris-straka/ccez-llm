<!-- On a fresh chat the language menus sit below the greeting. They
move to the top of the thread when News or Listen opens. -->
<script lang="ts">
	import { ui } from "$lib/ui.svelte";
	import type { Snippet } from "svelte";
	import { fade } from "svelte/transition";
	import { music } from "$lib/music.svelte";
	import { resolve } from "$app/paths";
	import { tauriBackendAvailable } from "$lib/secrets";

	interface Props {
		mock: boolean;
		newsMode: boolean;
		children: Snippet;
	}

	let { mock, newsMode, children }: Props = $props();

	let root = $state<HTMLDivElement | null>(null);
	const reduceMotion =
		typeof matchMedia === "function" &&
		matchMedia("(prefers-reduced-motion: reduce)").matches;

	// Entering or leaving news/listen moves the pills between the
	// centered greeting and the top rail: glide them there (measure
	// before the change, then play the difference back to zero) so
	// the panel's arrival never reads as a jump.
	let pillsTop: number | null = null;
	const pills = (): Element | null =>
		root?.querySelector(".lang-menus") ?? root?.firstElementChild ?? null;
	$effect.pre(() => {
		void newsMode;
		pillsTop = pills()?.getBoundingClientRect().top ?? null;
	});
	$effect(() => {
		void newsMode;
		const before = pillsTop;
		const after = pills()?.getBoundingClientRect().top;
		if (!root || before === null || after === undefined) return;
		const dy = before - after;
		if (Math.abs(dy) < 2 || typeof root.animate !== "function") return;
		// Reduce Motion: the same change as a short fade, nothing moves.
		root.animate(
			reduceMotion
				? [{ opacity: 0.35 }, { opacity: 1 }]
				: [{ transform: `translateY(${dy}px)` }, { transform: "none" }],
			{
				duration: reduceMotion ? 220 : 340,
				easing: "cubic-bezier(0.2, 0.8, 0.2, 1)"
			}
		);
	});
</script>

<div
	class="empty-state"
	class:news-mode={newsMode}
	class:under-music={music.song !== null}
	bind:this={root}
>
	{#if !newsMode}
		<h1
			class="hero"
			dir="auto"
			in:fade={{
				duration: 220,
				delay: reduceMotion ? 0 : 120
			}}
		>
			{ui("What can I do for you?")}
		</h1>
	{/if}
	{#if mock}
		<p class="mock-note"><strong>{ui("Mock provider active.")}</strong></p>
	{/if}
	{@render children()}
	{#if !newsMode && !mock && import.meta.env.MODE !== "demo" && !tauriBackendAvailable()}
		<a class="demo-link" href={resolve("/demo")} data-sveltekit-reload>
			Try the demo without an API key
		</a>
	{/if}
</div>

<style>
	/* Shared column width (hero, sending status): the status keeps
	its global pairing paged; the hero carries its own. */
	.empty-state {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 1.25rem;
		padding: 1rem 0;
		align-self: center;
		width: 100%;
		max-width: min(100%, calc(var(--chat-width, 36) * 1rem));
		box-sizing: border-box;
	}
	/* Shrink the wrapper on short screens so its contents overflow
	downward into the thread scroller, never above its origin. */
	.empty-state:not(.news-mode) {
		min-height: 0;
	}
	/* News mode drops the greeting, so the pill rail becomes first
	content: stand it off the drag strip like the first article
	(browser strip, shell strip taller by its padding). */
	.empty-state.news-mode {
		margin-top: 1.75rem;
		padding-inline: 0.5rem;
		gap: 0.6rem;
		/* Headlines browse wider than a chat column reads: up to three
		cards across on a laptop, never narrower than the chat. */
		max-width: min(100%, max(calc(var(--chat-width, 36) * 1rem), 68rem));
	}
	:global(.app[data-titlebar="overlay"]) .empty-state.news-mode {
		margin-top: calc(1.75rem + 1.15rem);
	}
	/* The music bar sits over the top: the rail starts under it. */
	.empty-state.news-mode.under-music {
		margin-top: calc(1.75rem + 3.5rem);
	}
	/* The session has its own Back button. On short or narrow screens,
	reserve the space for the article and its Start action. */
	@media (max-width: 720px), (max-height: 720px) {
		.news-mode:has(:global(.news-panel.is-staged)) :global(.lang-menus) {
			display: none;
		}
	}
	.hero {
		margin: 0;
		text-align: center;
		text-wrap: balance;
		font-size: clamp(1.65rem, 1.5rem + 0.5vw, 2rem);
		line-height: 1.2;
		font-weight: 600;
		letter-spacing: -0.025em;
		/* Welcome text is chrome, not content: never selectable. */
		user-select: none;
		-webkit-user-select: none;
		cursor: default;
	}
	.demo-link {
		font-size: 0.9rem;
		color: var(--muted);
		text-underline-offset: 0.2em;
	}
	.demo-link:hover,
	.demo-link:focus-visible {
		color: var(--ink);
	}
	.mock-note {
		margin: 0;
		color: #6e6e73;
		color: var(--muted);
		font-size: 0.85rem;
	}
</style>
