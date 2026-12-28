// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
	createEmptySpaceTaps,
	touchDrawerTarget,
	watchDrawerDrag
} from "./drawer-gestures";

const start = {
	x: 150,
	y: 100,
	clean: true,
	rowSwipe: false,
	codeSwipe: false,
	chipSwipe: false,
	msgId: null
};
const right = { clientX: 240, clientY: 104 };
const facts = {
	width: 360,
	phone: true,
	switcher: false,
	overlay: false,
	selected: false,
	foldOnSwipe: true
};

describe("drawer swipes", () => {
	it("keeps middle swipes on the phone and out of fields, selections and overlays", () => {
		expect(touchDrawerTarget(start, right, facts)).toBe("chats");
		for (const guard of [
			{ phone: false },
			{ overlay: true },
			{ selected: true }
		])
			expect(
				touchDrawerTarget(start, right, { ...facts, ...guard })
			).toBeNull();
		expect(
			touchDrawerTarget({ ...start, clean: false }, right, facts)
		).toBeNull();
	});

	it("allows wide edge swipes but defers to inner scrollers and the switcher", () => {
		const edge = { ...start, x: 60 };
		expect(touchDrawerTarget(edge, right, { ...facts, phone: false })).toBe(
			"chats"
		);
		for (const owner of [
			{ rowSwipe: true },
			{ codeSwipe: true },
			{ chipSwipe: true }
		])
			expect(touchDrawerTarget({ ...edge, ...owner }, right, facts)).toBeNull();
		expect(
			touchDrawerTarget(edge, right, { ...facts, switcher: true })
		).toBeNull();
	});

	it("does not open settings after a short folding stroke", () => {
		const message = { ...start, x: 350, msgId: "m" };
		const left = { ...right, clientX: 300 };
		expect(touchDrawerTarget(message, left, facts)).toBeNull();
		expect(
			touchDrawerTarget(message, left, { ...facts, foldOnSwipe: false })
		).toBe("settings");
	});

	it("ignores mouse drags from controls, cancelled drags and released listeners", () => {
		const controller = new AbortController();
		const apply = vi.fn();
		watchDrawerDrag(controller.signal, () => false, apply);
		const button = document.body.appendChild(document.createElement("button"));
		const point = (type: string, target: Element = document.body) =>
			target.dispatchEvent(
				Object.assign(
					new MouseEvent(type, {
						bubbles: true,
						clientX: type === "pointerdown" ? 5 : 105
					}),
					{ pointerType: "mouse" }
				)
			);
		point("pointerdown", button);
		point("pointerup");
		point("pointerdown");
		point("pointercancel");
		point("pointerup");
		expect(apply).not.toHaveBeenCalled();
		point("pointerdown");
		point("pointerup");
		expect(apply).toHaveBeenCalledWith("chats");
		controller.abort();
		point("pointerdown");
		point("pointerup");
		expect(apply).toHaveBeenCalledOnce();
		button.remove();
	});
});

describe("empty-space taps", () => {
	const origin = {
		x: 50,
		y: 70,
		at: 0,
		scrollTop: 0,
		promptHadFocus: false,
		zone: "empty" as const
	};
	const end = { clientX: 50, clientY: 70 };
	const env = {
		now: 100,
		scrollTop: 0,
		selected: false,
		emptyChat: true,
		languageMenu: false,
		sidebar: false
	};

	it("undoes the first tap's focus only when a second tap takes over", () => {
		const taps = createEmptySpaceTaps();
		expect(taps.release(origin, end, env)).toBe("focus");
		expect(
			taps.release({ ...origin, at: 400, promptHadFocus: true }, end, {
				...env,
				now: 499
			})
		).toBe("blur-and-switch");
		expect(
			taps.release({ ...origin, at: 500 }, end, { ...env, now: 600 })
		).toBe("focus");
		taps.cancelFocus();
		expect(
			taps.release({ ...origin, at: 650 }, end, { ...env, now: 700 })
		).toBe("switch");
	});

	it("respects dismissal, distance, scrolling, selection, and the pairing deadline", () => {
		for (const change of [
			{ emptyChat: false },
			{ languageMenu: true },
			{ sidebar: true },
			{ selected: true },
			{ scrollTop: 11 }
		])
			expect(
				createEmptySpaceTaps().release(origin, end, { ...env, ...change })
			).toBeNull();
		const taps = createEmptySpaceTaps();
		expect(
			taps.release({ ...origin, promptHadFocus: true }, end, env)
		).toBeNull();
		expect(taps.release(origin, { ...end, clientX: 65 }, env)).toBeNull();
		expect(
			taps.release({ ...origin, at: 460 }, end, { ...env, now: 500 })
		).toBe("focus");
	});
});
