import { describe, expect, it } from "vitest";
import type { ChatId } from "./chat";
import { fileComposerDraft } from "./chatSwitch";

const a = "a" as ChatId;
const b = "b" as ChatId;

describe("fileComposerDraft", () => {
	it("files text per chat and clears blank drafts", () => {
		const drafts = new Map<ChatId, { text: string; attachments: string[] }>();
		fileComposerDraft(drafts, a, { text: "half a thought", attachments: [] });
		fileComposerDraft(drafts, b, { text: "   ", attachments: [] });
		expect(drafts.get(a)?.text).toBe("half a thought");
		expect(drafts.has(b)).toBe(false);
		fileComposerDraft(drafts, a, { text: "", attachments: [] });
		expect(drafts.has(a)).toBe(false);
		// An image alone is still a draft.
		fileComposerDraft(drafts, b, { text: "", attachments: ["img"] });
		expect(drafts.get(b)?.attachments).toEqual(["img"]);
	});
});
