import { expect, test } from "./fixtures";
import { seedChat, setSettingValue } from "./helpers";

test.beforeEach(async ({ page }) => {
	await seedChat(page, [{ role: "user", content: "hi" }]);
	await page.goto("/");
	await expect(page.locator(".ta-input").first()).toBeVisible({
		timeout: 60_000
	});
	await page.keyboard.press("Meta+,");
	await expect(page.locator(".settings-panel")).not.toHaveClass(/closed/);
});

/** Settings opens on Reading unless the chosen provider lacks a key it
needs: a keyless one (DeepSeek through the site's login, the web
default) lacks nothing. */
test("a keyless provider opens on Reading, a missing key on Model", async ({
	page
}) => {
	const panel = page.locator(".settings-panel");
	const nav = panel.locator(".settings-nav");
	await expect(nav.getByRole("button", { name: "Reading" })).toHaveAttribute(
		"aria-current",
		"true"
	);
	await expect(page.locator("#reading-heading")).toBeInViewport();
	// DeepSeek with a key of its own, and none stored.
	await panel
		.locator(".provider-row")
		.getByRole("radio", { name: "DeepSeek", exact: true })
		.click();
	await page.keyboard.press("Escape");
	await expect(panel).toHaveClass(/closed/);
	await page.keyboard.press("Meta+,");
	await expect(panel).not.toHaveClass(/closed/);
	await expect(nav.getByRole("button", { name: "Model" })).toHaveAttribute(
		"aria-current",
		"true"
	);
	await expect(page.locator("#provider-heading")).toBeInViewport();
});

/** Chat-width slider resizes the column live and persists the value. */
test("chat width slider narrows the column and persists", async ({ page }) => {
	const slider = page.getByRole("slider", { name: "Chat width in rem" });
	await expect(slider).toBeVisible();
	await expect(slider).toHaveAttribute("aria-valuemin", "28");
	await expect(slider).toHaveAttribute("aria-valuemax", "120");
	// The composer pins to min(chat-width, 36rem) while articles ride
	// the raw column var — assert the var, which is what the slider
	// drives (the 46rem default predates both the cap and 36rem).
	const chatVar = () =>
		page.evaluate(() =>
			getComputedStyle(document.querySelector(".app") as Element)
				.getPropertyValue("--chat-width")
				.trim()
		);
	expect(await chatVar()).toBe("36");
	await setSettingValue(page, "Chat width in rem", 32);
	await expect(slider).toHaveAttribute("aria-valuetext", "32 rem");
	expect(await chatVar()).toBe("32");
	// Persisted to storage (the seeded init script rewrites settings on
	// every navigation, so reload-round-trip is covered by the unit
	// test's loadSettings clamp instead).
	await expect
		.poll(() =>
			page.evaluate(() => window.localStorage.getItem("ccez-llm-settings-v1"))
		)
		.toContain('"chatWidth":32');
});
