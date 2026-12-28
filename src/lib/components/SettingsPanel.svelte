<script lang="ts">
	import type { ChatState } from "$lib/chat";
	import { ui } from "$lib/ui.svelte";
	import { licensesView } from "$lib/overlays.svelte";
	import { activeProviderSettings, type AppSettings } from "$lib/settings";
	import { getProviderDef, providerKeyMissing } from "$lib/providers/registry";
	import type { VoiceLangFollow } from "$lib/voiceTiers";
	import { tauriBackendAvailable } from "$lib/secrets";
	import { updateRouteFor } from "$lib/updates";
	import { isIOSUserAgent } from "$lib/platform";
	import { getCurrentWindow } from "@tauri-apps/api/window";
	import { onMount } from "svelte";
	import ProviderPanel from "./settings/ProviderPanel.svelte";
	import DefaultsPanel from "./settings/DefaultsPanel.svelte";
	import AppearancePanel from "./settings/AppearancePanel.svelte";
	import ReadingPanel from "./settings/ReadingPanel.svelte";
	import VoiceSection from "./settings/VoiceSection.svelte";
	import LayoutPanel from "./settings/LayoutPanel.svelte";
	import UpdatesPanel from "./settings/UpdatesPanel.svelte";
	import "./settings/panels.css";

	interface Props {
		history?: ChatState | undefined;
		settings: AppSettings;
		/** Drawer open: an opening with no usable key lands on Model. */
		open?: boolean;
		onClose: () => void;
		/** Field commits (key paste/blur) persist through the page. */
		onCommit: () => void;
		/** Opens the shortcuts modal (owned by the page). */
		onShortcuts: () => void;
		/** Game-line overlay toggle (page opens/closes the window). */
		onGameLineToggle: () => void;
		/** Phone UI: hover doesn't exist, so the hover toggles read as a note. */
		androidUI?: boolean;
		/** Follow-chat voice target (page pill state); omitted in
		unit renders, where the voice panel falls back. */
		followVoice?: VoiceLangFollow | null;
		/** Double-tap the settings top: expand the window like the main
		top bar (the page owns the shell zoom). */
		onExpand?: (event: MouseEvent) => void;
		/** Desktop window: the groups list down the left and the live
		sample pinned over the scroll. */
		windowed?: boolean;
		/** Update results ride the page toast (auto-dismiss, no layout
		shift) instead of an inline popup. Falls back to inline text
		when the page passes none. */
		onToast?: (message: string) => void;
		/** Read the voice sample (Voice → Test voice), or stop it. */
		onTestVoice?: (() => void) | undefined;
		/** The voice sample is playing. */
		voiceTesting?: boolean;
	}

	let {
		history,
		settings = $bindable(),
		open = false,
		onClose,
		onCommit,
		onShortcuts,
		onGameLineToggle,
		androidUI = false,
		followVoice = null,
		onToast,
		onExpand,
		windowed = false,
		onTestVoice,
		voiceTesting = false
	}: Props = $props();
	/** What covers the top of the scroller: the jump bar on the sheet
	(the window's groups list sits beside the groups instead). */
	const coverHeight = (): number => (windowed ? 0 : navEl?.offsetHeight) ?? 0;
	const buildStamp = import.meta.env.VITE_BUILD_STAMP ?? "release";
	const appVersion = import.meta.env.VITE_APP_VERSION ?? "";
	const showStamp = !import.meta.env.DEV;
	onMount(() => {
		// Browser voice-install guidance (no shell, so no inventory API
		// and no Rust opener): the OS-specific path below. Browsers
		// cannot install voices themselves.
		// Checkbox labels toggle on click — except when the click ends a
		// text selection: highlighting label text must not flip the box
		// (a plain click still toggles, including clicks straight on the
		// box itself, which never extend a selection). A vanilla capture
		// listener, so no per-label Svelte handler is needed.
		const keepSelectionWithoutToggle = (event: MouseEvent): void => {
			const target = event.target;
			if (!(target instanceof HTMLElement)) return;
			if (!target.closest(".settings-panel label.check")) return;
			const selection = window.getSelection();
			if (selection && !selection.isCollapsed) event.preventDefault();
		};
		document.addEventListener("click", keepSelectionWithoutToggle, true);
		return () => {
			document.removeEventListener("click", keepSelectionWithoutToggle, true);
		};
	});
	/** Section jump bar: every group stays in one scroll (search by
	eye still works), the bar jumps between them and marks where
	you are. */
	const SECTIONS = [
		["reading", "Reading"],
		["voice", "Voice"],
		["layout", "Layout"],
		["look", "Look"],
		["chat", "Chat"],
		["model", "Model"],
		["updates", "Updates"]
	] as const;
	type SectionId = (typeof SECTIONS)[number][0];
	/** Updates sits at the bottom, under Model: the sidebar reaches it
	in one click wherever the updater exists (the phone pill row stays
	at six). */
	const sections = $derived(
		SECTIONS.filter(
			([id]) =>
				id !== "updates" ||
				(!androidUI &&
					updateRouteFor(
						false,
						tauriBackendAvailable(),
						import.meta.env.DEV,
						isIOSUserAgent(navigator.userAgent)
					).kind !== "none")
		)
	);
	let navEl: HTMLElement | undefined = $state();
	let current = $state<SectionId>("reading");
	// The tab for the section in view stays in sight on a narrow sheet
	// (Model was cut off at the end of the row).
	$effect(() => {
		const tab = navEl?.querySelector<HTMLElement>(
			`button[aria-current="true"]`
		);
		void current;
		// The strip alone scrolls (scrollIntoView would also move the
		// page and cut short the jump to the section).
		const nav = navEl;
		if (!tab || !nav) return;
		const left = tab.offsetLeft - nav.offsetLeft;
		if (left < nav.scrollLeft)
			nav.scrollTo({ left: left - 8, behavior: "smooth" });
		else if (left + tab.offsetWidth > nav.scrollLeft + nav.clientWidth)
			nav.scrollTo({
				left: left + tab.offsetWidth - nav.clientWidth + 8,
				behavior: "smooth"
			});
	});
	function scroller(): HTMLElement | null {
		return navEl?.closest<HTMLElement>(".settings-panel") ?? null;
	}
	function jump(id: SectionId, instant = false): void {
		const target = document.getElementById(`settings-${id}`);
		const box = scroller();
		if (!target || !box || !navEl) return;
		current = id;
		const reduce = window.matchMedia?.(
			"(prefers-reduced-motion: reduce)"
		).matches;
		// The browser places it, under the tab bar: rect maths against
		// scrollTop overshot under the interface size's zoom (the jump
		// to Chat landed past it at 130%).
		target.style.scrollMarginTop = `${coverHeight()}px`;
		target.scrollIntoView({
			block: "start",
			behavior: reduce || instant ? "auto" : "smooth"
		});
	}
	/** Nothing sends without a key, so an opening that lacks one
	starts on the key field instead of Reading. A keyless provider
	(DeepSeek through the Mac or the site's login) lacks nothing. */
	let wasOpen = false;
	$effect(() => {
		const opening = open && !wasOpen;
		wasOpen = open;
		if (!opening) return;
		const def = getProviderDef(
			settings.activeProviderId,
			settings.customProviders
		);
		if (
			providerKeyMissing(
				activeProviderSettings(settings).apiKey,
				def.keyless === true
			) &&
			!def.publicModels
		)
			jump("model", true);
	});
	$effect(() => {
		const box = scroller();
		if (!box || !navEl) return;
		const nav = navEl;
		const spy = (): void => {
			const line = windowed
				? box.getBoundingClientRect().top + coverHeight() + 12
				: nav.getBoundingClientRect().bottom + 12;
			let seen: SectionId = SECTIONS[0][0];
			for (const [id] of sections) {
				const el = document.getElementById(`settings-${id}`);
				if (el && el.getBoundingClientRect().top <= line) seen = id;
			}
			// Scrolled to the end: the last group wins even if short.
			if (box.scrollTop + box.clientHeight >= box.scrollHeight - 2)
				seen = sections[sections.length - 1]![0];
			current = seen;
		};
		box.addEventListener("scroll", spy, { passive: true });
		return () => box.removeEventListener("scroll", spy);
	});
	let headDown: { x: number; y: number } | null = null;
	function dragHead(event: MouseEvent): void {
		if (event.button !== 0) return;
		headDown = { x: event.screenX, y: event.screenY };
		if (!tauriBackendAvailable()) return;
		try {
			getCurrentWindow()
				.startDragging()
				.catch((error: unknown) => {
					console.warn(
						"Window drag failed:",
						error instanceof Error ? error.message : String(error)
					);
				});
		} catch (error) {
			console.warn(
				"Window drag failed:",
				error instanceof Error ? error.message : String(error)
			);
		}
	}
	let headCloseTimer: ReturnType<typeof setTimeout> | null = null;
	function closeFromHead(event: MouseEvent): void {
		const down = headDown;
		headDown = null;
		if (down && Math.hypot(event.screenX - down.x, event.screenY - down.y) > 5)
			return;
		// Single click closes on a short fuse: a double-tap cancels the
		// close and expands instead (same gesture split the main top bar
		// uses between click-drag and double-click zoom).
		if (headCloseTimer) clearTimeout(headCloseTimer);
		headCloseTimer = setTimeout(() => {
			headCloseTimer = null;
			onClose();
		}, 220);
	}
	function expandFromHead(event: MouseEvent): void {
		if (headCloseTimer) {
			clearTimeout(headCloseTimer);
			headCloseTimer = null;
		}
		onExpand?.(event);
	}
</script>

<div
	class="panel-head"
	data-tauri-drag-region
	role="button"
	tabindex="0"
	aria-label={ui("Close settings")}
	title={ui("Close settings")}
	onmousedown={dragHead}
	onclick={closeFromHead}
	ondblclick={expandFromHead}
	onkeydown={(e) => {
		if (e.key === "Enter" || e.key === " ") {
			e.preventDefault();
			onClose();
		}
	}}
></div>
<nav
	class="settings-nav"
	bind:this={navEl}
	aria-label={ui("Settings sections")}
>
	{#if windowed}
		<button
			type="button"
			class="settings-close"
			aria-label={ui("Close settings")}
			onclick={onClose}
			><svg viewBox="0 0 16 16" aria-hidden="true"
				><path d="M4 4l8 8M12 4l-8 8" /></svg
			></button
		>
	{/if}
	{#each sections as [id, label] (id)}
		<button
			type="button"
			class:current={current === id}
			aria-current={current === id ? "true" : undefined}
			onclick={() => jump(id)}>{ui(label)}</button
		>
	{/each}
</nav>
<ReadingPanel bind:settings sample={!windowed} />
<VoiceSection
	bind:settings
	{androidUI}
	{followVoice}
	{onTestVoice}
	{voiceTesting}
/>
<LayoutPanel bind:settings {androidUI} />
<AppearancePanel bind:settings />
<DefaultsPanel
	{history}
	{open}
	bind:settings
	{androidUI}
	gameLineToggle={onGameLineToggle}
/>
<ProviderPanel bind:settings {onCommit} />
<div class="keys-updates" id="settings-updates">
	<section aria-labelledby="keys-heading">
		<h2 id="keys-heading">
			{androidUI ? ui("Touch gestures") : ui("Keyboard shortcuts")}
		</h2>
		<button type="button" class="row-go" onclick={onShortcuts}>
			<span class="vh"
				>{androidUI ? ui("Show all gestures") : ui("Shortcuts")}</span
			>
		</button>
	</section>
	<UpdatesPanel {androidUI} {onToast} />
	<section aria-labelledby="licenses-heading">
		<h2 id="licenses-heading">{ui("Licenses")}</h2>
		<button
			type="button"
			class="row-go"
			onclick={() => (licensesView.open = true)}
		>
			<span class="vh">{ui("Licenses")}</span>
		</button>
	</section>
</div>
{#if showStamp}
	<p class="build-stamp">
		{appVersion
			? `v${appVersion} · ${ui("build {0}", buildStamp)}`
			: ui("build {0}", buildStamp)}
	</p>
{/if}
