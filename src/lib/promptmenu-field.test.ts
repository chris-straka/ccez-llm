// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { isTextField } from "./promptmenu";

describe("isTextField", () => {
	it("takes typed-text fields, where a caret alone brings Paste", () => {
		expect(isTextField(document.createElement("textarea"))).toBe(true);
		const text = document.createElement("input");
		text.type = "text";
		expect(isTextField(text)).toBe(true);
	});
	it("leaves out what has no caret", () => {
		const box = document.createElement("input");
		box.type = "checkbox";
		expect(isTextField(box)).toBe(false);
		const off = document.createElement("textarea");
		off.readOnly = true;
		expect(isTextField(off)).toBe(false);
		expect(isTextField(document.createElement("div"))).toBe(false);
		expect(isTextField(null)).toBe(false);
	});
});
