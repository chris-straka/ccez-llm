<!-- Reply-language pills: a hover preview of an empty chat shows the
same pills, inert: they preview the empty state, but every tap belongs
to the active chat — hovering away restores it. Rendered under the
hero on every platform; an open pill escapes as a fitted fixed
sheet dropping under its pill. The page owns the open menu, the
sheet anchor, the active code, and every behavior; this component
owns the row markup and its surfaces. -->
<script lang="ts">
	import { ui } from "$lib/ui.svelte";
	import type { Snippet } from "svelte";
	import ActionIcon from "./ActionIcon.svelte";
	import {
		LANGUAGE_MENUS,
		menuSections,
		quickKeyFor,
		type LanguageMenu,
		type ReplyLanguage
	} from "$lib/languages";
	import { tauriBackendAvailable } from "$lib/secrets";
	import { currentPlatform } from "$lib/platform";

	/** Page-owned language-menu behaviors. */
	export interface LangMenusActions {
		toggle: (id: LanguageMenu["id"], el: HTMLElement) => void;
		pick: (lang: ReplyLanguage) => void;
		/** Pointer resting on a language: warm its headlines. */
		hover?: (lang: ReplyLanguage) => void;
	}

	interface Props {
		openId: LanguageMenu["id"] | null;
		anchor: {
			left: number;
			maxH: number;
			top: number;
		} | null;
		activeCode: string | null;
		/** Language the typed letters landed on (Enter picks it). */
		highlightCode?: string | null;
		previewing: boolean;
		actions: LangMenusActions;
		/** Available activities follow the language choices. */
		trailing?: Snippet | undefined;
	}

	let {
		openId,
		anchor,
		activeCode,
		highlightCode = null,
		previewing,
		actions,
		trailing
	}: Props = $props();
	// Wrap two menus together so a longer name never strands the last one.
	const pairs = [LANGUAGE_MENUS.slice(0, 2), LANGUAGE_MENUS.slice(2)];
	let root: HTMLElement | undefined = $state();
	// Typed matches scroll into view inside the sheet (never the page).
	$effect(() => {
		const code = highlightCode;
		if (!code || !root) return;
		root
			.querySelector<HTMLElement>(
				`.lang-list [data-lang="${CSS.escape(code)}"]`
			)
			?.scrollIntoView({ block: "nearest" });
	});
</script>

<div
	class="lang-menus"
	aria-label={ui("Reply language")}
	inert={previewing}
	bind:this={root}
>
	<div class="regions">
		{#each pairs as pair (pair)}
			<div class="region-pair">
				{#each pair as menu (menu.id)}
					{@const sections = menuSections(menu)}
					{@const selected = menu.languages.find(
						(lang) => lang.code === activeCode
					)}
					<div class="lang-menu">
						<button
							type="button"
							aria-haspopup="menu"
							class:current={!!selected}
							aria-expanded={openId === menu.id}
							title={ui("Reply language · {0}", ui(menu.label))}
							onclick={(e) => actions.toggle(menu.id, e.currentTarget)}
						>
							{ui(selected?.name ?? menu.label)}
							<ActionIcon kind="fold" />
						</button>
						{#if openId === menu.id}
							<!-- Keep the list outside the thread's scroll clip. -->
							<div
								class="lang-list"
								class:lang-list-fixed={anchor !== null}
								class:lang-list-drop={anchor !== null}
								role="menu"
								style={anchor
									? `--menu-left: ${anchor.left}px; max-height: ${anchor.maxH}px; top: ${anchor.top}px;`
									: undefined}
							>
								<!-- Repeat a number key to clear a keyed language. -->
								{#each [sections.top, sections.rest] as group, g (g)}
									{#if g === 1 && sections.top.length > 0 && group.length > 0}
										<span class="lang-sep" role="separator"></span>
									{/if}
									{#each group as lang (lang.code)}
										{@const quickKey = quickKeyFor(
											lang.code,
											currentPlatform().isMac
										)}
										<button
											type="button"
											role="menuitem"
											class:selected={activeCode === lang.code}
											aria-current={activeCode === lang.code
												? "true"
												: undefined}
											class:typed={highlightCode === lang.code}
											data-lang={lang.code}
											title={quickKey && tauriBackendAvailable()
												? `${ui(lang.name)} (${quickKey})`
												: ui(lang.name)}
											onclick={() => actions.pick(lang)}
											onpointerenter={() => actions.hover?.(lang)}
											onfocus={() => actions.hover?.(lang)}
										>
											<span class="badge" aria-hidden="true">{lang.badge}</span>
											{ui(lang.name)}
											{#if activeCode === lang.code}
												<ActionIcon kind="check" />
											{/if}
										</button>
									{/each}
								{/each}
							</div>
						{/if}
					</div>
				{/each}
			</div>
		{/each}
	</div>
	{#if trailing}
		{@render trailing()}
	{/if}
</div>

<style>
	.lang-menus,
	.regions,
	.lang-menus :global(.study-modes) {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 0.45rem;
	}
	.lang-menus {
		/* The row keeps the same scale as the other study controls. */
		container: languages / inline-size;
		font-size: var(--control-font);
		width: 100%;
		gap: var(--study-gap) 1rem;
	}
	/* Native activities share a second row. The web preview has only News. */
	:global(.app[data-shell="tauri"]) .lang-menus :global(.study-modes) {
		flex-basis: 100%;
	}
	.lang-menu > button,
	.lang-menus :global(.study-modes button) {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.35em;
		min-height: 2.5rem;
		padding: 0.5em min(0.62em, 1rem);
		border: 1px solid transparent;
		border-radius: 0.8rem;
		background: var(--bg-wash);
		color: var(--ink);
		font: inherit;
		/* Keep the longest label inside even a single-column layout. */
		font-size: min(1em, 14cqi);
		font-weight: 500;
		line-height: 1.25;
		white-space: nowrap;
		cursor: pointer;
		transition:
			background-color 150ms ease,
			border-color 150ms ease;
	}
	.lang-menu > button :global(.action-glyph) {
		flex: none;
		height: 0.85em;
		color: var(--dim);
		transition: transform 150ms ease;
	}
	.lang-menu > button[aria-expanded="true"] :global(.action-glyph) {
		transform: rotate(180deg);
	}
	.lang-menus :global(.study-modes button) {
		background: transparent;
		border-color: var(--line);
	}
	.lang-menus :global(.study-modes .action-glyph) {
		height: 1.05em;
	}
	.lang-menu > button.current,
	.lang-menus :global(.study-modes button[aria-selected="true"]) {
		background: var(--hl);
		border-color: var(--accent);
	}
	.lang-menu > button:hover,
	.lang-menu > button[aria-expanded="true"],
	.lang-menus :global(.study-modes button:hover) {
		border-color: var(--line-hover);
	}
	.lang-menu > button:focus-visible,
	.lang-menus :global(.study-modes button:focus-visible) {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	@media (prefers-reduced-motion: reduce) {
		.lang-menu > button,
		.lang-menu > button :global(.action-glyph),
		.lang-menus :global(.study-modes button) {
			transition: none;
		}
	}
	/* A selected language can be longer than its region. Keep the
	chevron beside the label, even with very large text. */
	.region-pair {
		display: flex;
		gap: inherit;
		max-width: 100%;
	}
	.regions {
		max-width: 100%;
	}
	.lang-menu > button {
		width: 100%;
		height: 100%;
		font-size: min(1em, 11.5cqi);
		white-space: normal;
		overflow-wrap: anywhere;
		text-wrap: balance;
	}
	@container languages (width < 25em) {
		:global(.app:not([data-android])) .region-pair {
			display: contents;
		}
		:global(.app:not([data-android])) .regions {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
	@container languages (width < 14em) {
		:global(.app:not([data-android])) .regions {
			grid-template-columns: 1fr;
		}
	}
	/* Keep the phone row compact. Longer names can wrap. */
	:global(.app[data-android]) .lang-menus {
		font-size: clamp(0.84rem, 3.8vw, 1rem);
	}
	:global(.app[data-android]) .regions {
		gap: 0.3rem;
	}
	:global(.app[data-android]) .region-pair {
		flex: auto;
	}
	:global(.app[data-android]) .lang-menu {
		flex: 1 1 auto;
		min-width: 0;
	}
	:global(.app[data-android]) .lang-menu > button,
	:global(.app[data-android]) .lang-menus :global(.study-modes button) {
		min-height: 2.75rem;
	}
	:global(.app[data-android]) .lang-menu > button {
		gap: 0.2em;
		padding-inline: clamp(0.2em, 4cqi - 0.45rem, 0.55em);
	}

	/* A sheet escapes the scrolling thread. The page fits its left
	edge and caps its height to the available space under the menu. */
	.lang-menu {
		position: relative;
	}
	.lang-list {
		position: absolute;
		top: calc(100% + 0.35rem);
		left: 0;
		z-index: 60;
		display: flex;
		flex-direction: column;
		width: max-content;
		max-width: calc(100vw - 1rem);
		padding: 0.3rem;
		border: 1px solid var(--line);
		border-radius: 0.85rem;
		background: var(--bg-raised);
		box-shadow: var(--shadow-overlay);
	}
	.lang-list-fixed {
		position: fixed;
		left: var(--menu-left);
		box-sizing: border-box;
		max-width: calc(100vw - var(--menu-left) - 0.5rem);
		overflow-y: auto;
	}
	.lang-list button {
		display: grid;
		grid-template-columns: 1.4em minmax(0, 1fr) 1em;
		flex: none;
		align-items: center;
		gap: 0.4em;
		font: inherit;
		font-size: clamp(1rem, 0.95em, 1.25rem);
		line-height: 1.3;
		overflow-wrap: anywhere;
		min-height: 2.5rem;
		border: 0;
		border-radius: 7px;
		background: none;
		cursor: pointer;
		padding: 0.5rem;
		text-align: left;
		color: #1c1c1e;
		color: var(--ink);
		transition: background-color 0.15s ease;
	}
	:global(.app[data-android]) .lang-list button {
		min-height: 2.75rem;
	}
	.lang-list button :global(.action-glyph) {
		height: 1em;
		color: var(--accent);
	}
	.lang-list button:hover,
	.lang-list button:focus-visible {
		background: #f1f1f4;
		background: var(--bg-wash);
	}
	.lang-list button.typed {
		background: #f1f1f4;
		background: var(--bg-wash);
		outline: 1.5px solid #007aff;
		outline-color: var(--accent);
		outline-offset: -1.5px;
	}
	/* The line between the main languages and the rest. A capped
	sheet shrinks its flex items, and an empty line shrinks to nothing,
	leaving only its margins as a gap: it must not shrink. */
	.lang-sep {
		display: block;
		flex-shrink: 0;
		height: 1px;
		margin: 0.2rem 0.45rem;
		background: #8e8e93;
		background: var(--line-hover);
	}
	.lang-list button.selected {
		font-weight: 650;
		background: #f1f1f4;
		background: var(--bg-wash);
	}
	.badge {
		text-align: center;
		line-height: 1;
	}
</style>
