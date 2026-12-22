import { test, expect, type Page } from "./fixtures";
import { dragQuote, quoteRect, seedChat } from "./helpers";
import { MOCK_TITLE_IMG, seedMockShell } from "./mock-shell";

/**
 * Asking about one headline word without reading the article: hover
 * a word on a news card and press A. The word files against the
 * story (badge on the card) and the story never opens. Runs in
 * WebKit too: the Mac shell's caret lookup is the one that matters.
 */
test.beforeEach(async ({ page }) => {
	await seedChat(page, []);
	await page.goto("/");
	await expect(page.locator(".empty-state h1")).toBeVisible({
		timeout: 60_000
	});
	await seedMockShell(page);
	await page.reload();
	await expect(page.locator(".empty-state h1")).toBeVisible({
		timeout: 60_000
	});
	await page.locator('.lang-menu button:has-text("Europe")').click();
	await page
		.locator(".lang-list")
		.getByRole("menuitem", { name: "French" })
		.click();
	await page.locator('.study-modes button[aria-label="News"]').click();
});

async function settledNews(page: Page) {
	const panel = page.locator(".news-panel");
	await expect
		.poll(() =>
			panel.evaluate(
				(el) =>
					el
						.getAnimations({ subtree: true })
						.filter((a) => a.playState === "running").length
			)
		)
		.toBe(0);
}

test("dragging a grid headline copies just the selection and keeps the story closed", async ({
	page
}) => {
	await expect(page.locator(".news-card-title")).toHaveCount(3);
	await settledNews(page);
	await page.evaluate(() => {
		Object.defineProperty(navigator, "clipboard", {
			value: {
				writeText: async (text: string) => {
					document.body.dataset.copied = text;
				}
			}
		});
	});
	await dragQuote(page, 0, "Eiffel sparr", ".news-card-title");
	await expect
		.poll(() => page.evaluate(() => window.getSelection()?.toString()))
		.toBe("Eiffel sparr");
	const menu = page.locator(".sel-menu");
	await expect(menu.getByRole("button", { name: "Annotate" })).toBeVisible();
	await menu.getByRole("button", { name: "Copy selection" }).click();
	await expect(page.locator("body")).toHaveAttribute(
		"data-copied",
		"Eiffel sparr"
	);
	await expect(page.locator(".news-stage")).toHaveCount(0);
});

test("double-click selects a grid word, single-click still opens the story", async ({
	page
}) => {
	await expect(page.locator(".news-card-title")).toHaveCount(3);
	await settledNews(page);
	const box = await quoteRect(page, 0, "Eiffel", ".news-card-title");
	await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
	await expect(page.locator(".sel-menu")).toBeVisible();
	expect(
		await page.evaluate(() => window.getSelection()?.toString().trim())
	).toBe("Eiffel");
	await page.keyboard.press("Escape");
	await page.locator(".news-card-title").first().click();
	await expect(page.locator(".news-stage")).toContainText(MOCK_TITLE_IMG);
});

test("a session headline accepts notes and shows the same badge back in the grid", async ({
	page
}) => {
	await page.getByRole("button", { name: MOCK_TITLE_IMG }).press("Enter");
	const stage = page.locator(".news-stage");
	await expect(stage).toContainText(MOCK_TITLE_IMG);
	await settledNews(page);
	await dragQuote(page, 0, MOCK_TITLE_IMG, ".stage-text .news-headline");
	await expect
		.poll(() => page.evaluate(() => window.getSelection()?.toString()))
		.toBe(MOCK_TITLE_IMG);
	const menu = page.locator(".sel-menu");
	await expect(
		menu.getByRole("button", { name: "Copy selection" })
	).toBeVisible();
	await menu.getByRole("button", { name: "Annotate" }).click();
	const note = page.locator(".ann-pop textarea");
	await expect(note).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(note).toHaveCount(0);
	await expect(stage).toBeVisible();
	await dragQuote(page, 0, "sparrows learn", ".stage-text .news-headline");
	await expect(menu).toBeVisible();
	await page.keyboard.press("a");
	const badge = stage.locator("[data-ann-badge]");
	await expect(badge).toBeVisible();
	const id = await badge.getAttribute("data-ann-badge");
	await expect
		.poll(() =>
			page.evaluate(() => localStorage.getItem("ccez-llm-annotations-v1"))
		)
		.toContain('"quote":"sparrows learn"');
	await stage.getByRole("button", { name: "Back to headlines" }).click();
	await expect(
		page.locator(".news-card").first().locator("[data-ann-badge]")
	).toHaveAttribute("data-ann-badge", id!);
});

test("hovering a headline word and pressing A asks about it in the grid", async ({
	page
}) => {
	const panel = page.locator(".news-panel");
	const cards = panel.locator(".news-card");
	await expect(cards).toHaveCount(3);
	await settledNews(page);
	// Mid-word caret rect of "sparrows" so the pointer sits on a
	// glyph, not a gap.
	const pt = await cards.nth(0).evaluate((card) => {
		const title = card.querySelector(".news-card-title");
		const node = title?.firstChild;
		if (!node) return null;
		const i = (node.textContent ?? "").indexOf("sparrows");
		const r = document.createRange();
		r.setStart(node, i + 2);
		r.setEnd(node, i + 3);
		const rect = r.getBoundingClientRect();
		return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
	});
	if (!pt) throw new Error("headline has no text");
	await page.mouse.move(pt.x, pt.y);
	await page.keyboard.press("a");
	// The word files on its own card; the story never opens.
	const badge = cards.nth(0).locator("button.ccez-ann-badge");
	await expect(badge).toHaveCount(1, { timeout: 10_000 });
	await expect(panel.locator(".news-stage")).toHaveCount(0);
	await expect(cards).toHaveCount(3);
	// Filed against the story, not a message, on the hovered word.
	// The mock shell turns the mock provider off, so the answer
	// itself never lands here.
	await expect
		.poll(() =>
			page.evaluate(() => {
				const raw = localStorage.getItem("ccez-llm-annotations-v1") ?? "";
				return raw.includes('"quote":"sparrows"') && raw.includes('"story"');
			})
		)
		.toBe(true);
	await cards.nth(0).screenshot({
		path: test.info().outputPath("headline-badge.png")
	});
	// A press on the badge never opens the story either.
	await badge.click();
	await expect(panel.locator(".news-stage")).toHaveCount(0);
});
