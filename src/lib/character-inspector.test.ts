// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCharacterInspector } from "./character-inspector.svelte";

describe("character inspector", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("returns through the trail without letting late vectors replace the current diagram", async () => {
		const pending: Array<(paths: string[]) => void> = [];
		const inspector = createCharacterInspector(
			() =>
				new Promise((resolve) => {
					pending.push(resolve);
				})
		);
		inspector.open("休", "休み");
		expect(inspector.lang).toBe("ja");
		inspector.lang = "zh";
		inspector.into("木");
		inspector.into("木");
		inspector.into("x");
		expect(inspector.canBack).toBe(true);
		inspector.back();
		expect(inspector.char).toBe("休");
		expect(inspector.lang).toBe("zh");
		pending[2]!(["current"]);
		pending[1]!(["component"]);
		pending[0]!(["stale"]);
		await Promise.resolve();
		expect(inspector.paths).toEqual(["current"]);
		inspector.back();
		expect(inspector.char).toBeNull();
		expect(inspector.paths).toBeNull();
	});

	it("steps once on a tap, repeats on hold and ignores the release click", async () => {
		vi.useFakeTimers();
		const inspector = createCharacterInspector(async () => [
			"a",
			"b",
			"c",
			"d",
			"e"
		]);
		inspector.open("木", "");
		await Promise.resolve();
		inspector.startHold(1);
		vi.advanceTimersByTime(279);
		inspector.stopHold();
		inspector.click(1);
		expect(inspector.stroke).toBe(2);
		inspector.startHold(1);
		vi.advanceTimersByTime(365);
		inspector.stopHold();
		inspector.click(1);
		expect(inspector.stroke).toBe(4);
		inspector.startHold(-1);
		inspector.close();
		expect(vi.getTimerCount()).toBe(0);
		inspector.open("林", "");
		await vi.advanceTimersByTimeAsync(500);
		expect(inspector.stroke).toBe(1);
	});

	it("lets fields keep H and L and clamps the preview at either end", async () => {
		const inspector = createCharacterInspector(async () => ["a", "b"]);
		inspector.open("二", "");
		await Promise.resolve();
		const input = document.createElement("input");
		input.addEventListener("keydown", inspector.handleKey);
		input.dispatchEvent(new KeyboardEvent("keydown", { key: "l" }));
		expect(inspector.stroke).toBe(1);
		for (const key of ["h", "l", "l"]) {
			expect(inspector.handleKey(new KeyboardEvent("keydown", { key }))).toBe(
				true
			);
		}
		expect(inspector.stroke).toBe(2);
		expect(
			inspector.handleKey(
				new KeyboardEvent("keydown", { key: "h", ctrlKey: true })
			)
		).toBe(false);
	});
});
