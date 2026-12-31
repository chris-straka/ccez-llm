// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

/** Shell-mode secrets: `invoke` stands in for the Rust Keychain commands. */
const keychain = new Map<string, string>();
let readFails = false;
const invoke = vi.fn(
	async (cmd: string, args: { account: string; secret?: string }) => {
		if (cmd === "keychain_get") {
			if (readFails) throw new Error("User interaction is not allowed.");
			return keychain.get(args.account) ?? null;
		}
		if (cmd === "keychain_set") {
			keychain.set(args.account, args.secret ?? "");
			return null;
		}
		return null;
	}
);
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const {
	hydrateSecrets,
	persistSecrets,
	resetSecretCacheForTests,
	encodeSecretBundle,
	SECRET_BUNDLE_ACCOUNT
} = await import("./secrets");
const { defaultSettings } = await import("./settings");
const { requestModel } = await import("./providers/deepseek");

beforeEach(() => {
	keychain.clear();
	readFails = false;
	invoke.mockClear();
	resetSecretCacheForTests();
	(window as unknown as { __TAURI_INTERNALS__?: object }).__TAURI_INTERNALS__ =
		{};
});
afterEach(() => {
	delete (window as unknown as { __TAURI_INTERNALS__?: object })
		.__TAURI_INTERNALS__;
});

describe("secrets in the shell", () => {
	it("learns Android's Flash name in one bundle read and only writes credentials back", async () => {
		keychain.set(
			SECRET_BUNDLE_ACCOUNT,
			JSON.stringify({
				deepseek: "example-key",
				modelDefaults: {
					flash: "deepseek-test-flash",
					pro: "deepseek-test-pro"
				}
			})
		);
		const settings = defaultSettings();
		for (const provider of Object.values(settings.providers))
			provider.apiKey = "";
		expect(await hydrateSecrets(settings)).toEqual(["deepseek"]);
		const direct = settings.providers["deepseek"]!;
		expect(requestModel("deepseek", direct.baseUrl, direct.model)).toBe(
			"deepseek-test-flash"
		);
		expect(direct.model).toBe("deepseek-flash");
		await persistSecrets(settings);
		expect(invoke).toHaveBeenCalledOnce();
		expect(JSON.stringify(localStorage)).not.toContain("example-key");
		direct.apiKey = "another-key";
		await persistSecrets(settings);
		expect(keychain.get(SECRET_BUNDLE_ACCOUNT)).toBe(
			'{"deepseek":"another-key"}'
		);
	});

	it("a failed Keychain read never lets a later save drop other keys", async () => {
		keychain.set(
			SECRET_BUNDLE_ACCOUNT,
			encodeSecretBundle({ "opencode-zen": "zen-key", deepseek: "old-key" })
		);
		readFails = true;
		const settings = defaultSettings();
		settings.providers["opencode-zen"]!.apiKey = "";
		settings.providers["deepseek"]!.apiKey = "";
		await expect(hydrateSecrets(settings)).resolves.toEqual([]);
		// Seeing no key, the user pastes one for DeepSeek.
		settings.providers["deepseek"]!.apiKey = "new-key";
		await persistSecrets(settings);
		expect(invoke).not.toHaveBeenCalledWith("keychain_set", expect.anything());
		expect(keychain.get(SECRET_BUNDLE_ACCOUNT)).toBe(
			encodeSecretBundle({ "opencode-zen": "zen-key", deepseek: "old-key" })
		);
	});

	it("once the Keychain reads again, the save merges nothing away", async () => {
		keychain.set(
			SECRET_BUNDLE_ACCOUNT,
			encodeSecretBundle({ "opencode-zen": "zen-key" })
		);
		const settings = defaultSettings();
		settings.providers["opencode-zen"]!.apiKey = "";
		settings.providers["deepseek"]!.apiKey = "";
		await expect(hydrateSecrets(settings)).resolves.toEqual(["opencode-zen"]);
		settings.providers["deepseek"]!.apiKey = "new-key";
		await persistSecrets(settings);
		expect(keychain.get(SECRET_BUNDLE_ACCOUNT)).toBe(
			encodeSecretBundle({ "opencode-zen": "zen-key", deepseek: "new-key" })
		);
	});

	it("an empty Keychain still takes the first key", async () => {
		const settings = defaultSettings();
		settings.providers["opencode-zen"]!.apiKey = "";
		settings.providers["deepseek"]!.apiKey = "";
		await hydrateSecrets(settings);
		settings.providers["opencode-zen"]!.apiKey = "first";
		await persistSecrets(settings);
		expect(keychain.get(SECRET_BUNDLE_ACCOUNT)).toBe(
			encodeSecretBundle({ "opencode-zen": "first" })
		);
	});

	it("restores the bundle after clearing the session cache", async () => {
		const settings = defaultSettings();
		settings.providers["deepseek"]!.apiKey = "test-key";
		await persistSecrets(settings);
		resetSecretCacheForTests();
		settings.providers["deepseek"]!.apiKey = "";
		await hydrateSecrets(settings);
		expect(settings.providers["deepseek"]!.apiKey).toBe("test-key");
	});
});
