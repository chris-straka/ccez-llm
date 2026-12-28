import { describe, it, expect } from "vitest";
import {
	defaultSettings,
	loadSettings,
	hasSavedPromptTimeout,
	parseSettings,
	saveSettings,
	createSettingsSaver,
	memoryStore,
	PROMPT_IDLE_DEFAULT,
	keyNeedsEditing,
	MIN_KEY_CHARS,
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
	it("retains full chats unless the saved limit is explicitly on", () => {
		expect(defaultSettings().keepRecentOnly).toBe(false);
		for (const value of [undefined, null, "true", 1, false, true])
			expect(
				parseSettings(JSON.stringify({ keepRecentOnly: value })).keepRecentOnly
			).toBe(value === true);
	});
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

	it("migrates the retired default prompt but keeps custom ones", () => {
		const s = blankSettings();
		s.systemPrompt = "Be brief, no summaries.";
		saveSettings(s, memoryStore);
		expect(loadSettings(memoryStore).systemPrompt).toBe("");
		s.systemPrompt = "Talk like a pirate.";
		saveSettings(s, memoryStore);
		expect(loadSettings(memoryStore).systemPrompt).toBe("Talk like a pirate.");
	});

	it("keeps a legacy key in memory for migration", () => {
		const s = blankSettings();
		s.providers["deepseek"]!.apiKey = "typed";
		memoryStore.setItem("ccez-llm-settings-v1", JSON.stringify(s));
		expect(loadSettings(memoryStore).providers["deepseek"]!.apiKey).toBe(
			"typed"
		);
	});

	it("round-trips through a store and survives corrupt JSON", () => {
		const s = blankSettings();
		s.fontScale = 1.25;
		saveSettings(s, memoryStore);
		const loaded = loadSettings(memoryStore);
		expect(loaded.fontScale).toBe(1.25);

		memoryStore.setItem("ccez-llm-settings-v1", "{not json");
		expect(loadSettings(memoryStore)).toEqual(defaultSettings());
	});
});

describe("keyNeedsEditing", () => {
	it("keeps fragments and empties in the field", () => {
		expect(keyNeedsEditing("")).toBe(true);
		expect(keyNeedsEditing("   ")).toBe(true);
		expect(keyNeedsEditing("t")).toBe(true);
		expect(keyNeedsEditing("x".repeat(MIN_KEY_CHARS - 1))).toBe(true);
	});
});

describe("saved prompt timeout", () => {
	it("distinguishes a stored zero from a missing value before defaults are filled in", () => {
		expect(
			hasSavedPromptTimeout({ getItem: () => '{"promptIdleSec":0}' })
		).toBe(true);
		expect(hasSavedPromptTimeout({ getItem: () => "{}" })).toBe(false);
	});
	it("respects older settings until a current save replaces them", () => {
		const saved = new Map([["ccez-studio-settings-v1", '{"promptIdleSec":5}']]);
		const store = { getItem: (key: string) => saved.get(key) ?? null };
		expect(hasSavedPromptTimeout(store)).toBe(true);
		saved.set("ccez-llm-settings-v1", "{}");
		expect(hasSavedPromptTimeout(store)).toBe(false);
	});
	it("treats broken or inaccessible storage as unconfigured", () => {
		expect(hasSavedPromptTimeout({ getItem: () => "{" })).toBe(false);
		expect(
			hasSavedPromptTimeout({
				getItem: () => {
					throw new Error("unavailable");
				}
			})
		).toBe(false);
	});
});

it("never serializes provider credentials with preferences", () => {
	const settings = blankSettings();
	settings.providers["deepseek"]!.apiKey = "example-key";
	saveSettings(settings, memoryStore);
	expect(
		memoryStore.getItem("ccez-llm-settings-v1")?.includes("example-key")
	).toBe(false);
	expect(settings.providers["deepseek"]!.apiKey).toBe("example-key");
});
