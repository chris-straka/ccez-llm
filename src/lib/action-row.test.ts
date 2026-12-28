// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { newChatMsgId } from "./chat";
import { createActionRow } from "./action-row.svelte";
import { rowWorkRunning } from "./chrome";

function setup() {
	vi.useFakeTimers();
	const id = newChatMsgId();
	const host = {
		android: true,
		settings: {
			showMessageButtons: true,
			hideMessages: false,
			hideButtons: true
		},
		folded: vi.fn(() => false),
		unfold: vi.fn(),
		keepOpen: vi.fn(() => false),
		busy: vi.fn(() => false),
		remeasure: vi.fn()
	};
	return { id, host, row: createActionRow(host) };
}

afterEach(() => {
	vi.useRealTimers();
});

it("only reveals when settings allow it and ignores taps inside controls", () => {
	const { id, host, row } = setup();
	host.settings.showMessageButtons = false;
	row.toggle(id, null);
	expect(row.openId).toBeNull();
	host.settings.showMessageButtons = true;
	host.android = false;
	row.toggle(id, null);
	expect(row.openId).toBeNull();
	host.settings.hideMessages = true;
	row.toggle(id, null);
	expect(row.openId).toBe(id);
	const icon = document
		.createElement("button")
		.appendChild(document.createElement("span"));
	row.toggle(id, icon);
	expect(row.openId).toBe(id);
	row.toggle(id, null);
	expect(row.openId).toBeNull();
});

it("unfolds a phone message instead of revealing its hidden controls", () => {
	const { id, host, row } = setup();
	row.toggle(newChatMsgId(), null);
	host.folded.mockReturnValue(true);
	row.toggle(id, null);
	expect(host.unfold).toHaveBeenCalledExactlyOnceWith(id);
	expect(row.openId).toBeNull();
	expect(vi.getTimerCount()).toBe(0);
});

it("starts a full idle interval after a held press and ignores a previous row's release", () => {
	const { id, row } = setup();
	const prior = newChatMsgId();
	row.toggle(prior, null);
	row.hold(prior);
	row.toggle(id, null);
	vi.advanceTimersByTime(2500);
	row.hold(id);
	row.release(prior);
	vi.advanceTimersByTime(7000);
	expect(row.openId).toBe(id);
	row.release(id);
	vi.advanceTimersByTime(2999);
	expect(row.openId).toBe(id);
	vi.advanceTimersByTime(1);
	expect(row.openId).toBeNull();
});

it("extends a reveal for a repeated word tap", () => {
	const { id, host, row } = setup();
	row.toggle(id, null);
	vi.advanceTimersByTime(2000);
	host.keepOpen.mockReturnValue(true);
	row.toggle(id, null);
	vi.advanceTimersByTime(1000);
	expect(row.openId).toBe(id);
	vi.advanceTimersByTime(2000);
	expect(row.openId).toBeNull();
});

it("checks current reading and speech activity on each idle tick", () => {
	const { id, host, row } = setup();
	row.toggle(id, null);
	for (const busy of [
		rowWorkRunning(id, true, null, null),
		rowWorkRunning(id, false, id, null),
		rowWorkRunning(id, false, null, id)
	]) {
		host.busy.mockReturnValue(busy);
		vi.advanceTimersByTime(3000);
		expect(row.openId).toBe(id);
	}
	host.busy.mockReturnValue(rowWorkRunning(id, false, newChatMsgId(), null));
	vi.advanceTimersByTime(3000);
	expect(row.openId).toBeNull();
});

it("measures only after paint and cancels pending layout work when leaving a chat", () => {
	const { id, host, row } = setup();
	row.toggle(id, null);
	vi.advanceTimersToNextFrame();
	expect(host.remeasure).not.toHaveBeenCalled();
	vi.advanceTimersToNextFrame();
	expect(host.remeasure).toHaveBeenCalledOnce();
	row.toggle(newChatMsgId(), null);
	vi.advanceTimersToNextFrame();
	row.close();
	vi.runAllTimers();
	expect(host.remeasure).toHaveBeenCalledOnce();
	expect(host.busy).not.toHaveBeenCalled();
	expect(row.openId).toBeNull();
});
