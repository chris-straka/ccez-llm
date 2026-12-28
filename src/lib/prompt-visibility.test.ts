// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPromptVisibility } from "./prompt-visibility.svelte";
import { PROMPT_IDLE_ALWAYS } from "./settings";

const cleanup: Array<() => void> = [];
function setup(seconds = PROMPT_IDLE_ALWAYS, phone = false) {
	const env = {
		initiallyIdle: false,
		settings: { sidebarCollapsed: true, promptIdleSec: seconds },
		settingsOpen: false,
		phone,
		ios: false,
		newsOpen: false,
		hasText: false,
		messageCount: 1,
		focusFloor: vi.fn()
	};
	const prompt = createPromptVisibility(env);
	const stop = prompt.listen();
	cleanup.push(stop);
	return { env, prompt, stop };
}

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	for (const stop of cleanup.splice(0)) stop();
	vi.useRealTimers();
	document.body.replaceChildren();
});

describe("prompt visibility", () => {
	it("restarts the countdown on activity and removes its timer and listeners together", () => {
		const { prompt, stop } = setup(2);
		vi.advanceTimersByTime(1500);
		window.dispatchEvent(new Event("wheel"));
		vi.advanceTimersByTime(1500);
		expect(prompt.idle).toBe(false);
		vi.advanceTimersByTime(500);
		expect(prompt.idle).toBe(true);
		prompt.restore();
		const stamp = prompt.lastInputAt;
		stop();
		vi.advanceTimersByTime(3000);
		window.dispatchEvent(new Event("keydown"));
		expect(prompt.lastInputAt).toBe(stamp);
		expect(prompt.idle).toBe(false);
	});
	it("keeps the composer available in empty threads and on phones", () => {
		const desktop = setup(2);
		desktop.env.messageCount = 0;
		const phone = setup(2, true);
		vi.advanceTimersByTime(5000);
		expect(desktop.prompt.idle).toBe(false);
		expect(phone.prompt.idle).toBe(false);
	});
	it("rechecks a late-loaded chat and keeps drawer state separate from idle state", () => {
		const { env, prompt } = setup();
		prompt.syncChat(false);
		expect(prompt.idle).toBe(true);
		env.settingsOpen = true;
		env.messageCount = 0;
		prompt.syncChat(false);
		expect(prompt.idle).toBe(false);
		expect(prompt.parked).toBe(true);
		env.settingsOpen = false;
		expect(prompt.parked).toBe(false);
	});
	it("keeps a WebKit composer button clickable when focus briefly moves to the body", async () => {
		const { prompt } = setup();
		const card = document.createElement("div");
		card.className = "prompt";
		const button = document.createElement("button");
		card.append(button);
		document.body.append(card);
		button.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
		card.dispatchEvent(
			new FocusEvent("focusout", {
				bubbles: true,
				relatedTarget: document.body
			})
		);
		await Promise.resolve();
		expect(prompt.idle).toBe(false);
		document.body.dispatchEvent(
			new MouseEvent("pointerdown", { bubbles: true })
		);
		expect(prompt.idle).toBe(true);
	});
	it("ignores focus lost to a removed element but honors a real blur", async () => {
		const { prompt } = setup();
		const item = document.createElement("button");
		document.body.append(item);
		item.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
		item.remove();
		await Promise.resolve();
		expect(prompt.idle).toBe(false);
		document.body.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
		await Promise.resolve();
		expect(prompt.idle).toBe(true);
	});
});
