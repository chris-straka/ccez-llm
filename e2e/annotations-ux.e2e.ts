import { expect, test } from "./fixtures";
import { seedChat } from "./helpers";

test("review dock respects its width cap at 200% type", async ({ page }) => {
	const sentence =
		"Kyoto is an old capital with many temples near the riverbank.";
	await seedChat(page, [
		{ role: "assistant", content: sentence },
		{ role: "assistant", content: sentence },
		{ role: "assistant", content: sentence }
	]);
	await page.addInitScript(() => {
		const raw = window.localStorage.getItem("ccez-llm-settings-v1");
		const prev = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
		window.localStorage.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ ...prev, fontScale: 2 })
		);
		// A waiting badge opens the dock; a ready one opens its card.
		window.localStorage.setItem("ccez-mock-chat-ms", "60000");
	});
	await page.goto("/");
	// The middle message: badges at either chrome edge take no hits.
	const body = page.locator("article.assistant .rendered").nth(1);
	await expect(body).toBeVisible({ timeout: 60_000 });
	const box = await body.boundingBox();
	if (!box) throw new Error("message has no box");
	const y = box.y + box.height / 2;
	await page.mouse.click(box.x + 10, y);
	await page.mouse.move(box.x + box.width - 2, y);
	await page.mouse.down();
	await page.evaluate(() => {
		const text = document.querySelectorAll("article.assistant .rendered p")[1]
			?.firstChild;
		if (!(text instanceof Text)) throw new Error("no message text");
		window.getSelection()?.setBaseAndExtent(text, 0, text, 5);
	});
	await page.mouse.up();
	await expect(page.locator(".sel-menu")).toBeVisible();
	await page.locator('.sel-menu button:has-text("Annotate")').click();
	const pop = page.locator(".ann-pop");
	await expect(pop).toBeVisible();
	// The create box is the fixed 19rem fresh pill; file a note and
	// open the dock to measure it (filed notes never open edit
	// cards anymore — the dock is the overlay that must cap).
	await pop.locator("textarea").fill("riverbank note");
	await page.keyboard.press("Enter");
	await expect(page.locator("button.ccez-ann-badge")).toHaveCount(1);
	await expect(pop).toHaveCount(0, { timeout: 5_000 });
	// A waiting badge opens the dock on its row (a ready answer
	// opens its card instead): keyboard-activate it.
	await expect(page.locator("button.ccez-ann-badge.ans-waiting")).toHaveCount(
		1,
		{ timeout: 30_000 }
	);
	await page.locator("button.ccez-ann-badge").nth(0).focus();
	await page.keyboard.press("Enter");
	const card = page.locator(".ann-wrap .review");
	await expect(card).toHaveCSS("opacity", "1");
	// Content-sized up to its cap: 30rem (480px) plus borders.
	const width = await card.evaluate((el) => el.getBoundingClientRect().width);
	expect(width).toBeLessThanOrEqual(482);
	expect(width).toBeGreaterThan(200);
});

test("creation pill grows without moving its text, wraps, and holds width on deletion", async ({
	page
}) => {
	await page.setViewportSize({ width: 1600, height: 1000 });
	await seedChat(page, [
		{
			role: "assistant",
			content: "Au lendemain de la fusillade survenue lundi matin."
		}
	]);
	await page.goto("/");
	const para = page.locator("article.assistant .rendered p").first();
	await expect(para).toBeVisible();
	await para.dblclick({ position: { x: 10, y: 10 } });
	await page.locator('.sel-menu button:has-text("Annotate")').click();
	const pop = page.locator(".ann-pop.fresh");
	const field = pop.locator("textarea");
	await expect(field).toBeFocused();
	const start = await pop.boundingBox();
	if (!start) throw new Error("missing creation pill");
	await field.fill(
		"Does this mean the next day or the day after the event? I want to understand the difference in this sentence."
	);
	await expect
		.poll(async () => (await pop.boundingBox())?.width ?? 0)
		.toBeGreaterThan(start.width);
	await expect(pop).toHaveClass(/tall/);
	const grown = await pop.boundingBox();
	if (!grown) throw new Error("missing grown pill");
	expect(grown.x).toBeCloseTo(start.x, 0);
	expect(grown.height).toBeGreaterThan(start.height);
	await field.fill("Next day?");
	await expect(pop).not.toHaveClass(/tall/);
	expect((await pop.boundingBox())?.width).toBeCloseTo(grown.width, 0);
	await page.screenshot({ path: ".screenshots/annotation-growth.png" });
	await field.fill("x".repeat(400));
	expect(
		(await pop.boundingBox())!.x + (await pop.boundingBox())!.width
	).toBeLessThanOrEqual(1592);
	await page.setViewportSize({ width: 320, height: 800 });
	await expect
		.poll(async () => (await pop.boundingBox())?.width ?? 0)
		.toBeLessThanOrEqual(304);
	const narrow = await pop.boundingBox();
	if (!narrow) throw new Error("missing narrow pill");
	expect(narrow.x).toBeGreaterThanOrEqual(8);
	expect(narrow.x + narrow.width).toBeLessThanOrEqual(312);
	await page.keyboard.press("Escape");
	await expect(pop).toHaveCount(0);
});

test("annotations-only messages render as an em-dash with the count pill above", async ({
	page
}) => {
	await seedChat(page, [
		{ role: "user", content: 'Annotated selections:\n1. "Kyoto" — ?' }
	]);
	await page.goto("/");
	const user = page.locator("article.user").first();
	await expect(user).toBeVisible({ timeout: 60_000 });
	// Body collapses to one em-dash at the normal message text size.
	const bodyText = await user.locator(".rendered").innerText();
	expect(bodyText.trim()).toBe("—");
	const sizes = await page.evaluate(() => {
		const em = document
			.querySelector("article.user .rendered")
			?.getBoundingClientRect();
		const pill = document
			.querySelector("article.user .ann-refs-pill")
			?.getBoundingClientRect();
		const base = getComputedStyle(
			document.querySelector("article.user .rendered")!
		);
		if (!em || !pill) return null;
		return {
			emTop: em.y,
			pillBottom: pill.y + pill.height,
			fontSize: base.fontSize
		};
	});
	if (!sizes) throw new Error("missing refs-only boxes");
	// The count UI rides above the dash, never inline with it.
	expect(sizes.pillBottom).toBeLessThanOrEqual(sizes.emTop + 2);
	// Normal text size: the message scale, not a shrunken preview.
	expect(parseFloat(sizes.fontSize)).toBeGreaterThanOrEqual(13);
});

test("badge tap opens the dock on its row, never an edit", async ({ page }) => {
	await seedChat(page, [
		{ role: "assistant", content: "alpha beta gamma delta" }
	]);
	// Slow the mock answer: the tap must land while the badge is
	// still waiting (blue), so it opens the dock row — never an
	// answer card.
	await page.addInitScript(() => {
		window.localStorage.setItem("ccez-mock-chat-ms", "15000");
	});
	await page.goto("/");
	const para = page.locator("article.assistant .rendered p").first();
	await expect(para).toBeVisible({ timeout: 60_000 });
	await para.dblclick({ position: { x: 10, y: 10 } });
	await expect(page.locator(".sel-menu")).toBeVisible();
	await page.locator('.sel-menu button:has-text("Annotate")').click();
	await page.keyboard.type("first");
	await page.keyboard.press("Enter");
	const badge = page.locator("button.ccez-ann-badge");
	await expect(badge).toBeVisible({ timeout: 15_000 });
	// The thread sits top-scrolled under the sticky header, which
	// intercepts pointer events over the badge: keyboard-activate
	// instead (buttons act on Enter without hit-testing).
	await badge.focus();
	await page.keyboard.press("Enter");
	// The dock opens on this row — no floating edit card, no
	// composer transplant, the saved comment stands.
	await expect(page.locator(".ann-wrap .review")).toHaveCSS("opacity", "1");
	await expect(page.locator(".review-item.highlight")).toBeVisible();
	await expect(page.locator(".review-comment").first()).toHaveText("first");
	await expect(page.locator(".ann-pop")).toHaveCount(0);
	await expect(page.locator(".prompt .ta-input")).not.toHaveAttribute(
		"placeholder",
		"Edit annotation"
	);
	// Re-tap keeps the dock on the row (idempotent, never a toggle).
	await page.keyboard.press("Enter");
	await expect(page.locator(".ann-wrap .review")).toHaveCSS("opacity", "1");
	await expect(page.locator(".review-item.highlight")).toBeVisible();
});

/** Badge hover moves no DOM nodes: the wash paints through the
Highlight registry, so the hovered marker keeps its node (and its
:hover) while every other marker sits still. */
test("badge hover moves no DOM nodes", async ({ page }) => {
	await seedChat(page, [
		{ role: "assistant", content: "hello world from Kyoto" }
	]);
	await page.goto("/");
	const body = page.locator("article.assistant .rendered").first();
	await expect(body).toBeVisible({ timeout: 60_000 });
	const box = await body.boundingBox();
	if (!box) throw new Error("message has no box");
	// Word-pick "world", file it, submit.
	await page.evaluate(() => {
		const text = document.querySelector(
			"article.assistant .rendered p"
		)?.firstChild;
		if (!(text instanceof Text)) throw new Error("no message text");
		window.getSelection()?.setBaseAndExtent(text, 6, text, 11);
	});
	await page.mouse.up();
	await expect(page.locator(".sel-menu")).toBeVisible();
	await page.locator('.sel-menu button:has-text("Annotate")').click();
	await expect(page.locator(".ann-pop")).toBeVisible();
	await page.keyboard.press("Enter");
	const badge = page.locator("button.ccez-ann-badge");
	await expect(badge).toHaveCount(1, { timeout: 10_000 });
	await page.evaluate(() => {
		(window as unknown as { __badge?: Element | null }).__badge =
			document.querySelector("button.ccez-ann-badge");
	});
	// A synthetic mouseover (a real hover can't land: the scroller
	// parks the badge under the sticky header, which eats the
	// pointer). The wash path is identical — onBadgeOver reads the
	// bubbled target, not :hover state.
	await badge.evaluate((el) =>
		el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }))
	);
	await page.waitForTimeout(300);
	const state = await page.evaluate(() => ({
		same:
			document.querySelector("button.ccez-ann-badge") ===
			(window as unknown as { __badge?: Element | null }).__badge,
		marks: document.querySelectorAll("mark.ccez-ann").length,
		washed:
			(
				window as unknown as {
					CSS?: { highlights?: { has(n: string): boolean } };
				}
			).CSS?.highlights?.has("ccez-ann") ?? false
	}));
	// Same button node (no remove + re-append), no DOM wash marks, and
	// the registry wash actually painted.
	expect(state.same).toBe(true);
	expect(state.marks).toBe(0);
	expect(state.washed).toBe(true);
});
