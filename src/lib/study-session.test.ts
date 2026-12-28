// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import type { Chat } from "./chat";
import * as grammar from "./grammarHistory";
import * as review from "./grammarReview";
import { grammarReview } from "./grammarReview.svelte";
import { reportSaveFailure } from "./save-failure";
import { watchStudySession } from "./study-session";

function setup(mock = false) {
	vi.useFakeTimers();
	const page = new AbortController();
	const stopWords = vi.fn(),
		stopGrammar = vi.fn();
	vi.spyOn(grammar, "watchGrammar").mockReturnValue(stopGrammar);
	const imported = vi
		.spyOn(review, "importCardNames")
		.mockImplementation(() => {});
	const chats = vi.fn<() => Chat[]>().mockReturnValue([]);
	const warn = vi.fn();
	watchStudySession(page.signal, {
		words: { watch: () => stopWords },
		chats,
		provider: () => Promise.resolve(null),
		mock,
		warn
	});
	return { page, stopWords, stopGrammar, imported, chats, warn };
}
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

it("imports the current chat list after startup, outside the mock session", () => {
	const { page, chats, imported } = setup();
	const latest: Chat[] = [];
	chats.mockReturnValue(latest);
	vi.advanceTimersByTime(2499);
	expect(imported).not.toHaveBeenCalled();
	vi.advanceTimersByTime(1);
	expect(imported.mock.calls[0]?.[0]).toBe(latest);
	page.abort();
});

it("keeps review and save warnings scoped to one mounted page", () => {
	const { page, warn, stopWords, stopGrammar, imported } = setup();
	expect(grammarReview.start).toBeTypeOf("function");
	reportSaveFailure("quota");
	reportSaveFailure("quota");
	reportSaveFailure("key");
	page.abort();
	reportSaveFailure("unmounted");
	vi.runAllTimers();
	expect(warn.mock.calls).toEqual([["quota"], ["key"]]);
	expect(stopWords).toHaveBeenCalledOnce();
	expect(stopGrammar).toHaveBeenCalledOnce();
	expect(grammarReview.start).toBeUndefined();
	expect(imported).not.toHaveBeenCalled();
});

it("never imports local study history into the demo", () => {
	const { page, imported } = setup(true);
	vi.runAllTimers();
	expect(imported).not.toHaveBeenCalled();
	page.abort();
});
