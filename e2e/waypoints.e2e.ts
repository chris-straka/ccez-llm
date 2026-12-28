import { test, expect } from "./fixtures";
import { seedChat } from "./helpers";

test("keyboard jumps keep the menu item focused and an outside click dismisses the list", async ({
	page
}) => {
	await seedChat(
		page,
		Array.from({ length: 12 }, (_, i) => [
			{ role: "user" as const, content: `Question ${i}` },
			{ role: "assistant" as const, content: `Reply ${i}` }
		]).flat()
	);
	await page.goto("/");
	const toggle = page.locator(".wp-btn");
	await toggle.press("Enter");
	await expect(toggle).toHaveAttribute("aria-expanded", "true");
	const first = page.locator('.wp-menu [role="menuitem"]').first();
	await first.press("Enter");
	await expect(first).toBeFocused();
	await expect(page.locator("#msg-0")).toBeInViewport();
	await expect(first).toHaveAttribute("aria-current", "true");
	await page.locator(".prompt .ta-input").click();
	await expect(page.locator(".wp-menu")).toBeHidden();
});
