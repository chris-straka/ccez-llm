import { describe, expect, it, vi } from "vitest";

import { readClipboardText } from "./clipboard";

describe("readClipboardText", () => {
	it("falls back to the Web API when the shell read fails", async () => {
		const shellRead = vi.fn().mockRejectedValue(new Error("denied"));
		const webRead = vi.fn().mockResolvedValue("sk-ant-test");
		await expect(readClipboardText(shellRead, webRead, true)).resolves.toBe(
			"sk-ant-test"
		);
		expect(webRead).toHaveBeenCalledTimes(1);
	});
});
