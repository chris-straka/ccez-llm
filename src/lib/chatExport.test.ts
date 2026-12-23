import { describe, it, expect } from "vitest";
import {
	chatToMarkdown,
	exportChatMarkdown,
	exportFailureToast
} from "./chatExport";

describe("chatToMarkdown", () => {
	it("strips stored image literals, leaving the attachment list", () => {
		const md = chatToMarkdown({
			messages: [
				{
					role: "user",
					content: "look [Pasted image]",
					attachments: [{ name: "solo.png" }]
				}
			]
		});
		expect(md).toContain("look\n");
		expect(md).not.toContain("[Pasted image]");
		expect(md).toContain("- Attachment: solo.png");
	});

	it("sections roles, trims trailing space, and lists attachments", () => {
		const md = chatToMarkdown({
			messages: [
				{
					role: "user",
					content: "hello   \n",
					attachments: [{ name: "notes.md" }]
				},
				{ role: "assistant", content: "hi there" },
				{ role: "user", content: "   " }
			]
		});
		expect(md).toBe(
			[
				"# Chat export",
				"",
				"## You",
				"",
				"hello",
				"",
				"- Attachment: notes.md",
				"",
				"---",
				"",
				"## Assistant",
				"",
				"hi there",
				"",
				"---",
				"",
				"## You",
				"",
				"(no text)",
				""
			].join("\n")
		);
	});
});
describe("exportChatMarkdown", () => {
	const chat = { messages: [{ role: "user" as const, content: "hello" }] };

	it("throws AbortError on a dismissed native save", async () => {
		const failure = exportChatMarkdown(chat, {
			picker: null,
			native: async () => "dismissed" as const
		});
		await expect(failure).rejects.toThrowError(DOMException);
		await expect(failure).rejects.toMatchObject({ name: "AbortError" });
	});

	it("falls through to download when the native bridge is missing", async () => {
		const downloads: { text: string; filename: string }[] = [];
		const how = await exportChatMarkdown(chat, {
			picker: null,
			native: async () => null,
			download: (text, filename) => void downloads.push({ text, filename })
		});
		expect(how).toBe("download");
		expect(downloads).toHaveLength(1);
	});
});

describe("export toasts", () => {
	it("stays silent on dismissal, honest on failure", () => {
		expect(exportFailureToast(true, false)).toBeNull();
		expect(exportFailureToast(true, true)).toBe(
			"Couldn't copy this chat: clipboard unavailable on this device."
		);
		expect(exportFailureToast(false, false)).toBe("Couldn't export this chat.");
	});
});
