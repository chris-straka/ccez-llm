import { test, expect, type Page } from "./fixtures";
import { seedChat } from "./helpers";
import { MOCK_TITLE_MISS, seedMockShell } from "./mock-shell";

/**
 * Learner news mode: on an empty chat, the News button (after a
 * language pick, which on desktop only sets the reply language)
 * trades the welcome text for story cards under the pill rail. The
 * browser preview has no shell transport, so the first strand pins
 * entry, the honest needs-shell state, and the exit — while the
 * mock-shell strand below runs the live feed past needs-shell.
 */
test.beforeEach(async ({ page }) => {
	await seedChat(page, []);
	await page.goto("/");
	await expect(page.locator(".empty-state h1")).toBeVisible({
		timeout: 60_000
	});
});

test("fallback language never shows English headlines", async ({ page }) => {
	await page.locator('.lang-menu button:has-text("Europe")').click();
	const list = page.locator(".lang-list");
	await expect(list).toBeVisible();
	await list.getByRole("menuitem", { name: "Danish" }).click();
	// A desktop pick only sets the language; News opens the panel.
	await page.locator('.study-modes button[aria-label="News"]').click();
	const panel = page.locator(".news-panel");
	await expect(panel).toBeVisible({ timeout: 10_000 });
	// Fallback regions translate; the English note is gone. No
	// shell in the preview: the honest state, not headlines.
	await expect(panel).not.toContainText("headlines in English");
	await expect(panel).toContainText("needs the app shell");
	await panel.getByRole("button", { name: "Close news" }).click();
	await expect(panel).toHaveCount(0);
});

/**
 * Mock-shell strand: the bridge (see mock-shell.ts) feeds the live
 * fetch path a two-story feed, so these pin headlines, headline
 * annotation, and image misses without the app shell. The outer
 * seed already loaded once unmocked; the reload replays both init
 * scripts, mock included, before the app boots.
 */
test.describe("mock shell feed", () => {
	test.beforeEach(async ({ page }) => {
		await seedMockShell(page);
		await page.reload();
		await expect(page.locator(".empty-state h1")).toBeVisible({
			timeout: 60_000
		});
	});

	async function openFrenchNews(page: Page): Promise<void> {
		await page.locator('.lang-menu button:has-text("Europe")').click();
		await page
			.locator(".lang-list")
			.getByRole("menuitem", { name: "French" })
			.click();
		await page.locator('.study-modes button[aria-label="News"]').click();
	}

	test("a picked story moves into the chat with its session choices", async ({
		page
	}) => {
		await openFrenchNews(page);
		const panel = page.locator(".news-panel");
		const cards = panel.locator("button.news-pick");
		await expect(cards).toHaveCount(3);
		// The thumbnail remains a button even when the title is selectable.
		const look = await cards.nth(1).evaluate((el) => {
			const cs = getComputedStyle(el);
			return { cursor: cs.cursor, select: cs.userSelect };
		});
		expect(look).toEqual({ cursor: "pointer", select: "none" });
		await cards.nth(1).click();
		const stage = panel.locator(".news-stage");
		await expect(stage).toBeVisible();
		await expect(stage).toContainText(MOCK_TITLE_MISS);
		await expect(panel.locator("button.news-pick")).toHaveCount(0);
		await expect(stage.getByRole("group", { name: "Level" })).toBeVisible();
		await stage.getByRole("button", { name: "C1" }).click();
		await expect(stage.getByRole("button", { name: "C1" })).toHaveAttribute(
			"aria-pressed",
			"true"
		);
		// Word labels: the session kind picks, Start names it, and
		// both kinds pick a length (its words follow the kind). No
		// "Article ready" line once the fetch lands.
		await expect(
			stage.getByRole("button", { name: "Start conversation" })
		).toBeVisible();
		await expect(stage.getByRole("group", { name: "Length" })).toBeVisible();
		await expect(stage).toContainText("about 250 words");
		await expect(stage).not.toContainText("Article ready");
		await stage.getByRole("button", { name: "Summary", exact: true }).click();
		await expect(stage.getByRole("group", { name: "Length" })).toBeVisible();
		await expect(stage).toContainText("about 200 words");
		await expect(
			stage.getByRole("button", { name: "Start summary" })
		).toBeVisible();
		// Esc takes the story back out; headlines return.
		await page.keyboard.press("Escape");
		await expect(stage).toHaveCount(0);
		await expect(panel.locator("button.news-pick")).toHaveCount(3);
	});

	test("large text switches the card grid to rows with thumbnails beside headlines", async ({
		page
	}) => {
		await page.setViewportSize({ width: 920, height: 700 });
		await openFrenchNews(page);
		const panel = page.locator(".news-panel");
		await expect(
			panel.locator(".news-card .news-headline").nth(1)
		).toBeVisible();
		const layoutAt = (scale: number) =>
			panel.evaluate((el, size) => {
				el.style.setProperty("--font-scale", String(size));
				const cards = el.querySelectorAll(".news-card");
				const first = cards[0]!.getBoundingClientRect();
				const next = cards[1]!.getBoundingClientRect();
				const thumb = cards[0]!
					.querySelector(".news-thumb")!
					.getBoundingClientRect();
				const title = cards[0]!
					.querySelector(".news-headline")!
					.getBoundingClientRect();
				return {
					sideBySide: next.left >= first.right,
					stacked: next.top >= first.bottom,
					thumbnailBesideTitle: thumb.width > 0 && thumb.right <= title.left
				};
			}, scale);
		expect(await layoutAt(1)).toMatchObject({
			sideBySide: true,
			thumbnailBesideTitle: false
		});
		expect(await layoutAt(4)).toMatchObject({
			stacked: true,
			thumbnailBesideTitle: true
		});
	});

	test("walled story resolves through the hidden leg", async ({ page }) => {
		await openFrenchNews(page);
		const panel = page.locator(".news-panel");
		const cards = panel.locator(".news-card");
		await expect(cards).toHaveCount(3);
		// Direct 403s and the reader walls: the hidden browser is
		// the only leg that can picture this card.
		const img = cards.nth(2).locator("img.news-img");
		await expect(img).toBeVisible({ timeout: 10_000 });
		await expect(cards.nth(2).locator(".news-img-fallback")).toHaveCount(0);
	});
});

test.describe("news session tag controls", () => {
	test("a level change restarts the session there; Undo brings the old replies back", async ({
		page
	}) => {
		const opener =
			'🗣️ "Soupçons de peste en Russie" (CNews)\n' +
			"Two named locals open a substantial discussion of the pasted article in French " +
			"at CEFR B2 (Upper intermediate): reactions. Stay in French. [Pasted 3491 chars] ";
		await seedChat(
			page,
			[
				{ role: "user", content: opener },
				{ role: "assistant", content: "Ancienne réponse." },
				{ role: "user", content: "Et alors ?" },
				{ role: "assistant", content: "Deuxième réponse." }
			],
			"fr"
		);
		await page.goto("/");
		const tag = page.locator("article.user .news-launch");
		await expect(tag).toBeVisible({ timeout: 60_000 });
		await tag.getByRole("button", { name: /B2 Upper intermediate/ }).click();
		await tag.getByRole("menuitemradio", { name: /B1/ }).click();
		// Everything below the tag is replaced by a fresh opener.
		await expect(tag).toContainText("B1 Intermediate");
		await expect(page.locator("article")).toHaveCount(2, { timeout: 30_000 });
		await expect(page.locator(".messages")).not.toContainText(
			"Deuxième réponse."
		);
		await expect(page.locator("article.assistant")).toContainText(
			"Mock reply",
			{
				timeout: 30_000
			}
		);
		// Undo puts the old level and replies back.
		await page.locator(".toast").click();
		await expect(page.locator(".messages")).toContainText("Deuxième réponse.");
		await expect(tag).toContainText("B2 Upper intermediate");
		await expect(tag.getByRole("button", { name: /^Article at/ })).toHaveCount(
			0
		);
	});
});
