// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EventCallback } from "@tauri-apps/api/event";
import { BrowserPane } from "./browser-pane.svelte";
import { createBrowserHost } from "./browser-host.svelte";

const bridge = vi.hoisted(() => ({
	listen:
		vi.fn<
			(name: string, handler: EventCallback<unknown>) => Promise<() => void>
		>(),
	invoke: vi.fn(),
	available: vi.fn(() => true)
}));
vi.mock("./secrets", () => ({ tauriBackendAvailable: bridge.available }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: bridge.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: bridge.listen }));

function setup(available = true) {
	const pane = new BrowserPane({
		available: () => available,
		dark: () => false,
		note: vi.fn()
	});
	const host = createBrowserHost(pane, async () => {});
	const page = new AbortController();
	return { pane, host, page };
}

beforeEach(() => {
	vi.useFakeTimers();
	bridge.listen.mockReset().mockImplementation(async () => vi.fn<() => void>());
	bridge.invoke.mockReset().mockResolvedValue(null);
});
afterEach(() => {
	document.body.replaceChildren();
	vi.restoreAllMocks();
	vi.useRealTimers();
});

describe("browser host lifetime", () => {
	it("stops polling and releases every native subscription once on leaving the page", async () => {
		const { pane, page } = setup();
		const stop = vi.fn();
		bridge.listen.mockResolvedValue(stop);
		await pane.start(page.signal);
		vi.advanceTimersByTime(20);
		expect(vi.getTimerCount()).toBeGreaterThan(0);
		page.abort();
		page.abort();
		expect(bridge.listen).toHaveBeenCalled();
		expect(stop).toHaveBeenCalledTimes(bridge.listen.mock.calls.length);
		expect(vi.getTimerCount()).toBe(0);
	});
	it("immediately releases a late subscription without starting the poller", async () => {
		const { pane, page } = setup();
		const waiting = Promise.withResolvers<() => void>();
		const started = Promise.withResolvers<void>();
		const late = vi.fn();
		bridge.listen.mockImplementationOnce(() => {
			started.resolve();
			return waiting.promise;
		});
		const ready = pane.start(page.signal);
		await started.promise;
		page.abort();
		waiting.resolve(late);
		await ready;
		expect(late).toHaveBeenCalledOnce();
		expect(vi.getTimerCount()).toBe(0);
	});
	it("ignores native events already in transit when the host closes", async () => {
		const { pane, page } = setup();
		const open = vi.spyOn(pane, "newTab").mockReturnValue("next");
		await pane.start(page.signal);
		const subscription = bridge.listen.mock.calls.find(
			([name]) => name === "browser-new-tab"
		);
		if (!subscription) throw new Error("Missing browser-new-tab listener");
		const send = () =>
			subscription[1]({
				event: "browser-new-tab",
				id: 1,
				payload: { id: "first", url: "https://example.com/" }
			});
		send();
		page.abort();
		send();
		expect(open).toHaveBeenCalledExactlyOnceWith("https://example.com/", {
			after: "first"
		});
	});
	it("cleans up registered listeners when a sibling registration fails", async () => {
		const { pane, page } = setup();
		const stop = vi.fn();
		bridge.listen
			.mockRejectedValueOnce(new Error("unavailable"))
			.mockResolvedValue(stop);
		await expect(pane.start(page.signal)).rejects.toThrow("unavailable");
		page.abort();
		expect(stop).toHaveBeenCalledTimes(bridge.listen.mock.calls.length - 1);
	});
	it("opens a reply link after the active tab and stops handling it after teardown", () => {
		const { pane, host, page } = setup();
		vi.spyOn(pane, "start").mockResolvedValue(undefined);
		const newTab = vi.spyOn(pane, "newTab").mockReturnValue("next");
		pane.open = true;
		pane.active = "first";
		host.mount(page.signal);
		document.body.innerHTML =
			'<article><a href="https://example.com/"><span>source</span></a></article>';
		const target = document.querySelector("span")!;
		target.addEventListener("click", (e) => e.preventDefault());
		const press = () =>
			target.dispatchEvent(
				new MouseEvent("click", { bubbles: true, cancelable: true })
			);
		press();
		page.abort();
		press();
		expect(newTab).toHaveBeenCalledExactlyOnceWith("https://example.com/", {
			after: "first"
		});
	});
	it("sends links to the system browser on a phone without a native pane", async () => {
		const { host, page } = setup(false);
		host.mount(page.signal);
		document.body.innerHTML =
			'<article><a href="https://example.com/">source</a></article>';
		document.querySelector("a")!.click();
		await vi.dynamicImportSettled();
		expect(bridge.invoke).toHaveBeenCalledWith("plugin:opener|open_url", {
			url: "https://example.com/",
			with: null
		});
		page.abort();
	});
});
