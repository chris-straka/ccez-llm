import { expect, test } from "./fixtures";
import { seedChat, setSettingValue, settingValue } from "./helpers";

async function openWithMessages(
	page: import("@playwright/test").Page,
	messages: { role: "user" | "assistant"; content: string }[]
) {
	await seedChat(page, messages);
	await page.goto("/");
	await expect(page.locator(".ta-input").first()).toBeVisible({
		timeout: 60_000
	});
}

async function openSettings(page: import("@playwright/test").Page) {
	await page.keyboard.press("Meta+,");
	await expect(page.locator(".settings-panel")).not.toHaveClass(/closed/);
}

/** Clicking a stepper's name never changes its value; only the
buttons, keys, and the Reset link do. */
test("clicking a setting's name keeps the value", async ({ page }) => {
	await openWithMessages(page, [{ role: "user", content: "hi" }]);
	await openSettings(page);
	await setSettingValue(page, "Text size percent", 250);
	await page
		.locator(".settings-panel .setting-label", { hasText: /^Text size$/ })
		.click();
	expect(await settingValue(page, "Text size percent")).toBe(250);
	await page
		.locator(".settings-panel .setting-label", { hasText: /^Chat width$/ })
		.click();
	expect(await settingValue(page, "Chat width in rem")).toBe(36);
	await page
		.locator('.settings-panel button[title="Reset to the default size"]')
		.click();
	expect(await settingValue(page, "Text size percent")).toBe(100);
});
test("top bar shows no text and survives a double-click", async ({ page }) => {
	await openWithMessages(page, [{ role: "user", content: "hi" }]);
	const header = page.locator("main > header");
	await expect(header).toBeVisible();
	await expect(header).toHaveText(/^\s*$/);
	await expect(page.locator("header .app-title")).toHaveCount(0);
	// Browser build has no shell zoom (Tauri-only no-op): the strip
	// stays put and stays empty — drive the double-click by dispatch,
	// which still runs the zoom path.
	await header.evaluate((el) =>
		el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))
	);
	await expect(header).toHaveText(/^\s*$/);
});
