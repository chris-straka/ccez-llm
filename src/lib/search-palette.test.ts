import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchHit } from "./chatSearch";
import { createSearchPalette } from "./search-palette.svelte";

function hit(text: string): SearchHit {
	return {
		doc: { kind: "message", chatId: "a", msgId: "m", text },
		score: 1,
		snippet: text,
		marks: []
	};
}

function setup() {
	const store = {
		restore: vi.fn(async () => null),
		index: vi.fn(async () => {}),
		query: vi.fn(async (text: string) => [hit(text)]),
		destroy: vi.fn()
	};
	const palette = createSearchPalette(
		() => [],
		() => store
	);
	palette.open();
	return { palette, store };
}

describe("cross-chat search", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it("ignores a late response even when the same words are searched again", async () => {
		const { palette, store } = setup();
		let finish!: (hits: SearchHit[]) => void;
		store.query.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					finish = resolve;
				})
		);
		palette.query("soup");
		await vi.advanceTimersByTimeAsync(120);
		palette.close();
		palette.open();
		palette.query("soup");
		await vi.advanceTimersByTimeAsync(120);
		finish([hit("stale")]);
		await vi.advanceTimersByTimeAsync(0);
		expect(palette.state.hits).toEqual([hit("soup")]);
		expect(palette.state.busy).toBe(false);
	});

	it("keeps a newer search busy when the previous request fails", async () => {
		const { palette, store } = setup();
		let fail!: (error: Error) => void;
		store.query.mockImplementationOnce(
			() =>
				new Promise((_, reject) => {
					fail = reject;
				})
		);
		palette.query("rice");
		await vi.advanceTimersByTimeAsync(120);
		palette.query("ramen");
		fail(new Error("old request"));
		await vi.advanceTimersByTimeAsync(0);
		expect(palette.state.busy).toBe(true);
		await vi.advanceTimersByTimeAsync(120);
		expect(palette.state.hits).toEqual([hit("ramen")]);
	});

	it("coalesces edits, then refreshes an open query when the index catches up", async () => {
		const { palette, store } = setup();
		palette.query("r");
		palette.query("rice");
		await vi.advanceTimersByTimeAsync(120);
		expect(store.query.mock.calls).toEqual([["rice", 30]]);
		store.query.mockResolvedValueOnce([hit("fresh rice"), hit("rice soup")]);
		await vi.advanceTimersByTimeAsync(500);
		expect(store.index).toHaveBeenCalledOnce();
		expect(store.restore).toHaveBeenCalledOnce();
		expect(palette.state.hits[0]?.snippet).toBe("fresh rice");
		palette.move(-1);
		expect(palette.state.cursor).toBe(1);
		palette.hover(0);
		expect(palette.state.cursor).toBe(0);
	});

	it("clears pending work on blank input or teardown", async () => {
		const { palette, store } = setup();
		palette.query("rice");
		palette.query(" ");
		await vi.advanceTimersByTimeAsync(500);
		expect(store.query).not.toHaveBeenCalled();
		palette.scheduleIndex();
		palette.query("ramen");
		palette.destroy();
		await vi.runAllTimersAsync();
		expect(store.destroy).toHaveBeenCalledOnce();
		expect(store.index).toHaveBeenCalledOnce();
		expect(store.query).not.toHaveBeenCalled();
		expect(palette.state).toMatchObject({
			open: false,
			busy: false,
			hits: [],
			query: ""
		});
	});
});
