import { test, expect, type Page } from "./fixtures";
import { seedChat, toggleSidebar } from "./helpers";

/** ⌘1…⌘0 in the app pick a priority language; the active one's key
 * clears it again. Shell-only chords, so a stub shell stands in. */
async function stubShell(page: Page): Promise<void> {
	await page.addInitScript(() => {
		(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
			invoke: async (cmd: string): Promise<unknown> => {
				if (cmd === "keychain_get") return null;
				if (cmd === "keychain_set" || cmd === "keychain_delete") return null;
				if (cmd === "plugin:event|listen") return 1;
				throw new Error(`mock-shell: unhandled ${cmd}`);
			},
			transformCallback: (): number => 0,
			unregisterCallback: (): void => {}
		};
	});
}

test("⌘1 picks French on the empty chat and ⌘1 again clears it", async ({
	page
}) => {
	await seedChat(page, []);
	await stubShell(page);
	await page.goto("/");
	const news = page.getByRole("tab", { name: "Actualités" });
	const music = page.getByRole("tab", { name: "Musique" });
	await expect(page.locator(".lang-menus")).toBeVisible({ timeout: 60_000 });
	const regions = page.locator(".lang-menu > button");
	const labels = ["Europe", "Asia", "Africa", "Classics"];
	await expect(regions).toHaveText(labels);
	await expect(page.locator(".study-modes")).toHaveCount(0);
	await expect(page.locator("html")).toHaveAttribute("lang", "en");
	await expect(news).toHaveCount(0);
	await page.keyboard.press("Meta+Digit1");
	await expect(regions).toHaveText([
		"Français",
		"Asie",
		"Afrique",
		"Classiques"
	]);
	await expect(page.locator("html")).toHaveAttribute("lang", "fr");
	await expect(page.locator(".empty-state h1")).toHaveText(
		"Que puis-je faire pour vous ?"
	);
	await expect(page.locator(".send-btn")).toHaveAccessibleName(
		"Envoyer en français"
	);
	await expect(page.getByRole("tab", { name: "Écouter" })).toBeVisible();
	await expect(news).toBeVisible();
	await expect(music).toBeVisible();
	await page.keyboard.press("Meta+Digit1");
	await expect(regions).toHaveText(labels);
	await expect(news).toHaveCount(0);
	await expect(page.locator(".study-modes")).toHaveCount(0);
	await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("switching chats restores the interface language without translating content", async ({
	page
}) => {
	await seedChat(page, [{ role: "user", content: "Settings" }], "fr");
	await stubShell(page);
	await page.goto("/");
	const html = page.locator("html");
	await expect(html).toHaveAttribute("lang", "fr", { timeout: 60000 });
	await expect(page.locator("article.user .rendered")).toHaveText("Settings");
	await page.keyboard.press("Meta+KeyN");
	await expect(html).toHaveAttribute("lang", "en");
	await page.keyboard.press("Meta+Digit2");
	await expect(page.locator(".lang-menu > button.current")).toHaveText(
		"Deutsch"
	);
	await expect(page.getByRole("tab", { name: "Nachrichten" })).toBeVisible();
	await toggleSidebar(page);
	await page.locator('aside [data-chat-id="e2e-chat"]').click();
	await expect(html).toHaveAttribute("lang", "fr");
	await expect(page.locator("article.user .rendered")).toHaveText("Settings");
	await expect(page.locator(".send-btn")).toHaveAccessibleName(
		"Envoyer en français"
	);
});
