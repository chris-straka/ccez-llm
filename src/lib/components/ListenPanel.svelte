<!-- Listening drill browse screen (empty chats): the learner's own
channels with their recent videos, YouTube search for channels and
videos with a "has audio in my language" filter, and one tap to add a
channel or start a video. State lives in `ListenMode`. -->
<script lang="ts">
	import ActionIcon from "./ActionIcon.svelte";
	import MediaSearch from "./MediaSearch.svelte";
	import MediaResult from "./MediaResult.svelte";
	import { ui, languageInText } from "$lib/ui.svelte";
	import {
		availabilityLabel,
		channelLabel,
		drillable,
		type ListenChannel,
		type ListenEntry
	} from "$lib/listen";
	import type { ListenMode } from "$lib/listen-mode.svelte";
	import { slide } from "svelte/transition";

	interface Props {
		mode: ListenMode;
		lang: string;
		langName: string;
		channels: ListenChannel[];
		/** ×: back to the welcome screen (same as the news panel's). */
		onClose: () => void;
	}

	let { mode, lang, langName, channels, onClose }: Props = $props();

	let searchBox = $state<HTMLInputElement | null>(null);
	const reduceMotion =
		typeof matchMedia === "function" &&
		matchMedia("(prefers-reduced-motion: reduce)").matches;

	/** Videos of a channel row worth showing: drillable first, three. */
	function channelRows(url: string): ListenEntry[] {
		const page = mode.channelViews.get(url)?.page;
		if (!page) return [];
		return page.videos
			.filter((v) => drillable(mode.videoInfo(v.id, lang)))
			.slice(0, 3);
	}

	function setKind(kind: "video" | "channel"): void {
		if (mode.searchKind === kind) return;
		mode.searchKind = kind;
		mode.results = null;
		if (mode.query.trim()) void mode.search();
		searchBox?.focus();
	}
</script>

{#snippet videoRow(v: ListenEntry, inChannel = false)}
	{@const info = mode.videoInfo(v.id, lang)}
	{@const probing = mode.probing.has(`${lang}|${v.id}`)}
	{@const ok = drillable(info)}
	<MediaResult
		kind="video"
		item={v}
		unavailable={info !== undefined && !ok}
		disabled={(info !== undefined && !ok) || mode.starting !== null}
		onclick={() => void mode.start(v.id)}
	>
		{#if !inChannel && v.channel}{v.channel}{#if mode.starting === v.id || info || probing}
				·
			{/if}{/if}
		{#if mode.starting === v.id}
			<span class="busy">{ui("Loading…")}</span>
		{:else if info}
			<span class:avail={ok}
				>{ui(availabilityLabel(info, "{0}"), languageInText(langName))}</span
			>
		{:else if probing}
			<span class="busy">{ui("checking…")}</span>
		{/if}
	</MediaResult>
{/snippet}

<section class="listen-panel" aria-label={ui("Listen")}>
	<div class="search">
		<MediaSearch
			bind:input={searchBox}
			query={mode.query}
			label={ui("Search YouTube")}
			placeholder={mode.searchKind === "channel"
				? ui("Find a channel")
				: ui("Find a video by name or topic")}
			change={(v: string) => mode.setQuery(v)}
			search={() => mode.search()}
		/>
		<button
			type="button"
			class="close"
			aria-label={ui("Close")}
			title={ui("Close")}
			onclick={onClose}><ActionIcon kind="close" /></button
		>
	</div>
	<div class="filters">
		<div class="kinds" role="radiogroup" aria-label={ui("Search for")}>
			<button
				type="button"
				role="radio"
				aria-checked={mode.searchKind === "video"}
				onclick={() => setKind("video")}>{ui("Videos")}</button
			>
			<button
				type="button"
				role="radio"
				aria-checked={mode.searchKind === "channel"}
				onclick={() => setKind("channel")}>{ui("Channels")}</button
			>
		</div>
		<label class="filter">
			<input type="checkbox" bind:checked={mode.onlyAvailable} />
			{ui("Only with {0} audio", languageInText(langName))}
		</label>
	</div>

	{#if mode.error}
		<p class="error" role="alert">{ui(mode.error)}</p>
	{/if}

	{#if mode.searching}
		<p class="quiet">{ui("Searching…")}</p>
	{:else if mode.results}
		<div class="results">
			{#each mode.shownResults() as r (r.id)}
				{#if r.kind === "video"}
					{@render videoRow(r)}
				{:else}
					{@const view = mode.channelViews.get(r.id)}
					<div class="channel-hit">
						{#if r.thumbnail}
							<img
								class="avatar"
								src={r.thumbnail}
								alt=""
								loading="lazy"
								draggable="false"
							/>
						{:else}
							<span class="avatar"></span>
						{/if}
						<span class="channel-text">
							<span class="channel-name">{r.title}</span>
							<span class="video-meta">
								{#if view?.status === "ready"}
									{ui(
										channelLabel(mode.channelVideos(r.id), "{0}"),
										languageInText(langName)
									) || ui("no videos")}
								{:else if view?.status === "error"}
									{ui(view.error)}
								{:else}
									<span class="busy">{ui("checking…")}</span>
								{/if}
							</span>
						</span>
						<button
							type="button"
							class="add"
							disabled={mode.hasChannel(r.id)}
							onclick={() => mode.addChannel({ url: r.id, name: r.title })}
						>
							{mode.hasChannel(r.id) ? ui("Added") : ui("Add")}
						</button>
					</div>
				{/if}
			{:else}
				<p class="quiet">
					{ui("Nothing with {0} audio there.", languageInText(langName))}
				</p>
			{/each}
		</div>
	{/if}

	{#if channels.length > 0}
		<h3>{ui("Your channels")}</h3>
	{:else if !mode.query && !mode.results && !mode.error}
		<div class="no-channels">
			<h3>{ui("Your channels")}</h3>
			<p>{ui("Search for a channel you watch, then add it here.")}</p>
			<button
				type="button"
				class="add"
				onclick={() => {
					setKind("channel");
					searchBox?.focus();
				}}>{ui("Find a channel")}</button
			>
		</div>
	{/if}
	{#each channels as c (c.url)}
		{@const view = mode.channelViews.get(c.url)}
		{@const rows = channelRows(c.url)}
		<div
			class="channel"
			role="group"
			aria-label={c.name}
			onmouseenter={() => (mode.hoveredChannel = c.url)}
			onmouseleave={() => {
				if (mode.hoveredChannel === c.url) mode.hoveredChannel = null;
			}}
		>
			<div class="channel-head">
				<button
					type="button"
					class="fold"
					aria-expanded={!c.folded}
					aria-label={c.folded
						? ui("Show {0}'s videos", c.name)
						: ui("Fold {0}'s videos", c.name)}
					title={ui("Fold (F)")}
					onclick={() => mode.toggleFold(c.url)}
				>
					<svg class:open={!c.folded} viewBox="0 0 16 16" aria-hidden="true"
						><path d="M6 4l4 4-4 4" /></svg
					>
				</button>
				<span class="channel-label">
					<span class="channel-name">{view?.page?.name ?? c.name}</span>
					<span class="video-meta">
						{#if view?.status === "ready"}
							{ui(
								channelLabel(mode.channelVideos(c.url), "{0}"),
								languageInText(langName)
							)}
						{:else if view?.status === "error"}
							{ui(view.error)}
						{:else}
							<span class="busy">{ui("checking…")}</span>
						{/if}
					</span>
				</span>
				<button
					type="button"
					class="remove"
					aria-label={ui("Remove {0}", c.name)}
					title={ui("Remove from your channels")}
					onclick={() => mode.removeChannel(c.url)}
					><ActionIcon kind="close" /></button
				>
			</div>
			{#if !c.folded}
				<div
					class="channel-videos"
					transition:slide={{ duration: reduceMotion ? 0 : 180 }}
				>
					{#each rows as v (v.id)}
						{@render videoRow(v, true)}
					{/each}
				</div>
			{/if}
		</div>
	{/each}
</section>

<style>
	.listen-panel {
		/* Controls grow half as fast as the text (--u; owner, 2026-11-10:
		fixed controls beside giant rows read as a mess), as in the News
		panel and the chips above. Reading text (titles, meta, channel
		names) rides --t (scaled with --font-scale), and a row's own icons
		and thumbnail grow with it. Big text wraps and stacks instead of
		cutting names short, and widens the panel up to the column. */
		--u: calc(1rem * max(1, 0.5 + 0.5 * var(--font-scale, 1)));
		--t: calc(1rem * var(--font-scale, 1));
		font-size: var(--u);
		display: flex;
		flex-direction: column;
		gap: calc(0.6 * var(--u, 1rem));
		width: calc(100% - min(2.4rem, 4vw));
		margin-top: 0.6rem;
		overflow-wrap: anywhere;
		max-width: max(calc(40 * var(--u, 1rem)), calc(24 * var(--t, 1rem)));
		padding-bottom: calc(1.5 * var(--u, 1rem));
		user-select: none;
		-webkit-user-select: none;
		animation: listen-in 0.32s 0.06s cubic-bezier(0.2, 0.8, 0.2, 1) both;
	}
	@keyframes listen-in {
		from {
			opacity: 0;
			transform: translateY(10px);
		}
	}
	/* Reduce Motion: fade in where it would rise. */
	@keyframes listen-fade {
		from {
			opacity: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.listen-panel {
			animation: listen-fade 0.22s ease both;
		}
	}
	h3 {
		margin: 0.6rem 0 0;
		font-size: var(--control-font);
		font-weight: 600;
	}
	.close,
	.remove {
		border: 0;
		color: var(--muted);
		background: transparent;
		border-radius: 0.6rem;
		font: inherit;
		display: grid;
		place-items: center;
		flex: none;
		width: max(2.5rem, 2em);
		aspect-ratio: 1;
		padding: 0;
		cursor: pointer;
	}
	.close :global(.action-glyph),
	.remove :global(.action-glyph) {
		height: max(1.2rem, 1em);
	}
	.close:hover,
	.remove:hover {
		color: var(--ink);
		background: var(--hover-wash);
	}
	.search,
	.filters {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.filters {
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.6em;
	}
	.kinds {
		display: flex;
		flex-wrap: wrap;
		max-width: 100%;
		gap: 0.2rem;
		padding: 0.2rem;
		border-radius: 0.7rem;
		background: var(--bg-wash);
	}
	.kinds button {
		flex: auto;
		border: 1px solid transparent;
		border-radius: 0.55rem;
		color: var(--muted);
		background: transparent;
		padding: 0.3em 0.75em;
		min-height: max(2.15rem, 1.9em);
		font: inherit;
		font-size: 0.85em;
		font-weight: 550;
		cursor: pointer;
	}
	.kinds button:hover {
		color: var(--ink);
	}
	.kinds button[aria-checked="true"] {
		color: var(--ink);
		background: var(--bg);
		border-color: var(--line-soft);
		box-shadow: 0 1px 4px rgb(0 0 0/0.1);
	}
	.filter {
		accent-color: var(--accent);
		display: flex;
		align-items: center;
		gap: 0.45em;
		cursor: pointer;
		color: var(--muted);
		font-size: 0.82em;
		line-height: 1.35;
	}
	.filter input {
		width: max(1rem, 0.95em);
		height: max(1rem, 0.95em);
		flex: none;
		margin: 0;
	}
	.no-channels {
		text-align: center;
		padding: 1em 0.5rem;
		border-top: 1px solid var(--line-soft);
		margin-top: 0.5rem;
	}
	.no-channels p {
		font-size: 0.9em;
		line-height: 1.45;
		color: var(--muted);
		margin: 0.5em 0 1em;
	}
	.results,
	.channel-videos {
		container-type: inline-size;
	}
	.results,
	.channel {
		display: flex;
		flex-direction: column;
		gap: calc(0.15 * var(--u, 1rem));
	}
	.channel-hit {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: calc(0.7 * var(--u, 1rem));
		width: 100%;
		text-align: left;
		border: none;
		background: transparent;
		color: var(--ink);
		font: inherit;
		padding: calc(0.45 * var(--u, 1rem)) calc(0.4 * var(--u, 1rem));
		border-radius: calc(0.6 * var(--u, 1rem));
		transition: background-color 0.15s ease;
	}
	.avatar {
		flex: 0 0 auto;
		width: calc(2.6 * var(--u, 1rem));
		height: calc(2.6 * var(--u, 1rem));
		border-radius: 50%;
		object-fit: cover;
		background: var(--hover-wash);
	}
	.channel-text {
		display: flex;
		flex-direction: column;
		gap: calc(0.15 * var(--u, 1rem));
		min-width: 0;
		flex: 1 1 calc(10 * var(--t, 1rem));
	}
	.video-meta {
		font-size: calc(0.8 * var(--t, 1rem));
		color: var(--muted);
		overflow-wrap: anywhere;
	}
	.avail {
		color: var(--ok);
	}
	.busy {
		animation: listen-pulse 1.4s ease-in-out infinite;
	}
	@keyframes listen-pulse {
		50% {
			opacity: 0.4;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.busy {
			animation: none;
		}
	}
	.channel {
		padding-top: calc(0.35 * var(--u, 1rem));
		border-top: 1px solid var(--line-soft);
	}
	/* The head is sized in its name's em, so the fold arrow and × keep
	pace with the name at any text size. */
	.channel-head {
		font-size: calc(0.95 * var(--t, 1rem));
		display: flex;
		align-items: center;
		gap: 0.3em;
		padding: 0 calc(0.4 * var(--u, 1rem));
	}
	/* Name, then label; the label drops under a name that fills the row. */
	.channel-label {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		column-gap: 0.6em;
		min-width: 0;
		flex: 1 1 auto;
	}
	.channel-name {
		font-weight: 600;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.channel-head .video-meta {
		font-size: max(0.85rem, 0.74em);
	}
	.fold {
		align-self: center;
		display: grid;
		place-items: center;
		border: none;
		background: transparent;
		color: var(--muted);
		font: inherit;
		padding: 0.2em;
		margin-left: -0.2em;
		border-radius: 0.3em;
		cursor: pointer;
	}
	.fold:hover {
		color: var(--ink);
		background: var(--hover-wash);
	}
	.fold svg {
		width: max(0.8rem, 0.6em);
		height: max(0.8rem, 0.6em);
		fill: none;
		stroke: currentColor;
		stroke-width: 1.8;
		stroke-linecap: round;
		stroke-linejoin: round;
		transition: transform 0.15s ease;
	}
	.fold svg.open {
		transform: rotate(90deg);
	}
	@media (prefers-reduced-motion: reduce) {
		.fold svg {
			transition: none;
		}
	}
	.add {
		flex: 0 1 auto;
		max-width: 100%;
		border: 1px solid var(--line-soft);
		background: transparent;
		color: var(--accent);
		font: inherit;
		font-size: calc(0.85 * var(--u, 1rem));
		padding: calc(0.4 * var(--u, 1rem)) calc(0.9 * var(--u, 1rem));
		min-height: calc(2.4 * var(--u, 1rem));
		border-radius: 999px;
		cursor: pointer;
	}
	.add:disabled {
		color: var(--muted);
		cursor: default;
	}
	.quiet {
		margin: calc(0.2 * var(--u, 1rem)) calc(0.4 * var(--u, 1rem));
		color: var(--muted);
		font-size: calc(0.9 * var(--u, 1rem));
	}
	.error {
		margin: 0;
		padding: calc(0.5 * var(--u, 1rem)) calc(0.8 * var(--u, 1rem));
		border-radius: calc(0.6 * var(--u, 1rem));
		background: var(--error-bg);
		color: var(--error-ink);
		font-size: calc(0.9 * var(--u, 1rem));
	}
</style>
