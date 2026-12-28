<script lang="ts">
	import "../../app.css";
	import { resolve } from "$app/paths";
	import { onDestroy, tick } from "svelte";
	import { activeChat, isSending, selectChat, type ChatId } from "$lib/chat";
	import { annPopWidth, type AnchorRect } from "$lib/annPop";
	import AnnAnswer from "$lib/components/AnnAnswer.svelte";
	import { demoCard } from "$lib/demo-replies";
	import { createDemo, askDemo, setDraft, stopDemo } from "$lib/demo-workspace";

	let demo = $state(createDemo());
	const chat = $derived(activeChat(demo.state));
	const session = $derived(demo.sessions.find((s) => s.id === chat.id)!);
	const lesson = $derived(session.lesson);
	const busy = $derived(isSending(demo.state, chat.id));
	const turns = $derived(chat.messages.filter((m) => m.role === "user"));
	const suggestions = $derived(
		lesson.suggestions.filter(
			(turn) => !turns.some((m) => m.content === turn.question)
		)
	);
	onDestroy(() => stopDemo(demo.state));

	let active = $state.raw<{
		word: string;
		button: HTMLButtonElement;
		rect: AnchorRect;
	} | null>(null);
	// Announce only completed replies. Token-by-token live updates also
	// read every new word-card control aloud.
	let announcement = $state("");
	let thread: HTMLElement;
	let title: HTMLHeadingElement;
	let composer: HTMLInputElement;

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

	function switchChat(id: ChatId) {
		active = null;
		selectChat(demo.state, id);
		announcement = isSending(demo.state, id)
			? lesson.name + " is replying."
			: lesson.title;
		title.scrollIntoView({ block: "nearest" });
	}

	async function ask(suggestion?: string) {
		const question = suggestion ?? session.draft.trim();
		if (busy || !question) return;
		active = null;
		const origin = chat.id;
		announcement = lesson.name + " is replying.";
		if (!suggestion) setDraft(session, "");
		const reply = askDemo(demo, question);
		await tick();
		if (chat.id === origin) {
			const latest = thread.lastElementChild as HTMLElement;
			if (suggestion) latest.focus({ preventScroll: true });
			else composer.focus({ preventScroll: true });
			latest.scrollIntoView({ block: "nearest" });
		}
		await reply;
		if (chat.id === origin && chat.messages.at(-1)?.role === "assistant")
			announcement = chat.messages.at(-1)?.content ?? "";
	}

	function reset() {
		active = null;
		stopDemo(demo.state);
		for (const item of demo.sessions) setDraft(item, "");
		demo = createDemo();
		announcement = "";
		title.focus();
	}
</script>

<svelte:head>
	<title>{lesson.title} · Ccez LLM demo</title>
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
		<div class="switcher">
			<div role="group" aria-label="Conversations">
				{#each demo.sessions as item (item.id)}
					<button
						aria-pressed={item.id === chat.id}
						onclick={() => switchChat(item.id)}
					>
						{item.lesson.name}{isSending(demo.state, item.id) ? "…" : ""}
					</button>
				{/each}
			</div>
			<button class="restart" onclick={reset}>Start over</button>
		</div>
		<h1 tabindex="-1" bind:this={title}>{lesson.title}</h1>
		<p class="hint">
			Choose an underlined word to see its meaning and grammar. Star it to add a
			note.
		</p>

		<div class="screen-reader-only" role="status" aria-atomic="true">
			{announcement}
		</div>

		<section
			aria-label="{lesson.name} conversation"
			aria-busy={busy}
			bind:this={thread}
		>
			{#each turns as turn, n (turn.id)}
				{@const answer = chat.messages[n * 2 + 1]?.content ?? ""}
				{@const [lead, french] = answer.split("\n")}
				<article tabindex="-1">
					<p class="question">{turn.content}</p>
					<p>
						{lead || "…"}
						{#if french}
							<strong lang="fr" class:example={n > 0}>
								{#each french.split(/(\p{L}+)/u) as piece, i (i)}{#if demoCard(piece)}{@render wordButton(
											piece,
											`word-${n}-${i}`
										)}{:else}{piece}{/if}{/each}
							</strong>
						{/if}
					</p>
				</article>
			{/each}
		</section>

		{#if Object.keys(session.notes).length}
			<div class="saved">
				<h2>Saved in this demo</h2>
				{#each Object.entries(session.notes) as [word, note] (word)}
					<div class="note">
						{@render wordButton(word, `saved-${word}`)}
						<input
							aria-label="Note for {word}"
							placeholder="Add a note"
							value={note}
							oninput={(event) =>
								(session.notes[word] = event.currentTarget.value)}
						/>
					</div>
				{/each}
			</div>
		{/if}

		<div class="suggestions">
			<h2>Ask a follow-up</h2>
			{#each suggestions as turn (turn.question)}
				<button class="send" disabled={busy} onclick={() => ask(turn.question)}>
					{turn.question}
					<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
						<path d="M4 12h16m-7-7 7 7-7 7" />
					</svg>
				</button>
			{/each}
		</div>

		<form
			onsubmit={(event) => {
				event.preventDefault();
				void ask();
			}}
		>
			<input
				aria-label="Message"
				bind:this={composer}
				aria-describedby="draft-hint"
				placeholder={lesson.hint}
				autocomplete="off"
				value={session.draft}
				oninput={(event) => setDraft(session, event.currentTarget.value)}
			/>
			<button disabled={busy || !session.draft.trim()}
				>{busy ? "Replying…" : "Send"}</button
			>
		</form>
		<p id="draft-hint" class="meta">
			Switch chats during a reply. Drafts stay in this tab until you send them
			or start over.
		</p>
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
				starred={word in session.notes}
				onToggleStar={() => {
					if (word in session.notes) {
						delete session.notes[word];
						if (active?.button.closest(".saved")) active = null;
					} else session.notes[word] = "";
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
	.switcher,
	.note,
	form {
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
		margin: clamp(0.75rem, 3vh, 2rem) auto 0;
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
	.demo :is(a, button, input, article, h1):focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: 3px;
	}
	.demo :is(a, button, input, article) {
		scroll-margin-block-start: 5rem;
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
		display: grid;
		margin-bottom: 1.5rem;
		gap: 0.6rem;
	}
	.switcher {
		flex-wrap: wrap;
		position: sticky;
		top: 0;
		background: var(--bg);
		z-index: 1;
		justify-content: space-between;
		padding: 0.75rem 0;
		gap: 0.5rem;
	}
	.switcher div {
		flex-wrap: wrap;
		background: var(--bg-wash);
		border-radius: 1.5rem;
		padding: 0.2rem;
		display: flex;
	}
	.switcher div button {
		border-radius: 1.5rem;
		font-size: 0.925rem;
		padding: 0.4rem 0.9rem;
	}
	.switcher button[aria-pressed="true"] {
		background: var(--bg);
		box-shadow: 0 1px 4px rgb(0 0 0 / 12%);
		font-weight: 600;
	}
	.restart {
		font-size: 0.925rem;
	}
	h1 {
		scroll-margin-top: 5rem;
	}
	input {
		font: inherit;
		color: inherit;
		background: transparent;
		min-width: 0;
		flex: 1;
		border: none;
		padding: 0.5rem;
	}
	input::placeholder {
		color: var(--muted);
	}
	.note {
		gap: 1rem;
	}
	.note input {
		border-bottom: 1px solid var(--line);
	}
	form {
		margin: 1rem 0 0.5rem;
		border: 1px solid var(--line);
		border-radius: 1rem;
		gap: 0.5rem;
		padding: 0.35rem 0.5rem;
	}
	form button {
		color: color-mix(in srgb, var(--accent) 73%, var(--ink));
		padding: 0.5rem;
		font-weight: 600;
	}
	button:disabled {
		opacity: 0.55;
		cursor: default;
	}
	@media (max-width: 23rem) {
		.switcher {
			position: static;
		}
		form {
			flex-wrap: wrap;
		}
		form input {
			flex-basis: 8rem;
		}
		form button {
			margin-inline-start: auto;
		}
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
