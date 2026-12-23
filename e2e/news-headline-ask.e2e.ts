import { test, expect, type Page } from "./fixtures";
import { dragQuote, seedChat } from "./helpers";
import { MOCK_TITLE_IMG, seedMockShell } from "./mock-shell";

test.beforeEach(async ({ page }) => {
	await seedChat(page, []);
	await page.goto("/");
	await expect(page.locator(".empty-state h1")).toBeVisible({
		timeout: 60_000
	});
	await seedMockShell(page);
	await page.reload();
	await expect(page.locator(".empty-state h1")).toBeVisible({
		timeout: 60_000
	});
	await page.locator('.lang-menu button:has-text("Europe")').click();
	await page
		.locator(".lang-list")
		.getByRole("menuitem", { name: "French" })
		.click();
	await page.locator('.study-modes button[aria-label="News"]').click();
});

async function settledNews(page: Page) {
	const panel = page.locator(".news-panel");
	await expect
		.poll(() =>
			panel.evaluate(
				(el) =>
					el
						.getAnimations({ subtree: true })
						.filter((a) => a.playState === "running").length
			)
		)
		.toBe(0);
}

test("a session headline accepts notes and shows the same badge back in the grid", async ({
	page
}) => {
	await page.getByRole("button", { name: MOCK_TITLE_IMG }).press("Enter");
	const stage = page.locator(".news-stage");
	await expect(stage).toContainText(MOCK_TITLE_IMG);
	await settledNews(page);
	await dragQuote(page, 0, MOCK_TITLE_IMG, ".stage-text .news-headline");
	await expect
		.poll(() => page.evaluate(() => window.getSelection()?.toString()))
		.toBe(MOCK_TITLE_IMG);
	const menu = page.locator(".sel-menu");
	await expect(
		menu.getByRole("button", { name: "Copy selection" })
	).toBeVisible();
	await menu.getByRole("button", { name: "Annotate" }).click();
	const note = page.locator(".ann-pop textarea");
	await expect(note).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(note).toHaveCount(0);
	await expect(stage).toBeVisible();
	await dragQuote(page, 0, "sparrows learn", ".stage-text .news-headline");
	await expect(menu).toBeVisible();
	await page.keyboard.press("a");
	const badge = stage.locator("[data-ann-badge]");
	await expect(badge).toBeVisible();
	const id = await badge.getAttribute("data-ann-badge");
	await expect
		.poll(() =>
			page.evaluate(() => localStorage.getItem("ccez-llm-annotations-v1"))
		)
		.toContain('"quote":"sparrows learn"');
	await stage.getByRole("button", { name: "Back to headlines" }).click();
	await expect(
		page.locator(".news-card").first().locator("[data-ann-badge]")
	).toHaveAttribute("data-ann-badge", id!);
});
