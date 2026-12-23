import { describe, expect, it } from "vitest";
import { parseChatScrolls } from "./chat-scroll";

describe("parseChatScrolls / serializeChatScrolls", () => {
	it("prunes deleted chats and malformed entries", () => {
		const raw = JSON.stringify({
			gone: { bottom: false, top: 5, anchor: null },
			a: { bottom: "no", top: 5 },
			b: { bottom: false, top: "x", anchor: { id: 3, offset: 1 } },
			c: null
		});
		expect(parseChatScrolls(raw, ["a", "b", "c"])).toEqual(
			new Map([["b", { bottom: false, top: 0, anchor: null }]])
		);
	});
});
