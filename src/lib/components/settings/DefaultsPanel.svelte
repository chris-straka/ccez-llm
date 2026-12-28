<script lang="ts">
	import { tick } from "svelte";
	import type { ChatState } from "$lib/chat";
	import { ui } from "$lib/ui.svelte";
	import { activeProviderSettings, type AppSettings } from "$lib/settings";
	import { thinkingFor, resolveThinkingId } from "$lib/providers/thinking";
	import { currentPlatform, micButtonsShown } from "$lib/platform";
	import { tauriBackendAvailable } from "$lib/secrets";
	import { micAvailable } from "$lib/voice";
	import DictionariesSection from "./DictionariesSection.svelte";
	import GrammarHistory from "./GrammarHistory.svelte";
	import { grammarReview } from "$lib/grammarReview.svelte";
	import HistoryBackup from "./HistoryBackup.svelte";
	import SettingRow from "./SettingRow.svelte";
	import "./panels.css";

	interface Props {
		open?: boolean;
		history?: ChatState | undefined;
		settings: AppSettings;
		androidUI: boolean;
		/** Game-line toggle (page opens/closes the window). */
		gameLineToggle: () => void;
	}

	let {
		history,
		open = false,
		settings = $bindable(),
		androidUI,
		gameLineToggle
	}: Props = $props();

	// Desktop rows only where the feature exists: window capture (and
	// the game line it feeds) is macOS-only, and Windows/Linux shells
	// have no dictation backend unless the webview brings one.
	const desktopOs = currentPlatform();
	const captureRows = desktopOs.isMac;
	const micRow = micButtonsShown(
		micAvailable(),
		tauriBackendAvailable(),
		desktopOs.isMac,
		false,
		false
	);
	// Packs need the native backend; the web build never downloads one.
	const dictionaries = tauriBackendAvailable();
	const reviewHint = $props.id();
	const deletionHint = reviewHint + "-delete";
	let confirmLimit = $state(false);
	let limitInput: HTMLInputElement;
	let cancelLimit = $state<HTMLButtonElement>();
	$effect(() => {
		if (!open || settings.keepRecentOnly) confirmLimit = false;
	});
	function chooseLimit(enable: boolean) {
		confirmLimit = false;
		settings.keepRecentOnly = enable;
		limitInput.focus();
	}
	const active = $derived(activeProviderSettings(settings));
	/** This model's thinking dial (native knob or prompt hints); hidden
	 * when a single level exists. Recomputes from the model field, so a
	 * newer/cheaper model id picks up its own dial as soon as it is typed. */
	/** Short names, so every level fits one row on a phone (owner,
	 * 2026-11-04: Max wrapped to a second line). */
	const SHORT_LEVEL: Record<string, string> = { Minimal: "Min", Medium: "Med" };
	const thinkingSupport = $derived(
		thinkingFor(settings.activeProviderId, active.model)
	);
	const thinkingId = $derived(
		resolveThinkingId(
			thinkingSupport,
			settings.thinking[settings.activeProviderId]
		)
	);
	function setThinking(id: string) {
		settings.thinking = {
			...settings.thinking,
			[settings.activeProviderId]: id
		};
	}
</script>

<section id="settings-chat" aria-labelledby="defaults-heading">
	<h2 id="defaults-heading">{ui("Chat")}</h2>
	<label>
		{ui("System prompt")}
		<textarea rows="2" bind:value={settings.systemPrompt} spellcheck="false"
		></textarea>
	</label>
	{#if thinkingSupport.options.length > 1}
		<SettingRow name={ui("Thinking level")}>
			<div
				class="segmented thinking"
				role="radiogroup"
				aria-label={ui("Thinking level")}
			>
				{#each thinkingSupport.options as option (option.id)}
					<button
						type="button"
						role="radio"
						aria-checked={thinkingId === option.id}
						class:selected={thinkingId === option.id}
						aria-label={ui(option.label)}
						title={ui(option.label)}
						onclick={() => setThinking(option.id)}
						>{ui(SHORT_LEVEL[option.label] ?? option.label)}</button
					>
				{/each}
			</div>
		</SettingRow>
	{/if}
	<!-- The retention limit also applies to notes on older messages. -->
	<SettingRow name={ui("Chat history")}>
		<label class="check">
			<input
				type="checkbox"
				bind:this={limitInput}
				checked={settings.keepRecentOnly}
				aria-expanded={confirmLimit}
				onchange={(event) => {
					if (!event.currentTarget.checked) return chooseLimit(false);
					event.currentTarget.checked = false;
					confirmLimit = true;
					void tick().then(() => cancelLimit?.focus());
				}}
			/>
			<span>{ui("Keep only the last 5 messages")}</span>
		</label>
		{#snippet below()}
			{#if confirmLimit}
				<p class="note" id={deletionHint}>
					{ui(
						"Permanently delete older messages and their notes from every chat? Download a backup first if you want to keep them."
					)}
				</p>
				<button
					type="button"
					class="set-action"
					bind:this={cancelLimit}
					aria-describedby={deletionHint}
					onclick={() => chooseLimit(false)}>{ui("Cancel")}</button
				>
				<button
					type="button"
					class="set-action"
					aria-describedby={deletionHint}
					onclick={() => chooseLimit(true)}>{ui("Enable limit")}</button
				>
			{/if}
		{/snippet}
	</SettingRow>
	{#if history}<HistoryBackup state={history} {settings} {open} />{/if}
	{#if grammarReview.start}
		<SettingRow name={ui("Grammar practice")} class="grammar-practice">
			<button
				type="button"
				class="set-action"
				aria-describedby={reviewHint}
				disabled={grammarReview.running}
				onclick={() => void grammarReview.start?.()}
				>{ui("Review past chats")}</button
			>
			{#snippet below()}
				<p class="note" id={reviewHint}>
					{ui("Sends study excerpts to your model. May use API credit.")}
				</p>
				<span class="note review-status" role="status"
					>{ui(grammarReview.status)}</span
				>
				<GrammarHistory />
			{/snippet}
		</SettingRow>
	{/if}
	<!-- Older messages fold as newer ones arrive; a fold opened by
	hand stays open. Both off by default. -->
	<SettingRow name={ui("Fold older messages")}>
		<label class="check">
			<input type="checkbox" bind:checked={settings.autoFoldOwn} />
			<span>{ui("Mine")}</span>
		</label>
		<label class="check">
			<input type="checkbox" bind:checked={settings.autoFoldAssistant} />
			<span>{ui("AI replies")}</span>
		</label>
	</SettingRow>
	{#if androidUI}
		<SettingRow name={ui("Messages")} layout="stacked">
			<label class="check">
				<input type="checkbox" bind:checked={settings.hideButtons} />
				<span>{ui("Show buttons on tap")}</span>
			</label>
			<label class="check">
				<input
					type="checkbox"
					bind:checked={settings.annotationAnswersInPassageLang}
				/>
				<span>{ui("Notes in the passage’s language")}</span>
			</label>
		</SettingRow>
		{#if dictionaries}
			<DictionariesSection bind:settings />
		{/if}
		<!-- On/off features under one "Enable" name, two columns where
		the panel has room (one when narrow or zoomed). -->
		<SettingRow name={ui("Enable")} layout="stacked" class="toggles">
			<div class="toggle-grid">
				<label class="check">
					<input type="checkbox" bind:checked={settings.foldOnSwipe} />
					<span>{ui("Fold on swipe")}</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.showMessageButtons} />
					<span>{ui("Message buttons")}</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.inspectEnabled} />
					<span>{ui("Inspect for han characters")}</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.aiTitles} />
					<span>{ui("AI chat titles")}</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.correctByDefault} />
					<span>{ui("Correct me in a language")}</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.hapticsEnabled} />
					<span>{ui("Haptic feedback")}</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.replyNotifications} />
					<span>{ui("Notifications")}</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.micEnabled} />
					<span>{ui("Microphone dictation")}</span>
				</label>
			</div>
		</SettingRow>
	{:else}
		<!-- One row for both hover toggles: the label names the behavior once,
		each box names whose buttons it covers. Desktop-only (this branch). -->
		<SettingRow name={ui("Msg buttons on hover")}>
			<label class="check">
				<input type="checkbox" bind:checked={settings.hoverUserActions} />
				<span>{ui("My msgs")}</span>
			</label>
			<label class="check">
				<input type="checkbox" bind:checked={settings.hoverAssistantActions} />
				<span>{ui("LLM msgs")}</span>
			</label>
		</SettingRow>
		<SettingRow name={ui("Enable")} layout="stacked" class="toggles">
			<div class="toggle-grid">
				<label class="check">
					<input type="checkbox" bind:checked={settings.showMessageButtons} />
					<span>{ui("Message buttons")}</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.inspectEnabled} />
					<span>{ui("Inspect for han characters")}</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.aiTitles} />
					<span>{ui("AI chat titles")}</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.correctByDefault} />
					<span>{ui("Correct me in a language")}</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.replyNotifications} />
					<span>{ui("Notifications")}</span>
				</label>
				{#if micRow}
					<label class="check">
						<input type="checkbox" bind:checked={settings.micEnabled} />
						<span>{ui("Microphone dictation")}</span>
					</label>
				{/if}
				{#if captureRows}
					<label class="check">
						<input type="checkbox" bind:checked={settings.captureEnabled} />
						<span>{ui("Screen-capture OCR")}</span>
					</label>
					<label class="check">
						<input
							type="checkbox"
							bind:checked={settings.gameLine}
							onchange={() => gameLineToggle()}
						/>
						<span>{ui("Game line overlay")}</span>
					</label>
				{/if}
			</div>
		</SettingRow>
		<label class="check">
			<input
				type="checkbox"
				bind:checked={settings.annotationAnswersInPassageLang}
			/>
			<span>{ui("Notes in the passage’s language")}</span>
		</label>
		{#if dictionaries}
			<DictionariesSection bind:settings />
		{/if}
	{/if}
</section>
