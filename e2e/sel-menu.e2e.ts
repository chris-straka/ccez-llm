import { expect, test, type Page } from "./fixtures";
import { dragQuote, seedChat } from "./helpers";

test.describe("desktop", () => {
	const SENTENCE = "テストを確認しました。何かお手伝いできることはありますか？";

	async function openSample(page: Page): Promise<void> {
		await seedChat(page, [{ role: "assistant", content: SENTENCE }]);
		await page.goto("/");
		await expect(page.locator("article .rendered").first()).toBeVisible();
	}

	async function selectWord(page: Page): Promise<void> {
		const body = page.locator("article .rendered").first();
		const box = await body.boundingBox();
		if (!box) throw new Error("message has no box");
		await page.mouse.dblclick(box.x + 20, box.y + box.height / 2);
		await expect(page.locator(".sel-menu")).toBeVisible();
	}

	/** The dev shell flashes a bridge-error toast on load that overlaps
	the menu: real users wait it out (8s), so the clicking tests do too. */
	async function waitForToastToFade(page: Page): Promise<void> {
		await page
			.locator(".toast")
			.waitFor({ state: "hidden", timeout: 15000 })
			.catch(() => {});
	}

	/** An IME's own Enter (picking kanji) and Esc (dropping the
	candidate list) never save or close the pill. */
	test("the pill leaves IME keys to the IME", async ({ page }) => {
		await openSample(page);
		await waitForToastToFade(page);
		await selectWord(page);
		await page.locator('.sel-menu button:has-text("Annotate")').click();
		const pop = page.locator(".ann-pop");
		await expect(pop).toBeVisible();
		const field = pop.locator("textarea").first();
		await field.focus();
		await page.keyboard.type("nihongo");
		for (const key of ["Enter", "Escape"])
			await field.evaluate((el, k) => {
				el.dispatchEvent(
					new KeyboardEvent("keydown", {
						key: k,
						isComposing: true,
						bubbles: true,
						cancelable: true
					})
				);
			}, key);
		// A save or cancel starts the pill's exit fade at once.
		await expect(pop).not.toHaveClass(/closing/);
		await expect(pop).toBeVisible();
		await expect(field).toHaveValue("nihongo");
		await page.keyboard.press("Escape");
		await expect(pop).toHaveCount(0);
	});

	/** Long CJK drag selection (the reader's case): Annotate files the
	pill for a multi-line quote. */
	test("Annotate files a multi-line CJK quote", async ({ page }) => {
		const CJK =
			"读书是一种安静而深远的力量，它能带我们穿越时空，去体验不同的人生。当我们翻开一本历史书，仿佛能听到古代战场的鼓声与市井的喧哗；当我们阅读一本科幻小说，又好像置身于未来的星际之中。书中的人物常常像镜子一样，映照出我们内心的困惑与渴望。每一次深夜里的沉思，每一次在页边写下的批注，都是与作者跨越时空的对话。";
		await seedChat(page, [{ role: "assistant", content: CJK }]);
		await page.goto("/");
		const body = page.locator("article .rendered").first();
		await expect(body).toBeVisible({ timeout: 60_000 });
		const box = await body.boundingBox();
		if (!box) throw new Error("message has no box");
		await waitForToastToFade(page);
		await page.mouse.move(box.x + 40, box.y + 20);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width - 40, box.y + box.height - 20, {
			steps: 12
		});
		await page.mouse.up();
		const menu = page.locator(".sel-menu");
		await expect(menu).toBeVisible({ timeout: 5_000 });
		const quote = await page.evaluate(
			() => window.getSelection()?.toString() ?? ""
		);
		expect(quote.trim().length).toBeGreaterThan(20);
		const button = page.locator('.sel-menu button:has-text("Annotate")');
		await button.hover();
		await page.mouse.down();
		await page.mouse.up();
		await expect(page.locator(".ann-pop")).toBeVisible({ timeout: 5_000 });
	});

	/** A real body swap under the highlight (Shiki late-enhance, aid
	rebuild, stream chunk) collapses the selection onto the ATTACHED
	container — empty, collapsed, contained. The menu must stand on
	its stored quote anyway, and Annotate still files the pill. */
	test("menu survives a body swap under the highlight", async ({ page }) => {
		await openSample(page);
		await waitForToastToFade(page);
		await selectWord(page);
		const after = await page
			.locator("article .rendered")
			.first()
			.evaluate((body) => {
				// Keep the markup but replace the selected nodes.
				const html = body.innerHTML;
				body.innerHTML = html;
				const sel = window.getSelection();
				return {
					text: sel?.toString() ?? "",
					attached: !!sel?.anchorNode && document.contains(sel.anchorNode)
				};
			});
		expect(after.text).toBe("");
		expect(after.attached).toBe(true);
		await page.locator('.sel-menu button:has-text("Annotate")').click();
		await expect(page.locator(".ann-pop")).toBeVisible({ timeout: 5_000 });
	});

	/** Dragging across messages keeps the anchor message's quote: the
	gesture never spans articles (WebKit re-anchors a drag into the
	next message with no selectionchange the trim can see), so the
	highlight freezes at the anchor's edge and the menu quotes it —
	never the message dragged into. Integer coords throughout
	(fractional ones birth dead drags in the harness); the start row
	retries past line boundaries, which also birth dead drags. */
	test("cross-message drag keeps the anchor message's quote", async ({
		page
	}) => {
		const M1 =
			"The quick brown fox jumps over the lazy dog near the riverbank.";
		const M2 = "The five boxing wizards jump quickly past the quiet village.";
		await seedChat(page, [
			{ role: "assistant", content: M1 },
			{ role: "assistant", content: M2 }
		]);
		await page.goto("/");
		const first = page.locator("article .rendered").first();
		await expect(first).toBeVisible({ timeout: 60_000 });
		// Living start: probe rows until one grows.
		let start: { x: number; y: number } | null = null;
		for (const frac of [0.3, 0.55, 0.75]) {
			const g = await first.boundingBox();
			if (!g) throw new Error("message has no box");
			const x = Math.round(g.x + 30);
			const y = Math.round(g.y + g.height * frac);
			await page.mouse.move(x, y);
			await page.mouse.down();
			await page.mouse.move(x, y + 14, { steps: 3 });
			const len = await page.evaluate(
				() => window.getSelection()?.toString().length ?? 0
			);
			if (len > 0) {
				start = { x, y };
				break;
			}
			await page.mouse.up();
			await page.evaluate(() => window.getSelection()?.removeAllRanges());
		}
		if (!start) throw new Error("no living drag start");
		const second = page.locator("article .rendered").nth(1);
		const box2 = await second.boundingBox();
		if (!box2) throw new Error("second message has no box");
		// Drag well into the second message, then release there.
		const releaseY = Math.round(box2.y + box2.height / 2);
		await page.mouse.move(start.x, releaseY, { steps: 12 });
		await page.mouse.up();
		const quote = await page.evaluate(
			() => window.getSelection()?.toString() ?? ""
		);
		expect(quote).not.toBe("");
		expect(quote).not.toContain("wizards");
		const flat = (s: string): string => s.replace(/\s+/g, " ").trim();
		expect(flat(M1)).toContain(flat(quote).slice(0, 30));
		const menu = page.locator(".sel-menu");
		await expect(menu).toBeVisible();
		// The menu docks to the quoted highlight, not the release
		// point down in the second message: its bottom edge stays a
		// full message above the release (viewport-top clamping can
		// overlap it onto the highlight, never down at the cursor).
		const menuBox = await menu.boundingBox();
		if (!menuBox) throw new Error("menu has no box");
		expect(menuBox.y + menuBox.height).toBeLessThan(releaseY - 20);
	});
});

/** Select, then C: a new message of his, the selection quoted and
the ask in the chat's language, focused so Enter sends it. */
test("select + C drafts an expand-on-this ask in the chat's language", async ({
	page
}) => {
	await seedChat(
		page,
		[
			{ role: "user", content: "Salut" },
			{
				role: "assistant",
				content: "Les prix à la pompe n'ont fait que monter depuis février."
			}
		],
		"fr"
	);
	await page.goto("/");
	const body = page.locator("article.assistant .rendered").first();
	await expect(body).toBeVisible({ timeout: 60_000 });
	await dragQuote(page, 1, "prix à la pompe");
	await page.keyboard.press("c");
	const input = page.locator(".ta-input").first();
	await expect(input).toBeFocused();
	await expect(input).toHaveValue(/> prix à la pompe\s+Développe ce passage\./);
	await page.keyboard.press("Enter");
	await expect(page.locator("article.user").last()).toContainText(
		"Développe ce passage."
	);
	await expect(page.locator("article.user").last()).toContainText(
		"prix à la pompe"
	);
});
