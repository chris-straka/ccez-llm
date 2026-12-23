import { describe, it, expect } from "vitest";
import { selMenuPlacement, hanWordEdge } from "./sel-geometry";
describe("selMenuPlacement", () => {
	const viewportWidth = 1280;
	const viewportHeight = 800;
	const rect = { rectLeft: 500, rectTop: 300, rectBottom: 322, rectWidth: 200 };

	it("lifts the desktop menu clear of huge type", () => {
		// 370%: the button stands ~83px tall, so the menu rides
		// ~91px above the cursor instead of the 1x 48px — the word
		// stays clickable for double/triple clicks underneath.
		expect(
			selMenuPlacement({
				cursorX: 600,
				cursorY: 310,
				...rect,
				viewportWidth,
				viewportHeight,
				androidUI: false,
				iosUI: false,
				menuWidth: 120,
				fontScale: 3.7
			})
		).toEqual({ x: 584, y: 219 });
	});
});

describe("hanWordEdge", () => {
	const text = "做白宫新闻发言人。他在网上写道";
	it("moves a cut inside a Chinese word to the word's edge", () => {
		// ICU reads 白宫 (White House) and 新闻 (news) as words: a drag
		// from 宫 to 新 takes both whole.
		expect(hanWordEdge(text, text.indexOf("宫"), "start")).toBe(
			text.indexOf("白")
		);
		expect(hanWordEdge(text, text.indexOf("闻"), "end")).toBe(
			text.indexOf("发")
		);
	});
});
