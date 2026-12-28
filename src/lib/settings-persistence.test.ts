// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as desktop from "./desktop";
import * as secrets from "./secrets";
import * as settings from "./settings";
import * as platform from "./platform";
import { asProviderId } from "./providers/registry";
import { createSettingsPersistence } from "./settings-persistence.svelte";

function setup(ready = Promise.resolve()) {
	const live = settings.defaultSettings();
	live.activeProviderId = asProviderId("deepseek");
	const vault = vi.spyOn(secrets, "persistSecrets").mockResolvedValue();
	vi.spyOn(secrets, "secretsSurviveReload").mockResolvedValue(true);
	const file = vi.spyOn(desktop, "writeSettingsFile").mockResolvedValue();
	const store = vi.spyOn(settings, "saveSettings").mockImplementation(() => {});
	const controller = createSettingsPersistence(() => live, ready);
	return { controller, live, vault, file, store };
}
beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
});

it("flushes a pending save after hydration without leaking a live key to either settings copy", async () => {
	let unlock!: () => void;
	const { live, controller, vault, file, store } = setup(
		new Promise<void>((resolve) => {
			unlock = resolve;
		})
	);
	controller.watchChanges();
	controller.flush();
	controller.watchChanges();
	controller.flush();
	controller.flush();
	await vi.advanceTimersByTimeAsync(450);
	expect(vault).not.toHaveBeenCalled();
	live.providers["deepseek"]!.apiKey = "test-key";
	unlock();
	await vi.advanceTimersByTimeAsync(0);
	expect(vault).toHaveBeenCalledOnce();
	expect(vault.mock.calls[0]![0].providers["deepseek"]!.apiKey).toBe(
		"test-key"
	);
	expect(file).toHaveBeenCalledOnce();
	expect(file.mock.calls[0]![0]).not.toContain("test-key");
	expect(store.mock.calls[0]![0].providers["deepseek"]!.apiKey).toBe("");
	expect(live.providers["deepseek"]!.apiKey).toBe("test-key");
});

it("coalesces changes, skips boot and cancels the debounce on teardown", async () => {
	const { controller, store, live } = setup();
	controller.watchChanges();
	await vi.advanceTimersByTimeAsync(500);
	expect(store).not.toHaveBeenCalled();
	controller.watchChanges();
	await vi.advanceTimersByTimeAsync(300);
	live.fontScale = 1.25;
	controller.watchChanges();
	await vi.advanceTimersByTimeAsync(399);
	expect(store).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync(1);
	expect(store).toHaveBeenCalledOnce();
	expect(store.mock.calls[0]![0].fontScale).toBe(1.25);
	const cancel = controller.watchChanges();
	cancel?.();
	await vi.advanceTimersByTimeAsync(400);
	expect(store).toHaveBeenCalledOnce();
});

it.each([
	[true, "apple"],
	[false, "local-mlkit"]
] as const)(
	"keeps fallback %s / %s out of saved settings and respects a manual switch",
	async (isMac, local) => {
		vi.spyOn(platform, "currentPlatform").mockReturnValue({
			isMac,
			isWindows: false
		});
		const { controller, live, store } = setup();
		const stop = controller.watchNetwork();
		try {
			window.dispatchEvent(new Event("offline"));
			expect(live.activeProviderId).toBe(local);
			await vi.advanceTimersByTimeAsync(0);
			expect(store.mock.calls[0]![0].activeProviderId).toBe("deepseek");
			window.dispatchEvent(new Event("online"));
			expect(live.activeProviderId).toBe("deepseek");
			window.dispatchEvent(new Event("offline"));
			live.activeProviderId = asProviderId("opencode-zen");
			controller.persist();
			await vi.advanceTimersByTimeAsync(0);
			expect(store.mock.calls.at(-1)![0].activeProviderId).toBe("opencode-zen");
			window.dispatchEvent(new Event("online"));
			expect(live.activeProviderId).toBe("opencode-zen");
		} finally {
			stop();
		}
		window.dispatchEvent(new Event("offline"));
		expect(live.activeProviderId).toBe("opencode-zen");
	}
);

it("ignores both the initial file read and queued file edits after teardown", async () => {
	const { controller, live, file } = setup();
	const lifetime = new AbortController();
	const edit = JSON.stringify({ ...live, fontScale: 1.5 });
	const watch = vi
		.spyOn(desktop, "watchSettingsFile")
		.mockImplementation(async () => {
			lifetime.abort();
			return { now: edit };
		});
	const before = live.fontScale;
	await controller.watchFile(lifetime.signal);
	watch.mock.calls[0]![1](edit);
	expect(live.fontScale).toBe(before);
	expect(file).not.toHaveBeenCalled();
});
