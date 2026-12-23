import { expect, test, type Page } from "./fixtures";
import { seedChat } from "./helpers";

/** Record speechSynthesis utterances (browser TTS has no audio to hear). */
async function armSpeechSpy(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const seen: string[] = [];
		(window as unknown as Record<string, unknown>).__spoken = seen;
		const synth = window.speechSynthesis;
		// Keep speech independent of the host's installed voices and silent.
		Object.defineProperty(synth, "getVoices", { value: () => [] });
		synth.speak = (u: SpeechSynthesisUtterance) => {
			seen.push(u.text);
		};
	});
}

async function spoken(page: Page): Promise<string[]> {
	return page.evaluate(
		() =>
			((window as unknown as Record<string, unknown>).__spoken as string[]) ??
			[]
	);
}

/** Screen center of the first base-text occurrence of a char (readings
skipped: a hit on ruby text would speak the kana, never the kanji). */
async function charCenter(
	page: Page,
	article: string,
	char: string
): Promise<{ x: number; y: number }> {
	const point = await page.locator(article).evaluate((root, target) => {
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		while (walker.nextNode()) {
			const node = walker.currentNode as Text;
			if (node.parentElement?.closest("rt, rp, .frt")) continue;
			const i = (node.textContent ?? "").indexOf(target);
			if (i < 0) continue;
			const range = document.createRange();
			range.setStart(node, i);
			range.setEnd(node, i + 1);
			const rect = range.getBoundingClientRect();
			if (rect.width === 0) continue;
			return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
		}
		return null;
	}, char);
	if (!point) throw new Error(`char ${char} has no box`);
	return point;
}

async function rightClick(page: Page, x: number, y: number): Promise<void> {
	await page.mouse.click(x, y, { button: "right" });
}

test("right-click speaks ruby-wrapped pinyin words", async ({ page }) => {
	await seedChat(page, [
		{ role: "assistant", content: "如果您有任何问题或需要帮助，请随时告诉我。" }
	]);
	await armSpeechSpy(page);
	await page.goto("/");
	const body = page.locator("article.assistant .rendered");
	await expect(body).toBeVisible({ timeout: 60_000 });
	await page
		.locator('article.assistant .actions button[data-tip="Add pinyin"]')
		.click();
	await expect(body.locator("ruby, rt").first()).toBeVisible({
		timeout: 30_000
	});
	// 您 carries pinyin ruby now: the click lands on elements, but the
	// hanzi still speaks (never the reading).
	const at = await charCenter(page, "article.assistant", "您");
	await rightClick(page, at.x, at.y);
	await expect
		.poll(() => spoken(page).then((lines) => lines.length), {
			timeout: 10_000
		})
		.toBeGreaterThan(0);
	expect((await spoken(page)).join("")).toContain("您");
});

test("right-click speaks ruby-wrapped furigana words", async ({ page }) => {
	test.setTimeout(120_000);
	await seedChat(page, [
		{ role: "assistant", content: "どうぞお気軽にお知らせください。" }
	]);
	await armSpeechSpy(page);
	await page.goto("/");
	const body = page.locator("article.assistant .rendered");
	await expect(body).toBeVisible({ timeout: 60_000 });
	await page
		.locator('article.assistant .actions button[data-tip="Add furigana"]')
		.click();
	// Wait through the first dictionary load for the target's reading.
	const reading = body.locator(".frb", { hasText: "知" }).locator(".frt");
	await expect(reading).toHaveText("し", { timeout: 60_000 });
	const at = await charCenter(page, "article.assistant", "知");
	await rightClick(page, at.x, at.y);
	await expect
		.poll(() => spoken(page).then((lines) => lines.join("")))
		.toContain("し");
});
