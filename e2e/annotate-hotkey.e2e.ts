import { expect, test } from "./fixtures";
import { dragQuote, seedChat } from "./helpers";

/**
 * Word selection plus A files and sends at once — no pill, no staged
 * note. (Phones double-tap the word; desktop drags it: both leave a
 * live selection, which is what owns A.) Hovering a word with no
 * selection sends it the same way; Shift+A opens the create box
 * empty instead. Bare-message A over no word does nothing.
 */
test("selected word plus A sends at once", async ({ page }) => {
	await seedChat(page, [
		{ role: "assistant", content: "the riverbank at dawn holds the fog" }
	]);
	await page.goto("/");
	const article = page.locator("article.assistant");
	await expect(article).toBeVisible({ timeout: 60_000 });
	await dragQuote(page, 0, "riverbank");
	const selText = await page.evaluate(
		() => window.getSelection()?.toString() ?? ""
	);
	expect(selText.trim().length).toBeGreaterThan(0);
	// Hands off the prompt: a focused composer eats the A into typed
	// text. Blurring keeps the selection (Escape might dismiss it).
	await page.evaluate(() =>
		(document.activeElement as HTMLElement | null)?.blur?.()
	);
	// Steal :hover outright (the summoned menu does this on its own
	// when it opens under a stationary cursor): the live selection
	// still owns A with no hover index at all.
	await page.mouse.move(2, 2);
	await expect
		.poll(() =>
			page.evaluate(
				() => document.querySelector("article.assistant:hover") === null
			)
		)
		.toBe(true);
	await page.keyboard.press("a");
	// No pill ever opens; the badge files (the answer request may
	// banner without a dev key, but filing never depends on it).
	// The selection menu never opens either.
	await expect(page.locator(".ann-pop")).toHaveCount(0);
	await expect(page.locator("button.ccez-ann-badge")).toHaveCount(1, {
		timeout: 10_000
	});
	await expect(page.locator(".sel-menu")).toHaveCount(0);
});
