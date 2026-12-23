import { expect, test, type Page } from "./fixtures";
import { seedChat } from "./helpers";

test.use({
	hasTouch: true,
	userAgent:
		"Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
	viewport: { width: 412, height: 915 }
});

async function seedTwo(page: Page): Promise<void> {
	await page.addInitScript(() => {
		window.localStorage.setItem("ccez-mock-provider", "1");
		window.localStorage.setItem("ccez-llm-settings-v1", JSON.stringify({}));
		const msg = (id: string, role: string, content: string) => ({
			id,
			role,
			content,
			usage: null,
			error: null
		});
		window.localStorage.setItem(
			"ccez-llm-chats-v1",
			JSON.stringify([
				{
					id: "e2e-first",
					createdAt: 1,
					replyLang: null,
					messages: [msg("m1", "assistant", "first chat")]
				},
				{
					id: "e2e-second",
					createdAt: 2,
					replyLang: null,
					messages: [msg("m2", "assistant", "second chat")]
				}
			])
		);
	});
	await page.goto("/");
	await expect(page.locator("article .rendered").first()).toBeVisible({
		timeout: 60_000
	});
}

/** Dead-space point below the short thread (not on text or chrome). */
async function deadSpace(page: Page): Promise<{ x: number; y: number }> {
	const y = await page.evaluate(() => {
		const arts = [...document.querySelectorAll("article")];
		const bottom = Math.max(
			...arts.map((a) => a.getBoundingClientRect().bottom)
		);
		const prompt = document.querySelector(".prompt")?.getBoundingClientRect();
		return Math.min(bottom + 120, (prompt?.top ?? 915) - 120);
	});
	return { x: 206, y: Math.max(200, y) };
}

async function openSwitcher(page: Page): Promise<void> {
	const at = await deadSpace(page);
	await page.touchscreen.tap(at.x, at.y);
	await page.waitForTimeout(120);
	await page.touchscreen.tap(at.x, at.y);
	await expect(page.locator(".modal-veil.chat-switcher")).toBeVisible({
		timeout: 5_000
	});
	await page.waitForTimeout(900);
}

test("switcher trash drops the shown chat and stays open", async ({ page }) => {
	await seedTwo(page);
	await openSwitcher(page);
	const card = page.locator(".switcher-card");
	await expect(card.locator(".switcher-pos")).toContainText("1 / 2");
	await page
		.locator(".switcher-actions")
		.getByRole("button", { name: "Delete chat" })
		.click();
	await expect(card.locator(".switcher-pos")).toContainText("1 / 1");
	await expect(page.locator(".modal-veil.chat-switcher")).toBeVisible();
	const total = await page.evaluate(
		() =>
			JSON.parse(window.localStorage.getItem("ccez-llm-chats-v1") ?? "[]")
				.length
	);
	expect(total).toBe(1);
});

test("composer refocuses and types after the first reply", async ({ page }) => {
	await seedChat(page, []);
	await page.goto("/");
	await expect(page.locator(".hero")).toBeVisible({ timeout: 60_000 });
	const box = page.locator(".prompt .ta-input");
	await box.click();
	await page.keyboard.type("hello android");
	// Phones never send from the keyboard: the send button submits.
	await page.locator(".send-btn").click();
	await expect(page.locator("article.assistant .rendered").first()).toBeVisible(
		{ timeout: 30_000 }
	);
	await expect(page.locator(".sending")).toHaveCount(0, { timeout: 30_000 });
	await box.click();
	await expect(box).toBeFocused({ timeout: 5_000 });
	await page.keyboard.type("second");
	await expect(box).toHaveValue("second");
});

/** Phone full-text search lives behind the switcher's magnifier: hits
group under their chat, mark the matched word (accents folded), and a
pick with more matches in that chat opens the find bar to step them
without raising the keyboard. */
test("switcher search finds unaccented words and steps matches in the chat", async ({
	page
}) => {
	await page.addInitScript(() => {
		window.localStorage.setItem("ccez-mock-provider", "1");
		window.localStorage.setItem("ccez-llm-settings-v1", JSON.stringify({}));
		const msg = (id: string, role: string, content: string) => ({
			id,
			role,
			content,
			usage: null,
			error: null
		});
		window.localStorage.setItem(
			"ccez-llm-chats-v1",
			JSON.stringify([
				{
					id: "e2e-de",
					createdAt: 1,
					replyLang: null,
					messages: [
						msg("d1", "user", "Was heißt über?"),
						msg("d2", "assistant", "Über means over."),
						msg("d3", "assistant", "Noch einmal: über.")
					]
				},
				{
					id: "e2e-other",
					createdAt: 2,
					replyLang: null,
					messages: [msg("o1", "assistant", "nothing to see")]
				}
			])
		);
	});
	await page.goto("/");
	await expect(page.locator("article .rendered").first()).toBeVisible({
		timeout: 60_000
	});
	const at = await deadSpace(page);
	await page.touchscreen.tap(at.x, at.y);
	await page.waitForTimeout(120);
	await page.touchscreen.tap(at.x, at.y);
	await expect(page.locator(".modal-veil.chat-switcher")).toBeVisible({
		timeout: 5_000
	});
	await page.waitForTimeout(700);
	await page.getByRole("button", { name: "Search chats" }).tap();
	await expect(page.locator(".modal-veil.chat-switcher")).toHaveCount(0);
	const field = page.getByLabel("Search chats and annotations");
	await expect(field).toBeFocused();
	await field.fill("uber");
	const hits = page.locator(".search-hit");
	await expect(hits).toHaveCount(3, { timeout: 8_000 });
	await expect(page.locator(".search-chat")).toHaveCount(1);
	await expect(page.locator(".search-chat")).toContainText("Was heißt über?");
	await expect(hits.first().locator("mark")).toHaveText(/über/i);
	await expect(hits.first().locator(".search-kind")).toHaveText(/you|ai/i);
	await page.screenshot({ path: ".screenshots/phone-search-results.png" });
	// Pick the closing message: the find bar opens on it, unfocused.
	await hits.filter({ hasText: "Noch einmal" }).tap();
	const bar = page.locator(".find-bar");
	await expect(bar).toBeVisible();
	await expect(bar.locator(".find-count")).toHaveText("3/3");
	await expect(bar.locator("input")).not.toBeFocused();
	// The landing flashes the matched word (Highlight registry).
	const flashSize = (): Promise<number> =>
		page.evaluate(() => {
			const reg = (
				window.CSS as unknown as {
					highlights?: { get(n: string): { size: number } | undefined };
				}
			).highlights;
			return reg?.get("ccez-ann-flash")?.size ?? 0;
		});
	await expect.poll(flashSize, { timeout: 5_000 }).toBeGreaterThan(0);
	await page.screenshot({ path: ".screenshots/phone-find-bar.png" });
	await expect.poll(flashSize, { timeout: 5_000 }).toBe(0);
	await bar.getByRole("button", { name: "Next match" }).tap();
	await expect(bar.locator(".find-count")).toHaveText("1/3");
	// Each step flashes again.
	await expect.poll(flashSize, { timeout: 5_000 }).toBeGreaterThan(0);
	await bar.getByRole("button", { name: "Close find" }).tap();
	await expect(bar).toHaveCount(0);
});
