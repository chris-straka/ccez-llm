<!-- The dialog owns DOM focus. The search controller owns the query and results. -->
<script lang="ts">
	import { onMount } from "svelte";
	import { ui } from "$lib/ui.svelte";
	// An expression: the quoted "phrase" can't sit in a quoted attribute.
	const PLACEHOLDER = 'Search chats · "phrase" from:me in:notes';
	import ActionIcon from "./ActionIcon.svelte";
	import { isImeKey } from "$lib/editContext";
	import type { SearchHit } from "$lib/chatSearch";
	import type { PaletteState } from "$lib/palette";
	import Modal from "./Modal.svelte";
	import SearchResults from "./SearchResults.svelte";

	export interface SearchPaletteActions {
		query: (text: string) => void;
		hover: (cursor: number) => void;
		close: () => void;
		move: (delta: 1 | -1) => void;
		enter: (hit: SearchHit) => void;
	}

	interface Props {
		palette: Readonly<PaletteState>;
		actions: SearchPaletteActions;
		/** Chat header text for grouped hits. */
		chatTitle: (chatId: string) => string;
	}

	let { palette, actions, chatTitle }: Props = $props();
	let inputEl: HTMLInputElement;
	let resultsEl: HTMLElement | undefined = $state();

	onMount(() => {
		const frame = requestAnimationFrame(() => inputEl.focus());
		return () => cancelAnimationFrame(frame);
	});

	function focusHit() {
		resultsEl
			?.querySelectorAll<HTMLButtonElement>(".search-hit")
			[palette.cursor]?.focus();
	}

	/** First Escape moves from the field to the highlighted hit.
	 * Another Escape (or an empty result list) closes the dialog. */
	export function focusResultsFromInput(): boolean {
		if (document.activeElement !== inputEl || !palette.hits.length)
			return false;
		focusHit();
		return true;
	}

	function inputKey(event: KeyboardEvent): void {
		if (isImeKey(event)) return;
		if (event.key === "ArrowDown") {
			event.preventDefault();
			actions.move(1);
		} else if (event.key === "ArrowUp") {
			event.preventDefault();
			actions.move(-1);
		} else if (event.key === "Enter") {
			event.preventDefault();
			const hit = palette.hits[palette.cursor];
			if (hit) actions.enter(hit);
		}
	}

	function hitKey(event: KeyboardEvent): void {
		if (event.key === "j" || event.key === "ArrowDown") {
			event.preventDefault();
			actions.move(1);
			focusHit();
		} else if (event.key === "k" || event.key === "ArrowUp") {
			event.preventDefault();
			actions.move(-1);
			focusHit();
		}
	}

	function veilClick(event: MouseEvent): void {
		if (event.target !== event.currentTarget) return;
		actions.close();
	}
</script>

<Modal
	label={ui("Search chats")}
	cardClass="search-palette"
	fadeScroll
	onVeilClick={veilClick}
>
	<div class="modal-head">
		<input
			type="search"
			class="search-input"
			bind:this={inputEl}
			value={palette.query}
			oninput={(event) => actions.query(event.currentTarget.value)}
			placeholder={ui(PLACEHOLDER)}
			aria-label={ui("Search chats and annotations")}
			inputmode="search"
			enterkeyhint="search"
			autocomplete="off"
			onkeydown={inputKey}
		/>
		<button
			type="button"
			aria-label={ui("Close search")}
			title={ui("Close (Esc)")}
			onclick={actions.close}
		>
			<ActionIcon kind="close" />
		</button>
	</div>
	<SearchResults
		hits={palette.hits}
		cursor={palette.cursor}
		busy={palette.busy}
		query={palette.query}
		{chatTitle}
		bind:resultsEl
		onPick={actions.enter}
		onHover={actions.hover}
		onHitKey={hitKey}
	/>
</Modal>

<style>
	/* Dialog head row (copied from the page sheet while the inspect
	dialog still renders paged — Svelte scoping binds each stylesheet
	to its own markup; the paged copy drops when the last head user
	moves through `Modal.svelte`). */
	.modal-head {
		display: flex;
		align-items: center;
		gap: 1rem;
		margin-bottom: 0.35rem;
	}
	.modal-head button {
		margin-left: auto;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-size: 1.1rem;
		line-height: 1;
		border: 1px solid #c7c7cc;
		border-color: var(--line);
		border-radius: 8px;
		background: none;
		cursor: pointer;
		padding: 0.15rem 0.55rem;
		color: #3a3a3c;
		color: var(--focus);
		transition:
			border-color 0.15s ease,
			background-color 0.15s ease,
			color 0.15s ease;
	}
	.modal-head button:hover {
		border-color: #1c1c1e;
		border-color: var(--strong);
	}
	:global(html[data-theme="dark"]) .modal-head button:hover {
		color: #f2f2f7;
		color: var(--ink);
	}
	.modal-head button:hover {
		border-color: #1c1c1e;
		border-color: var(--strong);
	}
	.search-input:focus-visible {
		outline: 2px solid #3a3a3c;
		outline-color: var(--focus);
		outline-offset: 1px;
	}
	.search-input {
		flex: 1;
		min-width: 0;
		font: inherit;
		font-size: 0.95rem;
		padding: 0.5rem 0.7rem;
		border: 1px solid #c7c7cc;
		border: 1px solid var(--line);
		border-radius: 8px;
		background: #fff;
		background: var(--field);
		color: inherit;
	}
	/* Close is a geometric X sized to the button's text: a text ×
	sits low on its font bearings. */
	.modal-head button :global(.action-glyph) {
		height: 0.8em;
	}
	/* Phones track the text size (capped to the screen width): the
	field and the hit list below read at giant sizes too. */
	:global(.app[data-android]) .modal-head {
		font-size: min(calc(1rem * var(--font-scale, 1)), 6.5vw);
	}
	:global(.app[data-android]) .search-input {
		font-size: inherit;
	}
	:global(.app[data-android]) .modal-head button {
		font-size: 1.1em;
		min-width: 2.75rem;
		min-height: 2.75rem;
	}
</style>
