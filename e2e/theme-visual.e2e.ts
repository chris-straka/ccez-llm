import { expect, test } from "./fixtures";
import { seedChat } from "./helpers";

test("message list scrolls inside its pane", async ({ page }) => {
	const msgs = Array.from({ length: 30 }, (_, i) => ({
		role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
		content: `filler message number ${i} with enough words to wrap onto a second line`
	}));
	await seedChat(page, msgs);
	await page.goto("/");
	await expect(page.locator(".ta-input").first()).toBeVisible({
		timeout: 60_000
	});
	const sizes = await page.evaluate(() => {
		const list = document.querySelector(".messages");
		const root = document.scrollingElement;
		if (!(list instanceof HTMLElement) || !root) return null;
		return {
			heightDelta: Math.abs(
				document.querySelector(".app")!.getBoundingClientRect().height -
					window.innerHeight
			),
			pageOverflow: root.scrollWidth - root.clientWidth,
			listClient: list.clientHeight,
			listScroll: list.scrollHeight,
			pageScrollable: root.scrollHeight - root.clientHeight
		};
	});
	if (!sizes) throw new Error("messages pane missing");
	expect(sizes.heightDelta).toBeLessThanOrEqual(2);
	expect(sizes.pageOverflow).toBeLessThanOrEqual(1);
	expect(sizes.listScroll).toBeGreaterThan(sizes.listClient);
	expect(sizes.pageScrollable).toBeLessThanOrEqual(1);
});

/** The Appearance swatch repaints own messages live (boots light). */
test("my message color swatch repaints own messages", async ({ page }) => {
	await seedChat(page, [{ role: "user", content: "ink me" }]);
	await page.goto("/");
	await expect(page.locator(".ta-input").first()).toBeVisible({
		timeout: 60_000
	});
	await page.keyboard.press("Meta+,");
	await page
		.locator('.settings-panel [aria-label="My msg color"]')
		.getByRole("radio", { name: "Blue" })
		.click();
	await expect(page.locator("article.user .bubble").first()).toHaveCSS(
		"color",
		"rgb(29, 78, 216)"
	);
});

/** The scheme picker: a Light | Dark | System toggle over four style
tiles per side. Pinned, one side's tiles show; following the system,
both rows show and each tile sets its side's style without leaving
System. Playwright emulates a light OS. */
test("scheme toggle and style tiles", async ({ page }) => {
	await seedChat(page, [{ role: "user", content: "hi" }]);
	await page.goto("/");
	await expect(page.locator(".ta-input").first()).toBeVisible({
		timeout: 60_000
	});
	await page.keyboard.press("Meta+,");
	const panel = page.locator(".settings-panel");
	await expect(panel).not.toHaveClass(/closed/);
	const html = page.locator("html");
	const app = page.locator(".app");
	const sideBtn = (name: string) =>
		panel.getByRole("radio", { name, exact: true });
	const tile = (name: string) =>
		panel.locator(`.theme-tile[data-tile="${name}"]`);
	// Default: following a light OS, both rows show, Paper and Graphite.
	await expect(sideBtn("System")).toHaveAttribute("aria-checked", "true");
	await expect(tile("light-paper")).toHaveAttribute("aria-pressed", "true");
	await expect(tile("dark-graphite")).toHaveAttribute("aria-pressed", "true");
	// A dark tile sets the dark style without switching the theme.
	await tile("dark-ink").click();
	await expect(html).toHaveAttribute("data-dark-style", "ink");
	await expect(html).toHaveAttribute("data-theme", "light");
	await expect(sideBtn("System")).toHaveAttribute("aria-checked", "true");
	// Light styles apply live on the light side.
	await tile("light-sepia").click();
	await expect(html).toHaveAttribute("data-light-style", "sepia");
	await expect(app).toHaveCSS("background-color", "rgb(246, 238, 219)");
	await expect(app).toHaveCSS("color", "rgb(58, 46, 33)");
	// Pinned: the toggle switches the theme and shows only that side.
	await sideBtn("Dark").click();
	await expect(html).toHaveAttribute("data-theme", "dark");
	await expect(tile("light-paper")).toHaveCount(0);
	await expect(app).toHaveCSS("background-color", "rgb(0, 0, 0)");
	await expect(app).toHaveCSS("color", "rgb(230, 228, 223)");
	await tile("dark-contrast").click();
	await expect(app).toHaveCSS("color", "rgb(255, 255, 255)");
	await sideBtn("Light").click();
	await expect(html).toHaveAttribute("data-theme", "light");
	await tile("light-contrast").click();
	await expect(html).toHaveAttribute("data-theme", "light");
	await expect(app).toHaveCSS("color", "rgb(0, 0, 0)");
});
