<script lang="ts">
	import { ui } from "$lib/ui.svelte";
	import type { AppSettings } from "$lib/settings";
	import { langNameForTag } from "$lib/languages";
	import { tauriBackendAvailable } from "$lib/secrets";
	import { currentPlatform, isIOSUserAgent } from "$lib/platform";
	import {
		nativeTtsSupported,
		nativeTtsLastError,
		friendlyNativeError,
		nativeVoices,
		openVoiceSettings,
		type NativeVoice
	} from "$lib/nativeTts";
	import {
		voicesForLang,
		allVoicesForLang,
		autoVoiceForLang,
		installedLangs,
		voiceLangOptions,
		type VoiceLangFollow
	} from "$lib/voiceTiers";
	import ActionIcon from "../ActionIcon.svelte";
	import { onMount } from "svelte";
	import SettingRow from "./SettingRow.svelte";
	import "./panels.css";

	interface Props {
		settings: AppSettings;
		androidUI: boolean;
		/** Follow-chat voice target (page pill state); omitted in
		unit renders, where it falls back to the current tag. */
		followVoice?: VoiceLangFollow | null;
	}

	let {
		settings = $bindable(),
		androidUI,
		followVoice = null
	}: Props = $props();
	/** The system's voice engine answers (the app shell: macOS,
	Windows, Linux, Android, iOS). */
	let nativeVoice = $state(false);
	/** Tauri shell on Windows: the Rust opener lands on Speech
	settings (Manage voices lives there). */
	let isWindowsShell = $state(false);
	/** Tauri shell on Linux: voices come from the desktop's speech
	engine, with no settings page to open. */
	let isLinuxShell = $state(false);
	/** The system's voice settings didn't open. */
	let voiceSetupError = $state(false);
	/** Inventory probe failed (bridge error, not "no voices"): keep the toggle usable. */
	let voiceLoadError = $state("");
	/** Full installed inventory behind the voice picker. */
	let installedVoices = $state<NativeVoice[]>([]);
	let voicesLoaded = $state(false);
	/** Picker options follow the Latin-script voice language field. */
	const voiceLangTag = $derived(settings.voiceLang?.trim() || "en-US");
	/** Human language name for the follow-chat row (falls back to the tag). */
	const voiceLangName = $derived(langNameForTag(voiceLangTag));
	/* Desktop picker source: macOS tiers premium/enhanced out of the
	registry, but Windows (SAPI) and Linux (Speech Dispatcher/espeak)
	report every voice at quality 1 — the premium/enhanced gate would
	list nothing there, so those shells list every installed voice
	(like Android, which has no tiers either). */
	const voiceOptions = $derived(
		isWindowsShell || isLinuxShell
			? allVoicesForLang(installedVoices, voiceLangTag)
			: voicesForLang(installedVoices, voiceLangTag)
	);
	/** Android picker: no quality gate — Android has no premium/enhanced tiers. */
	const androidVoiceOptions = $derived(
		allVoicesForLang(installedVoices, voiceLangTag)
	);
	/** The voices the picker lists on this platform. */
	const pickerOptions = $derived(
		androidUI ? androidVoiceOptions : voiceOptions
	);
	/** Phones stack a picker under its name; their ids differ so both
	layouts can be told apart. */
	const rowLayout = $derived(androidUI ? "stacked" : "inline");
	const idSuffix = $derived(androidUI ? "-android" : "");
	/** macOS lists only premium and enhanced voices; the rest list all. */
	const noVoicesNote = $derived(
		androidUI || isWindowsShell || isLinuxShell
			? ui("No {0} voices installed.", voiceLangTag)
			: ui("No premium or enhanced {0} voices installed.", voiceLangTag)
	);
	/** Linux and iOS have no voice settings page the app can open. */
	const canOpenSetup = $derived(
		androidUI ? !isIOSUserAgent(navigator.userAgent) : !isLinuxShell
	);
	/** Where the pill lands, and on the Mac the way on from there (no
	link reaches deeper than the Accessibility pane). */
	const setupTitle = $derived(
		androidUI
			? "Open text-to-speech settings"
			: isWindowsShell
				? "Speech → Manage voices → Add voices"
				: "Accessibility → Read & Speak → System Voice → Manage Voices"
	);
	/** Follow-chat target, resolved: the pill locale from the page,
	else the current tag (choosing it unpins back to automatic). */
	const follow = $derived(
		followVoice ?? { tag: voiceLangTag, name: voiceLangName }
	);
	/** Picker label for a language tag ("English · en-US", bare tag
	when the name is unknown). */
	function langTagLabel(tag: string): string {
		const name = langNameForTag(tag);
		return name === tag ? tag : `${ui(name)} · ${tag}`;
	}
	/** Language picker options (desktop and Android share them):
	follow-chat first, installed engine tags next, the current tag
	kept even when it matches nothing installed (a custom locale is
	still selectable, never silently dropped). */
	const langOptions = $derived(
		voiceLangOptions(
			installedLangs(installedVoices),
			voiceLangTag,
			follow,
			langTagLabel
		)
	);
	/** Language commit: the follow row unpins back to automatic, any
	other tag pins as a deliberate pick. Like every settings field,
	persistence rides onCommit — nothing saves mid-pick. */
	function commitLangTag(next: string): void {
		if (!next) return;
		if (next === follow.tag) {
			settings.voiceLang = follow.tag;
			settings.voiceLangPinned = false;
		} else {
			settings.voiceLang = next;
			settings.voiceLangPinned = true;
		}
	}
	/** The voice Auto would use next for the tag above (label only —
	the bridge stays authoritative at speak time). */
	const autoVoice = $derived(
		autoVoiceForLang(installedVoices, voiceLangTag, settings.nativeVoiceId)
	);
	/* No appended category: Apple's registry names already carry it
	("Ava (Premium)"), and Siri's have none to repeat. */
	const autoLabel = $derived(
		autoVoice ? ui("Auto - {0}", autoVoice.name) : ui("Auto")
	);
	// A picked voice never reads another language: when the tag moves on
	// from the saved pick, fall back to Auto instead of a blank field.
	$effect(() => {
		// Never wipe during load or bridge failure: on boot the restored
		// pick briefly matches an empty inventory, and a failed probe is
		// not evidence the voice is gone (speak time falls back to Auto).
		if (!voicesLoaded || voiceLoadError) return;
		if (
			settings.nativeVoiceId &&
			!pickerOptions.some((v) => v.id === settings.nativeVoiceId)
		) {
			settings.nativeVoiceId = null;
		}
	});
	const inShell = tauriBackendAvailable();
	let refreshingVoices = $state(false);
	/**
	 * Last manual refresh outcome ("Found 2 new voices", "Voice list
	 * is up to date"): the re-check reads the same OS registry, so
	 * without this the button looks dead. Empty until the first
	 * manual refresh — the mount load stays silent.
	 */
	let voiceRefreshNote = $state("");
	async function loadVoices(announce = false): Promise<void> {
		refreshingVoices = true;
		if (announce) voiceRefreshNote = "";
		const before = installedVoices.length;
		try {
			const supported = await nativeTtsSupported();
			nativeVoice = supported;
			// A persisted "native" choice from another machine is meaningless here.
			if (!supported) {
				if (settings.voiceEngine === "native") settings.voiceEngine = "web";
				voiceLoadError = friendlyNativeError(
					nativeTtsLastError() ?? "Native speech is not available."
				);
				return;
			}
			const installed = await nativeVoices();
			const probeError = nativeTtsLastError();
			if (probeError) {
				// The bridge failed: say so, and keep a persisted "native"
				// choice alone — an empty inventory is not evidence of no voices.
				voiceLoadError = friendlyNativeError(probeError);
				voicesLoaded = true;
				return;
			}
			// macOS always reads with system voices (the engine picker is
			// gone): a persisted "web" choice from an older build flips
			// back silently. Android's pin lives in the page probe.
			if (!androidUI && settings.voiceEngine !== "native")
				settings.voiceEngine = "native";
			voiceLoadError = "";
			installedVoices = installed;
			// A picked voice that is no longer installed falls back to auto.
			if (
				settings.nativeVoiceId &&
				!installed.some((v) => v.id === settings.nativeVoiceId)
			) {
				settings.nativeVoiceId = null;
			}
			voicesLoaded = true;
			if (announce) {
				const found = installed.length - before;
				voiceRefreshNote =
					found > 0
						? found === 1
							? ui("Found 1 new voice.")
							: ui("Found {0} new voices.", found)
						: "Voice list is up to date.";
			}
		} finally {
			refreshingVoices = false;
		}
	}
	async function openVoiceSetup() {
		voiceSetupError = false;
		try {
			// Own Rust command (`open` CLI): no plugin scope to misconfigure.
			await openVoiceSettings();
		} catch (error) {
			// Stays until the next try: the pill's tooltip names the way.
			console.warn("Could not open the voice settings:", error);
			voiceSetupError = true;
		}
	}
	onMount(() => {
		try {
			const { isMac, isWindows } = currentPlatform();
			isWindowsShell = inShell && !androidUI && !isMac && isWindows;
			isLinuxShell = inShell && !androidUI && !isMac && !isWindows;
		} catch {
			isWindowsShell = false;
			isLinuxShell = false;
		}
		void loadVoices();
	});
</script>

{#snippet refreshButton()}
	<button
		type="button"
		class="voice-refresh"
		title={refreshingVoices ? ui("Checking…") : ui("Check for new voices")}
		aria-label={refreshingVoices
			? ui("Checking for new voices")
			: ui("Check for new voices")}
		onclick={() => void loadVoices(true)}
		disabled={refreshingVoices}
	>
		<ActionIcon kind="rerun" />
	</button>
{/snippet}
<!-- The way to more voices: the system's own settings page, one pill.
With no voice for the language, the line says so and carries the
re-check the picker row would have had. -->
{#snippet addVoices(note: string)}
	{#if note || canOpenSetup}
		<div class="voice-add">
			{#if note}
				<span class="note" role="status">{ui(note)}</span>
				{@render refreshButton()}
			{/if}
			{#if canOpenSetup}
				<button
					type="button"
					class="set-action"
					title={ui(setupTitle)}
					onclick={openVoiceSetup}>{ui("Add voices")}</button
				>
			{/if}
			{#if voiceSetupError}
				<span class="note" role="alert">{ui("Couldn't open settings.")}</span>
			{/if}
		</div>
	{/if}
{/snippet}
{#if nativeVoice}
	<!-- One engine (system voices), so no heading and no engine pill:
	the language, then its voice. Phones stack each under its name. -->
	{#if voiceLoadError}
		<p class="note" role="alert">
			{ui("Couldn't load the voice list:")}
			{ui(voiceLoadError)}
		</p>
		{@render addVoices("")}
	{:else}
		<!-- Language first: the picker below lists voices for this tag.
		Every option names an installed voice (or the follow-chat
		target), so no tag ever needs typing. -->
		<SettingRow
			name={ui("Voice language")}
			layout={rowLayout}
			class="voice-pick"
			labelId="voice-lang-label{idSuffix}"
		>
			<div class="voice-pick-row">
				<select
					value={voiceLangTag}
					aria-labelledby="voice-lang-label{idSuffix}"
					onchange={(e) => commitLangTag(e.currentTarget.value)}
				>
					{#each langOptions as option (option.value)}
						<option value={option.value}
							>{option.value === follow.tag
								? ui("Follow chat language ({0})", ui(follow.name))
								: option.label}</option
						>
					{/each}
				</select>
			</div>
		</SettingRow>
		{#if pickerOptions.length > 0}
			<!-- A row, not a <label>: label clicks yank focus into
			the select, which fights selecting this text. -->
			<SettingRow
				name={ui("System voice ({0})", voiceLangTag)}
				layout={rowLayout}
				class="voice-pick"
				labelId="system-voice-label{idSuffix}"
			>
				<div class="voice-pick-row">
					<select
						value={settings.nativeVoiceId ?? ""}
						aria-labelledby="system-voice-label{idSuffix}"
						onchange={(e) => {
							settings.nativeVoiceId = e.currentTarget.value || null;
						}}
					>
						<option value="">{autoLabel}</option>
						{#each pickerOptions as option (option.id)}
							<option value={option.id}>
								{option.name}{option.lang.toLowerCase() ===
								voiceLangTag.toLowerCase()
									? ""
									: ` · ${option.lang}`}
							</option>
						{/each}
					</select>
					{@render refreshButton()}
				</div>
			</SettingRow>
			{@render addVoices("")}
		{:else if voicesLoaded}
			{@render addVoices(noVoicesNote)}
		{/if}
	{/if}
	{#if voiceRefreshNote !== ""}
		<p class="note" role="status">{ui(voiceRefreshNote)}</p>
	{/if}
	<!-- The mic toggle lives with the other checkboxes in DefaultsPanel's
	Messages group, not here under the voice pickers. -->
{:else if inShell && voiceLoadError && !androidUI}
	<p class="note" role="alert">
		{ui("System voices are unavailable:")}
		{ui(voiceLoadError)}
	</p>
{:else if !inShell && !androidUI}
	<p class="note voice-web">{ui("Web voices only in the browser preview.")}</p>
{/if}

<style>
	.voice-add {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem 0.6rem;
	}
	/* The window's controls sit at the row's far end. */
	:global(.windowed) .voice-add {
		justify-content: flex-end;
	}
</style>
