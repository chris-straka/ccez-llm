import { describe, it, expect } from "vitest";
import { asProviderId } from "./providers/registry";
import {
	defaultSettings,
	envProviderDefaults,
	loadSettings,
	parseSettings,
	saveSettings,
	createSettingsSaver,
	memoryStore,
	CHAT_WIDTH_DEFAULT,
	CHAT_WIDTH_MAX,
	CHAT_WIDTH_MIN,
	CHAT_WIDTH_FULLBLEED_REM,
	MESSAGE_GAP_DEFAULT,
	MESSAGE_GAP_MAX,
	MESSAGE_GAP_MIN,
	effectiveChatWidth,
	LINE_HEIGHT_MAX,
	LINE_HEIGHT_MIN,
	effectivePromptWidth,
	stepFontScale,
	stepChatWidth,
	stepPromptWidth,
	PROMPT_IDLE_DEFAULT,
	PROMPT_IDLE_MAX,
	PROMPT_IDLE_MIN,
	keyNeedsEditing,
	MIN_KEY_CHARS,
	maskKey,
	effectiveSystemPrompt,
	LOOKUP_CAPABILITY_HINT,
	DEEPSEEK_LOOKUP_HINT,
	CORRECTION_HINT,
	systemLocale,
	resolveTheme,
	pickSchemeStyle,
	LIGHT_STYLES,
	DARK_STYLES,
	OWN_INK_CHOICES,
	validCaptureArea,
	activeThinkingId
} from "./settings";

/** Blank slate: tests must never see the developer's real `.env`. */
function blankSettings() {
	const s = defaultSettings();
	s.providers["deepseek"]!.apiKey = "";
	s.providers["opencode-zen"]!.apiKey = "";
	return s;
}

describe("settings", () => {
	it("waits for key hydration and saves the latest state after a slow write", async () => {
		let hydrate!: () => void;
		let finish!: () => void;
		const ready = new Promise<void>((resolve) => {
			hydrate = resolve;
		});
		const slow = new Promise<void>((resolve) => {
			finish = resolve;
		});
		let current = "loading";
		const writes: string[] = [];
		const save = createSettingsSaver(ready, async () => {
			const value = current;
			if (value === "first") await slow;
			writes.push(value);
		});
		const first = save();
		await Promise.resolve();
		expect(writes).toEqual([]);
		current = "first";
		hydrate();
		await Promise.resolve();
		current = "second";
		const second = save();
		await Promise.resolve();
		finish();
		await Promise.all([first, second]);
		expect(writes).toEqual(["first", "second"]);
	});

	it("backfills missing settings on older saves", () => {
		expect(parseSettings("{}")).toMatchObject({
			fontScale: 1,
			chatWidth: 36,
			lineHeight: 1.5,
			messageGap: 0.35,
			promptIdleSec: PROMPT_IDLE_DEFAULT,
			customProviders: [],
			nativeVoiceId: null
		});
	});

	it("drops retired settings on load", () => {
		const retired = {
			bgOpacity: 0.5,
			composerOpacity: 0.5,
			readingAids: true,
			overlayActions: true,
			iosNativeCallout: true
		};
		const loaded = parseSettings(
			JSON.stringify({ ...retired, fontScale: 1.2 })
		);
		expect(loaded.fontScale).toBe(1.2);
		for (const key of Object.keys(retired))
			expect(loaded).not.toHaveProperty(key);
	});

	it("reads the pre-rename settings key", () => {
		const data = new Map<string, string>();
		const store = {
			getItem: (k: string) => data.get(k) ?? null,
			setItem: (k: string, v: string) => void data.set(k, v)
		};
		store.setItem(
			"ccez-studio-settings-v1",
			JSON.stringify({ ...blankSettings(), fontScale: 1.5 })
		);
		expect(loadSettings(store).fontScale).toBe(1.5);
	});

	it("migrates the local-gemma provider id to local-mlkit", () => {
		const data = new Map<string, string>();
		const store = {
			getItem: (k: string) => data.get(k) ?? null,
			setItem: (k: string, v: string) => void data.set(k, v)
		};
		const saved = {
			...blankSettings(),
			activeProviderId: "local-gemma",
			providers: {
				...blankSettings().providers,
				"local-gemma": {
					baseUrl: "http://localhost:11434/v1",
					apiKey: "",
					model: "gemma4:latest",
					models: []
				}
			},
			thinking: { "local-gemma": "low" }
		};
		store.setItem("ccez-studio-settings-v1", JSON.stringify(saved));
		const loaded = loadSettings(store);
		expect(loaded.activeProviderId).toBe("local-mlkit");
		expect(loaded.providers["local-mlkit"]).toMatchObject({
			model: "gemma4:latest"
		});
		expect(loaded.providers["local-gemma"]).toBeUndefined();
		expect(loaded.thinking["local-mlkit"]).toBe("low");
		expect(loaded.thinking["local-gemma"]).toBeUndefined();
	});

	it("preserves text, popup and interface scales up to their limits", () => {
		const scales = { fontScale: 20, annPopScale: 0.5, uiScale: 2.5 };
		saveSettings({ ...blankSettings(), ...scales }, memoryStore);
		expect(loadSettings(memoryStore)).toMatchObject(scales);
	});
	it("resets invalid scales to 100%", () => {
		for (const invalid of [
			{ fontScale: "huge", annPopScale: "big", uiScale: "250%" },
			{ fontScale: 20.5, annPopScale: 5, uiScale: 5 }
		]) {
			expect(parseSettings(JSON.stringify(invalid))).toMatchObject({
				fontScale: 1,
				annPopScale: 1,
				uiScale: 1
			});
		}
		expect(parseSettings('{"uiScale":0.5}').uiScale).toBe(1);
	});

	it("clamps column width, line spacing and message gap to the supported range", () => {
		const layout = { chatWidth: 100, lineHeight: 1.2, messageGap: 0.8 };
		saveSettings({ ...blankSettings(), ...layout }, memoryStore);
		expect(loadSettings(memoryStore)).toMatchObject(layout);
		expect(
			parseSettings('{"chatWidth":0,"lineHeight":0.2,"messageGap":-1}')
		).toMatchObject({
			chatWidth: CHAT_WIDTH_MIN,
			lineHeight: LINE_HEIGHT_MIN,
			messageGap: MESSAGE_GAP_MIN
		});
		expect(
			parseSettings('{"chatWidth":999,"lineHeight":9,"messageGap":999}')
		).toMatchObject({
			chatWidth: CHAT_WIDTH_MAX,
			lineHeight: LINE_HEIGHT_MAX,
			messageGap: MESSAGE_GAP_MAX
		});
		expect(
			parseSettings('{"chatWidth":"wide","messageGap":"roomy"}')
		).toMatchObject({
			chatWidth: CHAT_WIDTH_DEFAULT,
			messageGap: MESSAGE_GAP_DEFAULT
		});
	});

	it("keeps a valid prompt idle timeout and resets out-of-range values", () => {
		expect(parseSettings('{"promptIdleSec":10}').promptIdleSec).toBe(10);
		for (const promptIdleSec of [PROMPT_IDLE_MIN - 1, PROMPT_IDLE_MAX + 1])
			expect(
				parseSettings(JSON.stringify({ promptIdleSec })).promptIdleSec
			).toBe(PROMPT_IDLE_DEFAULT);
	});

	it("starts with plain messages and keeps separate action preferences on reload", () => {
		expect(blankSettings()).toMatchObject({
			ownBubble: false,
			hoverUserActions: true,
			hoverAssistantActions: true
		});
		const choices = {
			ownBubble: true,
			hoverUserActions: false,
			hoverAssistantActions: true,
			scaleActionsWithFont: true
		};
		saveSettings({ ...blankSettings(), ...choices }, memoryStore);
		expect(loadSettings(memoryStore)).toMatchObject(choices);
	});

	it("preserves explicit toggle choices and resets malformed values", () => {
		const choices = {
			foldOnSwipe: true,
			showMessageButtons: false,
			replyNotifications: false,
			micEnabled: false,
			captureEnabled: false,
			gameLine: true
		};
		saveSettings({ ...blankSettings(), ...choices }, memoryStore);
		expect(loadSettings(memoryStore)).toMatchObject(choices);
		const bad = {
			foldOnSwipe: "no",
			showMessageButtons: "no",
			replyNotifications: "yes",
			micEnabled: "yes",
			captureEnabled: "yes",
			gameLine: "yes"
		};
		expect(parseSettings(JSON.stringify(bad))).toMatchObject({
			foldOnSwipe: false,
			showMessageButtons: true,
			replyNotifications: true,
			micEnabled: true,
			captureEnabled: true,
			gameLine: false
		});
	});

	it("defaults both volumes to 100% and clamps strays (video up to 200%)", () => {
		expect(defaultSettings().voiceVolume).toBe(1);
		expect(defaultSettings().listenVolume).toBe(1);
		const loud = blankSettings();
		loud.voiceVolume = 4;
		loud.listenVolume = 4;
		saveSettings(loud, memoryStore);
		expect(loadSettings(memoryStore).voiceVolume).toBe(1);
		expect(loadSettings(memoryStore).listenVolume).toBe(2);
		const boosted = blankSettings();
		boosted.voiceVolume = 0.3;
		boosted.listenVolume = 1.6;
		saveSettings(boosted, memoryStore);
		expect(loadSettings(memoryStore).voiceVolume).toBe(0.3);
		expect(loadSettings(memoryStore).listenVolume).toBe(1.6);
	});

	it("defaults voice speed to normal and clamps strays", () => {
		expect(defaultSettings().voiceSpeed).toBe(1);
		const slow = blankSettings();
		slow.voiceSpeed = 0.7;
		saveSettings(slow, memoryStore);
		expect(loadSettings(memoryStore).voiceSpeed).toBe(0.7);
		const fast = blankSettings();
		fast.voiceSpeed = 4;
		saveSettings(fast, memoryStore);
		expect(loadSettings(memoryStore).voiceSpeed).toBe(1.5);
		const quarter = blankSettings();
		quarter.voiceSpeed = 0.3;
		saveSettings(quarter, memoryStore);
		expect(loadSettings(memoryStore).voiceSpeed).toBe(0.3);
		const crawl = blankSettings();
		crawl.voiceSpeed = 0.05;
		saveSettings(crawl, memoryStore);
		expect(loadSettings(memoryStore).voiceSpeed).toBe(0.25);
		const junk = blankSettings();
		(junk as unknown as Record<string, unknown>).voiceSpeed = "slow";
		saveSettings(junk, memoryStore);
		expect(loadSettings(memoryStore).voiceSpeed).toBe(1);
	});

	it("sizes the chat column off the slider alone, full-bleed on huge phone type", () => {
		// Desktop: scaling the type never widens the column — the
		// slider owns the width at every size, even grandma's 2000%
		// (a character floor was tried and reverted 2026-10-01).
		expect(effectiveChatWidth(false, 1, 36)).toBe(36);
		expect(effectiveChatWidth(false, 2, 36)).toBe(36);
		expect(effectiveChatWidth(false, 4, 36)).toBe(36);
		expect(effectiveChatWidth(false, 20, 36)).toBe(36);
		expect(effectiveChatWidth(false, 20, 120)).toBe(120);
		expect(effectiveChatWidth(true, 1, 36)).toBe(46);
		expect(effectiveChatWidth(true, 3.29, 36)).toBe(46);
		expect(effectiveChatWidth(true, 3.3, 36)).toBe(CHAT_WIDTH_FULLBLEED_REM);
		expect(effectiveChatWidth(true, 20, 120)).toBe(CHAT_WIDTH_FULLBLEED_REM);
	});

	it("sizes the composer off its own slider, capped by the column", () => {
		// The historic 36rem pin, slider-independent…
		expect(effectivePromptWidth(false, 1, 36)).toBe(36);
		expect(effectivePromptWidth(false, 1, 60)).toBe(36);
		expect(effectivePromptWidth(false, 1, 28)).toBe(28);
		// …and huge type moves neither knob: the composer keeps its
		// own width at every size…
		expect(effectivePromptWidth(false, 4, 36)).toBe(36);
		expect(effectivePromptWidth(false, 14, 36)).toBe(36);
		// …still capped by the column (and the 36rem base holds
		// under a wider one).
		expect(effectivePromptWidth(false, 4, 28)).toBe(28);
		expect(effectivePromptWidth(false, 4, 60)).toBe(36);
		// Phones: the touch floor still caps a narrow pin.
		expect(effectivePromptWidth(true, 1, 36)).toBe(36);
	});

	it("rides the prompt's own slider when set", () => {
		// A set prompt width replaces the 36rem base…
		expect(effectivePromptWidth(false, 1, 60, 48)).toBe(48);
		// …still capped by the column.
		expect(effectivePromptWidth(false, 1, 36, 60)).toBe(36);
		// Type scales on either side move neither width.
		expect(effectivePromptWidth(false, 1, 80, 36)).toBe(36);
		expect(effectivePromptWidth(false, 14, 60, 36)).toBe(36);
	});

	it("defaults the capture source to frontmost windowed", () => {
		const fresh = defaultSettings();
		expect(fresh.captureSourceId).toBe(null);
		expect(fresh.captureFullscreen).toBe(false);
		const picked = blankSettings();
		picked.captureSourceId = 42;
		picked.captureFullscreen = true;
		saveSettings(picked, memoryStore);
		const loaded = loadSettings(memoryStore);
		expect(loaded.captureSourceId).toBe(42);
		expect(loaded.captureFullscreen).toBe(true);
		const junk = blankSettings();
		(junk as unknown as Record<string, unknown>).captureSourceId = "nope";
		(junk as unknown as Record<string, unknown>).captureFullscreen = 1;
		saveSettings(junk, memoryStore);
		const healed = loadSettings(memoryStore);
		expect(healed.captureSourceId).toBe(null);
		expect(healed.captureFullscreen).toBe(false);
	});

	it("keeps a valid capture square and heals junk to null", () => {
		expect(defaultSettings().captureArea).toBe(null);
		expect(validCaptureArea({ x: 10, y: 20, width: 300, height: 150 })).toBe(
			true
		);
		expect(validCaptureArea({ x: 0, y: 0, width: 0, height: 10 })).toBe(false);
		expect(validCaptureArea({ x: -1, y: 0, width: 5, height: 5 })).toBe(false);
		expect(validCaptureArea("nope")).toBe(false);
		const wild = blankSettings();
		(wild as unknown as Record<string, unknown>).captureArea = {
			x: 1,
			y: 2,
			width: 3,
			height: 4
		};
		saveSettings(wild, memoryStore);
		expect(loadSettings(memoryStore).captureArea).toEqual({
			x: 1,
			y: 2,
			width: 3,
			height: 4
		});
		(wild as unknown as Record<string, unknown>).captureArea = {
			x: 1,
			y: 2,
			width: 0,
			height: 4
		};
		saveSettings(wild, memoryStore);
		expect(loadSettings(memoryStore).captureArea).toBe(null);
	});

	it("drops a pre-v3 capture square once (wrong units, wrong region)", () => {
		const v1 = blankSettings();
		(v1 as unknown as Record<string, unknown>).version = 1;
		(v1 as unknown as Record<string, unknown>).captureArea = {
			x: 20,
			y: 40,
			width: 200,
			height: 80
		};
		saveSettings(v1, memoryStore);
		const healedV1 = loadSettings(memoryStore);
		expect(healedV1.captureArea).toBe(null);
		expect(healedV1.version).toBe(3);
		// A v2 square carries the phantom window-origin offset, so
		// it drops too.
		const v2 = blankSettings();
		(v2 as unknown as Record<string, unknown>).version = 2;
		(v2 as unknown as Record<string, unknown>).captureArea = {
			x: 244,
			y: 1502,
			width: 1412,
			height: 491
		};
		saveSettings(v2, memoryStore);
		expect(loadSettings(memoryStore).captureArea).toBe(null);
		// A v3 save keeps its square: the drop runs once.
		const fresh = blankSettings();
		(fresh as unknown as Record<string, unknown>).captureArea = {
			x: 10,
			y: 20,
			width: 100,
			height: 40
		};
		saveSettings(fresh, memoryStore);
		expect(loadSettings(memoryStore).captureArea).toEqual({
			x: 10,
			y: 20,
			width: 100,
			height: 40
		});
	});

	it("migrates the shared thinking dial to per-provider native ids", () => {
		const raw = blankSettings();
		(raw as unknown as Record<string, unknown>)["thinkingLevel"] = "high";
		delete (raw as unknown as Record<string, unknown>)["thinking"];
		saveSettings(raw, memoryStore);
		const loaded = loadSettings(memoryStore);
		expect(loaded.thinking).toEqual({ deepseek: "high" });
		expect("thinkingLevel" in loaded).toBe(false);
		const low = blankSettings();
		(low as unknown as Record<string, unknown>)["thinkingLevel"] = "low";
		delete (low as unknown as Record<string, unknown>)["thinking"];
		saveSettings(low, memoryStore);
		expect(loadSettings(memoryStore).thinking).toEqual({ deepseek: "low" });
	});

	it("moves saves off the retired providers without throwing", () => {
		for (const retired of ["muse", "muse-login"]) {
			const raw = blankSettings() as unknown as Record<string, unknown>;
			raw["activeProviderId"] = retired;
			raw["thinking"] = { [retired]: "xhigh", deepseek: "max", odd: 3 };
			raw["providers"] = {
				...(raw["providers"] as Record<string, unknown>),
				[retired]: {
					baseUrl: "https://retired.example/v1",
					apiKey: "",
					model: "retired-model",
					models: []
				}
			};
			memoryStore.setItem("ccez-llm-settings-v1", JSON.stringify(raw));
			const loaded = loadSettings(memoryStore);
			// Node has no shell: the website's default, DeepSeek logged in.
			expect(loaded.activeProviderId).toBe("deepseek-login");
			expect(loaded.providers[retired]).toBeUndefined();
			// The retired choice drops; the owner's DeepSeek pick stays.
			expect(loaded.thinking).toEqual({ deepseek: "max" });
			expect(activeThinkingId(loaded)).toBe("low");
		}
		// Junk in the save's provider fields never throws either.
		memoryStore.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ activeProviderId: 7, thinking: ["x"], providers: null })
		);
		expect(loadSettings(memoryStore).activeProviderId).toBe("deepseek-login");
		memoryStore.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ activeProviderId: "muse", thinking: null, fontScale: 2 })
		);
		const kept = loadSettings(memoryStore);
		expect(kept.activeProviderId).toBe("deepseek-login");
		// The rest of the save survives (never reset to defaults).
		expect(kept.fontScale).toBe(2);
	});

	it("composes thinking hint and reply language into the prompt", () => {
		const s = defaultSettings();
		s.systemPrompt = "Be brief.";
		// DeepSeek sends thinking natively: no prompt hint.
		expect(effectiveSystemPrompt(s)).toBe("Be brief.");
		// Generic providers fall back to prompt hints.
		s.customProviders = [
			{
				id: asProviderId("x"),
				label: "X",
				defaultBaseUrl: "https://x.test",
				defaultModel: "xm",
				keyHint: ""
			}
		];
		s.providers["x"] = {
			baseUrl: "https://x.test",
			apiKey: "",
			model: "xm",
			models: []
		};
		s.activeProviderId = asProviderId("x");
		s.thinking = { x: "high" };
		expect(effectiveSystemPrompt(s)).toBe(
			"Be brief. Think carefully before answering."
		);
		s.thinking = { x: "medium" };
		expect(effectiveSystemPrompt(s)).toBe("Be brief.");
		s.thinking = { x: "low" };
		s.replyLang = "fr";
		expect(effectiveSystemPrompt(s)).toBe(
			"Be brief. Answer directly with minimal deliberation. Reply in French."
		);
		s.replyLang = "nope";
		expect(effectiveSystemPrompt(s)).toBe(
			"Be brief. Answer directly with minimal deliberation."
		);
	});

	it("adds the correction line only when the toggle is on", () => {
		const s = defaultSettings();
		s.systemPrompt = "Be brief.";
		expect(effectiveSystemPrompt(s)).toBe("Be brief.");
		expect(effectiveSystemPrompt(s, null, false, false)).toBe("Be brief.");
		expect(effectiveSystemPrompt(s, null, false, true)).toBe(
			`Be brief. ${CORRECTION_HINT}`
		);
		expect(effectiveSystemPrompt(s, "fr", true, true)).toBe(
			`Be brief. Reply in French. ${CORRECTION_HINT} ${DEEPSEEK_LOOKUP_HINT}`
		);
		s.activeProviderId = asProviderId("opencode-zen");
		expect(effectiveSystemPrompt(s, "fr", true, true)).toBe(
			`Be brief. Reply in French. ${CORRECTION_HINT} ${LOOKUP_CAPABILITY_HINT}`
		);
	});

	it("splits the legacy hover-actions toggle across both sides", () => {
		for (const hoverActions of [true, false]) {
			const loaded = parseSettings(JSON.stringify({ hoverActions }));
			expect(loaded.hoverUserActions).toBe(hoverActions);
			expect(loaded.hoverAssistantActions).toBe(hoverActions);
			expect(loaded).not.toHaveProperty("hoverActions");
		}
	});

	it("migrates the retired default prompt but keeps custom ones", () => {
		const s = blankSettings();
		s.systemPrompt = "Be brief, no summaries.";
		saveSettings(s, memoryStore);
		expect(loadSettings(memoryStore).systemPrompt).toBe("");
		s.systemPrompt = "Talk like a pirate.";
		saveSettings(s, memoryStore);
		expect(loadSettings(memoryStore).systemPrompt).toBe("Talk like a pirate.");
	});

	it("drops a persisted reply language and its voice override on load", () => {
		const s = blankSettings();
		s.replyLang = "ar";
		s.voiceLang = "ar-SA";
		saveSettings(s, memoryStore);
		const loaded = loadSettings(memoryStore);
		expect(loaded.replyLang).toBeNull();
		expect(loaded.voiceLang).toBe(systemLocale());
	});

	it("keeps a pinned voice across restarts", () => {
		const s = blankSettings();
		s.replyLang = null;
		s.voiceLang = "fr-FR";
		s.voiceLangPinned = true;
		saveSettings(s, memoryStore);
		const loaded = loadSettings(memoryStore);
		expect(loaded.replyLang).toBeNull();
		expect(loaded.voiceLang).toBe("fr-FR");
	});

	it("returns an unpinned voice to the default on load", () => {
		const s = blankSettings();
		s.replyLang = null;
		s.voiceLang = "fr-FR";
		s.voiceLangPinned = false;
		saveSettings(s, memoryStore);
		const loaded = loadSettings(memoryStore);
		expect(loaded.voiceLang).toBe(systemLocale());
	});

	it("never clobbers a saved key when loading", () => {
		const s = blankSettings();
		s.providers["deepseek"]!.apiKey = "typed";
		saveSettings(s, memoryStore);
		expect(loadSettings(memoryStore).providers["deepseek"]!.apiKey).toBe(
			"typed"
		);
	});

	it("resolves dev-time env names", () => {
		expect(
			envProviderDefaults({
				VITE_DEEPSEEK_API_KEY: "sk-test-fake",
				VITE_DEEPSEEK_BASE_URL: "https://deepseek.example"
			}).deepseek
		).toEqual({
			baseUrl: "https://deepseek.example",
			apiKey: "sk-test-fake",
			model: "deepseek-flash",
			models: []
		});
		expect(envProviderDefaults({}).deepseek!.apiKey).toBe("");
		// The keyless routes: the site's login and ccez-words on the Mac.
		expect(envProviderDefaults({})["deepseek-login"]!.baseUrl).toBe(
			"/api/ai/deepseek"
		);
		expect(envProviderDefaults({})["deepseek-mac"]!.baseUrl).toBe(
			"https://z.tailfe37c2.ts.net:8448/ai/deepseek"
		);
		expect(envProviderDefaults({})).not.toHaveProperty("muse");
	});

	it("defaults OpenCode Zen to its gateway, a free model, and env keys", () => {
		expect(envProviderDefaults({})["opencode-zen"]).toEqual({
			baseUrl: "https://opencode.ai/zen/v1",
			apiKey: "",
			model: "big-pickle",
			models: []
		});
		expect(
			envProviderDefaults({
				OPENCODE_API_KEY: "zen-cli",
				VITE_OPENCODE_ZEN_API_KEY: "zen-vite"
			})["opencode-zen"]!.apiKey
		).toBe("zen-vite");
		expect(
			envProviderDefaults({ OPENCODE_API_KEY: "zen-cli" })["opencode-zen"]!
				.apiKey
		).toBe("zen-cli");
	});

	it("adds the OpenCode Zen entry to saves from before it existed", () => {
		const s = blankSettings();
		delete s.providers["opencode-zen"];
		saveSettings(s, memoryStore);
		expect(loadSettings(memoryStore).providers["opencode-zen"]?.baseUrl).toBe(
			"https://opencode.ai/zen/v1"
		);
	});

	it("starts with no custom providers and resets unknown active ids", () => {
		expect(defaultSettings().customProviders).toEqual([]);
		const s = blankSettings();
		s.activeProviderId = asProviderId("custom-gone");
		saveSettings(s, memoryStore);
		expect(loadSettings(memoryStore).activeProviderId).toBe("deepseek-login");
	});

	it("defaults voice locale from the system locale", () => {
		// Node 21+ ships a getter-only global navigator: swap it by descriptor.
		const desc = Object.getOwnPropertyDescriptor(globalThis, "navigator");
		const setNavigator = (language: string) =>
			Object.defineProperty(globalThis, "navigator", {
				value: { language },
				configurable: true
			});
		const restore = () => {
			if (desc) Object.defineProperty(globalThis, "navigator", desc);
		};
		setNavigator("fr-FR");
		try {
			expect(systemLocale()).toBe("fr-FR");
			expect(defaultSettings().voiceLang).toBe("fr-FR");
		} finally {
			restore();
		}
		setNavigator("not a tag!!!");
		try {
			expect(systemLocale()).toBe("en-US");
		} finally {
			restore();
		}
	});

	it("round-trips through a store and survives corrupt JSON", () => {
		const s = blankSettings();
		s.providers["deepseek"]!.apiKey = "secret";
		saveSettings(s, memoryStore);
		const loaded = loadSettings(memoryStore);
		expect(loaded.providers["deepseek"]!.apiKey).toBe("secret");

		memoryStore.setItem("ccez-llm-settings-v1", "{not json");
		expect(loadSettings(memoryStore)).toEqual(defaultSettings());
	});
});

describe("theme", () => {
	it("defaults to system and resolves pins over the OS", () => {
		expect(blankSettings().theme).toBe("system");
		expect(resolveTheme("system", true)).toBe("dark");
		expect(resolveTheme("system", false)).toBe("light");
		expect(resolveTheme("dark", false)).toBe("dark");
		expect(resolveTheme("light", true)).toBe("light");
	});
	it("heals unknown saved values back to system", () => {
		const store = memoryStore;
		const s = blankSettings();
		saveSettings({ ...s, theme: "midnight" as never }, store);
		expect(loadSettings(store).theme).toBe("system");
	});
});

describe("ownInk", () => {
	it("heals unknown saved values back to pink", () => {
		const store = memoryStore;
		const s = blankSettings();
		saveSettings({ ...s, ownInk: "chartreuse" as never }, store);
		expect(loadSettings(store).ownInk).toBe("pink");
	});
	it("round-trips every swatch, off included", () => {
		const store = memoryStore;
		for (const choice of OWN_INK_CHOICES) {
			const s = blankSettings();
			saveSettings({ ...s, ownInk: choice }, store);
			expect(loadSettings(store).ownInk).toBe(choice);
		}
	});
});

describe("touch toggles", () => {
	it("resets malformed touch options to their defaults", () => {
		const defaults = {
			hideMessages: false,
			hideButtons: true,
			autoSpeakSelection: true,
			hapticsEnabled: true
		};
		expect(blankSettings()).toMatchObject(defaults);
		const saved = {
			hideMessages: "yes",
			hideButtons: 0,
			autoSpeakSelection: 0,
			hapticsEnabled: "yes"
		};
		expect(parseSettings(JSON.stringify(saved))).toMatchObject(defaults);
	});

	it("migrates earlier vibration and haptics choices", () => {
		for (const [old, enabled] of [
			[{ vibration: false }, false],
			[{ vibration: true }, true],
			[{ hapticsDisabled: true }, false]
		] as const) {
			const loaded = parseSettings(JSON.stringify(old));
			expect(loaded.hapticsEnabled).toBe(enabled);
			expect(loaded).not.toHaveProperty("vibration");
			expect(loaded).not.toHaveProperty("hapticsDisabled");
		}
	});
});

describe("keyNeedsEditing", () => {
	it("keeps fragments and empties in the field", () => {
		expect(keyNeedsEditing("")).toBe(true);
		expect(keyNeedsEditing("   ")).toBe(true);
		expect(keyNeedsEditing("t")).toBe(true);
		expect(keyNeedsEditing("x".repeat(MIN_KEY_CHARS - 1))).toBe(true);
	});

	it("loads full-length keys", () => {
		expect(keyNeedsEditing("x".repeat(MIN_KEY_CHARS))).toBe(false);
		expect(keyNeedsEditing("sk-ant-abcdefghijklmnopqrstuvwxyz0123456789")).toBe(
			false
		);
	});

	it("shares its floor with the mask display", () => {
		expect(maskKey("x".repeat(MIN_KEY_CHARS))).toBe("••••");
		expect(maskKey("x".repeat(MIN_KEY_CHARS + 1))).toBe("••••xxxx");
	});
});

describe("step helpers", () => {
	it("steps text size in 10% increments to one 2000% cap", () => {
		expect(stepFontScale(1, 0.1)).toBe(1.1);
		expect(stepFontScale(6, 0.1)).toBe(6.1);
		expect(stepFontScale(20, 1)).toBe(20);
		expect(stepFontScale(0.5, -0.1)).toBe(0.5);
	});

	it("steps chat width in 2rem within min/max", () => {
		expect(stepChatWidth(36, 2)).toBe(38);
		expect(stepChatWidth(120, 2)).toBe(120);
		expect(stepChatWidth(28, -2)).toBe(28);
	});

	it("steps the prompt width from what shows, capped at the column", () => {
		// Stored past a 36rem column: grow is a limit, shrink moves at once.
		expect(stepPromptWidth(60, 36, 2)).toBe(36);
		expect(stepPromptWidth(60, 36, -2)).toBe(34);
		// Mirror images inside the column.
		expect(stepPromptWidth(stepPromptWidth(30, 36, 2), 36, -2)).toBe(30);
		expect(stepPromptWidth(stepPromptWidth(30, 36, -2), 36, 2)).toBe(30);
		expect(stepPromptWidth(28, 36, -2)).toBe(28);
		// Phones' full-bleed column caps at the slider max.
		expect(stepPromptWidth(120, 999, 2)).toBe(120);
	});
});

describe("color-scheme picker", () => {
	const base = {
		theme: "light",
		lightStyle: "paper",
		darkStyle: "graphite"
	} as const;

	it("sets the side's style and moves a pinned theme to that side", () => {
		expect(pickSchemeStyle(base, "dark", "ink")).toEqual({
			theme: "dark",
			lightStyle: "paper",
			darkStyle: "ink"
		});
		expect(
			pickSchemeStyle({ ...base, theme: "dark" }, "light", "sepia")
		).toEqual({
			theme: "light",
			lightStyle: "sepia",
			darkStyle: "graphite"
		});
	});

	it("keeps following the system when a style is picked", () => {
		const follow = { ...base, theme: "system" } as const;
		expect(pickSchemeStyle(follow, "dark", "contrast")).toEqual({
			...follow,
			darkStyle: "contrast"
		});
		expect(pickSchemeStyle(follow, "light", "mist")).toEqual({
			...follow,
			lightStyle: "mist"
		});
	});

	it("heals unknown styles to the defaults", () => {
		expect(defaultSettings().lightStyle).toBe("paper");
		expect(defaultSettings().darkStyle).toBe("graphite");
		const bad = blankSettings();
		(bad as unknown as Record<string, unknown>).lightStyle = "neon";
		(bad as unknown as Record<string, unknown>).darkStyle = "neon";
		saveSettings(bad, memoryStore);
		expect(loadSettings(memoryStore).lightStyle).toBe("paper");
		expect(loadSettings(memoryStore).darkStyle).toBe("graphite");
		for (const style of LIGHT_STYLES) {
			const kept = blankSettings();
			kept.lightStyle = style;
			saveSettings(kept, memoryStore);
			expect(loadSettings(memoryStore).lightStyle).toBe(style);
		}
		for (const style of DARK_STYLES) {
			const kept = blankSettings();
			kept.darkStyle = style;
			saveSettings(kept, memoryStore);
			expect(loadSettings(memoryStore).darkStyle).toBe(style);
		}
	});
});
