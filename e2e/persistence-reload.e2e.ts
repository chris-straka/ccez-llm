import { expect, test } from "./fixtures";
import { toggleSidebar } from "./helpers";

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

test("two tabs can save a new chat and rename the original without losing either", async ({
	page,
	context,
	pageErrors
}) => {
	await page.addInitScript(() => {
		localStorage.setItem("ccez-mock-provider", "1");
		if (!localStorage.getItem("ccez-llm-chats-v1"))
			localStorage.setItem(
				"ccez-llm-chats-v1",
				JSON.stringify([{ id: "original", title: "Shared", messages: [] }])
			);
	});
	await page.goto("/");
	await expect(page.locator(".hero")).toBeVisible();
	const other = await context.newPage();
	other.on("pageerror", (err) => pageErrors.push(err.message));
	await other.goto("/");
	await expect(other.locator(".hero")).toBeVisible();
	await toggleSidebar(page);
	await page.getByRole("button", { name: "New chat", exact: true }).click();
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					JSON.parse(
						localStorage.getItem("ccez-llm-chats-v1") ?? "[]"
					) as unknown[]
			)
		)
		.toHaveLength(2);
	await toggleSidebar(other);
	const row = other.locator("aside ul li").first();
	await row.hover();
	await row.getByRole("button", { name: "Rename chat" }).click();
	const field = other.getByLabel("Chat name");
	await field.fill("Renamed");
	await field.press("Enter");
	await expect
		.poll(() => other.evaluate(() => localStorage.getItem("ccez-llm-chats-v1")))
		.toContain("Renamed");
	await other.close();
	await page.reload();
	await expect(page.locator(".hero")).toBeVisible();
	await toggleSidebar(page);
	await expect(page.locator("button.side-chat")).toHaveCount(2);
	await expect(page.locator("button.side-chat").first()).toContainText(
		"Renamed"
	);
});

test("a later question cannot take the first tab's slow reply", async ({
	page,
	context,
	pageErrors
}) => {
	const archive = "ccez-llm-chats-v1";
	await page.addInitScript((key) => {
		localStorage.setItem("ccez-mock-provider", "1");
		if (!localStorage.getItem(key)) {
			localStorage.setItem(
				key,
				JSON.stringify([{ id: "shared", title: "Shared", messages: [] }])
			);
		}
	}, archive);
	// Both tabs share the clock. Hold the first request at the provider
	// while the second tab sends and finishes an entire turn.
	await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
	await page.clock.pauseAt(new Date("2026-01-01T00:01:00Z"));
	await page.goto("/");
	await expect(page.locator(".hero")).toBeVisible();
	const other = await context.newPage();
	other.on("pageerror", (err) => pageErrors.push(err.message));
	await other.goto("/");
	await expect(other.locator(".hero")).toBeVisible();
	const stored = () =>
		page.evaluate((key) => localStorage.getItem(key), archive);
	const started = () =>
		(window as unknown as { __ccezMockStreams?: number }).__ccezMockStreams;
	await page.evaluate(() => localStorage.setItem("ccez-mock-first-ms", "2000"));
	const first = page.locator(".prompt .ta-input");
	await first.fill("First question");
	await first.press("Enter");
	await expect.poll(stored).toContain("First question");
	await expect.poll(() => page.evaluate(started)).toBe(1);
	await page.evaluate(() => localStorage.removeItem("ccez-mock-first-ms"));
	const second = other.locator(".prompt .ta-input");
	await second.fill("Second question");
	await second.press("Enter");
	await expect.poll(() => other.evaluate(started)).toBe(1);
	await page.clock.runFor(1000);
	await expect.poll(stored).toContain("Mock reply to: Second question");
	expect(await stored()).not.toContain("Mock reply to: First question");
	await page.clock.runFor(2000);
	await expect.poll(stored).toContain("Mock reply to: First question");
	await other.reload();
	await expect(other.locator("article .rendered")).toHaveText([
		"First question",
		"Mock reply to: First question",
		"Second question",
		"Mock reply to: Second question"
	]);
	await other.close();
});
