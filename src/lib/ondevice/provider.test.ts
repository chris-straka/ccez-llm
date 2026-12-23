import { describe, it, expect, vi } from "vitest";
import { formatOnDevicePrompt, OnDeviceChatProvider } from "./provider";
import type { OnDeviceDeps } from "./bridge";

function depsWith(result: unknown): {
	deps: OnDeviceDeps;
	invoke: ReturnType<typeof vi.fn>;
} {
	const invoke = vi.fn(async () => result);
	return { deps: { shell: true, invoke }, invoke };
}

describe("formatOnDevicePrompt", () => {
	it("drops empty turns and reads image parts as text", () => {
		expect(
			formatOnDevicePrompt([
				{ role: "user", content: "   " },
				{
					role: "user",
					content: [
						{ type: "text", text: "look" },
						{ type: "image_url", image_url: { url: "data:x" } }
					]
				}
			])
		).toBe("user: look");
	});
});

describe("OnDeviceChatProvider", () => {
	it("rejects an aborted stop with the stopped copy", async () => {
		const { deps, invoke } = depsWith("late");
		const provider = new OnDeviceChatProvider(deps);
		const controller = new AbortController();
		controller.abort();
		await expect(
			provider.chat([{ role: "user", content: "hi" }], {
				signal: controller.signal
			})
		).rejects.toThrow("On-device reply stopped.");
		expect(invoke).not.toHaveBeenCalled();
	});
});

describe("OnDeviceChatProvider URL fallback", () => {
	it("fetches a shared URL into context", async () => {
		const { deps, invoke } = depsWith("done");
		const fetchPage = vi.fn(async (url: string) => `text of ${url}`);
		const provider = new OnDeviceChatProvider({ ...deps, fetchPage });
		const result = await provider.chat([
			{ role: "user", content: "read https://example.com/x" }
		]);
		expect(result.content).toBe("done");
		expect(fetchPage).toHaveBeenCalledOnce();
		expect(invoke).toHaveBeenCalledWith("ondevice_generate", {
			prompt:
				"user: read https://example.com/x\n\nuser: Fetched page text for https://example.com/x:\ntext of https://example.com/x",
			maxTokens: 512
		});
	});

	it("falls back to plain history when the fetch fails", async () => {
		const { deps, invoke } = depsWith("done");
		const fetchPage = vi.fn(async () => {
			throw new Error("offline");
		});
		const provider = new OnDeviceChatProvider({ ...deps, fetchPage });
		const result = await provider.chat([
			{ role: "user", content: "read https://example.com/x" }
		]);
		expect(result.content).toBe("done");
		expect(invoke).toHaveBeenCalledWith("ondevice_generate", {
			prompt: "user: read https://example.com/x",
			maxTokens: 512
		});
	});
});
