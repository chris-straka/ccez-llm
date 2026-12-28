import { test, expect, type Page } from "./fixtures";
import { requireShell, toggleSidebar } from "./helpers";
import { seedMockShell } from "./mock-shell";

async function seedThreeChats(page: Page): Promise<void> {
	await page.addInitScript(() => {
		window.localStorage.setItem("ccez-mock-provider", "1");
		window.localStorage.setItem("ccez-llm-settings-v1", JSON.stringify({}));
		const msg = (id: string, content: string) => ({
			id,
			role: "assistant",
			content,
			usage: null,
			error: null
		});
		window.localStorage.setItem(
			"ccez-llm-chats-v1",
			JSON.stringify([
				{
					id: "chat-ramen",
					createdAt: 1,
					replyLang: null,
					messages: [msg("m1", "ramen recipe with miso broth")]
				},
				{
					id: "chat-sushi",
					createdAt: 2,
					replyLang: null,
					messages: [msg("m2", "sushi rice vinegar ratio")]
				},
				{
					id: "chat-cjk",
					createdAt: 3,
					replyLang: null,
					messages: [msg("m3", "今天的中文菜单")]
				}
			])
		);
	});
	await page.goto("/");
	await expect(page.locator("article .rendered").first()).toBeVisible();
}

test.describe("search palette", () => {
	test("Enter jumps to the hit chat and Esc closes", async ({ page }) => {
		const mutations: string[] = [];
		page.on("console", (message) => {
			if (message.text().includes("ownership_invalid_mutation"))
				mutations.push(message.text());
		});
		await seedMockShell(page);
		await seedThreeChats(page);
		await requireShell(page);
		await page.keyboard.press("Control+p");
		const box = page.getByLabel("Search chats and annotations");
		await box.fill("ramen");
		const first = page.locator(".search-hit").first();
		await expect(first).toContainText("ramen");
		await first.hover();
		await box.press("Escape");
		await expect(first).toBeFocused();
		await page.keyboard.press("Escape");
		await expect(box).toBeHidden();
		await page.keyboard.press("Control+p");
		await expect(box).toHaveValue("");
		await box.fill("sushi");
		await expect(page.locator(".search-hit").first()).toContainText("sushi", {
			timeout: 8000
		});
		expect(mutations).toEqual([]);
		await box.press("Enter");
		await expect(page.locator("article .rendered").first()).toContainText(
			"sushi"
		);
		await page.keyboard.press("Control+p");
		await expect(
			page.getByRole("dialog", { name: "Search chats" })
		).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(
			page.getByRole("dialog", { name: "Search chats" })
		).toBeHidden();
	});
});

test.describe("find in chat", () => {
	test("Ctrl+F finds text in the current chat, Enter cycles hits", async ({
		page
	}) => {
		await seedMockShell(page);
		await page.addInitScript(() => {
			window.localStorage.setItem("ccez-mock-provider", "1");
			window.localStorage.setItem("ccez-llm-settings-v1", JSON.stringify({}));
			const msg = (id: string, content: string) => ({
				id,
				role: "assistant",
				content,
				usage: null,
				error: null
			});
			window.localStorage.setItem(
				"ccez-llm-chats-v1",
				JSON.stringify([
					{
						id: "chat-a",
						createdAt: 1,
						replyLang: null,
						messages: [
							msg("a1", "miso ramen broth"),
							msg("a2", "sushi rice"),
							msg("a3", "miso soup breakfast")
						]
					}
				])
			);
		});
		await page.goto("/");
		await expect(page.locator("article .rendered").first()).toBeVisible();
		await requireShell(page);
		await page.keyboard.press("Control+f");
		const bar = page.locator(".find-bar");
		await expect(bar).toBeVisible();
		const box = bar.getByLabel("Find in chat");
		await box.fill("miso");
		await expect(bar.locator(".find-count")).toHaveText("1/2", {
			timeout: 8000
		});
		await expect(page.locator("article#msg-0.selected")).toBeVisible();
		// Enter cycles to the second hit, then wraps.
		await box.press("Enter");
		await expect(bar.locator(".find-count")).toHaveText("2/2");
		await expect(page.locator("article#msg-2.selected")).toBeVisible();
		await box.press("Enter");
		await expect(bar.locator(".find-count")).toHaveText("1/2");
		await expect(page.locator("article#msg-0.selected")).toBeVisible();
		// Escape closes the bar.
		await page.keyboard.press("Escape");
		await expect(bar).toBeHidden();
	});
});

test.describe("sidebar search", () => {
	const storedIds = (page: Page) =>
		page.evaluate(() =>
			(
				JSON.parse(
					window.localStorage.getItem("ccez-llm-chats-v1") ?? "[]"
				) as Array<{ id: string }>
			).map((c) => c.id)
		);

	test("Delete on a filtered row drops that chat, not the cursor's", async ({
		page
	}) => {
		await seedThreeChats(page);
		await toggleSidebar(page);
		await page.getByLabel("Search chats").fill("sushi");
		const rows = page.locator("aside ul li button.side-chat");
		await expect(rows).toHaveCount(1);
		// Tab-style focus: no click, so only focus says which row.
		await rows.first().focus();
		await page.keyboard.press("Delete");
		await expect.poll(() => storedIds(page)).not.toContain("chat-sushi");
		expect(await storedIds(page)).toEqual(
			expect.arrayContaining(["chat-ramen", "chat-cjk"])
		);
	});
});
