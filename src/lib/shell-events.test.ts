// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { EventCallback, UnlistenFn } from "@tauri-apps/api/event";
import { listenOnPage } from "./shell-events";
import {
	listenDeepLinks,
	watchCaptureShortcuts,
	watchSettingsFile
} from "./desktop";
import { watchExternalText, watchKeyboardImages } from "./external-input";
import { reportSaveFailure, onSaveFailure } from "./save-failure";

const shell = vi.hoisted(() => ({
	available: vi.fn(() => true),
	listen:
		vi.fn<
			(name: string, receive: EventCallback<unknown>) => Promise<UnlistenFn>
		>(),
	invoke: vi.fn<(command: string) => Promise<unknown>>()
}));
vi.mock("./secrets", () => ({ tauriBackendAvailable: shell.available }));
vi.mock("@tauri-apps/api/event", () => ({ listen: shell.listen }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: shell.invoke }));

function deliver(name: string, payload: unknown) {
	const call = shell.listen.mock.calls.find(([event]) => event === name);
	if (!call) throw new Error("No listener for " + name);
	call[1]({ event: name, id: 1, payload });
}

let page: AbortController;
beforeEach(() => {
	page = new AbortController();
	shell.available.mockReturnValue(true);
	shell.listen.mockResolvedValue(vi.fn());
	shell.invoke.mockResolvedValue(null);
});
afterEach(() => {
	page.abort();
	vi.resetAllMocks();
});

it("skips registration in the browser and after unmount", async () => {
	shell.available.mockReturnValue(false);
	await listenOnPage(page.signal, "menu", vi.fn());
	shell.available.mockReturnValue(true);
	page.abort();
	await listenOnPage(page.signal, "menu", vi.fn());
	expect(shell.listen).not.toHaveBeenCalled();
});

it("ignores late events and releases a registration that finishes after unmount", async () => {
	const stop = vi.fn();
	const action = vi.fn();
	const pending = Promise.withResolvers<UnlistenFn>();
	shell.listen.mockReturnValueOnce(pending.promise);
	const ready = listenOnPage(page.signal, "menu", action);
	await vi.waitFor(() => expect(shell.listen).toHaveBeenCalledOnce());
	deliver("menu", "before");
	page.abort();
	deliver("menu", "late");
	pending.resolve(stop);
	await ready;
	expect(stop).toHaveBeenCalledOnce();
	expect(action).toHaveBeenCalledOnce();
	expect(action).toHaveBeenCalledWith(
		expect.objectContaining({ payload: "before" })
	);
});

it("does not drain a cold share into a closing page", async () => {
	shell.listen.mockImplementationOnce(async () => {
		page.abort();
		return vi.fn<UnlistenFn>();
	});
	await watchExternalText(page.signal, vi.fn(), vi.fn());
	expect(shell.invoke).not.toHaveBeenCalled();
});

it("subscribes before draining shared text and distinguishes a live selection", async () => {
	const prefill = vi.fn();
	const selection = vi.fn();
	shell.invoke.mockImplementationOnce(async () => {
		deliver("annotate-external", { text: "shared", action: "speak" });
	});
	await watchExternalText(page.signal, prefill, selection);
	expect(shell.invoke).toHaveBeenCalledWith("drain_pending_external");
	expect(prefill).toHaveBeenCalledWith("shared");
	deliver("annotate-external", { text: null, action: "inspect" });
	expect(selection).toHaveBeenCalledWith("inspect");
});

it("stops a pending desktop link from opening a closed chat page", async () => {
	const open = vi.fn();
	shell.invoke.mockImplementationOnce(async () => {
		page.abort();
		return { action: "new-chat" };
	});
	await listenDeepLinks(page.signal, open);
	expect(shell.invoke).toHaveBeenCalledOnce();
	expect(open).not.toHaveBeenCalled();
});

it("skips the settings snapshot if the page closed during registration", async () => {
	const apply = vi.fn();
	shell.listen.mockImplementationOnce(async () => {
		page.abort();
		return vi.fn<UnlistenFn>();
	});
	await expect(watchSettingsFile(page.signal, apply)).resolves.toBeNull();
	expect(shell.invoke).not.toHaveBeenCalled();
});

it("routes both chords and rounds saved areas, leaving cancellation alone", async () => {
	const actions = { capture: vi.fn(), pick: vi.fn(), change: vi.fn() };
	watchCaptureShortcuts(page.signal, actions);
	await vi.waitFor(() => expect(shell.listen).toHaveBeenCalledTimes(3));
	deliver("game-capture", null);
	deliver("area-pick-requested", null);
	deliver("area-picked", {
		clear: false,
		rect: { x: -10.6, y: 5.5, width: 70.3, height: 55.8 }
	});
	deliver("area-picked", { clear: false, rect: null });
	deliver("area-picked", { clear: true, rect: null });
	page.abort();
	deliver("game-capture", null);
	expect(actions.capture).toHaveBeenCalledOnce();
	expect(actions.pick).toHaveBeenCalledOnce();
	expect(actions.change.mock.calls).toEqual([
		[{ x: -11, y: 6, width: 70, height: 56 }],
		[null]
	]);
});

it("unmounting an older page leaves the current keyboard and save handlers intact", () => {
	const host = window as Window & { __ccezImagesIn?: (items: unknown) => void };
	const newer = new AbortController();
	const paste = vi.fn(),
		warn = vi.fn();
	watchKeyboardImages(page.signal, vi.fn());
	onSaveFailure(vi.fn(), page.signal);
	watchKeyboardImages(newer.signal, paste);
	onSaveFailure(warn, newer.signal);
	page.abort();
	host.__ccezImagesIn?.([{ type: "image/png", data: "YQ==" }]);
	reportSaveFailure();
	newer.abort();
	reportSaveFailure();
	expect(host.__ccezImagesIn).toBeUndefined();
	expect(paste).toHaveBeenCalledOnce();
	expect(warn).toHaveBeenCalledOnce();
});
