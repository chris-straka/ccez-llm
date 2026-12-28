// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import * as speech from "./nativeTts";
import * as media from "./studyMedia";
import { defaultSettings, PROMPT_IDLE_NEVER, systemLocale } from "./settings";
import { applyLaunchSettings, loadLaunchSettings } from "./startup-settings";

function setup() {
	const page = new AbortController();
	const settings = defaultSettings();
	settings.replyNotifications = false;
	const launch = {
		settings,
		touch: false,
		idleTimeoutCustomized: false,
		replyLang: null as string | null,
		revealPrompt: vi.fn(),
		persist: vi.fn()
	};
	const probe = vi.spyOn(speech, "nativeTtsSupported").mockResolvedValue(true);
	const notify = vi
		.spyOn(media, "ensureReplyNotificationPermissionAsync")
		.mockResolvedValue("default");
	return { page, launch, probe, notify };
}

afterEach(() => {
	vi.restoreAllMocks();
});

it("starts quiet without overwriting the stored settings or guessing a timeout", () => {
	const store = {
		getItem: () => JSON.stringify({ voice: true, sidebarCollapsed: false }),
		setItem: vi.fn()
	};
	const { settings, idleTimeoutCustomized } = loadLaunchSettings(store);
	expect(settings.sidebarCollapsed).toBe(true);
	expect(settings.voice).toBe(false);
	expect(idleTimeoutCustomized).toBe(false);
	expect(store.setItem).not.toHaveBeenCalled();
	expect(
		loadLaunchSettings({
			...store,
			getItem: () => JSON.stringify({ promptIdleSec: 0 })
		}).idleTimeoutCustomized
	).toBe(true);
});

it.each([
	[true, false, true],
	[true, true, false],
	[false, false, false]
])(
	"migrates the prompt only for an unconfigured touch device (touch %s, saved %s)",
	(touch, custom, change) => {
		const { page, launch, notify } = setup();
		launch.touch = touch;
		launch.idleTimeoutCustomized = custom;
		launch.settings.promptIdleSec = 90;
		applyLaunchSettings(page.signal, launch);
		expect(launch.settings.promptIdleSec).toBe(change ? PROMPT_IDLE_NEVER : 90);
		expect(launch.revealPrompt).toHaveBeenCalledTimes(change ? 1 : 0);
		expect(notify).not.toHaveBeenCalled();
		page.abort();
	}
);

it("respects a voice selected by the user or by the launch chat", () => {
	for (const [pinned, reply] of [
		[true, null],
		[false, "de"],
		[false, null]
	] as const) {
		const { page, launch } = setup();
		launch.settings.voiceLang = "previous";
		launch.settings.voiceLangPinned = pinned;
		launch.replyLang = reply;
		applyLaunchSettings(page.signal, launch);
		expect(launch.settings.voiceLang).toBe(
			pinned || reply ? "previous" : systemLocale()
		);
		page.abort();
	}
});

it("checks notification permission only when enabled and changes the speech engine after the probe", async () => {
	const { page, launch, probe, notify } = setup();
	launch.settings.replyNotifications = true;
	launch.settings.voiceEngine = "native";
	probe.mockResolvedValue(false);
	applyLaunchSettings(page.signal, launch);
	expect(notify).toHaveBeenCalledOnce();
	await Promise.resolve();
	expect(launch.settings.voiceEngine).toBe("web");
	expect(launch.persist).toHaveBeenCalledOnce();
});

it("ignores a native voice result after leaving the page", async () => {
	const { page, launch, probe } = setup();
	const late = Promise.withResolvers<boolean>();
	probe.mockReturnValue(late.promise);
	launch.settings.voiceEngine = "web";
	applyLaunchSettings(page.signal, launch);
	page.abort();
	late.resolve(true);
	await late.promise;
	expect(launch.settings.voiceEngine).toBe("web");
	expect(launch.persist).not.toHaveBeenCalled();
});
