<script lang="ts" module>
	/**
	 * Last AICore support verdict, kept across panel opens so a
	 * reopen doesn't re-flash the ML Kit radio on unsupported
	 * hardware. Unknown until the first mount probe resolves.
	 */
	let lastMlkitSupport: boolean | null = null;
</script>

<script lang="ts">
	import { ui } from "$lib/ui.svelte";
	import {
		asProviderId,
		getProviderDef,
		listProviders,
		createProvider,
		isFreeModel,
		pickedModels,
		platformDefaultProvider,
		type ProviderId
	} from "$lib/providers/registry";
	import {
		maskKey,
		keyNeedsEditing,
		activeProviderSettings,
		type AppSettings
	} from "$lib/settings";
	import { tauriBackendAvailable } from "$lib/secrets";
	import { readClipboardText } from "$lib/clipboard";
	import {
		downloadedMB,
		isOnDeviceProvider,
		onDeviceErrorCopy,
		onDeviceStatus,
		onDeviceUnsupported,
		openAICorePage,
		probeFacts,
		type OnDeviceStatus
	} from "$lib/ondevice/bridge";
	import { isAndroidUserAgent, visibleProviderIds } from "$lib/platform";
	import {
		clearNotice,
		emptyNotices,
		flashNotice,
		MODEL_TIMEOUT_MS
	} from "$lib/notices";
	import { onMount } from "svelte";
	import "./panels.css";

	interface Props {
		settings: AppSettings;
		/** Key field commits persist through the page (wipe sticks). */
		onCommit: () => void;
	}

	let { settings = $bindable(), onCommit }: Props = $props();
	let modelLoading = $state(false);
	let modelNotice = $state(emptyNotices());
	async function refreshModels() {
		clearNotice(modelNotice, "banner");
		if (browserOnlyBlocked) return;
		// Keyless routes (DeepSeek through the site or the Mac) list
		// models on a tap; they never auto-fetch, so an unreachable Mac
		// never greets Settings with an error.
		if (
			!active.baseUrl.trim() ||
			(!active.apiKey.trim() && !activeDef.publicModels && !activeDef.keyless)
		) {
			flashNotice(
				modelNotice,
				"banner",
				"Enter a base URL and API key first.",
				MODEL_TIMEOUT_MS
			);
			return;
		}
		modelLoading = true;
		try {
			active.models = pickedModels(
				settings.activeProviderId,
				await createProvider(
					settings.activeProviderId,
					active,
					settings.customProviders
				).listModels()
			);
		} catch (error) {
			flashNotice(
				modelNotice,
				"banner",
				error instanceof Error ? error.message : String(error),
				MODEL_TIMEOUT_MS
			);
		} finally {
			modelLoading = false;
		}
	}
	function maybeFetchModels() {
		if (
			(active.apiKey.trim() || activeDef.publicModels) &&
			active.models.length === 0
		)
			void refreshModels();
	}
	let editingKey: Record<string, boolean> = $state({});
	/** Paste-button failure (clipboard denied, empty): cleared on edit. */
	let keyPasteError = $state("");
	/**
	 * Phone keyboards hide paste on password fields, so the field gets
	 * its own button. The tap is the clipboard-read user gesture; the
	 * shell reads natively (the WebView denies the Web API), and when
	 * that fails too the hint names the long-press fallback.
	 */
	async function pasteKey(): Promise<void> {
		keyPasteError = "";
		const text = await readClipboardText();
		if (text === null) {
			keyPasteError =
				"Couldn't read the clipboard — long-press the field to paste.";
			return;
		}
		if (!text.trim()) {
			keyPasteError = "Clipboard is empty.";
			return;
		}
		active.apiKey = text.trim();
		// Persist the commit: without this a restart resurrects the
		// stored key over the wiped field (hydrate refills empties).
		onCommit();
	}
	const inShell = tauriBackendAvailable();

	const allProviders = $derived(listProviders(settings.customProviders));
	/**
	 * Radios follow the provider gating contract (platform.ts):
	 * local-mlkit lists only where its bridge ships (Android shell —
	 * not iOS, not desktop), and offline Android narrows to ML Kit
	 * alone. Online state tracks the window events while the panel
	 * is open, so an offline drop re-narrows without a reopen.
	 */
	const androidBridge = isAndroidUserAgent(navigator.userAgent);
	let online = $state(navigator.onLine);
	/**
	 * Mount-probe verdict on AICore support (Android shell only): the
	 * ML Kit radio lists only on positively supported hardware, so it
	 * fails nowhere — not even at send time. Unknown (pre-probe) and
	 * failed probes hide it; reopening re-probes.
	 */
	let mlkitSupported = $state(lastMlkitSupport);
	const listedProviders = $derived.by(() => {
		const visible = new Set(
			visibleProviderIds(
				allProviders.map((p) => p.id),
				{ android: androidBridge, online, local: androidBridge, shell: inShell }
			)
		);
		return allProviders.filter(
			(p) =>
				visible.has(p.id) &&
				(!isOnDeviceProvider(p.id) || mlkitSupported === true)
		);
	});
	const activeDef = $derived(
		getProviderDef(settings.activeProviderId, settings.customProviders)
	);
	const activeCustom = $derived(
		settings.customProviders.some((p) => p.id === settings.activeProviderId)
	);
	const active = $derived(activeProviderSettings(settings));
	/** A gateway without CORS headers is unreachable from any webview
	 * `fetch`: only the Android shell sends turns from Rust today, so
	 * everywhere else says so instead of failing every send. */
	const sendsBlocked = $derived(
		activeDef.browserBlocked === true && !(inShell && androidBridge)
	);
	/** The model list needs the shell's Rust read (desktop or Android). */
	const browserOnlyBlocked = $derived(
		!inShell && activeDef.browserBlocked === true
	);
	const activeModelFree = $derived(
		isFreeModel(settings.activeProviderId, active.model)
	);
	const showKeyField = $derived(
		!active.apiKey.trim() || editingKey[settings.activeProviderId]
	);
	/** The chosen provider stays in sight: the row scrolls sideways,
	and a custom one sits past its end. */
	let providerRow: HTMLElement | undefined = $state();
	$effect(() => {
		void settings.activeProviderId;
		void listedProviders;
		const row = providerRow;
		const pill = row?.querySelector<HTMLElement>("button.selected");
		if (!row || !pill || typeof row.scrollTo !== "function") return;
		const left = pill.offsetLeft - row.offsetLeft;
		if (left < row.scrollLeft) row.scrollTo({ left: left - 8 });
		else if (left + pill.offsetWidth > row.scrollLeft + row.clientWidth)
			row.scrollTo({ left: left + pill.offsetWidth - row.clientWidth + 8 });
	});
	function switchProvider(id: ProviderId) {
		settings.activeProviderId = id;
		maybeFetchModels();
		void probeOnDevice();
	}
	/**
	 * On-device readiness under the ML Kit pill: ready, downloading
	 * with the MB count, or the short reason copy (wrong device, no
	 * model yet). Probed when the panel opens (every switch too); the
	 * only poll in settings re-probes while a download runs so the
	 * count moves, and terminal states stop it.
	 */
	let onDeviceNote = $state("");
	/** Machine reason behind the note (drives the AI Core button). */
	let onDeviceReason: string | null = $state(null);
	/**
	 * Facts behind the note (AICore version + per-variant probe
	 * receipts). Rendered once the probe lands so a flat verdict
	 * never hides what AICore answered per config.
	 */
	let onDeviceFacts: string | null = $state(null);
	/** Store-open failure for the AI Core button; cleared on edit. */
	let aicoreOpenError = $state("");
	/**
	 * AI Core's store page (hidden system component — the button is
	 * the only way to reach it). Failures name the fallback instead
	 * of going silent.
	 */
	async function openAICoreOnce(): Promise<void> {
		aicoreOpenError = "";
		try {
			await openAICorePage();
		} catch {
			aicoreOpenError = "Couldn't open the store app.";
		}
	}
	let onDeviceProbing = $state(false);
	let downloadTimer: number | undefined;
	function clearDownloadTimer(): void {
		if (downloadTimer !== undefined) {
			window.clearTimeout(downloadTimer);
			downloadTimer = undefined;
		}
	}
	/** Downloading copy with the MB count when the probe carries one. */
	function downloadNote(status: OnDeviceStatus): string {
		const mb = downloadedMB(status.downloadedBytes);
		return mb === null
			? "Downloading the on-device model — it works offline after this once."
			: ui(
					"Downloading the on-device model — {0} so far. It works offline after this once.",
					mb
				);
	}
	async function probeOnDevice(): Promise<void> {
		clearDownloadTimer();
		const wantNote = isOnDeviceProvider(settings.activeProviderId);
		if (!androidBridge && !wantNote) {
			onDeviceNote = "";
			return;
		}
		if (wantNote) onDeviceProbing = true;
		try {
			const status = await onDeviceStatus();
			if (androidBridge) {
				// Shell only: a phone browser has the UA but no
				// bridge, so it must not list the pill either. A
				// failed probe stays unknown (hidden now, re-probed
				// on the next open) rather than caching a false no.
				mlkitSupported = inShell && !onDeviceUnsupported(status);
				if (mlkitSupported) lastMlkitSupport = true;
			}
			if (!wantNote) {
				onDeviceNote = "";
				onDeviceReason = null;
				onDeviceFacts = null;
				return;
			}
			onDeviceReason = status.reason ?? null;
			onDeviceFacts = probeFacts(status);
			// A fallback config names itself so it never passes
			// silently; the default needs no annotation.
			const readyNote =
				ui("On-device model ready — replies never leave this phone.") +
				(status.variant && status.variant !== "default"
					? ` (${status.variant})`
					: "");
			onDeviceNote =
				status.state === "ready"
					? readyNote
					: status.state === "downloading"
						? downloadNote(status)
						: onDeviceErrorCopy(status.reason ?? "unsupported") +
							// The native one-liner behind a bare "failed":
							// settings-only detail, never toasted.
							(status.detail ? ` (${status.detail})` : "");
			if (status.state === "downloading") {
				downloadTimer = window.setTimeout(() => void probeOnDevice(), 3000);
			}
		} catch {
			if (wantNote) {
				onDeviceNote = onDeviceErrorCopy("unsupported");
				onDeviceReason = null;
				onDeviceFacts = null;
			}
		} finally {
			onDeviceProbing = false;
		}
	}
	let customName = $state("");
	let customBaseUrl = $state("");
	let customModel = $state("");
	let customError = $state("");

	/** Cline-style: any OpenAI-compatible endpoint becomes a provider. */
	function addCustomProvider(): void {
		customError = "";
		const label = customName.trim();
		const baseUrl = customBaseUrl.trim().replace(/\/+$/, "");
		const model = customModel.trim();
		if (!label) {
			customError = "Give the provider a name.";
			return;
		}
		if (!/^https?:\/\/.+/i.test(baseUrl)) {
			customError = "Base URL must start with http(s)://.";
			return;
		}
		if (!model) {
			customError = "Enter a model id.";
			return;
		}
		const slug =
			label
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, "-")
				.replace(/^-+|-+$/g, "") || "provider";
		const taken = new Set<string>(allProviders.map((p) => p.id));
		let id = `custom-${slug}`;
		let n = 2;
		while (taken.has(id)) id = `custom-${slug}-${n++}`;
		settings.customProviders = [
			...settings.customProviders,
			{
				id: asProviderId(id),
				label,
				defaultBaseUrl: baseUrl,
				defaultModel: model,
				keyHint: "API key"
			}
		];
		settings.providers[id] = { baseUrl, apiKey: "", model, models: [] };
		customName = "";
		customBaseUrl = "";
		customModel = "";
		switchProvider(asProviderId(id));
	}

	function removeCustomProvider(): void {
		const id = settings.activeProviderId;
		if (!settings.customProviders.some((p) => p.id === id)) return;
		settings.customProviders = settings.customProviders.filter(
			(p) => p.id !== id
		);
		delete settings.providers[id];
		switchProvider(platformDefaultProvider());
	}
	onMount(() => {
		maybeFetchModels();
		void probeOnDevice();
		const updateOnline = (): void => {
			online = navigator.onLine;
		};
		window.addEventListener("online", updateOnline);
		window.addEventListener("offline", updateOnline);
		return () => {
			window.removeEventListener("online", updateOnline);
			window.removeEventListener("offline", updateOnline);
			clearDownloadTimer();
		};
	});
</script>

<section id="settings-model" aria-labelledby="provider-heading">
	<h2 id="provider-heading">{ui("Model provider")}</h2>
	<div
		class="provider-row"
		role="radiogroup"
		aria-label={ui("Active provider")}
		bind:this={providerRow}
	>
		{#each listedProviders as def (def.id)}
			<button
				type="button"
				role="radio"
				aria-checked={settings.activeProviderId === def.id}
				class:selected={settings.activeProviderId === def.id}
				onclick={() => switchProvider(def.id)}
			>
				{settings.customProviders.some((p) => p.id === def.id)
					? def.label
					: ui(def.label)}
			</button>
		{/each}
	</div>
	{#if activeCustom}
		<p class="key-state">
			{ui("Custom provider.")}
			<button type="button" class="set-action" onclick={removeCustomProvider}
				>{ui("Remove {0}", activeDef.label)}</button
			>
		</p>
	{/if}
	<details class="note provider-add">
		<summary>{ui("Add a custom provider…")}</summary>
		<form
			onsubmit={(e) => {
				e.preventDefault();
				addCustomProvider();
			}}
		>
			<label>
				{ui("Name")}
				<input
					type="text"
					required
					bind:value={customName}
					oninput={() => (customError = "")}
					placeholder={ui("e.g. Kimi")}
					autocomplete="off"
					spellcheck="false"
				/>
			</label>
			<label>
				{ui("Base URL")}
				<input
					type="url"
					required
					bind:value={customBaseUrl}
					oninput={() => (customError = "")}
					placeholder="https://api.example.com/v1"
					autocomplete="off"
					spellcheck="false"
				/>
			</label>
			<label>
				{ui("Model")}
				<input
					type="text"
					required
					bind:value={customModel}
					oninput={() => (customError = "")}
					placeholder="model-id"
					autocomplete="off"
					spellcheck="false"
				/>
			</label>
			{#if customError}<span class="hint" role="alert">{ui(customError)}</span
				>{/if}
			<button type="submit" class="set-action">{ui("Add provider")}</button>
		</form>
	</details>

	{#if !isOnDeviceProvider(settings.activeProviderId)}
		<!-- On-device ML Kit has no URL to point and no model to pick:
			showing them reads as user configuration that does nothing. -->
		<label>
			{ui("Base URL")}
			<input
				type="url"
				bind:value={active.baseUrl}
				autocomplete="off"
				spellcheck="false"
			/>
		</label>
		<label>
			{ui("Model")}
			<span class="model-row">
				<input
					type="text"
					list="model-list"
					bind:value={active.model}
					autocomplete="off"
					spellcheck="false"
				/>
				<button
					type="button"
					class="set-action"
					title={ui("Fetch the model list from this base URL")}
					disabled={modelLoading || browserOnlyBlocked}
					onclick={() => void refreshModels()}
				>
					{modelLoading ? "…" : ui("Refresh")}
				</button>
			</span>
			<datalist id="model-list">
				{#each active.models as id (id)}<option
						value={id}
						label={isFreeModel(settings.activeProviderId, id)
							? ui("Free")
							: undefined}
					></option>{/each}
			</datalist>
			{#if activeModelFree}<span class="hint model-note"
					>{ui("Free model")}</span
				>{/if}
			{#if sendsBlocked}<span class="hint model-note" role="status"
					>{ui(activeDef.label)}
					{ui(
						"works in the Android app for now: its API refuses requests from browsers and the desktop app."
					)}</span
				>{/if}
			{#if modelNotice.banner.message}<span class="hint" role="alert"
					>{ui(modelNotice.banner.message)}</span
				>{/if}
		</label>
	{/if}
	{#if activeDef.keyless}
		<p class="key-state" role="status">
			{ui("No key needed —")}
			{ui(activeDef.keyHint)}.
		</p>
		{#if isOnDeviceProvider(settings.activeProviderId)}
			<p class="note" role="status">
				{onDeviceProbing ? ui("Checking on-device model…") : ui(onDeviceNote)}
			</p>
			{#if onDeviceFacts && !onDeviceProbing}
				<p class="note">{onDeviceFacts}</p>
			{/if}
			<p class="note">
				<!-- Manual re-probe: terminal states (error, no model
					yet) never re-poll on their own, so after an AI Core
					update or a restart this is how the pill finds the
					model without closing Settings. -->
				<button
					type="button"
					class="set-action"
					title={ui("Check the on-device model again")}
					disabled={onDeviceProbing}
					onclick={() => void probeOnDevice()}
				>
					{onDeviceProbing ? ui("Checking…") : ui("Check again")}
				</button>
			</p>
			{#if onDeviceReason === "stale-aicore" && !onDeviceProbing}
				<!-- AI Core is a hidden system component (unsearchable
					in the store): the button deep-links its page by
					package id. -->
				<p class="note">
					<button
						type="button"
						class="set-action"
						onclick={() => void openAICoreOnce()}>{ui("Update AI Core")}</button
					>
					{#if aicoreOpenError}<span class="hint" role="alert"
							>{ui(aicoreOpenError)}</span
						>{/if}
				</p>
			{/if}
		{/if}
	{:else if showKeyField}
		<label>
			{ui("API key")}
			<!-- A custom provider's hint is the label again. -->
			{#if activeDef.keyHint !== "API key"}<span class="hint"
					>{ui(activeDef.keyHint)}</span
				>{/if}
			<span class="model-row">
				<input
					type="password"
					bind:value={active.apiKey}
					autocomplete="off"
					spellcheck="false"
					oninput={() => (keyPasteError = "")}
					onblur={() => {
						// Fragments never load: a 1-char blur used to
						// close into "Key loaded" and 401 at send time.
						if (!keyNeedsEditing(active.apiKey)) {
							editingKey[settings.activeProviderId] = false;
						} else if (active.apiKey.trim()) {
							keyPasteError = "That key looks too short — paste the whole key.";
						}
						// Persist the commit (including wipes) so a
						// restart can't resurrect the stored key.
						onCommit();
					}}
					// Pasting replaces: with the old key selected, both
					// the Paste button and a long-press paste overwrite
					// instead of inserting at the cursor.
					onfocus={(e) => e.currentTarget.select()}
				/>
				<button type="button" class="set-action" onclick={() => void pasteKey()}
					>{ui("Paste")}</button
				>
			</span>
		</label>
	{:else}
		<p class="key-state" role="status">
			{ui("Key loaded:")} <code>{maskKey(active.apiKey)}</code>
			<button
				type="button"
				class="set-action"
				onclick={() => (editingKey[settings.activeProviderId] = true)}
			>
				{ui("Replace")}
			</button>
		</p>
	{/if}
	{#if !activeDef.keyless}
		<!-- Keyless providers (on-device ML Kit) have no key to reassure
		about: the note would read as if one were stored. -->
		<!-- Paste errors borrow this line instead of stacking a new
		one: same slot, no layout shove. -->
		<p class="note">
			{#if keyPasteError}
				{ui(keyPasteError)}
			{:else if inShell}
				{ui("Keys stay in this app's secured storage, never in a file.")}
			{:else}
				{ui("Keys stay on this machine, in this app's local storage.")}
			{/if}
		</p>
	{/if}
</section>
