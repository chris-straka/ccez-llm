import { expect, test } from "./fixtures";
import { seedChat } from "./helpers";

test("answer card leaves the furigana panel on top", async ({ page }) => {
	test.setTimeout(120_000);
	await seedChat(page, [
		{
			role: "assistant",
			content:
				"夜は日記を書きます。日本語の発音は難しいですが、話す練習がとても楽しいです。"
		}
	]);
	// Open an answered note directly. Creating the note would start
	// another reading request before the card opens.
	await page.addInitScript(() => {
		localStorage.setItem(
			"ccez-llm-annotations-v1",
			JSON.stringify({
				"e2e-chat": [
					{
						id: "diary",
						messageId: "e2e-m0",
						quote: "日記",
						comment: "What does this mean?",
						answer: "Diary."
					}
				]
			})
		);
	});
	await page.goto("/");
	const badge = page.locator("button.ccez-ann-badge.ans-ready");
	await expect(badge).toBeVisible({ timeout: 60_000 });
	await badge.press("Enter");
	await expect(page.locator(".ann-answer.placed")).toBeVisible();

	// A cold dictionary load runs in a worker. Wait for the actual
	// reading, not the placeholder displayed while it loads.
	const panel = page.locator(".sel-pinyin", { hasText: "にっき" });
	await expect(panel).toBeVisible({ timeout: 60_000 });
	// The reading ignores pointer events, so compare paint order where
	// the two fixed panels overlap.
	const order = await panel.evaluate((el) => {
		const card = document.querySelector(".ann-answer.placed");
		if (!card) throw new Error("Answer closed while loading the reading");
		const a = el.getBoundingClientRect();
		const b = card.getBoundingClientRect();
		return {
			overlaps:
				a.left < b.right &&
				a.right > b.left &&
				a.top < b.bottom &&
				a.bottom > b.top,
			panelZ: Number(getComputedStyle(el).zIndex),
			cardZ: Number(getComputedStyle(card).zIndex)
		};
	});
	expect(order.overlaps).toBe(true);
	expect(order.panelZ).toBeGreaterThan(order.cardZ);
});
