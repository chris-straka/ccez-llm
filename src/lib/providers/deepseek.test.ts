// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const direct = "https://api.deepseek.com";
const login = "/api/ai/deepseek";
const alias = "deepseek-flash";
const names = { flash: "deepseek-new.flash", pro: "deepseek-new-pro" };

beforeEach(() => {
	localStorage.clear();
	vi.resetModules();
});
afterEach(() => {
	vi.unstubAllGlobals();
});

describe("DeepSeek request model", () => {
	it("keeps Words ahead of an older Keys response across offline restarts", async () => {
		const old = { ...names, flash: "deepseek-stale" };
		const first = await import("./deepseek");
		expect(first.requestModel("deepseek-login", login, alias)).toBe(alias);
		first.rememberDeepSeekDefaults(old, "keyring");
		expect(first.requestModel("deepseek", direct, alias)).toBe(old.flash);
		first.rememberDeepSeekDefaults(names, "words");
		vi.resetModules();
		const offline = await import("./deepseek");
		offline.rememberDeepSeekDefaults(old, "keyring");
		expect(offline.requestModel("deepseek", direct, alias)).toBe(names.flash);
		vi.resetModules();
		const next = await import("./deepseek");
		expect(next.requestModel("deepseek-login", login, alias)).toBe(names.flash);
		next.rememberDeepSeekDefaults(
			{ ...names, flash: "deepseek-newer" },
			"words"
		);
		expect(next.requestModel("deepseek", direct, alias)).toBe("deepseek-newer");
	});

	it("keeps the last good Flash ID offline and ignores malformed or late replacements", async () => {
		const { requestModel, rememberDeepSeekDefaults } =
			await import("./deepseek");
		const chosen = () => requestModel("deepseek", direct, alias);
		expect(chosen()).toBe(alias);
		rememberDeepSeekDefaults(names, "words");
		for (const flash of [
			null,
			"other",
			names.pro,
			"deepseek-",
			"deepseek-bad/path",
			"deepseek-" + "x".repeat(88)
		]) {
			rememberDeepSeekDefaults({ ...names, flash }, "words");
		}
		rememberDeepSeekDefaults({ ...names, flash: "deepseek-stale" }, "keyring");
		expect(chosen()).toBe(names.flash);
		vi.resetModules();
		const nextSession = await import("./deepseek");
		expect(nextSession.requestModel("deepseek", direct, alias)).toBe(
			names.flash
		);
	});

	it("keeps user choices, custom endpoints, and the Mac gateway untouched", async () => {
		const { requestModel, rememberDeepSeekDefaults } =
			await import("./deepseek");
		rememberDeepSeekDefaults(names, "words");
		expect(requestModel("deepseek", direct + "/v1/", alias)).toBe(names.flash);
		for (const user of ["deepseek-v4-pro", "deepseek-v4.1-flash", "custom"])
			expect(requestModel("deepseek", direct, user)).toBe(user);
		expect(requestModel("deepseek", direct + ".example", alias)).toBe(alias);
		expect(requestModel("custom", direct, alias)).toBe(alias);
		expect(requestModel("deepseek-login", login + "/other", alias)).toBe(alias);
		expect(requestModel("deepseek-mac", "https://z/ai/deepseek", alias)).toBe(
			alias
		);
	});

	it("uses the latest name on direct and logged-in chat, leaving messages and endpoints alone", async () => {
		const { rememberDeepSeekDefaults } = await import("./deepseek");
		const { OpenAICompatProvider } = await import("./openai-compat");
		const send = vi
			.fn<typeof fetch>()
			.mockResolvedValueOnce(
				Response.json({ choices: [{ message: { content: "ok" } }] })
			)
			.mockResolvedValueOnce(new Response("data: [DONE]\n\n"));
		vi.stubGlobal("fetch", send);
		const config = { baseUrl: direct, model: alias, apiKey: "sample-key" };
		const quick = new OpenAICompatProvider("deepseek", config);
		const web = new OpenAICompatProvider("deepseek-login", {
			...config,
			baseUrl: login,
			apiKey: ""
		});
		const messages = [{ role: "user" as const, content: alias }];
		rememberDeepSeekDefaults(names, "words");
		await quick.chat(messages);
		rememberDeepSeekDefaults({ ...names, flash: "deepseek-next" }, "words");
		await web.stream(messages, { onToken: () => {} });
		expect(send.mock.calls.map(([url]) => url)).toEqual([
			direct + "/chat/completions",
			login + "/chat/completions"
		]);
		expect(
			send.mock.calls.map(
				([, init]) => JSON.parse(init!.body as string) as unknown
			)
		).toMatchObject([
			{ model: names.flash, messages, stream: false },
			{ model: "deepseek-next", messages, stream: true }
		]);
		expect(config.model).toBe(alias);
	});
});
