// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { isEditableTarget } from "./events";

describe("page event idioms", () => {
	it("includes rich editors in the editable check", () => {
		document.body.innerHTML =
			'<input id="i"><div id="d" contenteditable="true">x</div><p id="p">y</p>';
		const byId = (id: string): Element | null => document.getElementById(id);
		expect(isEditableTarget(byId("i"))).toBe(true);
		expect(isEditableTarget(byId("d"))).toBe(true);
		expect(isEditableTarget(byId("p"))).toBe(false);
		expect(isEditableTarget(null)).toBe(false);
	});
});
