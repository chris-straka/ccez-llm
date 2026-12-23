import { expect, test } from "./fixtures";
import { seedChat } from "./helpers";

/** The prompt grows with the draft, then stops and scrolls inside. */
test("long drafts cap the prompt height and scroll", async ({ page }) => {
	await seedChat(page, []);
	await page.goto("/");
	await page.locator(".ta-input").click();
	for (let i = 0; i < 15; i++) {
		await page.keyboard.type(`draft line ${i + 1}`);
		await page.keyboard.press("Shift+Enter");
	}
	const sizes = await page.evaluate(() => {
		// The plain textarea scrolls itself: no inner scroller node.
		const box = document.querySelector(".prompt .ta-input");
		if (!(box instanceof HTMLElement)) return null;
		return {
			client: box.clientHeight,
			scroll: box.scrollHeight,
			cap: Math.round(window.innerHeight * 0.4)
		};
	});
	if (!sizes) throw new Error("prompt box missing");
	// max-height: 40vh caps the growth while the content overflows
	// into an internal scroll.
	expect(sizes.client).toBeLessThanOrEqual(sizes.cap + 2);
	expect(sizes.scroll).toBeGreaterThan(sizes.client);
});
