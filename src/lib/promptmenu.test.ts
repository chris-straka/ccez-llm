import { describe, expect, it } from "vitest";

import { osMenuSelectionActive } from "./promptmenu";

const inside = { contains: () => true } as unknown as Node & {
	contains(n: Node | null): boolean;
};
const outside = { contains: () => false } as unknown as Node & {
	contains(n: Node | null): boolean;
};
const anchor = {} as Node;

describe("osMenuSelectionActive", () => {
	it("trusts a live field range with no anchor at all", () => {
		expect(osMenuSelectionActive([], null, true, true)).toBe(true);
		expect(osMenuSelectionActive([outside], null, true, true)).toBe(true);
		expect(osMenuSelectionActive([], null, true, false)).toBe(false);
	});

	it("denies collapsed selections, outside anchors, and missing parts", () => {
		expect(osMenuSelectionActive([inside], anchor, true)).toBe(false);
		expect(osMenuSelectionActive([outside], anchor, false)).toBe(false);
		expect(osMenuSelectionActive([], anchor, false)).toBe(false);
		expect(osMenuSelectionActive([null], anchor, false)).toBe(false);
		expect(osMenuSelectionActive([inside], null, false)).toBe(false);
	});
});
