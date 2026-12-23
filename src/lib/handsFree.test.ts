import { describe, expect, it } from "vitest";
import { handsFreeNext } from "./handsFree";

describe("handsFreeNext", () => {
	it("re-arms the mic on silence instead of sending", () => {
		expect(
			handsFreeNext("listening", { type: "utterance", text: "  " })
		).toEqual({
			phase: "listening",
			effects: ["startListening"]
		});
	});

	it("stops everything from sending or speaking", () => {
		expect(handsFreeNext("sending", { type: "toggle" })).toEqual({
			phase: "idle",
			effects: ["stopAll"]
		});
		expect(handsFreeNext("speaking", { type: "toggle" })).toEqual({
			phase: "idle",
			effects: ["stopAll"]
		});
	});

	it("fails safe from every live phase", () => {
		expect(handsFreeNext("listening", { type: "failed" })).toEqual({
			phase: "idle",
			effects: ["stopListening"]
		});
		expect(handsFreeNext("sending", { type: "failed" })).toEqual({
			phase: "idle",
			effects: ["stopAll"]
		});
		expect(handsFreeNext("speaking", { type: "failed" })).toEqual({
			phase: "idle",
			effects: ["stopAll"]
		});
	});
});
