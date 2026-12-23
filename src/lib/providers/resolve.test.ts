import { describe, expect, it } from "vitest";
import { builtin } from "./registry";
import { resolveProviderFor, type ProviderResolution } from "./resolve";

function base(over: Partial<ProviderResolution> = {}): ProviderResolution {
	return {
		useMock: false,
		activeProviderId: builtin("opencode-zen"),
		providers: {
			[builtin("opencode-zen")]: {
				baseUrl: "https://opencode.ai/zen/v1",
				apiKey: "k",
				model: "m",
				models: []
			}
		},
		customProviders: [],
		mobile: false,
		...over
	};
}

describe("resolveProviderFor", () => {
	it("returns null without conf and without a usable key", () => {
		expect(
			resolveProviderFor(base({ activeProviderId: builtin("deepseek") }))
		).toBeNull();
		const blank = base();
		blank.providers[builtin("opencode-zen")]!.apiKey = "  ";
		expect(resolveProviderFor(blank)).toBeNull();
	});
});
