import { test, expect } from "./fixtures";
import { seedChat } from "./helpers";

test.beforeEach(async ({ page }) => {
	await seedChat(page, [
		{ role: "user", content: "hello there" },
		{ role: "assistant", content: "hi back at you" }
	]);
	await page.goto("/");
	await expect(page.locator("article.user .actions")).toBeVisible({
		timeout: 60_000
	});
});

/** X cuts the hovered message (clipboard first, then delete);
Shift+D drops it and copies nothing; bare Delete never deletes. */
test("x cuts, shift+D drops, bare Delete spares the hovered message", async ({
	page,
	context
}) => {
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
	await seedChat(page, [
		{ role: "assistant", content: "cut me" },
		{ role: "assistant", content: "drop me" }
	]);
	await page.goto("/");
	const first = page.locator("article .rendered").first();
	await expect(first).toBeVisible();
	// The prompt autofocuses on load: click empty gutter first so the
	// keystroke reaches the window handler, not the composer.
	await page.mouse.click(8, 200);
	await first.hover();
	await page.keyboard.press("x");
	await expect(page.locator(".toast")).toContainText("Cut to clipboard");
	await expect(
		page.evaluate(() => navigator.clipboard.readText())
	).resolves.toBe("cut me");
	await expect(page.locator("article .rendered")).toHaveCount(1);
	const remaining = page.locator("article .rendered").first();
	await expect(remaining).toContainText("drop me");
	await remaining.hover();
	// Bare Delete is harmless while reading.
	await page.keyboard.press("Delete");
	await expect(page.locator("article .rendered")).toHaveCount(1);
	// Shift+D drops it and copies nothing.
	await page.keyboard.press("Shift+d");
	await expect(page.locator("article .rendered")).toHaveCount(0);
	await expect(
		page.evaluate(() => navigator.clipboard.readText())
	).resolves.toBe("cut me");
});

test("message tips stay hidden on a short hover and appear after the delay", async ({
	page
}) => {
	await page.emulateMedia({ reducedMotion: "no-preference" });
	const button = page.locator("article.user .actions button[data-tip]").first();
	await button.hover();
	// Seek the actual pseudo-element animation. An unresolved keyframe
	// still has an animation-name in computed style but never plays.
	const states = await button.evaluate((el) => {
		const tip = el
			.getAnimations({ subtree: true })
			.find(
				(animation) =>
					animation instanceof CSSAnimation &&
					animation.animationName.endsWith("tip-rise")
			);
		if (!tip) return null;
		tip.pause();
		tip.currentTime = 100;
		const early = getComputedStyle(el, "::after").opacity;
		tip.finish();
		return { early, late: getComputedStyle(el, "::after").opacity };
	});
	expect(states).toEqual({ early: "0", late: "1" });
});

test("a delayed cut never deletes the message that replaced its row", async ({
	page
}) => {
	await page.evaluate(() => {
		Object.defineProperty(navigator, "clipboard", {
			configurable: true,
			value: {
				writeText: (text: string) =>
					new Promise<void>((resolve) => {
						document.body.dataset.pendingCopy = text;
						window.addEventListener("complete-copy", () => resolve(), {
							once: true
						});
					})
			}
		});
	});
	await page.mouse.click(8, 200);
	await page.locator("article.user .rendered").hover();
	await page.keyboard.press("x");
	await expect(page.locator("body")).toHaveAttribute(
		"data-pending-copy",
		"hello there"
	);
	await page.keyboard.press("Shift+d");
	await expect(page.locator("article.user")).toHaveCount(0);
	await page.evaluate(() => window.dispatchEvent(new Event("complete-copy")));
	await expect(page.locator(".toast")).toHaveText("Copied");
	await expect(page.locator("article.assistant .rendered")).toContainText(
		"hi back at you"
	);
});
