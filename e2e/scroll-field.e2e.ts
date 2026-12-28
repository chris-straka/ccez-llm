import { expect, test, type Page } from "./fixtures";
import { seedChat, settleScroller } from "./helpers";

/** Scroll mode must own the stage, not typing: command letters in a
native field have to land as text (the focus-drop report typed over
scroll mode entered via find-cycling/Ctrl+G and lost d/i/j/k/u/g). */
test.beforeEach(async ({ page }) => {
	await seedChat(page, [
		{ role: "assistant", content: "alpha beta gamma delta" }
	]);
	await page.goto("/");
	await expect(page.locator("article .rendered").first()).toBeVisible();
	await expect(page.locator(".ta-input").first()).toBeVisible({
		timeout: 60_000
	});
});

/** Enter scroll mode from the composer (mount focuses it: seeds run idle-hide off). */
async function enterScroll(page: Page): Promise<void> {
	await page.locator(".ta-input").first().click();
	await page.keyboard.press("Control+g");
	await expect(page.locator("article.selected")).toHaveCount(1);
	// The composer click can still be gliding: box reads below must
	// not chase a moving thread.
	await settleScroller(page);
}

test("scroll mode keeps field keys in settings", async ({ page }) => {
	await enterScroll(page);
	await page.keyboard.press("Meta+,");
	await expect(page.locator(".settings-panel")).not.toHaveClass(/closed/);
	const target = page.locator(".settings-panel textarea").first();
	await expect(target).toBeVisible();
	await target.click();
	await expect(target).toBeFocused();
	await page.keyboard.type("dijk", { delay: 60 });
	await expect(target).toHaveValue(/dijk/);
	await expect(target).toBeFocused();
});

test("Ctrl+G only returns to the composer when the cursor started there", async ({
	page
}) => {
	const prompt = page.locator(".prompt .ta-input");
	await enterScroll(page);
	await page.keyboard.press("Control+g");
	await expect(prompt).toBeFocused();
	await prompt.blur();
	await page.keyboard.press("Control+g");
	// A short thread can end above the reading line. The cursor still
	// selects its last message without moving DOM focus to that row.
	await expect(page.locator("article.selected")).toHaveCount(1);
	await expect(prompt).not.toBeFocused();
	await page.keyboard.press("Control+g");
	await expect(page.locator("article.selected")).toHaveCount(0);
	await expect(prompt).not.toBeFocused();
});
