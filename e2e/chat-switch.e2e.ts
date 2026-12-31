import { expect, test, type Page } from "./fixtures";
import { seedChat, toggleSidebar } from "./helpers";

/** New chat mid-stream: the fresh chat stays clean, the origin keeps
its reply, and the sidebar count always matches visible messages. */
test("thinking stays in its own chat across a switch", async ({ page }) => {
	await seedChat(page, []);
	await page.addInitScript(() => {
		localStorage.setItem("ccez-mock-word-ms", "400");
	});
	await page.goto("/");
	await expect(page.locator(".hero")).toBeVisible({ timeout: 60_000 });
	await page.locator(".ta-input").click();
	await page.keyboard.type("please write a long slow reply for this prompt");
	await page.keyboard.press("Enter");
	// Thinking shows in the sending chat.
	await expect(page.locator(".sending")).toBeVisible({ timeout: 10_000 });
	// Locked while thinking: the send button is dead, and Enter keeps
	// the draft (user + empty placeholder = 2 articles, nothing more).
	await expect(page.locator("button.send-btn")).toBeDisabled();
	await page.locator(".ta-input").click();
	await page.keyboard.type("second draft");
	await page.keyboard.press("Enter");
	await expect(page.locator(".ta-input")).toHaveValue("second draft");
	await expect(page.locator("article")).toHaveCount(2);
	// Away: the new chat is pristine — no borrowed Thinking.
	await toggleSidebar(page);
	await expect(page.locator("aside").first()).not.toHaveClass(/collapsed/);
	await page.locator('button[aria-label="New chat"]').click();
	await expect(page.locator(".hero")).toBeVisible();
	await expect(page.locator(".sending")).toHaveCount(0);
	await expect(page.locator("article")).toHaveCount(0);
	// Back: the origin kept streaming (or finished) in place.
	// (Minting brings you home, so the list closed like a row-pick:
	// reopen it first — a lingering open list would park the prompt.)
	await toggleSidebar(page);
	await expect(page.locator("aside").first()).not.toHaveClass(/collapsed/);
	const rows = page.locator("aside ul li button.side-chat");
	await rows.first().click();

	await expect(page.locator("article.user .rendered")).toContainText(
		"please write",
		{
			timeout: 10_000
		}
	);
	await expect(page.locator("article.assistant .rendered")).toContainText(
		"Mock reply to:",
		{
			timeout: 15_000
		}
	);
	// Count matches visible: one user message, one assistant reply, and
	// the list holds both chats with the origin back on top and active.
	// (Desktop rows carry no per-chat count — the span is phone-only —
	// so the contract here is row presence, order, and active state.)
	await expect(page.locator("article")).toHaveCount(2);
	await expect(page.locator("aside ul li button.side-chat")).toHaveCount(2);
	await expect(rows.first()).toHaveClass(/active/);
});

/** A first reply names the chat (mock model title); the pencil
renames it, Esc cancels, and the rename persists. */
test("model titles a chat; the pencil renames it", async ({ page }) => {
	await seedChat(page, []);
	await page.goto("/");
	await expect(page.locator(".hero")).toBeVisible({ timeout: 60_000 });
	await page.locator(".ta-input").click();
	await page.keyboard.type("Was heißt über bitte");
	await page.keyboard.press("Enter");
	await expect(page.locator("article.assistant .rendered")).toContainText(
		"Mock reply",
		{
			timeout: 15_000
		}
	);
	await toggleSidebar(page);
	const title = page.locator("aside ul li .side-title").first();
	await expect(title).toHaveText("Mock title Was heißt über", {
		timeout: 10_000
	});
	const row = page.locator("aside ul li").first();
	await row.hover();
	await row.getByRole("button", { name: "Rename chat" }).click();
	const field = page.getByLabel("Chat name");
	await expect(field).toBeFocused();
	await field.fill("Throwaway");
	await page.keyboard.press("Escape");
	await expect(title).toHaveText("Mock title Was heißt über");
	await row.hover();
	await row.getByRole("button", { name: "Rename chat" }).click();
	await page.getByLabel("Chat name").fill("German prepositions");
	await page.keyboard.press("Enter");
	await expect(title).toHaveText("German prepositions");
	// The sidebar updates before the web history lock commits the rename.
	// A reload would reapply the seed, so wait for the same saved chat.
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					JSON.parse(
						localStorage.getItem("ccez-llm-chats-v1") ?? "[]"
					) as unknown
			)
		)
		.toMatchObject([
			{ id: "e2e-chat", title: "German prepositions", titleBy: "user" }
		]);
});

/** Two long chats, the prompt always shown, and a reply that thinks
for a long while before its first token. */
async function seedThinkingPair(page: Page): Promise<void> {
	await page.addInitScript(() => {
		window.localStorage.setItem("ccez-mock-provider", "1");
		window.localStorage.setItem("ccez-mock-first-ms", "30000");
		window.localStorage.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ promptIdleSec: 0 })
		);
		const body = (tag: string) =>
			Array.from({ length: 40 }, (_, i) => `${tag} line ${i}`).join("\n\n");
		const chat = (id: string, createdAt: number, tag: string) => ({
			id,
			createdAt,
			replyLang: null,
			messages: [0, 1, 2, 3].map((i) => ({
				id: `${id}-m${i}`,
				role: i % 2 ? "assistant" : "user",
				content: i % 2 ? body(tag) : `${tag} question ${i}`,
				usage: null,
				error: null
			}))
		});
		window.localStorage.setItem(
			"ccez-llm-chats-v1",
			JSON.stringify([chat("e2e-a", 1, "Alpha"), chat("e2e-b", 2, "Beta")])
		);
	});
}

/** Leaving a thinking chat and coming back: the request is not sent
again, the count shows its true age, the box lands at the bottom
where the reply will appear, and each chat keeps its own unsent
prompt text. */
test("a thinking chat keeps its draft, age, and place across a switch", async ({
	page
}) => {
	await seedThinkingPair(page);
	await page.goto("/");
	await expect(page.locator("article .rendered").first()).toContainText(
		"Alpha question",
		{ timeout: 60_000 }
	);
	const input = page.locator(".ta-input");
	await input.click();
	await page.keyboard.type("hello there");
	await page.keyboard.press("Enter");
	await expect(page.locator(".sending")).toBeVisible();
	await page.keyboard.type("draft for alpha");
	const elapsed = page.locator(".sending-elapsed");
	await expect(elapsed).toHaveText(/· [3-9]s/, { timeout: 10_000 });
	// Away: Beta's prompt is its own (empty), and gets its own draft.
	await page.keyboard.press("ControlOrMeta+Shift+J");
	await expect(page.locator("article .rendered").first()).toContainText(
		"Beta question"
	);
	await expect(input).toHaveValue("");
	await page.keyboard.type("draft for beta");
	await page.waitForTimeout(1200);
	// Back: Alpha's draft, the true age, and the bottom of the thread.
	await page.keyboard.press("ControlOrMeta+Shift+K");
	await expect(page.locator("article .rendered").first()).toContainText(
		"Alpha question"
	);
	await expect(input).toHaveValue("draft for alpha");
	await expect(elapsed).toHaveText(/· ([4-9]|\d\d)s/);
	const gap = await page
		.locator("main .messages")
		.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop);
	expect(gap).toBeLessThan(8);
	// Never resent: one request, one question, one pending reply.
	expect(
		await page.evaluate(
			() =>
				(window as unknown as { __ccezMockStreams?: number }).__ccezMockStreams
		)
	).toBe(1);
	await expect(page.locator("article")).toHaveCount(6);
	// And Beta still has its own.
	await page.keyboard.press("ControlOrMeta+Shift+J");
	await expect(input).toHaveValue("draft for beta");
});
