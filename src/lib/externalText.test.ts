import { describe, expect, it } from "vitest";
import { joinExternalDraft, routeExternalText } from "./externalText";

describe("joinExternalDraft", () => {
	it("blank-line separates from existing text", () => {
		expect(joinExternalDraft("question?", "今日は")).toBe(
			"question?\n\n今日は"
		);
	});
});

describe("routeExternalText", () => {
	it("prefills foreign shares", () => {
		expect(routeExternalText("annotate", "from another app", "")).toBe(
			"prefill"
		);
		expect(routeExternalText("speak", "from another app", "other")).toBe(
			"prefill"
		);
	});

	it("runs the tapped action on matching text", () => {
		expect(routeExternalText("annotate", "same", "same")).toBe("annotate");
		expect(routeExternalText("speak", "same", "  same  ")).toBe("speak");
		expect(routeExternalText("inspect", "same", "same")).toBe("inspect");
	});
});
