// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { watchBackgroundUpdates } from "./background-updates";
import { readyApk } from "./overlays.svelte";
import * as updates from "./updates";

let stop: (() => void) | undefined;
beforeEach(() => {
	vi.useFakeTimers();
	vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
});
afterEach(() => {
	stop?.();
	stop = undefined;
	localStorage.clear();
	vi.restoreAllMocks();
	vi.useRealTimers();
});

function setup() {
	const host = { busy: false, typing: false, toast: vi.fn() };
	const desktop = vi.spyOn(updates, "runAutoUpdate").mockResolvedValue(null);
	const android = vi
		.spyOn(updates, "runAndroidAutoUpdate")
		.mockResolvedValue(null);
	return { host, desktop, android };
}

it("skips web, development and iOS routes", () => {
	const { host, desktop, android } = setup();
	for (const kind of ["none", "dev"] as const)
		expect(watchBackgroundUpdates({ kind }, host)).toBeUndefined();
	expect(desktop).not.toHaveBeenCalled();
	expect(android).not.toHaveBeenCalled();
});

it("coalesces returns to the window and stops listening on teardown", async () => {
	const { host, desktop } = setup();
	stop = watchBackgroundUpdates({ kind: "updater" }, host);
	const focus = () => window.dispatchEvent(new Event("focus"));
	focus();
	await vi.advanceTimersByTimeAsync(updates.AUTO_CHECK_EVERY_MS - 1);
	document.dispatchEvent(new Event("visibilitychange"));
	expect(desktop).toHaveBeenCalledOnce();
	await vi.advanceTimersByTimeAsync(1);
	focus();
	expect(desktop).toHaveBeenCalledTimes(2);
	stop?.();
	await vi.advanceTimersByTimeAsync(updates.AUTO_CHECK_EVERY_MS);
	focus();
	expect(desktop).toHaveBeenCalledTimes(2);
});

it("reads current typing and streaming state on return before switching to a downloaded update", () => {
	const { host, desktop } = setup();
	const restart = vi.fn(async () => {});
	stop = watchBackgroundUpdates({ kind: "updater" }, host);
	desktop.mock.calls[0]![0].announce("1.0", restart);
	function resume() {
		window.dispatchEvent(new Event("blur"));
		vi.advanceTimersByTime(updates.SWITCH_AFTER_AWAY_MS);
		window.dispatchEvent(new Event("focus"));
	}
	host.typing = true;
	resume();
	host.typing = false;
	host.busy = true;
	resume();
	expect(restart).not.toHaveBeenCalled();
	host.busy = false;
	resume();
	expect(restart).toHaveBeenCalledOnce();
	expect(desktop).toHaveBeenCalledOnce();
});

it("ignores a late APK download after the shell detaches", () => {
	const { host, desktop, android } = setup();
	stop = watchBackgroundUpdates({ kind: "android" }, host);
	expect(desktop).not.toHaveBeenCalled();
	expect(android).toHaveBeenCalledOnce();
	stop?.();
	android.mock.calls[0]![0].announce("v2.0", "ready.apk");
	expect(readyApk.path).toBe("");
	expect(host.toast).not.toHaveBeenCalled();
});
