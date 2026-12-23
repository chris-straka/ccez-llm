import { expect, test } from "./fixtures";
import { seedChat } from "./helpers";

/** Always-hide: bare Space on an empty composer dismisses (no message
starts with a space), while Space after text types a space. */
test("space dismisses an empty composer, types after text", async ({
	page
}) => {
	await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
	const long = "lorem ipsum dolor sit amet consectetur adipiscing elit ".repeat(
		40
	);
	const turns = [0, 1, 2, 3].flatMap((n) => [
		{ role: "user" as const, content: `question ${n} ${long}` },
		{ role: "assistant" as const, content: `answer ${n} ${long}` }
	]);
	await seedChat(page, turns);
	await page.addInitScript(() => {
		window.localStorage.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ promptIdleSec: -1 })
		);
	});
	await page.goto("/");
	await expect(page.locator("article.assistant").first()).toBeVisible({
		timeout: 60_000
	});
	const prompt = page.locator(".prompt");
	await expect(prompt).toHaveClass(/prompt-idle/, { timeout: 10_000 });
	const inPrompt = () =>
		page.evaluate(() => !!document.activeElement?.closest?.(".prompt"));
	// Summon, then Space on empty: dismissed, nothing typed.
	await page.keyboard.press("i");
	await expect(prompt).not.toHaveClass(/prompt-idle/, { timeout: 5_000 });
	await expect.poll(inPrompt).toBe(true);
	await page.keyboard.press("Space");
	await expect(prompt).toHaveClass(/prompt-idle/, { timeout: 5_000 });
	await page.keyboard.press("i");
	await expect(prompt).not.toHaveClass(/prompt-idle/, { timeout: 5_000 });
	await expect.poll(inPrompt).toBe(true);
	// The browser clipboard outlives each test (an earlier spec copies
	// code there), so clear it: the "" below must mean the empty
	// composer copied nothing, not leftover state.
	await page.evaluate(() => navigator.clipboard.writeText(""));
	await page.keyboard.press("ControlOrMeta+a");
	await page.keyboard.press("ControlOrMeta+c");
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("");
	// With text, Space types and stays up.
	await page.keyboard.type("hi");
	await page.keyboard.press("Space");
	await expect(prompt).not.toHaveClass(/prompt-idle/);
	await page.keyboard.press("ControlOrMeta+a");
	await page.keyboard.press("ControlOrMeta+c");
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("hi ");
});

/** Picking a reply language updates the send button instantly — first
pick and re-pick alike, with no prompt hover in between. Empty-chat
picks open learner news (which parks the composer, so focus stays
out); clearing the pick closes news and hands focus to the composer. */
test("language re-pick updates send instantly and focuses prompt", async ({
	page
}) => {
	// Tall viewport: the 20-option Europe list escapes as a centered
	// sheet (keyboard number keys still reach on short windows).
	await page.setViewportSize({ width: 1280, height: 1000 });
	await seedChat(page, []);
	await page.goto("/");
	const send = page.locator(".send-btn");
	await expect(send.locator(".send-arrow")).toBeVisible({ timeout: 60_000 });
	const pill = page.locator(".lang-menus .lang-menu button").first();
	const panel = page.locator(".news-panel");
	const focusedComposer = () =>
		page.evaluate(
			() =>
				!!(document.activeElement as HTMLElement | null)?.closest(
					".prompt .ta-input"
				)
		);
	await pill.click();
	await page.locator('.lang-list button:has-text("Bulgarian")').click();
	await expect(send).toContainText("🇧🇬", { timeout: 10_000 });
	await expect(send.locator(".send-arrow")).toHaveCount(0);
	// A desktop pick only sets the language; News opens the panel.
	await expect(panel).toHaveCount(0);
	await page.locator('.study-modes button[aria-label="Новини"]').click();
	await expect(panel).toContainText("Български", { timeout: 10_000 });
	expect(await focusedComposer()).toBe(false);
	// Re-pick without ever touching the prompt: the badge swaps at once.
	await pill.click();
	await page.locator('.lang-list button:has-text("Чешки")').click();
	await expect(send).toContainText("🇨🇿", { timeout: 10_000 });
	await expect(panel).toContainText("Čeština");
	expect(await focusedComposer()).toBe(false);
	// Re-picking the active option clears (no number key): news
	// closes and focus lands in the composer — even after reading the
	// headlines longer than the composer's 0.25s hide transition.
	await page.waitForTimeout(400);
	await pill.click();
	await page.locator(".lang-list button.selected").click();
	await expect(send.locator(".send-arrow")).toBeVisible();
	await expect(panel).toHaveCount(0);
	expect(await focusedComposer()).toBe(true);
});

/** Language menus lead with the most learned languages, then A-Z,
and typing with a menu open jumps to a language (Enter picks it). */
test("language menu: popular first, typing jumps, Enter picks", async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 1000 });
	await seedChat(page, []);
	await page.goto("/");
	await expect(page.locator(".send-btn")).toBeVisible({ timeout: 60_000 });
	await page.locator('.lang-menu button:has-text("Europe")').click();
	const items = page.locator(".lang-list").getByRole("menuitem");
	await expect(items.nth(0)).toContainText("French");
	await expect(items.nth(5)).toContainText("Russian");
	await expect(page.locator(".lang-list .lang-sep")).toHaveCount(1);
	await expect(items.nth(6)).toContainText("Bulgarian");
	await page.keyboard.type("po");
	await expect(page.locator(".lang-list button.typed")).toContainText(
		"Portuguese"
	);
	await page.keyboard.type("l");
	await expect(page.locator(".lang-list button.typed")).toContainText("Polish");
	await page.keyboard.press("ArrowDown");
	await expect(page.locator(".lang-list button.typed")).toContainText(
		"Romanian"
	);
	await page.keyboard.press("ArrowUp");
	await page.keyboard.press("Enter");
	await expect(page.locator(".lang-list")).toHaveCount(0);
	await expect(page.locator(".send-btn")).toContainText("🇵🇱");
});
