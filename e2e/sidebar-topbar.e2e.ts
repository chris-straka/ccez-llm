import { expect, test, type Page } from "./fixtures";
import { toggleSidebar } from "./helpers";

const ALPHA = "Alpha active-chat message";
const BRAVO = "Bravo second-chat message";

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

const chatsAside = (page: Page) => page.locator("aside").first();
const chatRows = (page: Page) => page.locator("aside ul li button.side-chat");

async function openSidebar(page: Page): Promise<void> {
	await toggleSidebar(page);
	await expect(chatsAside(page)).not.toHaveClass(/collapsed/);
}

test.beforeEach(async ({ page }) => {
	await seedTwoChats(page);
	await page.goto("/");
	await expect(page.locator("article .rendered").first()).toBeVisible();
});

/** Ctrl+Delete drops the hovered message; the chat itself survives. */
test("ctrl-delete drops the hovered message", async ({ page }) => {
	await expect(page.locator("article .rendered").first()).toContainText(ALPHA);
	// Focus leaves the composer so the chord isn't line-kill; the
	// pointer stays over the article, making it the hover target.
	await page.locator("article .rendered").first().click();
	await page.keyboard.press("Control+Delete");
	await expect(page.locator("article .rendered")).toHaveCount(0);
	await openSidebar(page);
	await expect(chatRows(page)).toHaveCount(2);
});

/** Ctrl+Delete with nothing hovered is a no-op — never the chat. */
test("ctrl-delete without hover keeps chat and message", async ({ page }) => {
	await expect(page.locator("article .rendered").first()).toContainText(ALPHA);
	await page.locator("article .rendered").first().click();
	// Park the pointer where no message sits (top-left chrome).
	await page.mouse.move(4, 4);
	await page.keyboard.press("Control+Delete");
	await expect(page.locator("article .rendered")).toHaveCount(1);
	await expect(page.locator("article .rendered").first()).toContainText(ALPHA);
});

/** Ctrl+Shift+Delete drops the current chat too (no drop-everything). */
test("ctrl-shift-delete drops the current chat", async ({ page }) => {
	await expect(page.locator("article .rendered").first()).toContainText(ALPHA);
	await page.locator("article .rendered").first().click();
	await page.keyboard.press("Control+Shift+Delete");
	await expect(page.locator("article .rendered").first()).toContainText(BRAVO);
	await expect(page.locator("article .rendered")).toHaveCount(1);
});

/** Cmd+Shift+H opens on the current chat, so j/k starts there, not the top. */
test("Ctrl+Shift+H opens on the current chat for j/k", async ({ page }) => {
	// Make chat-b (row 1) the current chat first.
	await openSidebar(page);
	await chatRows(page).nth(1).click();
	await expect(chatsAside(page)).toHaveClass(/collapsed/);
	await expect(page.locator("main .messages")).toContainText(BRAVO);

	await page.keyboard.press("Control+Shift+H");
	await expect(chatsAside(page)).not.toHaveClass(/collapsed/);
	// Focus lands on the current chat's row (index 1), not the top.
	await expect
		.poll(() =>
			page.evaluate(() =>
				[...document.querySelectorAll("aside ul li button.side-chat")].indexOf(
					document.activeElement
				)
			)
		)
		.toBe(1);
	// k steps up (older) from the current chat onto chat-a.
	await page.keyboard.press("k");
	await expect(page.locator("main .messages")).toContainText(ALPHA);
});

/** Double-tap on non-button sidebar areas closes it; buttons keep working. */
test("double-tap on sidebar chrome closes it, on buttons does not", async ({
	page
}) => {
	await openSidebar(page);
	// A row button double-tap is a button action: the list stays open.
	await chatRows(page).nth(0).dispatchEvent("dblclick");
	await expect(chatsAside(page)).not.toHaveClass(/collapsed/);
	// Non-button sidebar chrome (the list padding) closes the list.
	await page.locator("aside ul").first().dispatchEvent("dblclick");
	await expect(chatsAside(page)).toHaveClass(/collapsed/);
});
