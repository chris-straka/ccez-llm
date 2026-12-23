<!-- Voice: which voice reads, how fast and how loud, and the
big-word reader. Volumes are the only sliders (continuous, judged by
ear); speed steps in 0.05× rungs. -->
<script lang="ts">
	import { ui } from "$lib/ui.svelte";
	import {
		LISTEN_VOLUME_MAX,
		VOICE_SPEED_DEFAULT,
		type AppSettings
	} from "$lib/settings";
	import { VOICE_SPEED_LADDER, trimNumber } from "$lib/settingSteps";
	import type { VoiceLangFollow } from "$lib/voiceTiers";
	import ActionIcon from "../ActionIcon.svelte";
	import Slider from "./Slider.svelte";
	import Stepper from "./Stepper.svelte";
	import VoicePanel from "./VoicePanel.svelte";
	import SettingRow from "./SettingRow.svelte";
	import { slide } from "svelte/transition";
	import "./panels.css";

	interface Props {
		settings: AppSettings;
		androidUI: boolean;
		followVoice?: VoiceLangFollow | null;
		/** Read a sample line with the current voice, speed and
		volume (or stop it); absent hides the row. */
		onTestVoice?: (() => void) | undefined;
		/** The sample is playing (the button reads Stop). */
		voiceTesting?: boolean;
	}

	let {
		settings = $bindable(),
		androidUI,
		followVoice = null,
		onTestVoice,
		voiceTesting = false
	}: Props = $props();

	const percent = (v: number): string => `${Math.round(v * 100)}%`;
	/** The way the reader had before it was switched off. */
	let lastReaderMode = $state<"follow" | "tap">(
		settings.readerMode === "tap" ? "tap" : "follow"
	);
</script>

<section id="settings-voice" aria-labelledby="voice-heading">
	<h2 id="voice-heading">{ui("Voice")}</h2>
	<VoicePanel bind:settings {androidUI} {followVoice} />
	{#if onTestVoice}
		<SettingRow name={ui("Test voice")}>
			<button
				type="button"
				class="set-action voice-test"
				aria-pressed={voiceTesting}
				onclick={onTestVoice}
			>
				<ActionIcon kind="speak" />
				{voiceTesting ? ui("Stop") : ui("Play sample")}
			</button>
		</SettingRow>
	{/if}
	<Stepper
		label={ui("Voice speed")}
		ariaLabel={ui("Voice speed")}
		value={settings.voiceSpeed ?? VOICE_SPEED_DEFAULT}
		ladder={VOICE_SPEED_LADDER}
		format={(v: number) => `${trimNumber(v)}×`}
		defaultValue={VOICE_SPEED_DEFAULT}
		resetTitle={ui("Reset to normal speed")}
		onChange={(v: number) => (settings.voiceSpeed = v)}
	/>
	<Slider
		label={ui("Voice volume")}
		ariaLabel={ui("Voice volume percent")}
		value={settings.voiceVolume}
		min={0}
		max={1}
		step={0.05}
		format={percent}
		defaultValue={1}
		resetTitle={ui("Reset to full volume")}
		onChange={(v: number) => (settings.voiceVolume = v)}
	/>
	<!-- Drill audio level, here rather than beside the clip so a stray
	click mid-drill never changes it. Up to 200%: dubbed tracks can run
	quieter than the voice. -->
	<Slider
		label={ui("Video volume")}
		ariaLabel={ui("Video volume percent")}
		value={settings.listenVolume}
		min={0}
		max={LISTEN_VOLUME_MAX}
		step={0.05}
		format={percent}
		defaultValue={1}
		resetTitle={ui("Reset to full volume")}
		onChange={(v: number) => (settings.listenVolume = v)}
	/>
	<!-- A checkbox like every other on/off (owner, 2026-12-11); how it
	reads shows only once it's on (owner, 2026-11-04: Off beside the two
	ways looked like three ways). Back on, the way it had. -->
	<div class="reader-setting">
		<label class="check">
			<input
				type="checkbox"
				checked={settings.readerMode !== "off"}
				onchange={(e) =>
					(settings.readerMode = e.currentTarget.checked
						? lastReaderMode
						: "off")}
			/>
			<span>{ui("Big-word reader")}</span>
		</label>
		{#if settings.readerMode !== "off"}
			<div class="reader-ways" transition:slide={{ duration: 180 }}>
				<div
					class="segmented"
					role="radiogroup"
					aria-label={ui("How it moves on")}
				>
					{#each [["follow", "Follows the voice"], ["tap", "Tap for next"]] as const as [mode, label] (mode)}
						<button
							type="button"
							role="radio"
							aria-checked={settings.readerMode === mode}
							class:selected={settings.readerMode === mode}
							onclick={() => (settings.readerMode = lastReaderMode = mode)}
							>{ui(label)}</button
						>
					{/each}
				</div>
				<div
					class="segmented"
					role="radiogroup"
					aria-label={ui("Words at a time")}
				>
					{#each [[1, "1 word"], [2, "2"], [3, "3"], [0, "Auto"]] as const as [n, label] (n)}
						<button
							type="button"
							role="radio"
							aria-checked={settings.readerWords === n}
							class:selected={settings.readerWords === n}
							onclick={() => (settings.readerWords = n)}>{ui(label)}</button
						>
					{/each}
				</div>
			</div>
		{/if}
	</div>
</section>

<style>
	.reader-ways {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		margin-top: 0.7rem;
	}

	/* The shared action pill (panels.css), with its icon; lit while
	the sample plays. */
	.voice-test {
		display: inline-flex;
		align-items: center;
		gap: 0.4em;
	}
	.voice-test[aria-pressed="true"] {
		border-color: var(--accent);
	}
	.voice-test :global(svg) {
		width: 1.05em;
		height: 1.05em;
	}
</style>
