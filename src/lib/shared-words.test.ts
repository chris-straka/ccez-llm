import { describe, expect, it, vi, beforeEach } from "vitest";
import {
	showFallback,
	syncShared,
	rejectShared,
	installMacPack,
	macPackList
} from "./shared-words";

type Invoke = (
	name: string,
	payload: {
		request: { action: string; selection?: unknown; prepare?: boolean };
	}
) => Promise<string | null>;

const native = vi.hoisted(() => ({
	invoke: vi.fn<Invoke>(),
	unlisten: vi.fn(),
	refresh: undefined as (() => void) | undefined
}));
vi.mock("./secrets", () => ({ tauriBackendAvailable: () => true }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: native.invoke }));
vi.mock("@tauri-apps/api/event", () => ({
	listen: async (_name: string, cb: () => void) => {
		native.refresh = cb;
		return native.unlisten;
	}
}));

const cue = {
	lang: "fr",
	sentence: "Il livre le livre.",
	term: "livre",
	start: 12
};
const actions = () =>
	native.invoke.mock.calls.map(([, payload]) => payload.request.action);

describe("shared dictionary hints", () => {
	beforeEach(() => {
		vi.resetAllMocks();
		native.refresh = undefined;
		native.invoke.mockImplementation(async (_cmd, { request }) => {
			if (request.action === "available") return "android";
			if (request.action === "hint") return request.prepare ? "volume" : "book";
			if (request.action === "resolve") return "publication";
			return null;
		});
	});

	it("retains the exact occurrence, refreshes locally and stops with the card", async () => {
		const controller = new AbortController();
		const display = vi.fn();
		const legacy = vi.fn();
		await showFallback({ ...cue }, controller.signal, true, display, legacy);
		expect(actions()).toEqual(["available", "watch", "hint", "resolve"]);
		expect(native.invoke.mock.calls[2]![1].request.selection).toEqual(cue);
		expect(legacy).not.toHaveBeenCalled();
		expect(display.mock.calls).toEqual([["volume"], ["publication"]]);
		native.refresh!();
		await vi.waitFor(() => expect(display).toHaveBeenLastCalledWith("book"));
		expect(actions().at(-1)).toBe("hint");
		expect(native.invoke.mock.calls.at(-1)![1].request.prepare).toBe(false);
		controller.abort();
		await vi.waitFor(() => expect(actions().at(-1)).toBe("close"));
		expect(native.unlisten).toHaveBeenCalledOnce();
		native.refresh!();
		expect(display).toHaveBeenCalledTimes(3);
	});

	it("never sends a sensitive cue or a tap dismissed before the provider returns", async () => {
		const controller = new AbortController();
		const display = vi.fn();
		await showFallback(
			{ ...cue, sentence: "Password: secret" },
			controller.signal,
			true,
			display,
			vi.fn()
		);
		expect(native.invoke).not.toHaveBeenCalled();
		const pending = showFallback(
			cue,
			controller.signal,
			true,
			display,
			vi.fn()
		);
		controller.abort();
		await pending;
		expect(actions()).toEqual(["available"]);
		expect(display).not.toHaveBeenCalled();
	});

	it("installs a missing pack in Words only on explicit request", async () => {
		native.invoke.mockResolvedValueOnce("fr,da").mockResolvedValueOnce("fi");
		expect(await macPackList()).toEqual(["fr", "da"]);
		expect(await installMacPack("la")).toBe(false);
		expect(await installMacPack("fi")).toBe(true);
		expect(actions()).toEqual(["installed", "install"]);
		expect(native.invoke.mock.calls.at(-1)![1].request).toEqual({
			action: "install",
			lang: "fi"
		});
	});

	it("uses a retained dictionary when the Mac has no shared match", async () => {
		native.invoke.mockResolvedValueOnce("mac").mockResolvedValueOnce(null);
		const display = vi.fn();
		await showFallback(
			cue,
			new AbortController().signal,
			true,
			display,
			async () => "book"
		);
		expect(actions()).toEqual(["available", "hint"]);
		expect(display).toHaveBeenCalledWith("book");
	});

	it("reconciles without inference and invalidates only the rejected pair", async () => {
		const queued = { ...cue, at: 403, status: "learning", id: "private" };
		await syncShared(queued);
		await rejectShared(queued, { word: "livre", meaning: "book" });
		expect(actions()).toEqual(["available", "sync", "available", "invalidate"]);
		expect(native.invoke.mock.calls.at(-1)![1].request).toMatchObject({
			reading: { word: "livre", meaning: "book" }
		});
		expect(native.invoke.mock.calls.at(-1)![1].request.selection).toEqual(cue);
	});
});
