<!-- Reading: how messages read. A live sample sits on top (the
settings sheet covers the chat on phones), and every size or spacing
is a stepper. -->
<script lang="ts">
	import { ui } from "$lib/ui.svelte";
	import {
		LINE_HEIGHT_DEFAULT,
		MESSAGE_GAP_DEFAULT,
		type AppSettings
	} from "$lib/settings";
	import {
		ANN_POP_LADDER,
		LINE_HEIGHT_LADDER,
		MESSAGE_GAP_LADDER,
		TEXT_SIZE_LADDER,
		trimNumber
	} from "$lib/settingSteps";
	import SettingsSample from "./SettingsSample.svelte";
	import Stepper from "./Stepper.svelte";
	import "./panels.css";

	interface Props {
		settings: AppSettings;
		/** The live sample on top (the window shows the chat instead). */
		sample?: boolean;
	}

	let { settings = $bindable(), sample = true }: Props = $props();

	const percent = (v: number): string => `${Math.round(v)}%`;
	const pct = (scale: number | undefined): number =>
		Math.round((scale ?? 1) * 100);
</script>

<section id="settings-reading" aria-labelledby="reading-heading">
	<h2 id="reading-heading">{ui("Reading")}</h2>
	{#if sample}
		<SettingsSample {settings} />
	{/if}
	<Stepper
		typed
		label={ui("Text size")}
		ariaLabel={ui("Text size percent")}
		value={pct(settings.fontScale)}
		ladder={TEXT_SIZE_LADDER}
		format={percent}
		defaultValue={100}
		resetTitle={ui("Reset to the default size")}
		onChange={(v: number) => (settings.fontScale = v / 100)}
	/>
	<Stepper
		label={ui("Line spacing")}
		ariaLabel={ui("Line spacing")}
		value={settings.lineHeight ?? LINE_HEIGHT_DEFAULT}
		ladder={LINE_HEIGHT_LADDER}
		format={(v: number) => trimNumber(v)}
		defaultValue={LINE_HEIGHT_DEFAULT}
		resetTitle={ui("Reset to the default line spacing")}
		onChange={(v: number) => (settings.lineHeight = v)}
	/>
	<Stepper
		label={ui("Gap between msgs")}
		ariaLabel={ui("Gap size in rem")}
		value={settings.messageGap ?? MESSAGE_GAP_DEFAULT}
		ladder={MESSAGE_GAP_LADDER}
		format={(v: number) => `${trimNumber(v)} rem`}
		defaultValue={MESSAGE_GAP_DEFAULT}
		resetTitle={ui("Reset to the default gap")}
		onChange={(v: number) => (settings.messageGap = v)}
	/>
	<Stepper
		typed
		label={ui("Prompt text size")}
		ariaLabel={ui("Prompt text size percent")}
		value={pct(settings.promptScale)}
		ladder={TEXT_SIZE_LADDER}
		format={percent}
		defaultValue={100}
		resetTitle={ui("Reset to the default prompt size")}
		onChange={(v: number) => (settings.promptScale = v / 100)}
	/>
	<Stepper
		typed
		label={ui("Annotation popup size")}
		ariaLabel={ui("Annotation popup size percent")}
		value={pct(settings.annPopScale)}
		ladder={ANN_POP_LADDER}
		format={percent}
		defaultValue={100}
		resetTitle={ui("Reset to the default popup size")}
		onChange={(v: number) => (settings.annPopScale = v / 100)}
	/>
	<label class="check">
		<input type="checkbox" bind:checked={settings.scaleActionsWithFont} />
		<span>{ui("Scale msg icons with text size")}</span>
	</label>
</section>
