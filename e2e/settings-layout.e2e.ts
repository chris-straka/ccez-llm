import { expect, test, type Page } from "./fixtures";
import { seedChat } from "./helpers";

async function openSettings(page: Page): Promise<void> {
	await seedChat(page, [{ role: "assistant", content: "hello" }]);
	await page.addInitScript(() => {
		const raw = localStorage.getItem("ccez-llm-settings-v1");
		const s = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
		localStorage.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ ...s, readerMode: "follow", promptIdleSec: -1 })
		);
	});
	await page.goto("/");
	await expect(page.locator("article .rendered").first()).toBeVisible({
		timeout: 60_000
	});
	await page.keyboard.press("ControlOrMeta+,");
	await expect(page.locator(".settings-panel")).not.toHaveClass(/closed/);
	// The window scales in (the sheet slides): rows are measured at rest.
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					getComputedStyle(document.querySelector(".settings-panel")!).transform
			)
		)
		.toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
}

test.describe("phone sheet", () => {
	test.use({
		hasTouch: true,
		userAgent:
			"Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
		viewport: { width: 412, height: 915 }
	});
	test.beforeEach(async ({ page }) => openSettings(page));

	test("grammar history keeps scores and visibility separate across languages", async ({
		page
	}) => {
		await page.evaluate(() => {
			localStorage.setItem(
				"ccez-llm-grammar-v2",
				JSON.stringify(
					["fr", "de"].map((lang, i) => ({
						id: crypto.randomUUID(),
						lang,
						pattern: "passive voice with an explicit agent",
						points: 2 - i,
						at: Date.now() - 10,
						seed: false
					}))
				)
			);
		});
		const panel = page.locator(".settings-panel");
		const review = panel.getByRole("button", { name: "Review past chats" });
		await expect(review).toHaveAccessibleDescription(/API credit/);
		await panel.getByText("Practice history", { exact: true }).click();
		const picker = panel.getByRole("combobox", { name: "Practice language" });
		await expect(picker).toHaveValue("fr");
		const list = panel
			.locator("details")
			.filter({ hasText: "Practice history" });
		await expect(list.getByText(/Correction ·/)).toBeVisible();
		const hide = list.getByRole("button", { name: /Hide passive/ });
		for (const action of [review, hide]) {
			expect(
				await action.evaluate((el) => el.getBoundingClientRect().height)
			).toBeGreaterThanOrEqual(40);
		}
		await hide.click();
		await expect(list.getByText("Hidden", { exact: true })).toBeVisible();
		expect(
			await list.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)
		).toBe(true);
		await picker.selectOption("de");
		await expect(list.getByText(/Study interest ·/)).toBeVisible();
		await expect(list.getByText("Hidden", { exact: true })).toHaveCount(0);
		await picker.selectOption("fr");
		await list.getByRole("button", { name: /Restore passive/ }).click();
		await expect(list.getByText("Higher priority")).toBeVisible();
	});
});
