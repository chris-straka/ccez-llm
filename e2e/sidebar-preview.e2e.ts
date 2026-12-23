import { expect, test, type Page } from "./fixtures";
import { toggleSidebar } from "./helpers";

const ALPHA = "Alpha active-chat message";
const BRAVO = "Bravo preview-chat message";

/** Two chats: the first is active on load (loadChats lands on chats[0]). */
async function seedTwoChats(page: Page): Promise<void> {
	await page.addInitScript(
		({ a, b }: { a: string; b: string }) => {
			window.localStorage.setItem("ccez-mock-provider", "1");
			const chat = (id: string, content: string) => ({
				id,
				createdAt: 1,
				replyLang: null,
				messages: [
					{
						id: `${id}-m`,
						role: "assistant",
						content,
						usage: null,
						error: null
					}
				]
			});
			window.localStorage.setItem(
				"ccez-llm-chats-v1",
				JSON.stringify([chat("chat-a", a), chat("chat-b", b)])
			);
		},
		{ a: ALPHA, b: BRAVO }
	);
}

async function openSidebar(page: Page): Promise<void> {
	await toggleSidebar(page);
	await expect(page.locator("aside").first()).not.toHaveClass(/collapsed/);
}

test.beforeEach(async ({ page }) => {
	await seedTwoChats(page);
	await page.goto("/");
	await expect(page.locator("article .rendered").first()).toBeVisible();
});

/** ⇧⌘Delete mid preview drops the chat on screen, never the hidden
active one (chat deletes have no undo). */
test("deleting during a preview drops the previewed chat", async ({ page }) => {
	await openSidebar(page);
	const main = page.locator("main .messages");
	await page.locator("aside ul li button.side-chat").nth(1).hover();
	await expect(main).toContainText(BRAVO);
	await page.keyboard.press("Shift+Meta+Backspace");
	await expect(page.locator("aside ul li button.side-chat")).toHaveCount(1);
	await page.mouse.move(600, 500);
	await expect(main).toContainText(ALPHA);
});
