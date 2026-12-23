import { describe, expect, it } from "vitest";
import { gradePrompt, listenKeyAction, parseGrade } from "./listen";

describe("grading", () => {
	it("asks in the drill's language, with context, never the guess", () => {
		const p = gradePrompt(
			"On partira pas.",
			"French",
			"Celui qui sera le dernier…"
		);
		expect(p).toContain("learner of French");
		expect(p).toContain("«On partira pas.»");
		expect(p).toContain("context only");
		expect(gradePrompt("x", "Japanese", null)).not.toContain("context only");
	});

	it("parses JSON replies, fenced or chatty, and caps notes at three", () => {
		const reply =
			'Sure!\n```json\n{"translation": "We won\'t leave.", "notes": [' +
			'{"expr": "On partira pas", "meaning": "we won\'t leave"},' +
			'{"expr": "", "meaning": "x"}, {"expr": "a", "meaning": "b"}, {"expr": "c", "meaning": "d"}, {"expr": "e", "meaning": "f"}]}\n```';
		const g = parseGrade(reply);
		expect(g?.translation).toBe("We won't leave.");
		expect(g?.notes).toHaveLength(3);
		expect(g?.notes[0]).toEqual({
			expr: "On partira pas",
			meaning: "we won't leave"
		});
		expect(parseGrade("no json here")).toBeNull();
		expect(parseGrade('{"notes": []}')).toBeNull();
		expect(parseGrade('{"translation": "Hi"}')?.notes).toEqual([]);
	});
});

describe("listenKeyAction", () => {
	const base = {
		key: " ",
		code: "Space",
		alt: false,
		meta: false,
		ctrl: false,
		shift: false,
		inDrill: true,
		composerEmpty: true,
		inComposer: true,
		inOtherField: false,
		hovered: false,
		hoveredClip: false,
		selection: false,
		playing: false,
		overPlayer: true,
		waiting: true,
		revealed: false
	};
	it("⌘Enter / Ctrl+Enter reveals only over an empty composer (a typed question sends)", () => {
		const enter = { ...base, key: "Enter", code: "Enter" };
		expect(listenKeyAction({ ...enter, meta: true })).toBe("reveal");
		expect(listenKeyAction({ ...enter, ctrl: true, inComposer: false })).toBe(
			"reveal"
		);
		expect(
			listenKeyAction({ ...enter, ctrl: true, composerEmpty: false })
		).toBe("pass");
		expect(listenKeyAction({ ...enter, meta: true, alt: true })).toBe("pass");
		expect(listenKeyAction(enter)).toBe("pass");
	});
	it("never fires outside a drill, in other fields, or with ⌘/Ctrl", () => {
		expect(listenKeyAction({ ...base, inDrill: false })).toBe("pass");
		expect(listenKeyAction({ ...base, inOtherField: true })).toBe("pass");
		expect(listenKeyAction({ ...base, meta: true })).toBe("pass");
		expect(
			listenKeyAction({
				...base,
				meta: true,
				key: "Enter",
				code: "Enter",
				inDrill: false
			})
		).toBe("pass");
		expect(listenKeyAction({ ...base, ctrl: true })).toBe("pass");
	});
});
