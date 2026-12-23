import { expect, test } from "./fixtures";

const SETTINGS_KEY = "ccez-llm-settings-v1";

test("sent messages persist across a reload", async ({ page }) => {
	await page.addInitScript(() => {
		window.localStorage.setItem("ccez-mock-provider", "1");
	});
	await page.goto("/");
	await expect(page.locator(".hero")).toBeVisible({ timeout: 60_000 });
	await page.locator(".ta-input").click();
	await page.keyboard.type("a message that must survive reload");
	await page.keyboard.press("Enter");
	// Gate on completion, not first tokens: the finished reply persists
	// in the stream's `finally`, so reloading on partial text would only
	// prove the user message survived.
	await expect(page.locator("article.assistant .rendered")).toHaveText(
		"Mock reply to: a message that must survive reload",
		{ timeout: 15_000 }
	);
	await expect(page.locator(".sending")).toHaveCount(0);
	// The mock flag is an init script (test-only); the messages below are
	// the app's own persisted state, reloaded with no seeding.
	await page.reload();
	await expect(page.locator("article.user .rendered").first()).toContainText(
		"a message that must survive reload",
		{ timeout: 60_000 }
	);
	await expect(
		page.locator("article.assistant .rendered").first()
	).toContainText("Mock reply to: a message that must survive reload");
	await expect(page.locator("article")).toHaveCount(2);
});

/** A change made just before the app goes away (quit, swipe-away)
saves at once instead of dying in the save debounce. */
test("a settings change saves as the page hides", async ({ page }) => {
	await page.goto("/");
	await expect(page.locator(".ta-input").first()).toBeVisible({
		timeout: 60_000
	});
	await page.keyboard.press("Meta+,");
	const panel = page.locator(".settings-panel");
	await expect(panel).not.toHaveClass(/closed/);
	await panel.getByRole("radio", { name: "Dark", exact: true }).click();
	// Hidden inside the 400ms debounce, read back in the same task.
	const saved = await page.evaluate((key) => {
		window.dispatchEvent(new PageTransitionEvent("pagehide"));
		return new Promise<string | null>((resolve) =>
			queueMicrotask(() =>
				queueMicrotask(() =>
					setTimeout(() => {
						const raw = window.localStorage.getItem(key);
						resolve(
							raw
								? ((JSON.parse(raw) as { theme?: string }).theme ?? null)
								: null
						);
					}, 50)
				)
			)
		);
	}, SETTINGS_KEY);
	expect(saved).toBe("dark");
});
