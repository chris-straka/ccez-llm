<!-- Listening drill browse screen (empty chats): the learner's own
channels with their recent videos, YouTube search for channels and
videos with a "has audio in my language" filter, and one tap to add a
channel or start a video. State lives in `ListenMode`. -->
<script lang="ts">
	import { ui, languageInText } from "$lib/ui.svelte";
	import {
		availabilityLabel,
		channelLabel,
		drillable,
		formatDuration,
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

	function onSearchKey(event: KeyboardEvent): void {
		if (event.key === "Enter") {
			event.preventDefault();
			void mode.search();
		} else if (event.key === "Escape" && mode.query) {
			event.preventDefault();
			event.stopPropagation();
			mode.setQuery("");
		}
	}

	function setKind(kind: "video" | "channel"): void {
		if (mode.searchKind === kind) return;
		mode.searchKind = kind;
		mode.results = null;
		if (mode.query.trim()) void mode.search();
		searchBox?.focus();
	}
</script>

{#snippet videoRow(v: ListenEntry)}
	{@const info = mode.videoInfo(v.id, lang)}
	{@const probing = mode.probing.has(`${lang}|${v.id}`)}
	{@const ok = drillable(info)}
	<button
		type="button"
		class="video"
		class:unavailable={info !== undefined && !ok}
		disabled={(info !== undefined && !ok) || mode.starting !== null}
		onclick={() => void mode.start(v.id)}
	>
		{#if v.thumbnail}
			<img
				class="thumb"
				src={v.thumbnail}
				alt=""
				loading="lazy"
				draggable="false"
			/>
		{:else}
			<span class="thumb"></span>
		{/if}
		<span class="video-text">
			<span class="video-title">{v.title}</span>
			<span class="video-meta">
				{v.channel}{v.duration ? ` · ${formatDuration(v.duration)}` : ""}
				{#if mode.starting === v.id}
					· <span class="busy">{ui("Loading…")}</span>
				{:else if info}
					· <span class:avail={ok}
						>{ui(
							availabilityLabel(info, "{0}"),
							languageInText(langName)
						)}</span
					>
				{:else if probing}
					· <span class="busy">{ui("checking…")}</span>
				{/if}
			</span>
		</span>
	</button>
{/snippet}

<section class="listen-panel" aria-label={ui("Listen")}>
	<div class="search">
		<span class="box">
			<svg class="glass" viewBox="0 0 16 16" aria-hidden="true"
				><circle cx="7" cy="7" r="4.2" /><path d="M10.2 10.2L13.5 13.5" /></svg
			>
			<input
				bind:this={searchBox}
				type="search"
				placeholder={mode.searchKind === "channel"
					? ui("Find a channel")
					: ui("Find a video by name or topic")}
				bind:value={() => mode.query, (v: string) => mode.setQuery(v)}
				onkeydown={onSearchKey}
				aria-label={ui("Search YouTube")}
			/>
			{#if mode.query}
				<button
					type="button"
					class="clear"
					aria-label={ui("Clear search")}
					title={ui("Clear (Esc)")}
					onclick={() => {
						mode.setQuery("");
						searchBox?.focus();
					}}
				>
					<svg viewBox="0 0 16 16" aria-hidden="true"
						><path d="M5 5l6 6M11 5l-6 6" /></svg
					>
				</button>
			{/if}
		</span>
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
		<button
			type="button"
			class="close search-close"
			aria-label={ui("Close")}
			onclick={onClose}>×</button
		>
	</div>
	<label class="filter">
		<input type="checkbox" bind:checked={mode.onlyAvailable} />
		{ui("Only with {0} audio", languageInText(langName))}
	</label>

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

	<h3>{ui("Your channels")}</h3>
	{#if channels.length === 0}
		<p class="no-channels">
			<span aria-hidden="true">🎬</span>
			{ui("Search for a channel you watch, then add it here.")}
		</p>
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
					onclick={() => mode.removeChannel(c.url)}>×</button
				>
			</div>
			{#if !c.folded}
				<div
					class="channel-videos"
					transition:slide={{ duration: reduceMotion ? 0 : 180 }}
				>
					{#each rows as v (v.id)}
						{@render videoRow(v)}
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
		width: calc(100% - 2.4rem);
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
		margin: calc(0.8 * var(--u, 1rem)) 0 0;
		font-size: calc(0.8 * var(--u, 1rem));
		font-weight: 600;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.close,
	.remove {
		border: none;
		background: transparent;
		color: var(--muted);
		font-size: calc(1.3 * var(--u, 1rem));
		line-height: 1;
		cursor: pointer;
		padding: calc(0.3 * var(--u, 1rem)) calc(0.5 * var(--u, 1rem));
		border-radius: calc(0.4 * var(--u, 1rem));
	}
	.search-close {
		margin-left: auto;
	}
	.close:hover,
	.remove:hover {
		color: var(--ink);
		background: var(--hover-wash);
	}
	/* Phones: the box takes the row, the switch and × wrap below. */
	.search {
		display: flex;
		flex-wrap: wrap;
		gap: calc(0.5 * var(--u, 1rem));
		align-items: center;
	}
	/* The box and its clear button: a small round × inside the field's
	right edge, unlike the panel's close × which sits apart. */
	.box {
		position: relative;
		flex: 1 1 calc(15 * var(--u, 1rem));
		min-width: 0;
		display: flex;
	}
	.search input {
		flex: 1 1 auto;
		min-width: 0;
		font: inherit;
		font-size: calc(1 * var(--u, 1rem));
		padding: calc(0.75 * var(--u, 1rem)) calc(2.4 * var(--u, 1rem))
			calc(0.75 * var(--u, 1rem)) calc(2.6 * var(--u, 1rem));
		border: 1px solid var(--line-soft);
		border-radius: 999px;
		background: var(--bg-raised);
		color: var(--ink);
		box-shadow: 0 6px 22px rgb(0 0 0 / 0.12);
		transition: border-color 0.15s ease;
	}
	.search input:focus {
		outline: none;
		border-color: var(--focus);
	}
	.glass {
		position: absolute;
		left: calc(0.95 * var(--u, 1rem));
		top: 50%;
		translate: 0 -50%;
		width: calc(1.05 * var(--u, 1rem));
		height: calc(1.05 * var(--u, 1rem));
		fill: none;
		stroke: var(--muted);
		stroke-width: 1.6;
		stroke-linecap: round;
		pointer-events: none;
	}
	.search input::-webkit-search-cancel-button {
		-webkit-appearance: none;
		appearance: none;
	}
	.clear {
		position: absolute;
		right: calc(0.55 * var(--u, 1rem));
		top: 50%;
		transform: translateY(-50%);
		width: calc(1.4 * var(--u, 1rem));
		height: calc(1.4 * var(--u, 1rem));
		display: grid;
		place-items: center;
		padding: 0;
		border: none;
		border-radius: 50%;
		background: var(--line-soft);
		color: var(--ink);
		cursor: pointer;
		animation: clear-in 0.12s ease;
	}
	.clear:hover {
		background: var(--line);
	}
	.clear svg {
		width: calc(0.7 * var(--u, 1rem));
		height: calc(0.7 * var(--u, 1rem));
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: round;
	}
	@keyframes clear-in {
		from {
			opacity: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.clear {
			animation: none;
		}
	}
	.kinds {
		display: flex;
		gap: calc(0.2 * var(--u, 1rem));
		padding: calc(0.2 * var(--u, 1rem));
		border: 1px solid var(--line-soft);
		border-radius: 999px;
		background: var(--bg-raised);
		flex: 0 0 auto;
	}
	.kinds button {
		border: none;
		border-radius: 999px;
		background: transparent;
		color: var(--muted);
		font: inherit;
		font-size: calc(0.85 * var(--u, 1rem));
		padding: calc(0.45 * var(--u, 1rem)) calc(0.95 * var(--u, 1rem));
		min-height: calc(2.2 * var(--u, 1rem));
		cursor: pointer;
		transition:
			background-color 0.15s ease,
			color 0.15s ease;
	}
	.kinds button:hover {
		color: var(--ink);
	}
	.kinds button[aria-checked="true"] {
		background: var(--ink);
		color: var(--bg);
	}
	.no-channels {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: calc(0.4 * var(--u, 1rem));
		margin: 0;
		padding: calc(1.6 * var(--u, 1rem)) calc(1 * var(--u, 1rem));
		border: 1px dashed var(--line-soft);
		border-radius: calc(1 * var(--u, 1rem));
		color: var(--muted);
		font-size: calc(0.9 * var(--t, 1rem));
		text-align: center;
	}
	.no-channels span {
		font-size: calc(1.6 * var(--u, 1rem));
	}
	.filter {
		accent-color: var(--accent);
		padding-left: calc(0.9 * var(--u, 1rem));
		display: flex;
		align-items: center;
		gap: calc(0.45 * var(--u, 1rem));
		font-size: calc(0.85 * var(--u, 1rem));
		color: var(--muted);
		cursor: pointer;
	}
	.results,
	.channel {
		display: flex;
		flex-direction: column;
		gap: calc(0.15 * var(--u, 1rem));
	}
	/* The text keeps ten text-widths beside the thumbnail; big text
	that can't have them wraps under it. */
	.video,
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
	.video {
		cursor: pointer;
	}
	.video:hover:not(:disabled) {
		background: var(--hover-wash);
	}
	.video:disabled {
		cursor: default;
	}
	.video.unavailable {
		opacity: 0.55;
	}
	.thumb {
		flex: 0 0 auto;
		width: min(calc(6.4 * var(--t, 1rem)), 100%);
		aspect-ratio: 16 / 9;
		object-fit: cover;
		border-radius: calc(0.45 * var(--u, 1rem));
		background: var(--hover-wash);
	}
	.avatar {
		flex: 0 0 auto;
		width: calc(2.6 * var(--u, 1rem));
		height: calc(2.6 * var(--u, 1rem));
		border-radius: 50%;
		object-fit: cover;
		background: var(--hover-wash);
	}
	.video-text,
	.channel-text {
		display: flex;
		flex-direction: column;
		gap: calc(0.15 * var(--u, 1rem));
		min-width: 0;
		flex: 1 1 calc(10 * var(--t, 1rem));
	}
	.video-title {
		font-size: calc(0.95 * var(--t, 1rem));
		line-height: 1.3;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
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
		font-size: 0.84em;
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
	.channel-head .remove {
		align-self: center;
		font-size: max(1.1rem, 0.8em);
		font-weight: 400;
		padding: 0.25em 0.4em;
		border-radius: 0.35em;
	}
	.add {
		flex: 0 0 auto;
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
