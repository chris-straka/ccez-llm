import { expect, test } from "./fixtures";
import { seedChat } from "./helpers";

/**
 * Phone composer discipline: Enter is a carriage return (only the
 * send button submits), and a fresh chat's prompt is the reference
 * size — text alone may grow it, and sending must return the
 * emptied composer to that reference, never strand it taller.
 */
test.use({
	hasTouch: true,
	userAgent:
		"Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
	viewport: { width: 412, height: 915 }
});

test("composer keeps its height through focus, typing and send", async ({
	page
}) => {
	await seedChat(page, []);
	await page.goto("/");
	await expect(page.locator(".hero")).toBeVisible({ timeout: 60_000 });
	const prompt = page.locator(".prompt");
	const height = () =>
		prompt.evaluate((el) => el.getBoundingClientRect().height);
	const fresh = await height();
	const box = page.locator(".prompt .ta-input");
	await box.click();
	await expect(box).toBeFocused();
	const focused = await height();
	expect(Math.abs(focused - fresh)).toBeLessThanOrEqual(2);
	await page.keyboard.type("h");
	await expect(box).toHaveValue("h");
	expect(Math.abs((await height()) - focused)).toBeLessThanOrEqual(2);
	await page.keyboard.type("ello android");
	// Phones never send from the keyboard: the send button submits.
	await page.locator(".send-btn").click();
	await expect(page.locator("article.assistant .rendered").first()).toBeVisible(
		{ timeout: 30_000 }
	);
	await expect(page.locator(".sending")).toHaveCount(0, { timeout: 30_000 });
	expect(Math.abs((await height()) - fresh)).toBeLessThanOrEqual(4);
	const activeGap = await prompt.evaluate(
		(el) => innerHeight - el.getBoundingClientRect().bottom
	);
	expect(activeGap).toBeLessThan(30);
});

test("phone Enter inserts a newline instead of sending", async ({ page }) => {
	await seedChat(page, []);
	await page.goto("/");
	await expect(page.locator(".hero")).toBeVisible({ timeout: 60_000 });
	const box = page.locator(".prompt .ta-input");
	await box.click();
	await page.keyboard.type("one");
	await page.keyboard.press("Enter");
	await page.keyboard.type("two");
	await expect(box).toHaveValue("one\ntwo");
	await expect(page.locator("article.user")).toHaveCount(0);
});
