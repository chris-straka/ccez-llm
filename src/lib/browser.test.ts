import { describe, expect, it } from "vitest";
import {
	BROWSER_HOME_URL,
	PANE_MIN_PX,
	readKept,
	resolveBrowserUrl,
	windowsBrowserShortcut
} from "./browser";

describe("the address bar", () => {
	it("opens a URL as typed, https added to a bare host, a search otherwise", () => {
		expect(resolveBrowserUrl("")).toBe(BROWSER_HOME_URL);
		expect(resolveBrowserUrl("example.com")).toBe("https://example.com/");
		expect(resolveBrowserUrl("lemonde.fr/international")).toBe(
			"https://lemonde.fr/international"
		);
		// This computer and the home network: plain http.
		expect(resolveBrowserUrl("localhost:3000")).toBe("http://localhost:3000/");
		expect(resolveBrowserUrl("192.168.1.1")).toBe("http://192.168.1.1/");
		expect(resolveBrowserUrl("[::1]:8080")).toBe("http://[::1]:8080/");
		expect(resolveBrowserUrl("nas.local/admin")).toBe("http://nas.local/admin");
		expect(resolveBrowserUrl("8.8.8.8")).toBe("https://8.8.8.8/");
		// Names in other scripts, and their punycode.
		expect(resolveBrowserUrl("münchen.de")).toBe("https://xn--mnchen-3ya.de/");
		expect(resolveBrowserUrl("пример.рф")).toMatch(/^https:\/\/xn--/);
		expect(resolveBrowserUrl("xn--e1afmkfd.xn--p1ai")).toBe(
			"https://xn--e1afmkfd.xn--p1ai/"
		);
		expect(resolveBrowserUrl("http://example.com")).toBe("http://example.com/");
		expect(resolveBrowserUrl("le monde")).toBe(
			"https://duckduckgo.com/?q=le%20monde"
		);
		expect(resolveBrowserUrl("passé composé")).toMatch(
			/^https:\/\/duckduckgo\.com\/\?q=/
		);
		// Never anything but the web.
		expect(resolveBrowserUrl("javascript:alert(1)")).toMatch(
			/^https:\/\/duckduckgo\.com\/\?q=/
		);
		expect(resolveBrowserUrl("file:///etc/passwd")).toMatch(
			/^https:\/\/duckduckgo\.com\/\?q=/
		);
	});
});

describe("what's kept", () => {
	it("reads back tabs, the active one and the split; drops anything that isn't a web page", () => {
		const kept = readKept(
			JSON.stringify({
				open: true,
				expanded: false,
				share: 0.4,
				active: "b",
				tabs: [
					{ id: "a", url: "https://lemonde.fr/", title: "Le Monde" },
					{ id: "b", url: "https://spiegel.de/", title: "" },
					{ id: "c", url: "file:///etc/passwd", title: "" },
					{ id: "../x", url: "https://x.com/", title: "" }
				]
			})
		);
		expect(kept.tabs.map((t) => t.id)).toEqual(["a", "b"]);
		expect(kept.active).toBe("b");
		expect(kept.share).toBe(0.4);
		expect(kept.open).toBe(true);
		expect(readKept("{bad").tabs).toEqual([]);
		// No tabs left: closed.
		expect(readKept(JSON.stringify({ open: true, tabs: [] })).open).toBe(false);
	});
	expect(PANE_MIN_PX).toBeGreaterThan(0);
});

describe("browser shortcuts on Windows", () => {
	const pane = { available: true, windows: true, open: true, focused: true };
	const ctrl = {
		ctrlKey: true,
		metaKey: false,
		altKey: false,
		shiftKey: false
	};
	it("only starts a closed pane from the toggle and new-tab shortcuts", () => {
		const closed = { ...pane, open: false };
		expect(
			windowsBrowserShortcut({ ...ctrl, shiftKey: true, code: "KeyB" }, closed)
		).toBe("browser-toggle");
		expect(windowsBrowserShortcut({ ...ctrl, code: "KeyT" }, closed)).toBe(
			"browser-new-tab"
		);
		expect(
			windowsBrowserShortcut({ ...ctrl, code: "KeyL" }, closed)
		).toBeNull();
	});
	it("leaves Ctrl+W to the chat outside the tab strip and address bar", () => {
		const close = { ...ctrl, code: "KeyW" };
		expect(windowsBrowserShortcut(close, pane)).toBe("browser-close-tab");
		expect(
			windowsBrowserShortcut(close, { ...pane, focused: false })
		).toBeNull();
	});
	it("requires the shell and the exact modifiers", () => {
		const next = { ...ctrl, altKey: true, code: "ArrowRight" };
		expect(windowsBrowserShortcut(next, pane)).toBe("browser-next-tab");
		expect(windowsBrowserShortcut({ ...next, code: "ArrowLeft" }, pane)).toBe(
			"browser-prev-tab"
		);
		for (const change of [
			{ metaKey: true },
			{ ctrlKey: false },
			{ altKey: false },
			{ shiftKey: true }
		]) {
			expect(windowsBrowserShortcut({ ...next, ...change }, pane)).toBeNull();
		}
		expect(
			windowsBrowserShortcut(next, { ...pane, windows: false })
		).toBeNull();
		expect(
			windowsBrowserShortcut(next, { ...pane, available: false })
		).toBeNull();
	});
});
