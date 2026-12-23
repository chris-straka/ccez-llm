// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { LANGUAGE_MENUS, typeaheadMatch } from "./languages";
import { followLanguage, languageInText, ui, uiLocale } from "./ui.svelte";

function catalog(code: string): Record<string, string> {
	return JSON.parse(readFileSync(`src/lib/ui/${code}.json`, "utf8")) as Record<
		string,
		string
	>;
}

describe("interface language", () => {
	afterEach(() => {
		followLanguage(null);
	});

	it("ships the same UI for every menu language and preserves template arguments", () => {
		const names = Object.keys(catalog("fr")).sort();
		const slots = (label: string) =>
			label
				.match(/\{\d+\}/g)
				?.sort()
				.join(",") ?? "";
		const errors: string[] = [];
		for (const menu of LANGUAGE_MENUS) {
			for (const lang of menu.languages) {
				const messages = catalog(lang.code);
				for (const group of [
					["News", "Listen", "Music"],
					["Cancel", "Save", "Remove all"],
					["New chat", "Delete chat", "Rename chat"],
					["Download", "Remove", "Update"]
				]) {
					const labels = group.map((key) => messages[key]);
					if (
						labels.includes(undefined) ||
						new Set(labels).size !== group.length
					)
						errors.push(`${lang.code} ambiguous ${group.join(", ")}`);
				}
				expect(Object.keys(messages).sort(), lang.code).toEqual(names);
				for (const [key, label] of Object.entries(messages)) {
					if (
						!label.trim() ||
						slots(key) !== slots(label) ||
						/[<>\r\n]/.test(label)
					)
						errors.push(`${lang.code}: ${key}`);
				}
			}
		}
		expect(errors).toEqual([]);
	});

	it("treats replacements as literal text, including braces and dollars", async () => {
		followLanguage("fr");
		await vi.waitFor(() => expect(uiLocale()).toBe("fr"));
		expect(ui("Send in {0}", languageInText("French"))).toBe(
			"Envoyer en français"
		);
		expect(ui("Message {0}", "$& {0}")).toBe("Message $& {0}");
		expect(ui("constructor")).toBe("constructor");
		expect(ui("Unknown {0}", 7)).toBe("Unknown 7");
		expect(ui(undefined)).toBeUndefined();
	});

	it("ignores stale pack loads and resets unsupported languages to English", async () => {
		const leave = followLanguage("ja");
		leave();
		followLanguage("de");
		await vi.dynamicImportSettled();
		expect(document.documentElement.lang).toBe("de");
		expect(ui("Settings")).toBe("Einstellungen");
		followLanguage("unknown");
		expect(document.documentElement.lang).toBe("en");
		expect(ui("Settings")).toBe("Settings");
	});

	it("finds a translated picker label and keeps English and native spellings", async () => {
		followLanguage("fr");
		await vi.waitFor(() => expect(uiLocale()).toBe("fr"));
		const europe =
			LANGUAGE_MENUS.find((m) => m.id === "europe")?.languages ?? [];
		for (const prefix of ["allemand", "german", "deutsch"]) {
			const index = typeaheadMatch(europe, prefix, (lang) => ui(lang.name));
			expect(europe[index ?? -1]?.code).toBe("de");
		}
	});
});
