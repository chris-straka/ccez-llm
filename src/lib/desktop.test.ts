import { describe, it, expect, vi, beforeEach } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { shareStudySheet } from "./desktop";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

const mockInvoke = vi.mocked(invoke);

beforeEach(() => {
	mockInvoke.mockReset();
	// No shell outside Tauri: every bridge call rejects, like the real
	// invoke does in browsers and tests.
	mockInvoke.mockRejectedValue(new Error("no bridge"));
});

describe("shareStudySheet", () => {
	it("treats user-cancel as done, not a fallback", async () => {
		const cancelled = new Error("cancelled");
		cancelled.name = "AbortError";
		vi.stubGlobal("navigator", { share: vi.fn().mockRejectedValue(cancelled) });
		await expect(shareStudySheet("t", "body")).resolves.toBe("shared");
		vi.unstubAllGlobals();
	});
});
