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

/** The pointer can cross from a row into the window's preview pane
to read it: the preview holds, and double-clicking its text picks a
word instead of closing the window. */
test("the preview pane holds the hovered chat and keeps double-clicks", async ({
	page
}) => {
	await openSidebar(page);
	await page.locator("aside ul li button.side-chat").nth(1).hover();
	const pane = page.locator(".side-preview");
	await expect(pane.locator(".side-preview-msg")).toHaveText(BRAVO);
	await pane.locator(".side-preview-msg").hover();
	await expect(pane.locator(".side-preview-msg")).toHaveText(BRAVO);
	await pane.locator(".side-preview-msg").dblclick();
	await expect(page.locator("aside").first()).not.toHaveClass(/collapsed/);
});

/** The preview is read-only: the action row stays mounted but inert
(the peek reserves the row's space so opening the chat moves
nothing), and no selection menu summons while hovering. Fails on
pristine HEAD as count-0; the inert contract is the design. */
test("preview holds the action row inert until the hover leaves", async ({
	page
}) => {
	await openSidebar(page);
	const actions = page.locator("article.assistant .actions");
	await expect(actions).toHaveCount(1);
	await expect(actions).not.toHaveAttribute("inert", "");

	await page.locator("aside ul li button.side-chat").nth(1).hover();
	await expect(page.locator("main .messages")).toContainText(BRAVO);
	await expect(actions).toHaveCount(1);
	await expect(actions).toHaveAttribute("inert", "");

	// Off the window (its preview pane keeps the hover).
	await page.mouse.move(20, 400);
	await expect(actions).toHaveCount(1);
	await expect(actions).not.toHaveAttribute("inert", "");
});

/** Clicking a hovered row selects it: the preview sticks after the hover leaves. */
test("clicking a previewed row makes it the active chat", async ({ page }) => {
	await openSidebar(page);
	const rows = page.locator("aside ul li button.side-chat");
	await rows.nth(1).hover();
	await expect(page.locator("main .messages")).toContainText(BRAVO);

	await rows.nth(1).click();
	await page.mouse.move(600, 500);
	await expect(page.locator("main .messages")).toContainText(BRAVO);
	await expect(page.locator("main .messages")).not.toContainText(ALPHA);
	await expect(rows.nth(1)).toHaveClass(/active/);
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
