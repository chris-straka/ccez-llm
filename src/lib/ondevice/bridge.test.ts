import { describe, it, expect, vi } from "vitest";
import {
	generateOnDevice,
	onDeviceErrorCopy,
	onDeviceUnsupported,
	parseOnDeviceStatus,
	type OnDeviceDeps
} from "./bridge";

function depsWith(result: unknown): {
	deps: OnDeviceDeps;
	invoke: ReturnType<typeof vi.fn>;
} {
	const invoke = vi.fn(async () => result);
	return { deps: { shell: true, invoke }, invoke };
}

describe("onDeviceErrorCopy", () => {
	it("distinguishes a missing model without exposing arbitrary native errors", () => {
		expect(onDeviceErrorCopy("no-model")).toMatch(/download/i);
		expect(onDeviceErrorCopy("private native detail")).toBe(
			onDeviceErrorCopy(null)
		);
	});
});

describe("parseOnDeviceStatus", () => {
	it("reads garbage as an error, never throws", () => {
		expect(parseOnDeviceStatus("bogus")).toEqual({
			state: "error",
			reason: "bad-status"
		});
		expect(parseOnDeviceStatus({})).toEqual({
			state: "error",
			reason: "bad-status"
		});
		expect(parseOnDeviceStatus(null)).toEqual({
			state: "error",
			reason: "bad-status"
		});
		expect(parseOnDeviceStatus(42)).toEqual({
			state: "error",
			reason: "bad-status"
		});
	});
});

describe("generateOnDevice", () => {
	it("resolves native text and forwards prompt + clamped cap", async () => {
		const { deps, invoke } = depsWith("hello back");
		await expect(
			generateOnDevice("hello", { maxTokens: 64 }, deps)
		).resolves.toBe("hello back");
		expect(invoke).toHaveBeenCalledWith("ondevice_generate", {
			prompt: "hello",
			maxTokens: 64
		});
	});

	it("rejects empty or non-text completions with the default copy", async () => {
		const { deps } = depsWith("");
		await expect(generateOnDevice("hi", undefined, deps)).rejects.toThrow(
			"On-device chat failed. Try again."
		);
		const other = depsWith(42);
		await expect(generateOnDevice("hi", undefined, other.deps)).rejects.toThrow(
			"On-device chat failed. Try again."
		);
	});
});

describe("onDeviceUnsupported", () => {
	it("hides the entry only on a positive unsupported verdict", () => {
		expect(
			onDeviceUnsupported({ state: "unavailable", reason: "unsupported" })
		).toBe(true);
		// All-606 against an installed AICore: the feature isn't
		// provisioned for this device (S24), so the entry hides too.
		expect(
			onDeviceUnsupported({ state: "error", reason: "stale-aicore" })
		).toBe(true);
		expect(
			onDeviceUnsupported({ state: "unavailable", reason: "no-model" })
		).toBe(false);
		expect(
			onDeviceUnsupported({ state: "unavailable", reason: "no-bridge" })
		).toBe(false);
		expect(onDeviceUnsupported({ state: "downloading" })).toBe(false);
		expect(onDeviceUnsupported({ state: "ready" })).toBe(false);
		expect(onDeviceUnsupported({ state: "error", reason: "unsupported" })).toBe(
			false
		);
		expect(onDeviceUnsupported({ state: "error", reason: "failed" })).toBe(
			false
		);
	});
});
