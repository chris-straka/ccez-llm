import { describe, it, expect } from "vitest";
import { desktopShortcuts, filteredShortcuts, HOVER_GROUP } from "./shortcuts";

describe("shortcuts menu copy", () => {
	it("omits shell shortcuts on the web and keeps the remaining order", () => {
		for (const mac of [true, false]) {
			const shell = desktopShortcuts(mac, true).map((row) => row.name);
			const web = desktopShortcuts(mac, false).map((row) => row.name);
			expect(web).toContain("Read aloud");
			for (const name of [
				"Search chats",
				"New chat",
				"Browser beside the chat"
			]) {
				expect(shell).toContain(name);
				expect(web).not.toContain(name);
			}
			expect(web).toEqual(shell.filter((name) => web.includes(name)));
		}
	});

	it("uses Ctrl labels off-mac and drops the Mac-only capture rows", () => {
		const rows = desktopShortcuts(false);
		const macOnly = ["Capture window text", "Set capture area", "Quick ask"];
		for (const name of macOnly) {
			expect(rows.some((row) => row.name === name)).toBe(false);
			expect(desktopShortcuts(true).some((row) => row.name === name)).toBe(
				true
			);
		}
		const keys = new Map(rows.map((r) => [r.name, r.keys]));
		expect(keys.get("Shortcuts")).toContain("Shift+?");
		expect(keys.get("Settings")).toBe("Shift+L · Ctrl+,");
		expect(keys.get("Search chats")).toBe("Ctrl+K · Ctrl+P");
		expect(keys.get("Delete")).toBe("Ctrl+Delete · Shift+D");
		expect(keys.get("Delete this chat")).toBe("Ctrl+Shift+Delete");
		expect(keys.get("Undo delete")).toBe("Ctrl+Z");
		expect(keys.get("Fullscreen")).toBe("F11");
		expect(keys.get("Edit newest message")).toBe("Ctrl+E");
		expect(keys.get("Text size")).toBe("Ctrl+Plus / Ctrl+Minus");
		expect(keys.get("Chat width")).toBe("Ctrl+Shift+Plus / Ctrl+Shift+Minus");
		expect(keys.get("Prompt text size")).toBe("Ctrl+[ / Ctrl+]");
		expect(keys.get("Prompt width")).toBe("Ctrl+Shift+[ / Ctrl+Shift+]");
	});

	it("never shows a Mac glyph or Meta key off-mac", () => {
		const text = desktopShortcuts(false, true, true)
			.map((r) => `${r.name} ${r.keys}`)
			.join("\n");
		for (const glyph of ["⌘", "⌥", "⇧", "Meta", "Cmd", "Option"]) {
			expect(text).not.toContain(glyph);
		}
	});

	it("lists the send-text chord in the Windows shell only", () => {
		const row = "Send selected text here";
		const names = (isMac: boolean, inShell: boolean, isWindows: boolean) =>
			desktopShortcuts(isMac, inShell, isWindows).map((r) => r.name);
		expect(names(false, true, true)).toContain(row);
		expect(names(false, false, true)).not.toContain(row);
		expect(names(false, true, false)).not.toContain(row);
		expect(names(true, true, false)).not.toContain(row);
	});

	it("filters case-insensitively on name, keys, or section", () => {
		const rows = desktopShortcuts(true);
		expect(filteredShortcuts(rows, "")).toBe(rows);
		expect(filteredShortcuts(rows, "this chat").map((r) => r.name)).toEqual([
			"Delete this chat"
		]);
		expect(
			filteredShortcuts(desktopShortcuts(false), "CTRL+K").map((r) => r.name)
		).toEqual(["Search chats"]);
		expect(filteredShortcuts(rows, "zzz-no-such-row")).toEqual([]);
		expect(
			filteredShortcuts(rows, "hovered message").every(
				(r) => r.group === HOVER_GROUP
			)
		).toBe(true);
	});
});
