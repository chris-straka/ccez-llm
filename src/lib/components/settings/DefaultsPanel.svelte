<script lang="ts">
	import { activeProviderSettings, type AppSettings } from "$lib/settings";
	import { thinkingFor, resolveThinkingId } from "$lib/providers/thinking";
	import { currentPlatform, micButtonsShown } from "$lib/platform";
	import { tauriBackendAvailable } from "$lib/secrets";
	import { micAvailable } from "$lib/voice";
	import DictionariesSection from "./DictionariesSection.svelte";
	import GrammarHistory from "./GrammarHistory.svelte";
	import { grammarReview } from "$lib/grammarReview.svelte";
	import SettingRow from "./SettingRow.svelte";
	import "./panels.css";

	interface Props {
		settings: AppSettings;
		androidUI: boolean;
		/** Game-line toggle (page opens/closes the window). */
		gameLineToggle: () => void;
	}

	let { settings = $bindable(), androidUI, gameLineToggle }: Props = $props();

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
	<h2 id="defaults-heading">Chat</h2>
	<label>
		System prompt
		<textarea rows="2" bind:value={settings.systemPrompt} spellcheck="false"
		></textarea>
	</label>
	{#if thinkingSupport.options.length > 1}
		<SettingRow name="Thinking level">
			<div
				class="segmented thinking"
				role="radiogroup"
				aria-label="Thinking level"
			>
				{#each thinkingSupport.options as option (option.id)}
					<button
						type="button"
						role="radio"
						aria-checked={thinkingId === option.id}
						class:selected={thinkingId === option.id}
						aria-label={option.label}
						title={option.label}
						onclick={() => setThinking(option.id)}
						>{SHORT_LEVEL[option.label] ?? option.label}</button
					>
				{/each}
			</div>
		</SettingRow>
	{/if}
	<!-- On by default (owner, 2026-11-11): each chat keeps its newest
	five messages; older ones and their notes are deleted. -->
	<SettingRow name="Chat history">
		<label class="check">
			<input type="checkbox" bind:checked={settings.keepRecentOnly} />
			<span>Keep only the last 5 messages</span>
		</label>
	</SettingRow>
	{#if grammarReview.start}
		<SettingRow name="Grammar practice" class="grammar-practice">
			<button
				type="button"
				class="set-action"
				aria-describedby={reviewHint}
				disabled={grammarReview.running}
				onclick={() => void grammarReview.start?.()}>Review past chats</button
			>
			{#snippet below()}
				<p class="note" id={reviewHint}>
					Sends study excerpts to your model. May use API credit.
				</p>
				<span class="note review-status" role="status"
					>{grammarReview.status}</span
				>
				<GrammarHistory />
			{/snippet}
		</SettingRow>
	{/if}
	<!-- Older messages fold as newer ones arrive; a fold opened by
	hand stays open. Both off by default. -->
	<SettingRow name="Fold older messages">
		<label class="check">
			<input type="checkbox" bind:checked={settings.autoFoldOwn} />
			<span>Mine</span>
		</label>
		<label class="check">
			<input type="checkbox" bind:checked={settings.autoFoldAssistant} />
			<span>AI replies</span>
		</label>
	</SettingRow>
	{#if androidUI}
		<SettingRow name="Messages" layout="stacked">
			<label class="check">
				<input type="checkbox" bind:checked={settings.hideButtons} />
				<span>Show buttons on tap</span>
			</label>
			<label class="check">
				<input
					type="checkbox"
					bind:checked={settings.annotationAnswersInPassageLang}
				/>
				<span>Notes in the passage’s language</span>
			</label>
		</SettingRow>
		{#if dictionaries}
			<DictionariesSection bind:settings />
		{/if}
		<!-- On/off features under one "Enable" name, two columns where
		the panel has room (one when narrow or zoomed). -->
		<SettingRow name="Enable" layout="stacked" class="toggles">
			<div class="toggle-grid">
				<label class="check">
					<input type="checkbox" bind:checked={settings.foldOnSwipe} />
					<span>Fold on swipe</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.showMessageButtons} />
					<span>Message buttons</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.inspectEnabled} />
					<span>Inspect for han characters</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.aiTitles} />
					<span>AI chat titles</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.correctByDefault} />
					<span>Correct me in a language</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.hapticsEnabled} />
					<span>Haptic feedback</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.replyNotifications} />
					<span>Notifications</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.micEnabled} />
					<span>Microphone dictation</span>
				</label>
			</div>
		</SettingRow>
	{:else}
		<!-- One row for both hover toggles: the label names the behavior once,
		each box names whose buttons it covers. Desktop-only (this branch). -->
		<SettingRow name="Msg buttons on hover">
			<label class="check">
				<input type="checkbox" bind:checked={settings.hoverUserActions} />
				<span>My msgs</span>
			</label>
			<label class="check">
				<input type="checkbox" bind:checked={settings.hoverAssistantActions} />
				<span>LLM msgs</span>
			</label>
		</SettingRow>
		<SettingRow name="Enable" layout="stacked" class="toggles">
			<div class="toggle-grid">
				<label class="check">
					<input type="checkbox" bind:checked={settings.showMessageButtons} />
					<span>Message buttons</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.inspectEnabled} />
					<span>Inspect for han characters</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.aiTitles} />
					<span>AI chat titles</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.correctByDefault} />
					<span>Correct me in a language</span>
				</label>
				<label class="check">
					<input type="checkbox" bind:checked={settings.replyNotifications} />
					<span>Notifications</span>
				</label>
				{#if micRow}
					<label class="check">
						<input type="checkbox" bind:checked={settings.micEnabled} />
						<span>Microphone dictation</span>
					</label>
				{/if}
				{#if captureRows}
					<label class="check">
						<input type="checkbox" bind:checked={settings.captureEnabled} />
						<span>Screen-capture OCR</span>
					</label>
					<label class="check">
						<input
							type="checkbox"
							bind:checked={settings.gameLine}
							onchange={() => gameLineToggle()}
						/>
						<span>Game line overlay</span>
					</label>
				{/if}
			</div>
		</SettingRow>
		<label class="check">
			<input
				type="checkbox"
				bind:checked={settings.annotationAnswersInPassageLang}
			/>
			<span>Notes in the passage’s language</span>
		</label>
		{#if dictionaries}
			<DictionariesSection bind:settings />
		{/if}
	{/if}
</section>
