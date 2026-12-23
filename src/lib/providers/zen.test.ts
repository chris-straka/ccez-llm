import { describe, expect, it } from "vitest";
import { zenChatModel } from "./zen";

describe("OpenCode Zen models", () => {
	it("offers only models Zen serves on /chat/completions", () => {
		for (const id of [
			"deepseek-v4-pro",
			"glm-5.3",
			"minimax-m3",
			"kimi-k3",
			"mistral-large-4",
			"qwen3.8-max",
			"big-pickle",
			"exo-free"
		])
			expect(zenChatModel(id), id).toBe(true);
		// /responses, /messages, /models/{id}, /systemone, and unknowns.
		for (const id of [
			"gpt-6-sol",
			"grok-4.7",
			"claude-opus-5-5",
			"qwen3.8-flash",
			"qwen3.6-plus",
			"gemini-3.8-flash",
			"jev-1.13-free",
			"new-family-x"
		])
			expect(zenChatModel(id), id).toBe(false);
	});
});
