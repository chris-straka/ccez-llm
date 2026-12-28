import { expect, test, type Page } from "./fixtures";
import { seedChat, toggleSidebar } from "./helpers";

async function openThread(page: Page): Promise<void> {
	await seedChat(page, [
		{ role: "user", content: "what is up" },
		{ role: "assistant", content: "alpha beta gamma delta" },
		{ role: "user", content: "and then?" },
		{ role: "assistant", content: "omega psi chi" }
	]);
	await page.goto("/");
	await expect(page.locator("article.assistant .rendered").first()).toBeVisible(
		{
			timeout: 60_000
		}
	);
}

/** Hover a message as keyboard-shortcut hands do (the composer owns
autofocus, so blur it: the keypress must read as body keys). */
async function hoverArticle(page: Page, role: string, nth = 0) {
	const article = page.locator(`article.${role}`).nth(nth);
	await article.hover();
	await page.evaluate(() =>
		(document.activeElement as HTMLElement | null)?.blur?.()
	);
	return article;
}

async function clipboardText(page: Page): Promise<string> {
	return page.evaluate(() => navigator.clipboard.readText());
}

test("a live selection keeps its keys: c copies nothing", async ({ page }) => {
	await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
	await openThread(page);
	await page.evaluate(() => navigator.clipboard.writeText("sentinel"));
	const article = await hoverArticle(page, "assistant");
	await article.locator(".rendered").first().selectText();
	const selected = await page.evaluate(
		() => window.getSelection()?.toString() ?? ""
	);
	expect(selected.length).toBeGreaterThan(0);
	await page.keyboard.press("c");
	// A regressed copy lands fast: wait it out, then prove nothing moved.
	await page.waitForTimeout(500);
	expect(await clipboardText(page)).toBe("sentinel");
});

test("Shift+C branches from the hovered message and leaves unsent work in the original chat", async ({
	page
}) => {
	await openThread(page);
	const prompt = page.locator(".prompt .ta-input");
	await prompt.fill("draft for the original");
	const [chooser] = await Promise.all([
		page.waitForEvent("filechooser"),
		page.locator(".prompt-tools .attach-btn").click()
	]);
	await chooser.setFiles("e2e/fixtures/attach.bmp");
	const card = page.locator(".attachments li");
	await expect(card).toBeVisible();
	await expect(prompt).toHaveValue(/\[Pasted image\]/);
	const draft = await prompt.inputValue();
	await hoverArticle(page, "user");
	await page.keyboard.press("Shift+C");
	// The fork lands beside the seeded chat and takes over the view
	// (its first message only: one user turn, no reply yet).
	await expect
		.poll(
			() =>
				page.evaluate(
					() =>
						JSON.parse(window.localStorage.getItem("ccez-llm-chats-v1") ?? "[]")
							.length
				),
			{ timeout: 10_000 }
		)
		.toBe(2);
	await expect(page.locator("article")).toHaveCount(1);
	await expect(page.locator("article").first()).toContainText("what is up");
	await expect(prompt).toHaveValue("");
	await expect(card).toHaveCount(0);
	await toggleSidebar(page);
	await page.locator("aside button.side-chat").first().click();
	await expect(page.locator("article")).toHaveCount(4);
	await expect(prompt).toHaveValue(draft);
	await expect(card).toBeVisible();
});
