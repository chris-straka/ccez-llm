import { describe, it, expect } from "vitest";
import {
	asProviderId,
	getProviderDef,
	listProviders,
	providerKeyMissing,
	createProvider,
	defaultProviderFor,
	platformDefaultProvider
} from "./registry";

const custom = [
	{
		id: asProviderId("custom-kimi"),
		label: "Kimi",
		defaultBaseUrl: "https://api.moonshot.ai/v1",
		defaultModel: "moonshot-v1",
		keyHint: "API key"
	}
];

describe("registry", () => {
	it("lists built-ins plus customs, rejects unknowns", () => {
		expect(listProviders(custom).map((p) => p.id)).toEqual([
			"deepseek",
			"deepseek-login",
			"deepseek-mac",
			"opencode-zen",
			"local-mlkit",
			"apple",
			"custom-kimi"
		]);
		expect(getProviderDef("custom-kimi", custom).label).toBe("Kimi");
		expect(getProviderDef("deepseek-mac", custom).label).toBe("DeepSeek (Mac)");
		expect(() => getProviderDef("nope", custom)).toThrow("Unknown provider");
		expect(
			createProvider(
				"custom-kimi",
				{ baseUrl: "https://x", apiKey: "k", model: "m" },
				custom
			)
		).toBeTruthy();
	});
});

describe("the three ways to DeepSeek", () => {
	it("starts each platform on its own route", () => {
		expect(defaultProviderFor({ shell: true, android: false })).toBe(
			"deepseek-mac"
		);
		expect(defaultProviderFor({ shell: false, android: false })).toBe(
			"deepseek-login"
		);
		// A phone's browser is the website too.
		expect(defaultProviderFor({ shell: false, android: true })).toBe(
			"deepseek-login"
		);
		expect(defaultProviderFor({ shell: true, android: true })).toBe("deepseek");
		// Node: no shell, no phone.
		expect(platformDefaultProvider()).toBe("deepseek-login");
	});
});

describe("providerKeyMissing", () => {
	it("refuses blank keys except on keyless endpoints", () => {
		expect(providerKeyMissing("  ", false)).toBe(true);
		expect(providerKeyMissing("", false)).toBe(true);
		expect(providerKeyMissing("k", false)).toBe(false);
		expect(providerKeyMissing("", true)).toBe(false);
	});
});
