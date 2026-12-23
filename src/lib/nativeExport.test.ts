import { describe, it, expect, vi } from "vitest";
import { nativeSaveMarkdown } from "./nativeExport";

describe("nativeSaveMarkdown", () => {
	it("resolves dismissed on user cancel", async () => {
		const dialog = { save: vi.fn().mockResolvedValue(null) };
		const fs = { writeTextFile: vi.fn() };
		await expect(
			nativeSaveMarkdown("chat-2026-09-14.md", "# hi", {
				shell: true,
				dialog,
				fs
			})
		).resolves.toBe("dismissed");
		expect(fs.writeTextFile).not.toHaveBeenCalled();
	});

	it("propagates write errors like the picker path", async () => {
		const dialog = { save: vi.fn().mockResolvedValue("/tmp/chat.md") };
		const fs = {
			writeTextFile: vi.fn().mockRejectedValue(new Error("denied"))
		};
		await expect(
			nativeSaveMarkdown("chat-2026-09-14.md", "# hi", {
				shell: true,
				dialog,
				fs
			})
		).rejects.toThrow("denied");
	});
});
