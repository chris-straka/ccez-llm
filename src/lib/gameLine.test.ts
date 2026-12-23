import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	clearGameLineCache,
	gameLineCached,
	gameLineTranslationMessages,
	translateGameLine
} from "./gameLine";
import type { ChatProvider } from "./providers/types";

function providerFor(content: string): Pick<ChatProvider, "chat"> {
	const chat = vi.fn().mockResolvedValue({
		content,
		usage: { prompt: 1, completion: 1, total: 2 }
	});
	return { chat: chat as ChatProvider["chat"] };
}

describe("translateGameLine", () => {
	beforeEach(() => {
		clearGameLineCache();
	});

	it("calls once per line, caching the trimmed text", async () => {
		const provider = providerFor("  Let's go!  ");
		await expect(translateGameLine(provider, "行くぞ！")).resolves.toBe(
			"Let's go!"
		);
		await expect(translateGameLine(provider, "  行くぞ！\n")).resolves.toBe(
			"Let's go!"
		);
		expect(provider.chat).toHaveBeenCalledTimes(1);
		expect(provider.chat).toHaveBeenCalledWith(
			gameLineTranslationMessages("行くぞ！")
		);
		expect(gameLineCached("行くぞ！")).toBe("Let's go!");
		expect(gameLineCached("unseen")).toBeUndefined();
	});
});
