import { expect, test, type Page } from "./fixtures";
import { seedChat } from "./helpers";

/**
 * Right-clicking a Han character with a live highlight shows pinyin
 * for just the highlighted text (never pinned, never per-message).
 * The highlight clearing dismisses it; anything else right-clicked
 * with a selection keeps speaking as before.
 */
test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		(window as unknown as { __spoken: string[] }).__spoken = [];
		const synth = window.speechSynthesis;
		if (synth) {
			synth.speak = ((utterance: SpeechSynthesisUtterance) => {
				(window as unknown as { __spoken: string[] }).__spoken.push(
					utterance.text
				);
			}) as typeof synth.speak;
		}
	});
});

async function openSample(page: Page) {
	await seedChat(page, [{ role: "assistant", content: "你好世界" }]);
	await page.goto("/");
	await expect(
		page.locator("article.assistant .rendered p").first()
	).toBeVisible({
		timeout: 60_000
	});
}

async function spoken(page: Page): Promise<string[]> {
	return page.evaluate(
		() => (window as unknown as { __spoken: string[] }).__spoken ?? []
	);
}

/** Highlight the first two Hanzi of the paragraph via the live selection. */
async function selectFirstTwo(page: Page): Promise<string> {
	return page.evaluate(() => {
		const p = document.querySelector("article.assistant .rendered p");
		const text = p?.firstChild;
		if (!text) return "";
		const selection = window.getSelection();
		selection?.setBaseAndExtent(text, 0, text, 2);
		return selection?.toString() ?? "";
	});
}

async function clickOnText(page: Page): Promise<void> {
	const box = await page
		.locator("article.assistant .rendered p")
		.first()
		.boundingBox();
	if (!box) throw new Error("missing para box");
	await page.mouse.click(box.x + 8, box.y + box.height / 2, {
		button: "right"
	});
}

test("right-clicking a hanzi highlight shows its pinyin only", async ({
	page
}) => {
	await openSample(page);
	const selected = await selectFirstTwo(page);
	expect(selected).toBe("你好");
	await clickOnText(page);
	const panel = page.locator(".sel-pinyin");
	await expect(panel).toBeVisible({ timeout: 10_000 });
	// Readings only: the characters are right there in the highlight.
	await expect(panel).toContainText("nǐ");
	await expect(panel).not.toContainText("你好");
	// Speech always runs too: the panel is a silent extra.
	await expect
		.poll(() => spoken(page), { timeout: 10_000 })
		.toContain(selected);
	// Escape dismisses the panel.
	await page.keyboard.press("Escape");
	await expect(panel).toHaveCount(0);
});
