// @vitest-environment jsdom
import { tick } from "svelte";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { configureMobileLayout, watchComposerFocus } from "./mobile-layout";

let page: AbortController;
beforeEach(() => {
	page = new AbortController();
});
afterEach(() => {
	page.abort();
	document.body.replaceChildren();
	document.head.querySelector('meta[name="viewport"]')?.remove();
	vi.unstubAllGlobals();
});

function layout(ua: string, points = 0) {
	vi.stubGlobal("navigator", { userAgent: ua, maxTouchPoints: points });
	const lock = vi.fn().mockRejectedValue(new Error("requires fullscreen"));
	vi.stubGlobal("screen", { width: 1024, height: 768, orientation: { lock } });
	const meta = document.createElement("meta");
	meta.name = "viewport";
	meta.content = "width=device-width";
	document.head.append(meta);
	return { meta, lock };
}

it("adds the Android keyboard resize hint only once across remounts", () => {
	const { meta, lock } = layout("Android");
	expect(configureMobileLayout()).toEqual({ touch: true, ios: false });
	expect(lock).toHaveBeenCalledWith("portrait");
	configureMobileLayout();
	expect(
		meta.content.match(/interactive-widget=resizes-content/g)
	).toHaveLength(1);
});

it.each([
	["iPhone", true, true],
	["Macintosh", true, false],
	["Windows", false, false]
] as const)(
	"sets the %s layout without changing WebKit's viewport",
	(ua, touch, ios) => {
		const { meta } = layout(ua, 5);
		expect(configureMobileLayout()).toEqual({ touch, ios });
		expect(meta.content).toBe("width=device-width");
	}
);

function setup(touch = true, fieldTop = 400) {
	vi.stubGlobal("visualViewport", { width: 360, height: 500 });
	const scroll = vi.fn();
	vi.stubGlobal("scrollTo", scroll);
	const thread = document.createElement("main");
	thread.scrollTop = 125;
	const prompt = document.createElement("div");
	prompt.className = "prompt";
	const field = document.createElement("textarea");
	field.className = "ta-input";
	field.getBoundingClientRect = () => new DOMRect(0, fieldTop, 320, 70);
	prompt.append(field);
	document.body.append(thread, prompt);
	const env = { thread, touch, edit: vi.fn() };
	watchComposerFocus(page.signal, env);
	const press = () =>
		field.dispatchEvent(
			new MouseEvent("pointerdown", { button: 0, bubbles: true })
		);
	press();
	thread.scrollTop = 310;
	vi.stubGlobal("scrollY", 64);
	field.focus();
	return { env, thread, scroll, press };
}

it("restores the reading position after focus pans an already visible composer", async () => {
	const { env, thread, scroll } = setup();
	expect(env.edit).toHaveBeenCalledOnce();
	await tick();
	expect(scroll).toHaveBeenCalledWith(0, 0);
	expect(thread.scrollTop).toBe(125);
});

it("leaves the browser free to reveal a field under the keyboard", async () => {
	const { thread, scroll } = setup(true, 480);
	await tick();
	expect(scroll).not.toHaveBeenCalled();
	expect(thread.scrollTop).toBe(310);
});

it("keeps edit mode on desktop without restoring scroll", async () => {
	const { thread, scroll, env } = setup(false);
	await tick();
	expect(env.edit).toHaveBeenCalledOnce();
	expect(scroll).not.toHaveBeenCalled();
	expect(thread.scrollTop).toBe(310);
});

it.each(["another press", "a replaced thread", "page teardown"])(
	"discards a pending correction after %s",
	async (reason) => {
		const { env, thread, scroll, press } = setup();
		if (reason === "page teardown") page.abort();
		else if (reason === "a replaced thread")
			env.thread = document.createElement("main");
		else press();
		thread.scrollTop = 460;
		await tick();
		expect(scroll).not.toHaveBeenCalled();
		expect(thread.scrollTop).toBe(460);
	}
);
