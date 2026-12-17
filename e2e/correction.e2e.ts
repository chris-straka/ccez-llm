import { test, expect } from "./fixtures";
import { seedChat } from "./helpers";

const REPLY_WITH_BLOCK =
	"Bien sûr !\n\n```correction\nJe vais au grand parc\n```";

test("correction mode diffs under the user message and hides the block", async ({
	page
}) => {
	await seedChat(page, [], "fr");
	await page.addInitScript((reply: string) => {
		localStorage.setItem("ccez-mock-word-ms", "10");
		localStorage.setItem("ccez-mock-reply", reply);
	}, REPLY_WITH_BLOCK);
	await page.goto("/");
	await expect(page.locator(".hero")).toBeVisible({ timeout: 60_000 });
	// The toggle shows beside the reply-language pill, default off.
	const toggle = page.locator(".prompt-tools .correct-btn");
	await expect(toggle).toBeVisible();
	await expect(toggle).toHaveAttribute("aria-pressed", "false");
	// Named in words on desktop: a bare pencil read as a mystery.
	await expect(toggle).toHaveText("Correct");
	await toggle.click();
	await expect(toggle).toHaveAttribute("aria-pressed", "true");
	await expect(toggle).toHaveText("Correcting");
	await page.locator(".ta-input").click();
	await page.keyboard.type("Je vais au le parc");
	await page.keyboard.press("Enter");
	// The assistant body renders without the fenced block.
	const assistant = page.locator("article.assistant .rendered");
	await expect(assistant).toContainText("Bien sûr", { timeout: 15_000 });
	await expect(assistant).not.toContainText("```correction");
	await expect(assistant).not.toContainText("Je vais au grand parc");
	// The user's message carries the diff: "le" struck, "grand" added.
	const diff = page.locator("article.user .correction");
	await expect(diff).toHaveText("Je vais au le grand parc", {
		timeout: 15_000
	});
	await expect(diff.locator(".corr-del")).toHaveText("le ");
	await expect(diff.locator(".corr-ins")).toHaveText("grand ");
	// The corrected word annotates like any text: menu, box, filing.
	await diff.locator(".corr-ins").dblclick();
	await expect(page.locator(".sel-menu")).toBeVisible();
	await page.locator('.sel-menu button:has-text("Annotate")').click();
	await expect(page.locator(".ann-pop")).toBeVisible({ timeout: 10_000 });
	await page.keyboard.type("why grand?");
	await page.keyboard.press("Enter");
	await expect(page.locator(".ann-pop")).toBeHidden({ timeout: 10_000 });
	// Its badge shows on the corrected word: the message never says
	// "grand" (owner, 2026-11-05: the note filed, its marker nowhere).
	await expect(diff.locator(".corr-ins [data-ann-badge]")).toBeVisible({
		timeout: 10_000
	});
	await expect(diff.locator(".corr-del [data-ann-badge]")).toHaveCount(0);
	await page.screenshot({
		path: "test-results/correction-badge.png",
		clip: (await page.locator("article.user").boundingBox()) ?? undefined
	});
});

test("correction toggle hides without a reply language", async ({ page }) => {
	await seedChat(page, [{ role: "assistant", content: "alpha beta" }]);
	await page.goto("/");
	await expect(page.locator("article.assistant .rendered")).toBeVisible({
		timeout: 60_000
	});
	await expect(page.locator(".prompt-tools .correct-btn")).toHaveCount(0);
});

// Owner, 2026-10-25: picking a language (⌘1 in the shell, a flag here: the same setReplyLang) starts correcting; Settings can turn that default off.
for (const [on, pressed] of [
	[undefined, "true"],
	[false, "false"]
] as const) {
	test(`picking a language: Correct ${pressed === "true" ? "on by default" : "stays off with the default off"}`, async ({
		page
	}) => {
		await seedChat(
			page,
			[],
			null,
			on === undefined ? {} : { correctByDefault: on }
		);
		await page.goto("/");
		await expect(page.locator(".ta-input").first()).toBeVisible({
			timeout: 60_000
		});
		await expect(page.locator(".prompt-tools .correct-btn")).toHaveCount(0);
		await page.locator('.lang-menu button:has-text("Europe")').click();
		await page
			.locator('.lang-list [role="menuitem"]', { hasText: "French" })
			.click();
		const toggle = page.locator(".prompt-tools .correct-btn");
		await expect(toggle).toBeVisible();
		await expect(toggle).toHaveAttribute("aria-pressed", pressed);
	});
}

test("with Correct off, a background grammar check shapes a later French chat after reload", async ({
	page
}) => {
	await seedChat(page, [], "fr", {
		aiTitles: false,
		activeProviderId: "deepseek",
		providers: {
			deepseek: {
				baseUrl: "https://api.deepseek.com",
				apiKey: "sk-e2e-test",
				model: "deepseek-flash",
				models: []
			}
		}
	});
	await page.addInitScript(() => localStorage.removeItem("ccez-mock-provider"));
	const turns: string[][] = [];
	const checks: string[][] = [];
	const pattern = "subjunctive after bien que";
	const quote = "Bien que je suis";
	const question = quote + " malade, je travaille.";
	await page.route("https://api.deepseek.com/**", async (route) => {
		if (route.request().method() !== "POST")
			return route.fulfill({ json: { data: [] } });
		const req = route.request().postDataJSON() as {
			stream: boolean;
			messages: { content: string }[];
		};
		const texts = req.messages.map((m) => m.content);
		// Short words keep automatic word-card lookups out of the request count.
		if (req.stream) {
			turns.push(texts);
			return route.fulfill({
				contentType: "text/event-stream",
				body: 'data: {"choices":[{"delta":{"content":"Prends soin de toi !"}}]}\n\ndata: [DONE]\n\n'
			});
		}
		checks.push(texts);
		const content = texts[0]?.startsWith("Proofread")
			? "Bien que je sois malade, je travaille."
			: JSON.stringify({
					language: "fr",
					id: 0,
					pattern,
					quote,
					fix: "Bien que je sois"
				});
		return route.fulfill({ json: { choices: [{ message: { content } }] } });
	});
	await page.goto("/");
	await expect(page.locator(".prompt-tools .correct-btn")).toHaveAttribute(
		"aria-pressed",
		"false"
	);
	await page.locator(".ta-input").click();
	await page.keyboard.type(question);
	await page.keyboard.press("Enter");
	await expect(page.locator("article.assistant .rendered")).toHaveText(
		"Prends soin de toi !"
	);
	await expect
		.poll(() =>
			page.evaluate(() => localStorage.getItem("ccez-llm-grammar-v2"))
		)
		.toContain(pattern);
	expect(checks[0]).toHaveLength(2);
	expect(checks[0]?.[1]).toBe(question);
	// The seed opens a fresh empty chat each load. Only the pattern survives.
	await page.reload();
	await page.locator(".ta-input").click();
	await page.keyboard.type("How do clouds form?");
	await page.keyboard.press("Enter");
	await expect(page.locator("article.assistant .rendered")).toHaveText(
		"Prends soin de toi !"
	);
	expect(turns[1]?.join(" ")).toContain(pattern);
	expect(turns[1]?.join(" ")).not.toContain(quote);
	await expect.poll(() => checks.length).toBe(3);
	expect(checks[2]?.[0]).toContain("Inspect the assistant");
	expect(checks[2]?.[1]).toBe("Prends soin de toi !");
	expect(checks[1]?.[0]).not.toContain(pattern);
});
