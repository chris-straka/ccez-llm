import { expect, test } from "./fixtures";
import { seedChat } from "./helpers";

test("badge tap opens the dock on its row, never an edit", async ({ page }) => {
	await seedChat(page, [
		{ role: "assistant", content: "alpha beta gamma delta" }
	]);
	// Slow the mock answer: the tap must land while the badge is
	// still waiting (blue), so it opens the dock row — never an
	// answer card.
	await page.addInitScript(() => {
		window.localStorage.setItem("ccez-mock-chat-ms", "15000");
	});
	await page.goto("/");
	const para = page.locator("article.assistant .rendered p").first();
	await expect(para).toBeVisible({ timeout: 60_000 });
	await para.dblclick({ position: { x: 10, y: 10 } });
	await expect(page.locator(".sel-menu")).toBeVisible();
	await page.locator('.sel-menu button:has-text("Annotate")').click();
	await page.keyboard.type("first");
	await page.keyboard.press("Enter");
	const badge = page.locator("button.ccez-ann-badge");
	await expect(badge).toBeVisible({ timeout: 15_000 });
	// The thread sits top-scrolled under the sticky header, which
	// intercepts pointer events over the badge: keyboard-activate
	// instead (buttons act on Enter without hit-testing).
	await badge.focus();
	await page.keyboard.press("Enter");
	// The dock opens on this row — no floating edit card, no
	// composer transplant, the saved comment stands.
	await expect(page.locator(".ann-wrap .review")).toHaveCSS("opacity", "1");
	await expect(page.locator(".review-item.highlight")).toBeVisible();
	await expect(page.locator(".review-comment").first()).toHaveText("first");
	await expect(page.locator(".ann-pop")).toHaveCount(0);
	await expect(page.locator(".prompt .ta-input")).not.toHaveAttribute(
		"placeholder",
		"Edit annotation"
	);
	// Re-tap keeps the dock on the row (idempotent, never a toggle).
	await page.keyboard.press("Enter");
	await expect(page.locator(".ann-wrap .review")).toHaveCSS("opacity", "1");
	await expect(page.locator(".review-item.highlight")).toBeVisible();
});
