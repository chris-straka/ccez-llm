import { expect, test } from "./fixtures";
import { seedChat } from "./helpers";

test("Inspect opens the overlay with radicals, strokes, and definition", async ({
	page
}) => {
	await seedChat(page, [{ role: "assistant", content: "語" }], null, {
		inspectEnabled: true
	});
	await page.goto("/");
	const body = page.locator("article.assistant .rendered");
	await expect(body).toBeVisible({ timeout: 60_000 });
	const box = await body.boundingBox();
	if (!box) throw new Error("message has no box");
	await page.mouse.dblclick(box.x + 20, box.y + box.height / 2);
	await expect(page.locator(".sel-menu")).toBeVisible();
	await page.locator('.sel-menu button:has-text("Inspect")').click();
	const modal = page.locator(".inspect-modal");
	await expect(modal).toBeVisible();
	await expect(modal).toContainText("語");
	await expect(modal).toContainText("言");
	await expect(modal).toContainText("14");
	await expect(modal).toContainText("language");
	await expect(page.locator(".modal-veil")).toBeVisible();
	// Esc closes the overlay (same contract as the shortcuts modal).
	await page.keyboard.press("Escape");
	await expect(modal).toHaveCount(0);
});
