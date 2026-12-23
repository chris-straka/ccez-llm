import { test, expect } from "./fixtures";
import { seedChat } from "./helpers";
import { MOCK_NEWS_RSS_LONG, seedMockShell } from "./mock-shell";

/**
 * A translated desk on a phone: the first three headlines translate
 * before the cards show, the rest when their card scrolls into view
 * (owner, 2026-11-08: "I generally only look at the first two").
 */
test("a phone translates three headlines first, the rest as they scroll in", async ({
	page
}) => {
	await page.setViewportSize({ width: 412, height: 600 });
	await seedChat(page, []);
	await seedMockShell(page, MOCK_NEWS_RSS_LONG);
	await page.goto("/");
	await expect(page.locator(".empty-state h1")).toBeVisible({
		timeout: 60_000
	});
	await page.locator('.lang-menu button:has-text("Europe")').click();
	await page
		.locator(".lang-list")
		.getByRole("menuitem", { name: "Danish" })
		.click();
	await page.getByRole("tab", { name: "Nyheder" }).click();
	const panel = page.locator(".news-panel");
	await expect(panel).toBeVisible({ timeout: 10_000 });
	const desk = panel.getByRole("button", { name: /, oversat$/ }).first();
	if (await desk.count()) await desk.click();
	const cards = panel.locator(".news-card");
	await expect(cards).toHaveCount(8, { timeout: 10_000 });
	for (const i of [0, 1, 2])
		await expect(cards.nth(i)).toContainText(
			`[Danish] Headline number ${i + 1}`
		);
	await expect(cards.nth(7).locator(".news-pick")).toHaveAttribute(
		"aria-label",
		"Oversætter overskrift"
	);
	await page.screenshot({ path: test.info().outputPath("first-three.png") });
	await cards.nth(7).scrollIntoViewIfNeeded();
	await expect(cards.nth(7)).toContainText("[Danish] Headline number 8", {
		timeout: 10_000
	});
	await page.screenshot({ path: test.info().outputPath("scrolled.png") });
});
