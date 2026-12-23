import { describe, it, expect } from "vitest";
import { parseFences, shiftEnterAction } from "./fences";

describe("parseFences", () => {
	it("closes on the first bare fence and parses siblings", () => {
		const doc = "```js\na\n```\nmid\n```rs\nb\n```";
		const fences = parseFences(doc);
		expect(fences).toHaveLength(2);
		expect(fences[0]!.openLine).toBe(0);
		expect(fences[0]!.closeLine).toBe(2);
		expect(fences[1]!.openLine).toBe(4);
		expect(fences[1]!.closeLine).toBe(6);
	});
});

describe("shiftEnterAction", () => {
	it("leaves already-closed openers as newlines", () => {
		const doc = "```js\ncode\n```";
		expect(shiftEnterAction(doc, 2)).toEqual({ kind: "newline" });
	});
});
