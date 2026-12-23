import { describe, it, expect, vi, beforeEach } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { nativeDictateFallback, startNativeDictation } from "./nativeDictate";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

const mockInvoke = vi.mocked(invoke);
const mockListen = vi.mocked(listen);

beforeEach(() => {
	vi.useRealTimers();
	mockInvoke.mockReset();
	mockListen.mockReset();
	// No shell outside Tauri: every bridge call rejects, like the real
	// invoke does in browsers and tests.
	mockInvoke.mockRejectedValue(new Error("no bridge"));
	mockListen.mockResolvedValue(() => {});
});

describe("nativeDictateFallback", () => {
	it("treats denials and busy states as real errors", () => {
		expect(nativeDictateFallback("dictate_start not allowed")).toBe(false);
		expect(nativeDictateFallback("recognizer busy")).toBe(false);
		expect(nativeDictateFallback("Mic permission denied")).toBe(false);
	});
});

describe("startNativeDictation", () => {
	it("surfaces denials as display-ready errors", async () => {
		mockInvoke.mockImplementation((cmd) => {
			if (cmd === "dictate_start")
				return Promise.reject(new Error("dictate_start not allowed"));
			return Promise.resolve();
		});
		const outcome = await startNativeDictation("en-US");
		expect(outcome.kind).toBe("error");
		if (outcome.kind === "error") expect(outcome.message).toContain("rebuild");
	});

	it("starts listening and routes final transcripts", async () => {
		type ResultHandler = (event: {
			payload: { transcript: string; final: boolean };
		}) => void;
		let handler: ResultHandler = () => {};
		mockListen.mockImplementation((_event, cb) => {
			handler = cb as unknown as ResultHandler;
			return Promise.resolve(() => {});
		});
		mockInvoke.mockResolvedValue(undefined);
		const finals: string[] = [];
		const partials: string[] = [];
		const outcome = await startNativeDictation("en-US", {
			onFinal: (t) => finals.push(t),
			onPartial: (t) => partials.push(t)
		});
		expect(outcome.kind).toBe("started");
		handler({ payload: { transcript: "hel", final: false } });
		handler({ payload: { transcript: "hello", final: true } });
		expect(partials).toEqual(["hel"]);
		expect(finals).toEqual(["hello"]);
		if (outcome.kind === "started") outcome.stop();
		expect(mockInvoke).toHaveBeenCalledWith("dictate_stop");
	});
});
