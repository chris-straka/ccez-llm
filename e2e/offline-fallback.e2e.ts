import { expect, test } from "./fixtures";
import { pinLinuxPlatform, seedChat } from "./helpers";

async function activeProviderId(
	page: import("@playwright/test").Page
): Promise<string> {
	return page.evaluate(() => {
		const raw = window.localStorage.getItem("ccez-llm-settings-v1");
		if (!raw) throw new Error("no settings saved");
		return (JSON.parse(raw) as { activeProviderId: string }).activeProviderId;
	});
}

/** Dropping offline parks a cloud provider on the on-device fallback for
the session only: disk keeps the user's provider, so a reload while
offline can't strand them there, and reconnecting restores it. */
test("offline parks on-device for the session and online restores", async ({
	page,
	context
}) => {
	await pinLinuxPlatform(page);
	await seedChat(page, [{ role: "user", content: "hi" }]);
	await page.addInitScript(() =>
		window.localStorage.removeItem("ccez-mock-provider")
	);
	await page.goto("/");
	await expect(page.locator(".ta-input").first()).toBeVisible({
		timeout: 60_000
	});
	expect(await activeProviderId(page)).toBe("deepseek-login");
	await context.setOffline(true);
	// Parked: a send meets the on-device gate, not a network error.
	await page.locator(".ta-input").first().click();
	await page.keyboard.type("hello");
	await page.keyboard.press("Enter");
	await expect(page.getByText("On-device chat isn't available")).toBeVisible();
	expect(await activeProviderId(page)).toBe("deepseek-login");
	await context.setOffline(false);
	await expect
		.poll(() => activeProviderId(page), { timeout: 10_000 })
		.toBe("deepseek-login");
});
