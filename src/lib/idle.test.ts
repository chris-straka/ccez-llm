import { describe, it, expect } from "vitest";
import { idleTapAction, type IdleTapFacts } from "./idle";

const tapBase: IdleTapFacts = {
	downControl: false,
	downVisible: false,
	downHadSel: false,
	traveled: false,
	inMath: false,
	inClickControl: false,
	inOverlay: false
};

describe("idleTapAction", () => {
	it("ignores control presses, dismissals, drags, and owned targets", () => {
		expect(idleTapAction({ ...tapBase, downControl: true })).toBe(null);
		expect(idleTapAction({ ...tapBase, downVisible: true })).toBe(null);
		expect(idleTapAction({ ...tapBase, downHadSel: true })).toBe(null);
		expect(idleTapAction({ ...tapBase, traveled: true })).toBe(null);
		expect(idleTapAction({ ...tapBase, inMath: true })).toBe(null);
		expect(idleTapAction({ ...tapBase, inClickControl: true })).toBe(null);
	});
});
