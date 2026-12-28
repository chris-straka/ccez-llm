import { expect, test, type Page } from "./fixtures";
import { seedChat } from "./helpers";
import { emitShellEvent, seedMockShell } from "./mock-shell";

const question = "Où est la gare ?";
const transcript = (page: Page, text: string, final = true) =>
	emitShellEvent(page, "dictate-result", { transcript: text, final });

async function listen(page: Page) {
	await seedMockShell(page);
	await seedChat(page, []);
	await page.goto("/");
	const mic = page.locator(".prompt-tools .mic-btn");
	const prompt = page.locator(".prompt .ta-input");
	await expect(mic).toBeVisible({ timeout: 60_000 });
	await mic.click();
	await expect(mic).toHaveAttribute("aria-pressed", "true");
	return { mic, prompt, messages: page.locator("article.user") };
}

test.describe("Android chat mic", () => {
	test.use({
		hasTouch: true,
		userAgent:
			"Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36",
		viewport: { width: 412, height: 915 }
	});

	test("sends one final result without opening the keyboard or re-listening", async ({
		page
	}) => {
		const { mic, prompt, messages } = await listen(page);
		await expect(mic).toHaveAccessibleName("Cancel");
		await transcript(page, "Où est", false);
		await expect(messages).toHaveCount(0);
		await expect(prompt).toHaveValue("");
		await transcript(page, question);
		await transcript(page, question);
		await expect(messages.locator(".rendered")).toHaveText(question);
		await expect(page.locator("article.assistant .rendered")).toContainText(
			"Mock reply"
		);
		await expect(messages).toHaveCount(1);
		await expect(prompt).toHaveValue("");
		await expect(prompt).not.toBeFocused();
		await expect(mic).toHaveAttribute("aria-pressed", "false");
		await expect(page.locator(".converse-btn")).toHaveAttribute(
			"aria-pressed",
			"false"
		);
	});

	test("cancel and silence leave the prompt alone", async ({ page }) => {
		const { mic, prompt, messages } = await listen(page);
		await mic.click();
		await transcript(page, question);
		await expect(prompt).toHaveValue("");
		await mic.click();
		await expect(mic).toHaveAttribute("aria-pressed", "true");
		await transcript(page, "  ");
		await expect(mic).toHaveAttribute("aria-pressed", "false");
		await expect(messages).toHaveCount(0);
		await expect(prompt).toHaveValue("");
	});

	test("an edit during speech keeps both parts in a draft", async ({
		page
	}) => {
		const { prompt, messages, mic } = await listen(page);
		await prompt.fill("Bonjour.");
		await transcript(page, question);
		await expect(prompt).toHaveValue("Bonjour. " + question);
		await expect(messages).toHaveCount(0);
		await mic.click();
		await expect(mic).toHaveAttribute("aria-pressed", "true");
		await transcript(page, "Merci.");
		await expect(messages.locator(".rendered")).toHaveText(
			"Bonjour. " + question + " Merci."
		);
	});

	test("starting a different chat abandons the capture", async ({ page }) => {
		const { mic, prompt, messages } = await listen(page);
		await emitShellEvent(page, "menu-action", "new-chat");
		await expect(mic).toHaveAttribute("aria-pressed", "false");
		await transcript(page, question);
		await expect(prompt).toHaveValue("");
		await expect(messages).toHaveCount(0);
	});
});

test("desktop dictation still inserts an editable draft", async ({ page }) => {
	const { mic, prompt, messages } = await listen(page);
	await transcript(page, question);
	await expect(mic).toHaveAttribute("aria-pressed", "false");
	await expect(prompt).toHaveValue(question + " ");
	await expect(messages).toHaveCount(0);
});
