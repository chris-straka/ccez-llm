import { test, expect, type Page } from "./fixtures";
import { seedChat } from "./helpers";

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
	const news = page.getByRole("tab", { name: "News" });
	const music = page.getByRole("tab", { name: "Music" });
	await expect(page.locator(".lang-menus")).toBeVisible({ timeout: 60_000 });
	const regions = page.locator(".lang-menu > button");
	const labels = ["Europe", "Asia", "Africa", "Classics"];
	await expect(regions).toHaveText(labels);
	await expect(music).toHaveCount(0);
	await expect(news).toHaveCount(0);
	await page.keyboard.press("Meta+Digit1");
	await expect(regions).toHaveText(["French", "Asia", "Africa", "Classics"]);
	await expect(news).toBeVisible();
	await expect(music).toBeVisible();
	await page.keyboard.press("Meta+Digit1");
	await expect(regions).toHaveText(labels);
	await expect(news).toHaveCount(0);
	await expect(music).toHaveCount(0);
});
