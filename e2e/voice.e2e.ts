import { expect, test } from "./fixtures";
import { pinMacPlatform, seedChat } from "./helpers";
import { seedMockShell, seedMockVoices } from "./mock-shell";

test.describe("voice-data", () => {
	/**
	 * Voice + data bucket (user-visible surface):
	 * - The Study-fonts inventory and the Lesson-audio export are both
	 *   removed from settings (lesson-audio froze the app).
	 * - The composer still accepts attachments (pdf/docx inline as text
	 *   via the offline extractors; covered at unit level).
	 */
	test.beforeEach(async ({ page }) => {
		await seedChat(page, [
			{ role: "assistant", content: "你好，let us study" }
		]);
		await page.goto("/");
		await expect(page.locator("article.assistant")).toBeVisible({
			timeout: 60_000
		});
	});
});

test("Settings' Test voice reads a sample line, and again stops it", async ({
	page
}) => {
	await page.addInitScript(() => {
		const spoken: string[] = [];
		(window as unknown as { spoken: string[] }).spoken = spoken;
		const voice = {
			name: "Test Voice",
			lang: "en-US",
			voiceURI: "test",
			default: true,
			localService: true
		};
		Object.defineProperty(SpeechSynthesis.prototype, "getVoices", {
			value: () => [voice],
			configurable: true
		});
	});
	await seedChat(page, [{ role: "assistant", content: "hello" }], null, {
		voiceEngine: "web",
		voiceLang: "en-US"
	});
	await page.goto("/");
	await expect(page.locator("article.assistant")).toBeVisible({
		timeout: 60_000
	});
	await page.keyboard.press("Meta+,");
	// The fixture's silent speak is writable: spy on it here.
	await page.evaluate(() => {
		const spoken = (window as unknown as { spoken: string[] }).spoken;
		speechSynthesis.speak = (u: SpeechSynthesisUtterance) => {
			spoken.push(u.text);
		};
	});
	const play = page
		.locator(".settings-panel")
		.getByRole("button", { name: "Play sample" });
	await play.click();
	await expect
		.poll(() =>
			page.evaluate(() => (window as unknown as { spoken: string[] }).spoken)
		)
		.toContainEqual(expect.stringContaining("This is how I sound"));
	const stop = page
		.locator(".settings-panel")
		.getByRole("button", { name: "Stop" });
	await expect(stop).toHaveAttribute("aria-pressed", "true");
	await stop.click();
	await expect(play).toBeVisible();
});

test.describe("voice-error", () => {
	/** Lab speech never fails at runtime (utterances queue silently), so these
	specs stub `speak` to throw: `speakMultilingual` catches it and reports
	false, which deterministically drives the unavailable-voice paths. */
	async function throwingSpeak(
		page: Parameters<typeof seedChat>[0]
	): Promise<void> {
		await page.addInitScript(() => {
			const synth = window.speechSynthesis;
			if (!synth) return;
			Object.defineProperty(synth, "speak", {
				value: () => {
					throw new Error("stubbed speech failure");
				},
				configurable: true
			});
		});
	}

	async function webEngine(
		page: Parameters<typeof seedChat>[0]
	): Promise<void> {
		await page.addInitScript(() => {
			window.localStorage.setItem("ccez-mock-provider", "1");
			window.localStorage.setItem(
				"ccez-llm-settings-v1",
				JSON.stringify({ voiceEngine: "web" })
			);
		});
	}

	test("explicit speak failure banners, then expires", async ({ page }) => {
		await throwingSpeak(page);
		await webEngine(page);
		// Tall enough that the article's hover center clears the
		// invisible top drag strip (a one-liner would sit under it).
		await seedChat(page, [
			{
				role: "assistant",
				content:
					"hello there\n\nlorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor"
			}
		]);
		await page.goto("/");
		const article = page.locator("article.assistant");
		await expect(article).toBeVisible({ timeout: 60_000 });
		await article.hover();
		await article
			.locator('button[aria-label="Read this message aloud"]')
			.click();
		const toast = page.locator(".voice-error");
		await expect(toast).toBeVisible();
		await expect(toast).toBeHidden({ timeout: 20_000 });
	});

	test("background readback failure stays silent", async ({ page }) => {
		// The timers below run on the test's clock, not the wall's.
		await page.clock.install();
		await throwingSpeak(page);
		await page.addInitScript(() => {
			window.localStorage.setItem("ccez-mock-provider", "1");
			// NOTE: voice itself can't be seeded — every boot resets it to
			// false by design, so the test enables it post-boot below. Only
			// the engine survives seeding.
			window.localStorage.setItem(
				"ccez-llm-settings-v1",
				JSON.stringify({ voiceEngine: "web" })
			);
			// Count every banner appearance: the failure banner auto-expires,
			// so a final absence proves nothing — only "never shown" does.
			// Deferred past document readiness (init scripts can run before
			// documentElement exists); the spec asserts the ready flag.
			window.voiceToastSeen = 0;
			window.voiceToastWatching = false;
			const watch = (): void => {
				if (!document.documentElement) {
					requestAnimationFrame(watch);
					return;
				}
				new MutationObserver((mutations) => {
					for (const m of mutations) {
						for (const n of m.addedNodes) {
							if (n instanceof Element && n.classList.contains("voice-error")) {
								window.voiceToastSeen++;
							}
						}
					}
				}).observe(document.documentElement, {
					childList: true,
					subtree: true
				});
				window.voiceToastWatching = true;
			};
			watch();
		});
		await page.goto("/");
		// Readback on, through the same toggle a user would press.
		await expect
			.poll(
				async () => page.evaluate(() => window.voiceToastWatching === true),
				{ timeout: 10_000 }
			)
			.toBe(true);
		// Readback on, through the same toggle a user would press.
		await page.locator(".prompt-tools .voice-float").click();
		await expect(page.locator(".prompt-tools .voice-float")).toHaveAttribute(
			"aria-pressed",
			"true"
		);
		await page.locator(".prompt .ta-input").click();
		await page.keyboard.type("say hi");
		await page.keyboard.press("Enter");
		await expect(page.locator("article.assistant .rendered")).toBeVisible({
			timeout: 60_000
		});
		// Past the reply and any failure banner's full auto-expiry.
		await page.clock.fastForward(12_000);
		const seen = await page.evaluate(() => window.voiceToastSeen ?? -1);
		expect(seen).toBe(0);
	});
});

test.describe("native-fallback", () => {
	/**
	 * Platform-parity fallback (Windows/Linux native TTS + Linux dictation):
	 * the new Rust commands only exist inside the Tauri shell, so the
	 * browser preview must behave exactly as before — web-voices fieldset
	 * in settings, per-message Speak offered, no native UI leaking in.
	 * (Shell-side speech itself is device-only and unverified here.)
	 */
	test.beforeEach(async ({ page }) => {
		// Tall enough that the article's hover center clears the
		// invisible top drag strip (a one-liner would sit under it).
		await seedChat(page, [
			{
				role: "assistant",
				content:
					"hello there\n\nlorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor"
			}
		]);
		await page.goto("/");
		await expect(page.locator("article.assistant")).toBeVisible({
			timeout: 60_000
		});
	});

	test("browser settings show the web-voices note, not the system picker", async ({
		page
	}) => {
		await page.keyboard.press("Meta+,");
		const panel = page.locator(".settings-panel");
		await expect(panel).not.toHaveClass(/closed/);
		// One short line, no install guide (owner, 2026-12-11: no helper text).
		await expect(
			panel.getByText("Web voices only in the browser preview.")
		).toBeVisible();
		await expect(panel.getByText("System Settings")).toHaveCount(0);
		await expect(panel.getByRole("button", { name: "Add voices" })).toHaveCount(
			0
		);
		await expect(
			panel.locator('select[aria-labelledby="system-voice-label"]')
		).toHaveCount(0);
	});

	test("assistant messages still offer read-aloud without a native bridge", async ({
		page
	}) => {
		const article = page.locator("article.assistant");
		await article.hover();
		await expect(
			article.locator('button[aria-label="Read this message aloud"]')
		).toBeVisible();
	});
});

test.describe("ios-voice", () => {
	/** iPhone Safari UA: rides the same phone UI as Android (see isIOSUserAgent). */
	const IPHONE_UA =
		"Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

	/** iOS-side inventory has no premium/enhanced tiers (all quality ≤ 1). */
	const IOS_VOICES = [
		{
			id: "com.apple.ttsbundle.Samantha-compact",
			name: "Samantha",
			lang: "en-US",
			quality: 1
		},
		{
			id: "com.apple.ttsbundle.Daniel-compact",
			name: "Daniel",
			lang: "en-GB",
			quality: 1
		},
		{
			id: "com.apple.ttsbundle.Marie-compact",
			name: "Marie",
			lang: "fr-FR",
			quality: 1
		}
	];

	test.use({
		userAgent: IPHONE_UA,
		hasTouch: true,
		isMobile: true,
		viewport: { width: 390, height: 844 }
	});

	/** Stub the Tauri bridge: native engine present, everything else absent. */
	async function iosBridge(
		page: Parameters<typeof seedChat>[0]
	): Promise<void> {
		await page.addInitScript((voices: typeof IOS_VOICES) => {
			(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
				invoke: async (cmd: string) => {
					if (cmd === "plugin:event|listen") return 1;
					if (cmd === "tts_supported") return true;
					if (cmd === "tts_voices") return voices;
					throw new Error(`unmocked command: ${cmd}`);
				},
				transformCallback: (): number => 0,
				unregisterCallback: (): void => {}
			};
		}, IOS_VOICES);
	}

	test.beforeEach(async ({ page }) => {
		await iosBridge(page);
		await seedChat(page, [{ role: "user", content: "hi" }]);
		await page.goto("/");
		await expect(page.locator("article.user")).toBeVisible({ timeout: 60_000 });
		await page.keyboard.press("Meta+,");
		await expect(page.locator(".settings-panel")).not.toHaveClass(/closed/);
	});

	/** iPhone UA activates the phone UI (textarea composer, no hover row). */
	test("iphone rides the phone ui", async ({ page }) => {
		await expect(page.locator("[data-android]")).toHaveCount(1);
		await expect(
			page
				.locator(".settings-panel")
				.getByText("Show msg buttons only when tapped")
		).toBeVisible();
	});

	/** Message behavior sits in one Messages box, on/off features under
	Enable; the bubble background is a look, so it lives in Look. */
	test("message toggles grouped by kind", async ({ page }) => {
		const box = page.locator(".settings-panel .setting", {
			hasText: "only when tapped"
		});
		await expect(box.locator(".setting-label")).toHaveText("Messages");
		await expect(
			box.getByText("Show msg buttons only when tapped")
		).toBeVisible();
		const enable = page.locator(".settings-panel .setting.toggles");
		await expect(enable.locator(".setting-label")).toHaveText("Enable");
		await expect(enable.getByText("Haptic feedback")).toBeVisible();
		await expect(
			page.locator("#settings-look").getByText("Background on my msgs")
		).toBeVisible();
	});

	/** The voice picker lists every installed voice (no quality gate on iOS). */
	test("ios voice picker lists installed voices", async ({ page }) => {
		const pick = page.locator(".settings-panel .voice-pick");
		await expect(pick.getByText("System voice (en-US)")).toBeVisible();
		// Scope past the Voice-language picker: phones carry two
		// .voice-pick blocks (language, then system voice).
		const select = page.locator(
			'.settings-panel .voice-pick select[aria-labelledby="system-voice-label-android"]'
		);
		await expect(select.locator("option").nth(1)).toHaveText("Samantha");
		await expect(select.locator("option").nth(2)).toHaveText("Daniel · en-GB");
	});

	/** Refresh is an icon on the picker row, and it reports its outcome. */
	test("voice refresh reports up to date", async ({ page }) => {
		const panel = page.locator(".settings-panel");
		const refresh = panel.getByRole("button", { name: "Check for new voices" });
		await expect(refresh).toBeVisible();
		await expect(refresh).toHaveText("");
		await expect(refresh.locator("svg")).toHaveCount(1);
		// Ghost icon: fixed square, transparent in every theme.
		const box = await refresh.boundingBox();
		expect(box).toBeTruthy();
		expect(Math.abs(box!.width - box!.height)).toBeLessThan(1);
		await expect
			.poll(() =>
				refresh.evaluate((el) => getComputedStyle(el).backgroundColor)
			)
			.toBe("rgba(0, 0, 0, 0)");
		await refresh.click();
		await expect(panel.getByText("Voice list is up to date.")).toBeVisible();
	});

	/** A picked voice is saved (debounced) and restored on boot. */
	test("ios voice pick persists", async ({ page }) => {
		const select = page.locator(
			'.settings-panel .voice-pick select[aria-labelledby="system-voice-label-android"]'
		);
		await select.selectOption("com.apple.ttsbundle.Daniel-compact");
		// Settings autosave debounces: let the pick land, then prove the save.
		await page.waitForTimeout(700);
		const saved = await page.evaluate(() =>
			window.localStorage.getItem("ccez-llm-settings-v1")
		);
		expect(saved).toContain("com.apple.ttsbundle.Daniel-compact");
		// Reload with a stored pick (addInitScript re-seeds every navigation,
		// so plain reload would wipe it like a fresh install): the picker
		// restores it instead of resetting to Auto.
		await page.addInitScript(() => {
			const raw = window.localStorage.getItem("ccez-llm-settings-v1") ?? "{}";
			const settings = JSON.parse(raw) as Record<string, unknown>;
			settings.nativeVoiceId = "com.apple.ttsbundle.Daniel-compact";
			window.localStorage.setItem(
				"ccez-llm-settings-v1",
				JSON.stringify(settings)
			);
		});
		await page.reload();
		await expect(page.locator("article.user")).toBeVisible({ timeout: 60_000 });
		await page.keyboard.press("Meta+,");
		await expect(page.locator(".settings-panel")).not.toHaveClass(/closed/);
		await expect(
			page.locator(
				'.settings-panel .voice-pick select[aria-labelledby="system-voice-label-android"]'
			)
		).toHaveValue("com.apple.ttsbundle.Daniel-compact");
	});
});

/** More voices come from the system's own settings: one pill opens
them, no sentence around it (owner, 2026-12-11). */
test.describe("add-voices", () => {
	const VOICES = [
		{
			id: "fr-fr-x-vlf-local",
			name: "French (France) 1",
			lang: "fr-FR",
			quality: 1
		},
		{
			id: "de-de-x-deb-local",
			name: "German (Germany) 1",
			lang: "de-DE",
			quality: 1
		}
	];

	/** Settings, open, in a chat of that language (the voice follows it). */
	async function openVoiceSettings(
		page: Parameters<typeof seedChat>[0],
		lang: "fr" | "ja"
	): Promise<void> {
		const hello = { fr: "Bonjour.", ja: "こんにちは。" }[lang];
		await seedChat(page, [{ role: "assistant", content: hello }], lang, {
			// A provider that needs no key: Settings opens on Reading.
			activeProviderId: "deepseek-mac"
		});
		await page.goto("/");
		await expect(page.locator("article.assistant")).toBeVisible({
			timeout: 60_000
		});
		await page.keyboard.press("Meta+,");
		await expect(page.locator(".settings-panel")).not.toHaveClass(/closed/);
	}

	test.describe("phone", () => {
		test.use({
			hasTouch: true,
			userAgent:
				"Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
			viewport: { width: 412, height: 915 }
		});

		test("Add voices opens the text-to-speech settings", async ({ page }) => {
			await seedMockShell(page);
			await seedMockVoices(page, VOICES);
			await openVoiceSettings(page, "fr");
			const voice = page.locator("#settings-voice");
			await expect(
				voice.locator('select[aria-labelledby="system-voice-label-android"]')
			).toBeVisible();
			const pill = voice.getByRole("button", { name: "Add voices" });
			await expect(pill).toHaveClass(/set-action/);
			// The pill alone: no sentence around it, no note beside it.
			await expect(voice.getByText("You can add voices")).toHaveCount(0);
			await expect(voice.locator(".voice-add")).toHaveText("Add voices");
			await pill.tap();
			await expect
				.poll(() =>
					page.evaluate(
						() =>
							(window as unknown as { __voiceSetupOpened: number })
								.__voiceSetupOpened
					)
				)
				.toBe(1);
			await expect(voice.getByRole("alert")).toHaveCount(0);
		});

		test("says so when the settings don't open", async ({ page }) => {
			await seedMockShell(page);
			await seedMockVoices(page, VOICES, { openFails: true });
			await openVoiceSettings(page, "fr");
			const voice = page.locator("#settings-voice");
			await voice.getByRole("button", { name: "Add voices" }).tap();
			await expect(voice.getByRole("alert")).toHaveText(
				"Couldn't open settings."
			);
		});

		test("a language with no voice says so, beside the re-check and the pill", async ({
			page
		}) => {
			await seedMockShell(page);
			await seedMockVoices(page, VOICES);
			await openVoiceSettings(page, "ja");
			const line = page.locator("#settings-voice .voice-add");
			await expect(line.getByRole("status")).toHaveText(
				"No ja-JP voices installed."
			);
			await expect(
				line.getByRole("button", { name: "Check for new voices" })
			).toBeVisible();
			await expect(
				line.getByRole("button", { name: "Add voices" })
			).toBeVisible();
			await expect(
				page.locator(
					'#settings-voice select[aria-labelledby="system-voice-label-android"]'
				)
			).toHaveCount(0);
		});
	});

	/** The Mac's link only reaches the Accessibility pane: the pill's
	tooltip names the way on from there, nothing on screen does. */
	test("the Mac app's pill carries the way to Manage Voices as its tooltip", async ({
		page
	}) => {
		await pinMacPlatform(page);
		await seedMockShell(page);
		await seedMockVoices(
			page,
			VOICES.map((v) => ({ ...v, quality: 3 }))
		);
		await openVoiceSettings(page, "fr");
		const voice = page.locator("#settings-voice");
		const pill = voice.getByRole("button", { name: "Add voices" });
		await expect(pill).toHaveAttribute(
			"title",
			"Accessibility → Read & Speak → System Voice → Manage Voices"
		);
		await expect(voice.getByText("always read with system voices")).toHaveCount(
			0
		);
		await expect(voice.getByText("Read & Speak")).toHaveCount(0);
		await pill.click();
		await expect
			.poll(() =>
				page.evaluate(
					() =>
						(window as unknown as { __voiceSetupOpened: number })
							.__voiceSetupOpened
				)
			)
			.toBe(1);
	});
});
