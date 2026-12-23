import { expect, test, type Page } from "./fixtures";
import { pinMacPlatform, toggleSidebar } from "./helpers";

/** The prompt keeps or takes focus wherever typing comes next: a new
chat opens ready to type, and stepping chats from a focused prompt
stays in the prompt. Seeded with the owner's always-hide prompt, the
setting under which a dropped focus also hides the composer. */

async function seedTwoChats(page: Page): Promise<void> {
	await pinMacPlatform(page);
	await page.addInitScript(() => {
		const chat = (id: string, createdAt: number, text: string) => ({
			id,
			createdAt,
			replyLang: null,
			messages: [
				{
					id: `${id}-m0`,
					role: "user",
					content: `${text} question`,
					usage: null,
					error: null
				},
				{
					id: `${id}-m1`,
					role: "assistant",
					content: `${text} answer`,
					usage: null,
					error: null
				}
			]
		});
		window.localStorage.setItem("ccez-mock-provider", "1");
		window.localStorage.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ promptIdleSec: -1, sidebarCollapsed: true })
		);
		window.localStorage.setItem(
			"ccez-llm-chats-v1",
			JSON.stringify([chat("e2e-a", 1, "Alpha"), chat("e2e-b", 2, "Beta")])
		);
	});
	await page.goto("/");
	await expect(page.locator("article .rendered").first()).toBeVisible({
		timeout: 60_000
	});
}

const promptFocused = (page: Page): Promise<boolean> =>
	page.evaluate(() => !!document.activeElement?.closest?.(".prompt .ta-input"));

async function expectPromptFocused(page: Page): Promise<void> {
	await expect.poll(() => promptFocused(page)).toBe(true);
	// And it stays: a late park or re-render must not take it back.
	await page.waitForTimeout(400);
	expect(await promptFocused(page)).toBe(true);
	await expect(page.locator(".prompt .ta-input")).toBeVisible();
}

test("a new chat from the chats list opens focused", async ({ page }) => {
	await seedTwoChats(page);
	await toggleSidebar(page);
	await page
		.locator('aside:not(.settings-panel) button[aria-label="New chat"]')
		.click();
	await expect(page.locator("article")).toHaveCount(0);
	await expectPromptFocused(page);
});
