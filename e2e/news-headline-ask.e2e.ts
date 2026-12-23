import { test, expect, type Page } from "./fixtures";
import { dragQuote } from "./helpers";
import { MOCK_TITLE_IMG } from "./mock-shell";
import { openFrenchNews } from "./news-article";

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
	await openFrenchNews(page);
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
		menu.getByRole("button", { name: "Copier la sélection" })
	).toBeVisible();
	await menu.getByRole("button", { name: "Annoter" }).click();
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
	await stage.getByRole("button", { name: "Retour aux titres" }).click();
	await expect(
		page.locator(".news-card").first().locator("[data-ann-badge]")
	).toHaveAttribute("data-ann-badge", id!);
});
