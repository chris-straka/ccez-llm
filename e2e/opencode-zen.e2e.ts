import { expect, test } from "./fixtures";
import { seedChat } from "./helpers";
import { seedMockShell } from "./mock-shell";

test.describe("Android shell", () => {
	test.use({
		userAgent:
			"Mozilla/5.0 (Linux; Android 16; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
		viewport: { width: 412, height: 915 }
	});

	test("sends from Rust there, so no app-only note", async ({ page }) => {
		await seedMockShell(page);
		await seedChat(page, []);
		await page.goto("/");
		await expect(page.locator(".ta-input").first()).toBeVisible({
			timeout: 60_000
		});
		// Phones open settings with a mid-screen swipe from right to left.
		await page.evaluate(() => {
			const touch = (x: number) =>
				new Touch({
					identifier: 3,
					target: document.body,
					clientX: x,
					clientY: 500
				});
			window.dispatchEvent(
				new TouchEvent("touchstart", {
					bubbles: true,
					cancelable: true,
					touches: [touch(408)]
				})
			);
			window.dispatchEvent(
				new TouchEvent("touchend", {
					bubbles: true,
					cancelable: true,
					touches: [],
					changedTouches: [touch(150)]
				})
			);
		});
		const panel = page.locator(".settings-panel");
		await expect(panel).not.toHaveClass(/closed/);
		await panel
			.locator('[role="radiogroup"][aria-label="Active provider"] button', {
				hasText: "OpenCode Zen"
			})
			.click();
		await expect(panel.locator("#model-list option")).toHaveCount(4);
		await expect(panel.getByText("Free model")).toBeVisible();
		await expect(
			panel.getByText("works in the Android app for now")
		).toHaveCount(0);
	});
});
