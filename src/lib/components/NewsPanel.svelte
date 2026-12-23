<!-- Learner news panel: region chips plus story cards under the hero
language pills. The page owns the panel state (fetch, region,
staged story, launch); this component owns the markup, the card
pick animation, and the surfaces. A picked card flies into the
chat as the staged article, and the session choices show under
it. -->
<script lang="ts">
	import { ui, languageInText } from "$lib/ui.svelte";
	import { fly, fade } from "svelte/transition";
	import { on } from "svelte/events";
	import type { AnnotationId, AnnotationMark } from "$lib/annotations";
	import { applyMarks } from "$lib/annotations-stamp";
	import { badgeHover } from "$lib/hoverWash";
	import ActionIcon from "./ActionIcon.svelte";
	import {
		CEFR_LEVELS,
		SUMMARY_SIZES,
		regionFlag,
		sessionWords,
		type CefrLevel,
		type NewsKind,
		type NewsPanelState,
		type NewsRegion,
		type NewsStaged,
		type NewsStory,
		type SummarySize
	} from "$lib/news";

	interface Props {
		panel: NewsPanelState;
		staged: NewsStaged | null;
		busy: string | null;
		images: Record<string, string | null>;
		/** Headline badges by story link (see buildNewsMarks): hover a
		 * headline word and press A to ask about it, no article needed. */
		marks?: Record<string, AnnotationMark[]>;
		/** The one annotation whose quote also washes (shared id). */
		washId?: string | null;
		onBadge?: (id: AnnotationId, x: number, y: number) => void;
		onBadgeHover?: (id: string | null) => void;
		actions: {
			region: (gl: string) => void;
			pick: (link: string) => void;
			unpick: () => void;
			kind: (kind: NewsKind) => void;
			level: (level: CefrLevel) => void;
			size: (size: SummarySize) => void;
			launch: () => void;
			close: () => void;
			retry: () => void;
			/** A pending headline's card came into view. */
			translate: (link: string) => void;
		};
	}

	let {
		panel,
		staged,
		busy,
		images,
		marks = {},
		washId = null,
		onBadge,
		onBadgeHover,
		actions
	}: Props = $props();
	/** Badge owning an event target, or null. Badge presses open
	 * their answer card, never the story. */
	function badgeOf(target: EventTarget | null): HTMLElement | null {
		const badge =
			target instanceof Element ? target.closest("[data-ann-badge]") : null;
		return badge instanceof HTMLElement ? badge : null;
	}

	// A story gets a new title node when it moves between the grid and
	// the session. Stamp its notes on mount as well as on answer changes.
	function headline(story: NewsStory) {
		return (title: HTMLElement) => {
			applyMarks(title, marks[story.link] ?? [], false, washId);
			return on(title, "click", (event) => {
				const hit = badgeOf(event.target);
				if (hit) {
					const rect = hit.getBoundingClientRect();
					onBadge?.(
						hit.dataset.annBadge as AnnotationId,
						rect.left + rect.width / 2,
						rect.bottom
					);
					return;
				}
				const card = title.closest<HTMLElement>(".news-card");
				if (!card || window.getSelection()?.isCollapsed === false) return;
				// A second press selects a word. Give it time to cancel
				// the first click, without delaying taps or the thumbnail.
				if (event.detail && matchMedia("(hover: hover)").matches) {
					if (event.detail === 1)
						titleClick = setTimeout(() => openStory(card, story), 300);
				} else openStory(card, story);
			});
		};
	}

	const activeRegion = $derived(
		panel.regions.find((r) => r.gl === panel.region)
	);
	const stagedStory = $derived(
		staged ? (panel.stories.find((s) => s.link === staged.link) ?? null) : null
	);
	/** Chip name; translated desks say so, matching their dashed rim. */
	const chipLabel = (region: NewsRegion): string =>
		region.translate
			? ui("{0}, translated", ui(region.label))
			: ui(region.label);
	/** Plain status words under the chips; one line, always there,
	 * so nothing below it moves when the words change. */
	const status = $derived.by(() => {
		const from = ui(activeRegion?.label ?? "");
		if (panel.status === "loading") return ui("Getting today's headlines…");
		if (panel.status === "translating")
			return ui(
				"Translating {0} headlines into {1}…",
				from,
				languageInText(panel.langName)
			);
		if (panel.status === "ready" && activeRegion?.translate)
			return ui("Translated from {0} headlines", from);
		if (panel.status === "ready") return ui("Top stories · {0}", from);
		return "";
	});
	/** A pending headline translates once its card is near the screen. */
	function translateWhenSeen(node: HTMLElement, story: NewsStory) {
		let current = story;
		const seen = new IntersectionObserver(
			(entries) => {
				if (current.pending && entries.some((e) => e.isIntersecting))
					actions.translate(current.link);
			},
			{ rootMargin: "120px 0px" }
		);
		seen.observe(node);
		return {
			update(next: NewsStory) {
				current = next;
			},
			destroy() {
				seen.disconnect();
			}
		};
	}
	/** Cards the loading grid reserves (no jump when stories land). */
	const SKELETONS = 8;

	// Keep the thumbnail space if the publisher blocks its image.
	let broken = $state<Record<string, boolean>>({});
	let loaded = $state<Record<string, boolean>>({});
	const reduceMotion =
		typeof matchMedia !== "undefined" &&
		matchMedia("(prefers-reduced-motion: reduce)").matches;
	const motionMs = (ms: number): number => (reduceMotion ? 0 : ms);

	function imageFor(story: NewsStory): string | null | undefined {
		if (broken[story.link]) return null;
		return story.image ?? images[story.link];
	}

	/* Pick choreography: the other cards fade, then the picked one
	flies from its grid slot into the chat (FLIP on transform only,
	no layout animation). */
	let leaving = $state<string | null>(null);
	let flipFrom: DOMRect | null = null;
	// The list and article share the thread scroller. A deeply scrolled
	// headline should open at the article, and Back should keep our place.
	let feedScroll: number | null = null;
	function restoreFeed(node: HTMLElement): void {
		if (feedScroll === null) return;
		node
			.closest(".messages")
			?.scrollTo({ top: feedScroll, behavior: "instant" });
		feedScroll = null;
	}
	let titleClick: ReturnType<typeof setTimeout> | undefined;
	function openStory(card: HTMLElement | null, story: NewsStory): void {
		if (!card?.isConnected || panel.status !== "ready" || leaving || busy)
			return;
		feedScroll = card.closest(".messages")?.scrollTop ?? null;
		flipFrom = card.getBoundingClientRect();
		leaving = story.link;
		setTimeout(() => {
			leaving = null;
			actions.pick(story.link);
		}, motionMs(160));
	}
	function flipIn(node: HTMLElement): void {
		const thread = node.closest(".messages");
		if (thread && feedScroll !== null) {
			thread.scrollTo({ top: 0, behavior: "instant" });
			if (
				node.getBoundingClientRect().bottom >
				thread.getBoundingClientRect().bottom
			) {
				node.scrollIntoView({ block: "start", behavior: "instant" });
			}
		}
		const from = flipFrom;
		flipFrom = null;
		if (!from || reduceMotion || typeof node.animate !== "function") return;
		const to = node.getBoundingClientRect();
		if (to.width === 0 || to.height === 0) return;
		const dx = from.left - to.left;
		const dy = from.top - to.top;
		const s = from.width / to.width;
		node.animate(
			[
				{
					transformOrigin: "top left",
					transform: `translate(${dx}px, ${dy}px) scale(${s})`
				},
				{ transformOrigin: "top left", transform: "none" }
			],
			{ duration: 420, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }
		);
	}
</script>

<!-- svelte-ignore a11y_mouse_events_have_key_events -->
<!-- Badge wash is hover-only by decision (see MessageBody): Tab reaches markers, never highlights. -->
<div
	class="news-panel"
	class:is-staged={stagedStory !== null}
	role="region"
	aria-label={ui("{0} news", languageInText(panel.langName))}
	onpointerdown={() => clearTimeout(titleClick)}
	onmouseover={(e) => {
		if (onBadgeHover)
			badgeHover(onBadgeHover, badgeOf(e.target)?.dataset.annBadge ?? null);
	}}
	onmouseout={(e) => {
		if (!onBadgeHover) return;
		const to =
			e.relatedTarget instanceof Element
				? e.relatedTarget.closest("[data-ann-badge]")
				: null;
		badgeHover(onBadgeHover, null, { toBadge: to !== null });
	}}
>
	{#if !stagedStory}
		<div class="news-bar">
			{#if panel.regions.length > 1 && panel.status !== "unsupported" && panel.status !== "needs-shell" && panel.status !== "needs-login"}
				<div class="news-chips" role="group" aria-label={ui("News region")}>
					{#each panel.regions as region, i (region.gl)}
						{#if i > 0 && !!region.icon !== !!panel.regions[i - 1]?.icon}
							<span class="news-sep" aria-hidden="true"></span>
						{/if}
						<button
							type="button"
							class="news-chip"
							class:on={panel.region === region.gl}
							class:world={!!region.icon}
							class:translated={!!region.translate}
							aria-pressed={panel.region === region.gl}
							aria-label={chipLabel(region)}
							title={chipLabel(region)}
							onclick={() => actions.region(region.gl)}
							in:fly={{
								y: 8,
								duration: motionMs(200),
								delay: motionMs(i * 25)
							}}
						>
							{regionFlag(region)}
						</button>
					{/each}
				</div>
			{:else}
				<span class="news-chips"></span>
			{/if}
			<button
				type="button"
				class="news-x"
				aria-label={ui("Close news")}
				title={ui("Close news")}
				onclick={() => actions.close()}
			>
				<ActionIcon kind="close" />
			</button>
		</div>
		{#if status}
			<p class="news-meta" aria-live="polite">{status}</p>
		{/if}
	{/if}
	{#if stagedStory && staged}
		{@const image = imageFor(stagedStory)}
		{@const levelTag =
			CEFR_LEVELS.find((l) => l.level === staged.level)?.tag ?? ""}
		{@const words = sessionWords(staged.kind, staged.size)}
		<div class="news-stage">
			<div class="session" use:flipIn>
				<div class="stage-nav">
					<button
						type="button"
						class="back"
						disabled={busy !== null}
						onclick={() => actions.unpick()}
					>
						<svg
							viewBox="0 0 16 16"
							fill="none"
							stroke="currentColor"
							stroke-width="1.6"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"><path d="M7 3 2 8l5 5M2 8h12" /></svg
						>
						{ui("Back to headlines")}
					</button>
					<button
						type="button"
						class="news-x"
						aria-label={ui("Close news")}
						title={ui("Close news")}
						onclick={() => actions.close()}><ActionIcon kind="close" /></button
					>
				</div>
				<div class="stage-card">
					{#if image}<div class="stage-thumb">
							<img
								src={image}
								alt=""
								draggable="false"
								onerror={() => {
									broken[stagedStory.link] = true;
								}}
							/>
						</div>{/if}
					<div class="stage-text news-open" data-story-link={stagedStory.link}>
						<span
							class="news-headline news-card-title"
							{@attach headline(stagedStory)}>{stagedStory.title}</span
						>
						{#if stagedStory.source}
							<span class="news-source">{stagedStory.source}</span>
						{/if}
					</div>
				</div>
				<div
					class="stage-opts"
					in:fly={{ y: 10, duration: motionMs(260), delay: motionMs(220) }}
				>
					<div class="opt-row">
						<span class="opt-label" id="news-kind">{ui("Session")}</span>
						<div class="seg" role="group" aria-labelledby="news-kind">
							<button
								type="button"
								class="seg-opt"
								class:on={staged.kind === "talk"}
								aria-pressed={staged.kind === "talk"}
								title={ui("Two locals discuss the story; join in any time")}
								onclick={() => actions.kind("talk")}
								>{ui("Conversation")}</button
							>
							<button
								type="button"
								class="seg-opt"
								class:on={staged.kind === "read"}
								aria-pressed={staged.kind === "read"}
								title={ui("A summary at your level and length")}
								onclick={() => actions.kind("read")}>{ui("Summary")}</button
							>
						</div>
					</div>
					<div class="opt-row">
						<span class="opt-label" aria-hidden="true"
							>{ui("Level ·")} {staged.level} {ui(levelTag)}</span
						>
						<div class="seg" role="group" aria-label={ui("Level")}>
							{#each CEFR_LEVELS as level (level.level)}
								<button
									type="button"
									class="seg-opt"
									class:on={staged.level === level.level}
									aria-pressed={staged.level === level.level}
									title={ui(level.tag)}
									onclick={() => actions.level(level.level)}
								>
									{level.level}
								</button>
							{/each}
						</div>
					</div>
					<div class="opt-row">
						<span class="opt-label" aria-hidden="true"
							>{ui("Length · about {0} words", words)}</span
						>
						<div class="seg" role="group" aria-label={ui("Length")}>
							{#each SUMMARY_SIZES as size (size.size)}
								<button
									type="button"
									class="seg-opt"
									class:on={staged.size === size.size}
									aria-pressed={staged.size === size.size}
									title={ui(
										"About {0} words",
										sessionWords(staged.kind, size.size)
									)}
									onclick={() => actions.size(size.size)}
								>
									{ui(size.label)}
								</button>
							{/each}
						</div>
					</div>
					<button
						type="button"
						class="news-start"
						disabled={busy !== null || staged.article === "error"}
						onclick={() => actions.launch()}
					>
						{#if busy !== null}
							<span class="news-dots">{ui("Starting")}</span>
						{:else}
							{staged.kind === "talk"
								? ui("Start conversation")
								: ui("Start summary")}
						{/if}
					</button>
					<!-- Only a pending fetch or a failure speaks here: a ready
					article needs no line. -->
					{#if staged.article === "error" || (staged.article === "loading" && busy === null)}
						<p class="stage-note" aria-live="polite">
							{#if staged.article === "error"}
								<span role="alert">{ui(staged.error)}</span>
								<button
									type="button"
									class="news-retry"
									onclick={() => actions.retry()}
								>
									{ui("Retry")}
								</button>
							{:else}
								<span class="news-dots">{ui("Reading the article")}</span>
							{/if}
						</p>
					{/if}
				</div>
			</div>
		</div>
	{:else if panel.status === "loading"}
		<ul
			class="news-cards"
			aria-busy="true"
			aria-label={ui("Loading headlines")}
		>
			{#each Array.from({ length: SKELETONS }, (_, i) => i) as i (i)}
				<li
					class="news-card skel-card"
					aria-hidden="true"
					in:fade={{ duration: motionMs(200) }}
				>
					<span class="news-thumb"><span class="news-skel"></span></span>
					<span class="news-text">
						<span class="skel-line"></span>
						<span class="skel-line short"></span>
						<span class="skel-line tiny"></span>
					</span>
				</li>
			{/each}
		</ul>
	{:else if panel.status === "translating" || (panel.status === "ready" && panel.stories.length > 0)}
		{@const translating = panel.status === "translating"}
		<ul
			class="news-cards"
			class:leaving={leaving !== null}
			use:restoreFeed
			aria-busy={translating}
		>
			{#each panel.stories as story, i (story.link)}
				{@const image = imageFor(story)}
				{@const waiting = translating || story.pending === true}
				<li
					class="news-item"
					class:picked={leaving === story.link}
					use:translateWhenSeen={story}
					in:fly={{
						y: 14,
						duration: motionMs(280),
						delay: motionMs(Math.min(i * 40, 360))
					}}
				>
					<div
						class="news-card news-open"
						class:waiting
						class:has-marks={(marks[story.link]?.length ?? 0) > 0}
						data-story-link={story.link}
					>
						<button
							type="button"
							class="news-pick"
							disabled={waiting}
							aria-label={waiting ? ui("Headline translating") : story.title}
							onclick={(e) => openStory(e.currentTarget.parentElement, story)}
						>
							<span class="news-thumb">
								{#if image}
									<img
										class="news-img"
										class:loaded={loaded[story.link]}
										src={image}
										alt=""
										loading="lazy"
										decoding="async"
										draggable="false"
										onload={() => {
											loaded[story.link] = true;
										}}
										onerror={() => {
											broken[story.link] = true;
										}}
									/>
								{:else if image === undefined}
									<span class="news-skel"></span>
								{:else}
									<span
										class="news-img-fallback"
										in:fade={{ duration: motionMs(250) }}
										><ActionIcon kind="news" /></span
									>
								{/if}
							</span>
						</button>
						<span class="news-text">
							{#if waiting}
								<span class="skel-line"></span>
								<span class="skel-line short"></span>
							{:else}
								<span
									class="news-headline news-card-title"
									{@attach headline(story)}
									in:fade={{ duration: motionMs(220) }}>{story.title}</span
								>
							{/if}
							{#if story.source}
								<span class="news-source">{story.source}</span>
							{/if}
						</span>
					</div>
				</li>
			{/each}
		</ul>
	{:else if panel.status === "error"}
		<p class="news-note" role="alert">{ui(panel.error)}</p>
		<button type="button" class="news-retry" onclick={() => actions.retry()}
			>{ui("Retry")}</button
		>
	{:else if panel.status === "unsupported"}
		<p class="news-note">
			{ui(
				"Google News has no {0} edition yet.",
				languageInText(panel.langName)
			)}
		</p>
	{:else if panel.status === "needs-login"}
		<!-- Out of the app to Cloudflare's login, which sends it back. -->
		<button
			type="button"
			class="news-retry"
			onclick={() => location.assign("/api/login")}>{ui("Log in")}</button
		>
	{:else if panel.status === "needs-shell"}
		<p class="news-note">
			{ui("News needs the app shell — the browser preview can't reach it.")}
		</p>
	{:else}
		<p class="news-note">{ui("No stories right now.")}</p>
		<button type="button" class="news-retry" onclick={() => actions.retry()}
			>{ui("Retry")}</button
		>
	{/if}
</div>

<style>
	.news-panel {
		/* Controls grow half as fast as the text (--u): pills, segments
		and boxes stay in proportion beside big rows. Reading text rides --t
		(1rem at 100%, scaled with --font-scale) and clamps with an
		ellipsis where it runs out of room. */
		--u: calc(1rem * max(1, 0.5 + 0.5 * var(--font-scale, 1)));
		--t: calc(1rem * var(--font-scale, 1));
		font-size: var(--u);
		display: flex;
		flex-direction: column;
		gap: calc(0.55 * var(--u, 1rem));
		width: calc(100% - min(2.4rem, 4vw));
		margin-top: 0.4rem;
		padding-bottom: calc(1 * var(--u, 1rem));
		animation: news-in 0.32s 0.06s cubic-bezier(0.2, 0.8, 0.2, 1) both;
		/* Only headline text opts back in to selection. */
		user-select: none;
		-webkit-user-select: none;
	}
	.news-bar {
		display: flex;
		align-items: center;
		gap: calc(0.5 * var(--u, 1rem));
	}
	.news-chips {
		flex: 1 1 auto;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 0.24rem;
		overflow-x: auto;
		padding: calc(0.15 * var(--u, 1rem)) calc(0.1 * var(--u, 1rem))
			calc(0.25 * var(--u, 1rem));
		scrollbar-width: none;
	}
	.news-chips::-webkit-scrollbar {
		display: none;
	}
	/* Home editions | world desks, all flag chips. */
	.news-sep {
		flex: 0 0 auto;
		width: 1px;
		height: calc(1.6 * var(--u, 1rem));
		margin: 0 calc(0.3 * var(--u, 1rem));
		background: #8e8e93;
		background: var(--line-hover);
	}
	.news-chip {
		flex: none;
		padding: 0.35em;
		font-size: 1em;
		line-height: 1;
		min-width: max(2.5rem, 2.1em);
		min-height: max(2.5rem, 2.1em);
		border: 1px solid transparent;
		border-radius: 0.65rem;
		background: transparent;
		color: var(--ink);
		cursor: pointer;
		white-space: nowrap;
		transition:
			background-color 0.15s,
			border-color 0.15s;
	}
	.news-chip:hover {
		background: var(--hover-wash);
	}
	.news-chip:active {
		transform: scale(0.94);
	}
	.news-chip.on {
		background: color-mix(in srgb, var(--accent) 16%, transparent);
		border-color: var(--accent);
	}
	/* A dashed rim distinguishes translated editions. */
	.news-chip.translated:not(.on) {
		border-color: var(--line-hover);
	}
	.news-chip.translated {
		border-style: dashed;
	}
	/* A bare ✕, no ring (owner, 2026-11-05): a soft square under the pointer. */
	.news-x {
		flex: 0 0 auto;
		border: none;
		background: transparent;
		color: #6e6e73;
		color: var(--muted);
		border-radius: 8px;
		width: calc(2.1 * var(--u, 1rem));
		height: calc(2.1 * var(--u, 1rem));
		font-size: calc(0.95 * var(--u, 1rem));
		line-height: 1;
		cursor: pointer;
		transition:
			color 0.15s ease,
			background-color 0.15s ease;
	}
	.news-x:hover {
		color: #1c1c1e;
		color: var(--ink);
		background: var(--hover-wash);
	}
	.news-x :global(.action-glyph) {
		height: 1em;
		margin: auto;
	}
	.news-meta {
		margin: 0;
		min-height: 1.3em;
		font-size: var(--control-font);
		font-weight: 600;
		color: var(--ink);
	}
	.news-note {
		margin: 0;
		color: #6e6e73;
		color: var(--muted);
		font-size: calc(0.9 * var(--u, 1rem));
	}
	.news-retry {
		align-self: flex-start;
		border: 1px solid #e5e5ea;
		border-color: var(--line-soft);
		background: transparent;
		color: #1c1c1e;
		color: var(--ink);
		border-radius: calc(0.6 * var(--u, 1rem));
		padding: calc(0.4 * var(--u, 1rem)) calc(0.9 * var(--u, 1rem));
		font-size: calc(0.85 * var(--u, 1rem));
		min-height: calc(2.5 * var(--u, 1rem));
		cursor: pointer;
	}

	/* Grid: as many 12.5em columns as fit. The list is the query
	container and its em is a damped text size (the text scale to the
	0.6 power: 200% text makes 1.5x columns, 300% makes 1.9x), so big
	type drops columns late instead of at the first step past 200%,
	and headlines (which ride the full --t) wrap inside them. Cards
	size their own text from --t and --u, never this em. */
	.news-cards {
		/* Webviews without pow() keep the undamped text size. */
		font-size: var(--t);
		font-size: calc(1rem * pow(var(--font-scale, 1), 0.6));
		container-type: inline-size;
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 12.5em), 1fr));
		gap: 0.6em;
	}
	.news-item {
		min-width: 0;
		display: flex;
		transition:
			opacity 0.16s ease,
			transform 0.16s ease;
	}
	.news-cards.leaving .news-item:not(.picked) {
		opacity: 0;
		transform: scale(0.97);
	}
	.news-card {
		min-width: 0;
		box-sizing: border-box;
		width: 100%;
		display: flex;
		flex-direction: column;
		gap: calc(0.5 * var(--u, 1rem));
		padding: 0 0 min(0.85em, 1.2rem);
		border: 1px solid #e5e5ea;
		border-color: var(--line-soft);
		border-radius: 0.95rem;
		background: #fff;
		background: var(--bg-raised);
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
		position: relative;
		transition: transform 0.18s cubic-bezier(0.2, 0.8, 0.2, 1);
	}
	/* Hover ring and shadow live on a layer that only fades: no
	border or shadow repaint per frame, same ease in and out. */
	.news-card::after {
		content: "";
		position: absolute;
		inset: -1px;
		border-radius: inherit;
		border: 1px solid #8e8e93;
		border-color: var(--line-hover);
		box-shadow: 0 10px 28px rgba(0, 0, 0, 0.28);
		opacity: 0;
		pointer-events: none;
		transition: opacity 0.18s cubic-bezier(0.2, 0.8, 0.2, 1);
	}
	/* WebKit blocks selection inside buttons. Stretch the thumbnail
	button across the card and put the selectable title above it. */
	.news-pick {
		border: 0;
		padding: 0;
		background: transparent;
		color: inherit;
		font: inherit;
		cursor: inherit;
	}
	.news-pick::after {
		content: "";
		position: absolute;
		inset: 0;
	}
	.news-card .news-headline {
		position: relative;
	}
	.news-card.waiting {
		cursor: progress;
	}
	@media (hover: hover) {
		.news-card:not(.waiting):hover {
			transform: translateY(-3px);
		}
		.news-card:not(.waiting):hover::after {
			opacity: 1;
		}
		.news-card:not(.waiting):hover .news-img.loaded {
			transform: scale(1.04);
		}
	}
	.news-card:has(.news-pick:enabled:active) {
		transform: translateY(-1px) scale(0.985);
		transition-duration: 0.1s;
	}
	.news-card:has(.news-pick:focus-visible),
	.news-start:focus-visible,
	.seg-opt:focus-visible,
	.news-chip:focus-visible {
		outline: 2px solid #007aff;
		outline-color: var(--accent);
		outline-offset: 2px;
	}
	.news-thumb {
		position: relative;
		display: block;
		width: 100%;
		aspect-ratio: 16 / 9;
		border-radius: 0.9rem 0.9rem 0 0;
		overflow: hidden;
		background: #e5e5ea;
		background: var(--line-soft);
	}
	.news-img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
		opacity: 0;
		transition:
			opacity 0.3s ease,
			transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1);
	}
	.news-img.loaded {
		opacity: 1;
	}
	.news-skel {
		position: absolute;
		inset: 0;
		overflow: hidden;
	}
	.news-img-fallback {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		color: #6e6e73;
		color: var(--muted);
		background: var(--bg-wash);
	}
	.news-img-fallback :global(.action-glyph) {
		height: 1.7em;
		opacity: 0.7;
	}
	.news-text {
		display: flex;
		flex-direction: column;
		gap: calc(0.3 * var(--u, 1rem));
		padding: 0.15em min(0.75em, 1.1rem) 0;
		min-width: 0;
	}
	.news-headline {
		overflow-wrap: anywhere;
		cursor: text;
		user-select: text;
		-webkit-user-select: text;
		font-size: calc(0.93 * var(--t, 1rem));
		font-weight: 600;
		line-height: 1.32;
		color: #1c1c1e;
		color: var(--ink);
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
		/* Three lines reserved: rows line up and nothing jumps
		when translated titles arrive. */
		min-height: calc(1.32em * 3);
	}
	/* Annotated cards grow a badge lane above the title: badges
	float a line above their quote and the clamp would eat them.
	Same dampened scale as the badge itself. */
	.news-card.has-marks .news-headline {
		padding-top: calc(1.25rem * (1 + (var(--font-scale, 1) - 1) * 0.3));
	}
	.news-source {
		order: -1;
		font-size: max(0.85rem, 0.8em);
		color: #6e6e73;
		color: var(--muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.skel-line {
		position: relative;
		display: block;
		height: calc(0.8 * var(--t, 1rem));
		margin: calc(0.22 * var(--t, 1rem)) 0;
		border-radius: calc(0.3 * var(--u, 1rem));
		overflow: hidden;
		background: #e5e5ea;
		background: var(--line-soft);
	}
	.skel-line.short {
		width: 70%;
	}
	.skel-line.tiny {
		width: 35%;
		height: calc(0.6 * var(--t, 1rem));
	}
	.skel-card {
		box-sizing: border-box;
		border: 1px solid #e5e5ea;
		border-color: var(--line-soft);
		border-radius: 0.95rem;
		padding: 0 0 min(0.85em, 1.2rem);
		display: flex;
		flex-direction: column;
		gap: calc(0.5 * var(--u, 1rem));
		background: #fff;
		background: var(--bg-raised);
	}
	.skel-card .news-text {
		/* Same footprint as a real headline block plus source. */
		min-height: calc(
			calc(0.93 * var(--t, 1rem)) * 1.32 * 3 + calc(1.3 * var(--t, 1rem))
		);
	}

	/* List rows with a thumbnail wherever the grid would fall to one
	column (two 12.5em columns plus the 0.6em gap), so no width or
	text size ever gets one huge picture per story. em in a container
	query is the container's font size (the damped unit above), so
	this follows the text size; calc(var()) is not allowed here
	(lightningcss rejects it). The thumbnail grows with that unit
	too, up to a third of the row, so giant text never pairs with a
	stamp-sized picture. */
	@container (width < 25.75em) {
		.news-card,
		.skel-card {
			display: grid;
			grid-template-columns: min(6.5em, 33%) minmax(0, 1fr);
			align-items: start;
			gap: calc(0.7 * var(--u, 1rem));
			padding: calc(0.5 * var(--u, 1rem));
		}
		.news-thumb {
			aspect-ratio: 4 / 3;
			border-radius: 0.5rem;
		}
		.news-text {
			padding: 0;
		}
		.news-headline {
			min-height: 0;
		}
		.skel-card .news-text {
			min-height: 0;
		}
	}

	@keyframes news-in {
		from {
			opacity: 0;
			transform: translateY(10px);
		}
	}
	/* Reduce Motion: fade in where it would rise. */
	@keyframes news-fade {
		from {
			opacity: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.news-panel {
			animation: news-fade 0.22s ease both;
		}
	}

	/* Keep edition controls on the feed. The selected story has its own
	back action, and one primary action below the session settings. */
	.news-stage {
		font-size: var(--u);
		width: min(100%, max(42rem, 38em));
		align-self: center;
		container-type: inline-size;
	}
	.session {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.stage-nav,
	.stage-card,
	.back {
		display: flex;
		align-items: center;
	}
	.stage-nav {
		justify-content: space-between;
		margin-bottom: 0.3rem;
	}
	.back {
		gap: 0.45em;
		padding: 0.45em 0;
		font: inherit;
		font-size: 0.87em;
		background: transparent;
		border: none;
		color: var(--muted);
		cursor: pointer;
	}
	.back:enabled:hover {
		color: var(--ink);
	}
	.back svg {
		width: 1em;
		flex: none;
	}
	.stage-card {
		gap: 0.85em;
		padding: 0.55em 0 0.9em;
		border-bottom: 1px solid var(--line);
	}
	.stage-thumb {
		flex: 0 0 min(26%, 7.5em);
	}
	.stage-thumb img {
		display: block;
		width: 100%;
		aspect-ratio: 16/10;
		object-fit: cover;
		border-radius: 0.65rem;
	}
	.stage-text {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 0.25em;
	}
	.stage-text .news-headline {
		min-height: 0;
		display: block;
		overflow: visible;
		line-height: 1.25;
		font-size: max(1.2em, var(--t));
		text-wrap: pretty;
	}
	.stage-opts {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.65em;
		padding: 0.9em 0;
	}
	.opt-row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.8fr);
		gap: 0.65em;
		align-items: center;
	}
	.opt-label {
		font-size: 0.88em;
		line-height: 1.3;
		color: var(--muted);
		text-wrap: pretty;
	}
	.seg {
		display: flex;
		flex-wrap: wrap;
		gap: 0.2rem;
		padding: 0.2rem;
		border-radius: 0.75rem;
		background: var(--bg-wash);
	}
	.seg-opt {
		flex: 1 1 0;
		min-width: min(100%, 2.35em);
		min-height: max(2.25rem, 2.12em);
		padding: 0.35em;
		border: 1px solid transparent;
		border-radius: 0.55rem;
		background: transparent;
		color: var(--muted);
		font: inherit;
		font-size: 0.89em;
		font-weight: 550;
		cursor: pointer;
		transition:
			background-color 0.18s,
			color 0.18s;
	}
	.seg-opt:hover {
		color: var(--ink);
	}
	.seg-opt.on {
		background: var(--bg);
		border-color: var(--line-soft);
		box-shadow: 0 1px 4px rgb(0 0 0 / 0.12);
		color: var(--ink);
	}
	.news-start {
		min-height: max(2.8rem, 2.55em);
		margin-top: 0.25em;
		border: 0;
		padding: 0.5em;
		border-radius: 0.75rem;
		background: var(--accent);
		color: var(--accent-ink);
		font: inherit;
		font-size: 0.95em;
		font-weight: 600;
		cursor: pointer;
		transition: opacity 0.15s;
	}
	.news-start:hover:enabled {
		opacity: 0.9;
	}
	.news-start:disabled {
		opacity: 0.55;
		cursor: default;
	}
	@container (width < 32em) {
		.opt-row {
			grid-template-columns: minmax(0, 1fr);
			gap: 0.28em;
		}

		.stage-text .news-headline {
			font-size: max(1.08em, 0.88 * var(--t));
		}
		.opt-row:first-child .seg-opt {
			flex-basis: 6em;
		}
	}
	@container (width < 15.5em) {
		.seg-opt {
			flex-basis: 30%;
		}
	}
	@container (width < 15em) {
		.stage-card {
			flex-direction: column;
			align-items: stretch;
			gap: 0.45em;
		}
		.stage-thumb {
			flex: auto;
		}
		.stage-thumb img {
			height: clamp(4rem, 12vh, 7rem);
		}
	}
	.stage-note {
		flex-wrap: wrap;
		text-align: center;
		margin: -0.35rem 0 0;
		min-height: 1.4em;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: calc(0.6 * var(--u, 1rem));
		font-size: calc(0.82 * var(--u, 1rem));
		color: #6e6e73;
		color: var(--muted);
	}
	.news-dots::after {
		content: "…";
	}

	@media (prefers-reduced-motion: no-preference) {
		.news-skel::after,
		.skel-line::after {
			content: "";
			position: absolute;
			inset: 0;
			background: linear-gradient(
				90deg,
				transparent,
				var(--line-hover, rgba(142, 142, 147, 0.35)),
				transparent
			);
			opacity: 0.35;
			transform: translateX(-100%);
			animation: news-shimmer 1.4s ease-in-out infinite;
		}
		@keyframes news-shimmer {
			to {
				transform: translateX(100%);
			}
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.news-panel *,
		.news-panel *::before,
		.news-panel *::after {
			animation: none !important;
			transition: none !important;
		}
	}
</style>
