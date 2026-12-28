<script lang="ts">
	import "../../app.css";
	import { resolve } from "$app/paths";
	import { tick } from "svelte";
	import { SvelteSet } from "svelte/reactivity";
	import { annPopWidth, type AnchorRect } from "$lib/annPop";
	import AnnAnswer from "$lib/components/AnnAnswer.svelte";
	import { demoCard, followUps, order } from "$lib/demo-replies";

	// This route never boots the chat workspace. Even the starred words
	// live only for the lifetime of this walkthrough.
	let turns = $state<(typeof order)[]>([order]);
	const saved = new SvelteSet<string>();
	let active = $state.raw<{
		word: string;
		button: HTMLButtonElement;
		rect: AnchorRect;
	} | null>(null);
	let thread: HTMLElement;
	let title: HTMLHeadingElement;

	async function openWord(
		word: string,
		button: HTMLButtonElement,
		keyboard: boolean
	) {
		const { top, bottom, left, right } = button.getBoundingClientRect();
		active =
			active?.button === button
				? null
				: {
						word,
						button,
						rect: { top, bottom, left, right }
					};
		if (active && keyboard) {
			await tick();
			document
				.querySelector<HTMLButtonElement>(".ann-answer-star")
				?.focus({ preventScroll: true });
		}
	}

	function dismiss(event: Event) {
		if (
			event.target instanceof Element &&
			!event.target.closest(".ann-answer, .word")
		)
			active = null;
	}

	function escape(event: KeyboardEvent) {
		if (event.code !== "Escape" || !active) return;
		active.button.focus({ preventScroll: true });
		active = null;
	}

	async function ask(turn: typeof order) {
		active = null;
		turns.push(turn);
		await tick();
		const latest = thread.lastElementChild as HTMLElement;
		latest.focus({ preventScroll: true });
		latest.scrollIntoView({ block: "nearest" });
	}

	function reset() {
		active = null;
		saved.clear();
		turns = [order];
		title.focus();
	}
</script>

<svelte:head>
	<title>At a French café · Ccez LLM demo</title>
</svelte:head>

<svelte:window
	onpointerdown={dismiss}
	onfocusin={dismiss}
	onkeydown={escape}
	onresize={() => (active = null)}
/>

{#snippet wordButton(word: string, id: string)}
	<button
		class="word"
		{id}
		aria-label="Word card for {word}"
		aria-haspopup="dialog"
		aria-expanded={active?.button.id === id}
		onclick={(event) => openWord(word, event.currentTarget, event.detail === 0)}
		>{word}</button
	>
{/snippet}

<div class="demo" onscroll={() => (active = null)}>
	<header>
		<span class="brand"
			><img alt="" src="/logo.svg" width="38" height="38" />Ccez LLM</span
		>
		<nav>
			<a href="https://github.com/chris-straka/ccez-llm">GitHub</a>
			<a href={resolve("/")} data-sveltekit-reload>Open app</a>
		</nav>
	</header>

	<main>
		<p class="meta">Scripted demo · No API key needed</p>
		<h1 tabindex="-1" bind:this={title}>At a French café</h1>
		<p class="hint">
			Choose an underlined word to see its meaning and grammar.
		</p>

		<section
			aria-label="Café conversation"
			aria-live="polite"
			bind:this={thread}
		>
			{#each turns as turn, n (turn.question)}
				<article tabindex="-1">
					<p class="question">{turn.question}</p>
					<p>
						{turn.lead}
						<strong lang="fr" class:example={n > 0}>
							{#each turn.french.split(/(\p{L}+)/u) as piece, i (i)}{#if demoCard(piece)}{@render wordButton(
										piece,
										`word-${n}-${i}`
									)}{:else}{piece}{/if}{/each}
						</strong>
					</p>
				</article>
			{/each}
		</section>

		{#if turns.length <= followUps.length}
			<div class="suggestions">
				<h2>Ask a follow-up</h2>
				{#each followUps as turn (turn.question)}
					{#if !turns.some((sent) => sent.question === turn.question)}
						<button class="send" onclick={() => ask(turn)}>
							{turn.question}
							<svg
								viewBox="0 0 24 24"
								width="20"
								height="20"
								aria-hidden="true"
							>
								<path d="M4 12h16m-7-7 7 7-7 7" />
							</svg>
						</button>
					{/if}
				{/each}
			</div>
		{/if}

		{#if saved.size}
			<div class="saved">
				<h2>Saved in this demo</h2>
				{#each saved as word (word)}
					{@render wordButton(word, `saved-${word}`)}
				{/each}
			</div>
		{/if}

		{#if turns.length > 1 || saved.size}
			<button class="restart" onclick={reset}>Start over</button>
		{/if}
	</main>

	{#if active}
		{@const { word, rect } = active}
		{@const card = demoCard(word)}
		{#if card}
			<AnnAnswer
				answer={card.meaning}
				wordCard={card}
				quote={word}
				anchor={rect}
				clearTop={rect.top}
				pointX={(rect.left + rect.right) / 2}
				maxWidth={annPopWidth({
					chatWidthRem: 38,
					viewportWidth: window.innerWidth
				})}
				gap={6}
				closing={false}
				badgeId={active.button.id}
				starred={saved.has(word)}
				onToggleStar={() => {
					if (saved.has(word)) {
						saved.delete(word);
						if (active?.button.closest(".saved")) active = null;
					} else saved.add(word);
				}}
			/>
		{/if}
	{/if}
</div>

<style>
	.demo {
		height: 100dvh;
		overflow: auto;
		box-sizing: border-box;
		background: var(--bg);
		color: var(--ink);
		font:
			1rem/1.5 -apple-system,
			BlinkMacSystemFont,
			"Segoe UI",
			sans-serif;
		padding: env(safe-area-inset-top) max(1.25rem, env(safe-area-inset-right))
			calc(3rem + env(safe-area-inset-bottom))
			max(1.25rem, env(safe-area-inset-left));
	}
	header,
	.brand,
	nav,
	.send,
	.saved {
		display: flex;
		align-items: center;
	}
	header {
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
		max-width: 64rem;
		margin: auto;
		padding: 1rem 0;
	}
	.brand {
		gap: 0.35rem;
		font-weight: 650;
		letter-spacing: -0.025em;
		margin-left: -4px;
	}
	nav {
		gap: 1.25rem;
		font-size: 0.925rem;
	}
	a,
	.restart {
		color: inherit;
		text-decoration: none;
	}
	a:hover,
	.restart:hover {
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	main {
		max-width: 38rem;
		margin: clamp(1.5rem, 6vh, 5rem) auto 0;
		overflow-wrap: anywhere;
	}
	p,
	h1,
	h2 {
		margin: 0;
	}
	.meta,
	.hint,
	h2,
	.restart {
		color: var(--muted);
	}
	.meta,
	h2 {
		font-size: 0.9rem;
		font-weight: 500;
	}
	h1 {
		margin: 0.35rem 0 0.5rem;
		letter-spacing: -0.04em;
		font-size: clamp(2rem, 4vw, 2.5rem);
		line-height: 1.15;
		font-weight: 650;
	}
	h1:focus,
	article:focus {
		outline: none;
	}
	section {
		margin: 2rem 0;
		border-top: 1px solid var(--line-soft);
	}
	article {
		padding-top: 2rem;
		font-size: 1.125rem;
		line-height: 1.7;
		scroll-margin-bottom: 2rem;
	}
	.example {
		display: block;
		margin-top: 0.5rem;
	}
	.question {
		width: fit-content;
		max-width: 85%;
		margin: 0 0 1.5rem auto;
		border-radius: 1.35rem;
		padding: 0.65rem 1.15rem;
		background: var(--bg-wash);
		color: var(--own-pink);
		line-height: 1.45;
	}
	button {
		font: inherit;
		color: inherit;
		background: none;
		border: 0;
		cursor: pointer;
		padding: 0;
	}
	.word {
		text-decoration: underline var(--rep-ink0) 0.1em;
		text-underline-offset: 0.18em;
		border-radius: 0.2em;
	}
	.word:hover,
	.word[aria-expanded="true"] {
		background: var(--sel-tint);
	}
	.suggestions {
		display: grid;
		gap: 0.6rem;
	}
	.send {
		justify-content: space-between;
		gap: 1rem;
		padding: 0.8rem 1rem;
		border: 1px solid var(--line);
		border-radius: 0.95rem;
		text-align: start;
	}
	.send:hover {
		background: var(--hl);
		border-color: var(--accent);
	}
	svg {
		flex: none;
		stroke: var(--accent);
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
		fill: none;
	}
	.saved {
		margin-top: 1.5rem;
		gap: 0.75rem;
		flex-wrap: wrap;
	}
	.restart {
		margin-top: 1.5rem;
		font-size: 0.925rem;
	}
	@media (prefers-reduced-motion: no-preference) {
		article {
			animation: appear 220ms ease-out;
		}
		@keyframes appear {
			from {
				opacity: 0;
			}
			to {
				opacity: 1;
			}
		}
	}
</style>
