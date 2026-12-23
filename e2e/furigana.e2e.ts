import { test, expect } from "./fixtures";
import { seedChat } from "./helpers";

test.setTimeout(120_000);

test.describe("pinning", () => {
	/** Compounds the best path splits into single kanji read as one word:
	the worker's N-best lattice gives 一歩 いっぽ, never いち|ほ. */
	test("furigana reads split compounds whole", async ({ page }) => {
		await seedChat(page, [
			{ role: "assistant", content: "新しい一歩を踏み出そう。露軍の攻撃。" }
		]);
		await page.goto("/");
		const body = page.locator("article.assistant .rendered");
		const aidBtn = page.locator(
			'article.assistant .actions button:has-text("読み仮名")'
		);
		await aidBtn.hover();
		await aidBtn.click();
		const ippo = body.locator(".frb", { hasText: "一歩" });
		await expect(ippo).toHaveCount(1, { timeout: 60_000 });
		await expect(ippo.locator(".frt")).toHaveText("いっぽ");
		await expect(
			body.locator(".frb", { hasText: "露軍" }).locator(".frt")
		).toHaveText("ろぐん");
	});

	/** Pinning furigana keeps code and math blocks: ruby stamps onto
	the rendered HTML, so fences stay fenced and equations stay KaTeX
	(never raw source text). */
	test("pinning furigana keeps code and math blocks", async ({ page }) => {
		await seedChat(page, [
			{
				role: "assistant",
				content: "漢字を読む\n\n```python\nprint('日本語')\n```\n\n$$E = mc^2$$"
			}
		]);
		await page.goto("/");
		const actions = page.locator("article.assistant .actions");
		const body = page.locator("article.assistant .rendered");
		await expect(actions).toBeVisible({ timeout: 60_000 });
		await actions.locator('button:has-text("読み仮名")').click();
		await expect(body.locator(".frb").first()).toBeVisible({ timeout: 60_000 });
		await expect(body.locator(".ccez-code pre code")).toBeVisible();
		expect(await body.locator(".ccez-math .katex").count()).toBeGreaterThan(0);
		await expect(body.locator(".ccez-math-raw")).toBeHidden();
		await expect(body).not.toContainText("```python");
	});
});
