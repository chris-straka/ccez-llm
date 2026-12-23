<!-- A music chat: a search box over a video player for one song at a
time. A pasted YouTube link plays that video at once; a search lists
videos, and a pick replaces the song. The video's picture plays muted
in step with the app's one music player (`music`), so the sound keeps
going when this chat is left and the top bar takes over. Loop is on
unless turned off. -->
<script lang="ts">
	import VideoThumbnail from "./VideoThumbnail.svelte";
	import { ui } from "$lib/ui.svelte";
	import MediaVolume from "./MediaVolume.svelte";
	import ActionIcon from "./ActionIcon.svelte";
	import MediaSearch from "./MediaSearch.svelte";
	import MediaResult from "./MediaResult.svelte";
	import { formatDuration } from "$lib/listen";
	import { music } from "$lib/music.svelte";
	import {
		findSongs,
		songErrorCopy,
		type Song,
		type SongSource
	} from "$lib/songs";
	import { onDestroy } from "svelte";
	import { fade, fly } from "svelte/transition";

	interface Props {
		song: Song | null;
		volume: number;
		setVolume: (volume: number) => void;
		/** This chat (the bar opens it while its song plays). */
		chatId: string;
		/** Where songs are found (null on the web build). */
		source: SongSource | null;
		actions: {
			/** Make `song` this chat's song and play it. */
			pick: (song: Song) => void;
			/** Turn the chat back into a plain one. */
			leave: () => void;
		};
	}

	let { song, chatId, source, actions, volume, setVolume }: Props = $props();

	const reduceMotion =
		typeof matchMedia === "function" &&
		matchMedia("(prefers-reduced-motion: reduce)").matches;
	const ms = (n: number): number => (reduceMotion ? 0 : n);
	/** Rise in, or (Reduce Motion) only fade. */
	const rise = { y: reduceMotion ? 0 : 14, duration: 260 };

	let query = $state("");
	let searching = $state(false);
	let error = $state("");
	let results = $state<(Song & { duration: number })[] | null>(null);
	let seq = 0;
	let typing: ReturnType<typeof setTimeout> | null = null;
	let box = $state<HTMLInputElement | null>(null);
	let vid = $state<HTMLVideoElement | null>(null);
	let readyPicture = $state("");
	onDestroy(() => {
		seq++;
		if (typing) clearTimeout(typing);
	});

	/** The player holds this chat's song. */
	const mine = $derived(song !== null && music.song?.id === song.id);
	const playing = $derived(mine && music.status === "playing");
	const length = $derived(mine && music.duration > 0 ? music.duration : 0);

	async function search(): Promise<void> {
		if (typing) clearTimeout(typing);
		typing = null;
		const q = query.trim();
		if (!q) return;
		const n = ++seq;
		searching = true;
		error = "";
		try {
			if (!source) throw new Error("listen-needs-app");
			const rows = await findSongs(source, q);
			if (n !== seq) return;
			results = rows;
			// A pasted link plays at once: it is the song.
			const only = rows[0];
			if (rows.length === 1 && only && q.includes("youtu")) choose(only);
		} catch (e) {
			if (n === seq) {
				error = songErrorCopy(e);
				results = [];
			}
		} finally {
			if (n === seq) searching = false;
		}
	}

	/** Play a found song in this chat; the search clears for the player. */
	function choose(found: Song): void {
		onInput("");
		actions.pick(found);
	}

	function onInput(value: string): void {
		query = value;
		seq++;
		if (typing) clearTimeout(typing);
		typing = value.trim() ? setTimeout(() => void search(), 450) : null;
		if (!value.trim()) {
			results = null;
			error = "";
			searching = false;
		}
	}

	function togglePlay(): void {
		if (!song) return;
		if (mine) music.toggle();
		else void music.play(song, chatId);
	}

	// The picture follows the sound: fetched once, played muted, and
	// pulled back into step whenever it drifts (a seek, a loop).
	$effect(() => {
		if (mine) void music.loadPicture();
	});
	$effect(() => {
		if (!vid) return;
		if (playing) void vid.play().catch(() => {});
		else vid.pause();
	});
	$effect(() => {
		void music.time;
		if (!vid || !mine) return;
		const t = music.now();
		if (Math.abs(vid.currentTime - t) > 0.35) vid.currentTime = t;
	});
	// Ready to type into, but only while the app already has the
	// keyboard: a window in the background never takes it.
	$effect(() => {
		if (!song && document.hasFocus()) box?.focus({ preventScroll: true });
	});
</script>

<section class="music" aria-label={ui("Music")}>
	<div class="stack" class:has-song={song !== null}>
		<div class="finder" in:fly={rise}>
			{#if !song}
				<h1><ActionIcon kind="music" />{ui("Music")}</h1>
			{/if}
			<MediaSearch
				bind:input={box}
				label={ui("Find a song")}
				placeholder={song
					? ui("Search for another song, or paste a link")
					: ui("Paste a YouTube link, or search for a song")}
				{query}
				change={onInput}
				{search}
			/>
			<button
				type="button"
				class="tool"
				aria-label={ui("Close music")}
				title={ui("Close music")}
				onclick={actions.leave}
			>
				<ActionIcon kind="close" />
			</button>
		</div>
		{#if error}
			<p class="note error" role="alert">{ui(error)}</p>
		{:else if searching}
			<p class="note">{ui("Searching…")}</p>
		{:else if results && results.length === 0}
			<p class="note">{ui("Nothing found.")}</p>
		{:else if !results && !song}
			<p class="note">
				{ui(
					"Plays the video with its sound, over and over, while you use the app."
				)}
			</p>
		{/if}
		{#if results && results.length > 0}
			<ul class="results">
				{#each results as r, i (r.id)}
					<li in:fly={{ y: 8, duration: ms(200), delay: ms(i * 25) }}>
						<MediaResult
							kind="row"
							item={r}
							current={song?.id === r.id}
							onclick={() => choose(r)}
						>
							{r.channel}
						</MediaResult>
					</li>
				{/each}
			</ul>
		{/if}
		{#if song}
			{#key song.id}
				<div class="player" in:fly={rise}>
					<button
						type="button"
						class="frame"
						aria-label={playing ? ui("Pause") : ui("Play")}
						onclick={togglePlay}
					>
						<VideoThumbnail videoId={song.id} thumbnail={song.thumbnail} />
						{#if mine && music.picture}
							<video
								bind:this={vid}
								src={music.picture}
								class:ready={readyPicture === music.picture}
								onloadeddata={(e) =>
									(readyPicture = e.currentTarget.currentSrc)}
								onerror={() => (readyPicture = "")}
								muted
								loop
								playsinline
								preload="auto"
							></video>
						{/if}
						{#if !playing}
							<span class="big-play" transition:fade={{ duration: ms(150) }}>
								{#if mine && music.status === "loading"}
									<span class="spinner" aria-hidden="true"></span>
								{:else}
									<svg viewBox="0 0 16 16" aria-hidden="true"
										><path d="M5.5 3.5l7 4.5-7 4.5z" /></svg
									>
								{/if}
							</span>
						{/if}
					</button>
					<div class="controls">
						<button
							type="button"
							class="play"
							aria-label={playing ? ui("Pause") : ui("Play")}
							disabled={mine && music.status === "loading"}
							onclick={togglePlay}
						>
							<svg viewBox="0 0 16 16" aria-hidden="true">
								{#if playing}
									<path d="M5 3.5v9M11 3.5v9" />
								{:else}
									<path class="solid" d="M5.5 3.5l7 4.5-7 4.5z" />
								{/if}
							</svg>
						</button>
						<span class="clock">{formatDuration(mine ? music.time : 0)}</span>
						<input
							class="seek"
							type="range"
							min="0"
							max={length || 1}
							step="0.1"
							value={mine ? music.time : 0}
							disabled={!length}
							aria-label={ui("Position")}
							style:--fill={`${length ? ((mine ? music.time : 0) / length) * 100 : 0}%`}
							oninput={(e) => music.seek(Number(e.currentTarget.value))}
						/>
						<span class="clock">{length ? formatDuration(length) : "–:––"}</span
						>
						<MediaVolume {volume} change={setVolume} max={1} />
						<button
							type="button"
							class="tool"
							class:lit={music.loop}
							aria-label={ui("Loop")}
							aria-pressed={music.loop}
							title={music.loop ? ui("Looping") : ui("Plays once")}
							onclick={() => music.setLoop(!music.loop)}
						>
							<svg viewBox="0 0 16 16" aria-hidden="true"
								><path
									d="M3 7V6a2 2 0 0 1 2-2h7M10 2l2 2-2 2M13 9v1a2 2 0 0 1-2 2H4M6 14l-2-2 2-2"
								/></svg
							>
						</button>
					</div>
					<div class="names">
						<h2 class="title">{song.title}</h2>
						{#if mine && music.status === "error"}
							<p class="sub error" role="alert">{ui(music.error)}</p>
						{:else}
							<p class="sub">{song.channel}</p>
						{/if}
					</div>
				</div>
			{/key}
		{/if}
	</div>
</section>

<style>
	.music {
		align-self: center;
		width: 100%;
		max-width: min(100%, 60rem);
		box-sizing: border-box;
		padding: 3.5rem 0.8rem 1rem;
		color: var(--ink);
		font-size: var(--control-font);
		overflow-wrap: anywhere;
	}
	.stack {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		width: min(100%, max(38rem, 34em));
		margin-inline: auto;
		container-type: inline-size;
	}
	.stack:not(.has-song) {
		margin-top: clamp(0rem, 20dvh - 3rem, 16rem);
	}
	.stack.has-song {
		width: min(
			100%,
			max(23rem, min(80dvh, calc((100dvh - 25rem) * 16 / 9))),
			44em
		);
	}
	.finder {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 0.7rem;
	}
	.finder:has(h1) :global(.media-search) {
		grid-column: 1/-1;
		grid-row: 2;
	}
	.finder:has(h1) .tool {
		grid-area: 1/2;
	}
	h1 {
		display: flex;
		align-items: center;
		gap: 0.4em;
		margin: 0;
		font-size: 1.28em;
		font-weight: 650;
		letter-spacing: -0.02em;
	}
	h1 :global(.action-glyph) {
		height: 1em;
		color: var(--accent);
	}
	.player {
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
	}
	.frame {
		position: relative;
		display: block;
		width: 100%;
		aspect-ratio: 16 / 9;
		padding: 0;
		border: none;
		border-radius: 14px;
		overflow: hidden;
		background: #000;
		cursor: pointer;
		box-shadow: 0 10px 40px rgb(0 0 0 / 0.35);
	}
	.frame video {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: contain;
		background: #000;
		opacity: 0;
	}
	.frame video.ready {
		opacity: 1;
	}
	.big-play {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		background: rgb(0 0 0 / 0.28);
	}
	.big-play svg {
		width: 4.2rem;
		height: 4.2rem;
		padding: 1rem;
		border-radius: 50%;
		background: rgb(255 255 255 / 0.92);
		fill: #111;
		box-sizing: border-box;
		box-shadow: 0 6px 24px rgb(0 0 0 / 0.35);
		transition: transform 0.15s ease;
	}
	.frame:hover .big-play svg {
		transform: scale(1.06);
	}
	.spinner {
		width: 2.6rem;
		height: 2.6rem;
		border: 3px solid rgb(255 255 255 / 0.35);
		border-top-color: #fff;
		border-radius: 50%;
		animation: music-spin 0.8s linear infinite;
	}
	@keyframes music-spin {
		to {
			rotate: 1turn;
		}
	}
	.names {
		min-width: 0;
	}
	.title {
		margin: 0;
		font-size: max(1.2rem, 1.12em);
		font-weight: 650;
		line-height: 1.3;
		text-wrap: balance;
	}
	.sub {
		margin: 0.15rem 0 0;
		color: var(--muted);
		font-size: 0.92em;
	}
	.sub.error,
	.note.error {
		color: var(--danger, #e5534b);
	}
	.controls {
		font-size: min(1em, 1.45rem);
		display: flex;
		align-items: center;
		gap: 0.6rem;
		flex-wrap: wrap;
	}
	.play {
		flex: none;
		display: grid;
		place-items: center;
		width: 2.8rem;
		height: 2.8rem;
		border: none;
		border-radius: 50%;
		background: var(--accent);
		color: var(--accent-ink);
		cursor: pointer;
		transition: transform 0.15s ease;
	}
	.play:hover:not(:disabled) {
		transform: scale(1.05);
	}
	.play:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.play svg {
		width: 1.15rem;
		height: 1.15rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.8;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.play svg .solid {
		fill: currentColor;
	}
	.clock {
		flex: none;
		min-width: 2.6rem;
		font-size: max(0.88rem, 0.8em);
		font-variant-numeric: tabular-nums;
		color: var(--muted);
		text-align: center;
	}
	.seek {
		flex: 1 1 5rem;
		min-width: 0;
		height: 2rem;
		margin: 0;
		background: transparent;
		appearance: none;
		-webkit-appearance: none;
		cursor: pointer;
	}
	.seek::-webkit-slider-runnable-track {
		height: 4px;
		border-radius: 999px;
		background: linear-gradient(
			to right,
			var(--accent) var(--fill),
			var(--line-soft) var(--fill)
		);
	}
	.seek::-webkit-slider-thumb {
		appearance: none;
		-webkit-appearance: none;
		width: 14px;
		height: 14px;
		margin-top: -5px;
		border-radius: 50%;
		background: var(--ink);
	}
	.seek::-moz-range-track {
		height: 4px;
		border-radius: 999px;
		background: var(--line-soft);
	}
	.seek::-moz-range-progress {
		height: 4px;
		border-radius: 999px;
		background: var(--accent);
	}
	.seek::-moz-range-thumb {
		width: 14px;
		height: 14px;
		border: none;
		border-radius: 50%;
		background: var(--ink);
	}
	.tool {
		flex: none;
		display: grid;
		place-items: center;
		font: inherit;
		width: max(2.5rem, 2em);
		height: max(2.5rem, 2em);
		border: none;
		border-radius: 50%;
		background: transparent;
		color: var(--muted);
		cursor: pointer;
		transition:
			background-color 0.15s ease,
			color 0.15s ease;
	}
	.tool:hover {
		background: var(--hover-wash);
		color: var(--ink);
	}
	.tool.lit {
		color: var(--ink);
		background: color-mix(in srgb, var(--accent) 20%, transparent);
		box-shadow: inset 0 0 0 1px var(--accent);
	}
	.tool :global(.action-glyph),
	.tool svg {
		height: max(1.2rem, 1.06em);
		width: auto;
	}
	.tool svg {
		fill: none;
		stroke: currentColor;
		stroke-width: 1.6;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.note {
		margin: 0;
		line-height: 1.48;
		color: var(--muted);
		font-size: 0.9em;
	}
	.results {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	@container (width < 23em) {
		.seek {
			order: -1;
			flex-basis: 100%;
		}
		.seek + .clock {
			margin-left: auto;
		}
		.controls {
			row-gap: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.spinner {
			animation: none;
		}
	}
</style>
