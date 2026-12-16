import { expect, test } from "./fixtures";
import { seedChat } from "./helpers";

test.use({
	hasTouch: true,
	userAgent:
		"Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
	viewport: { width: 412, height: 915 }
});

test("one tap annotates a word and another opens its card", async ({
	page
}) => {
	await seedChat(page, [
		{ role: "assistant", content: "Ce qui va changer pour les lycéens." }
	]);
	await page.addInitScript(() => {
		localStorage.setItem(
			"ccez-mock-reply",
			JSON.stringify({
				meaning: "students at a lycée",
				parts: [],
				facts: [],
				lang: "fr"
			})
		);
	});
	await page.goto("/");
	const body = page.locator("article.assistant .rendered").first();
	await expect(body).toBeVisible({ timeout: 60_000 });
	const box = await page.evaluate(() => {
		const el = document.querySelector("article.assistant .rendered")!;
		const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
		for (let n = walker.nextNode(); n; n = walker.nextNode()) {
			const at = n.textContent!.indexOf("lycéens");
			if (at < 0) continue;
			const r = document.createRange();
			r.setStart(n, at + 2);
			r.setEnd(n, at + 3);
			const b = r.getBoundingClientRect();
			return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
		}
		throw new Error("no word");
	});
	await page.touchscreen.tap(box.x, box.y);
	// No menu flashing up before the note files.
	await expect(page.locator(".sel-menu")).toHaveCount(0);
	await page.waitForTimeout(200);
	await expect(page.locator(".sel-menu")).toHaveCount(0);
	const badge = page.locator("button.ccez-ann-badge");
	await expect(badge).toHaveCount(1, { timeout: 10_000 });
	await expect(page.locator("button.ccez-ann-badge.ans-ready")).toBeVisible({
		timeout: 10_000
	});
	await expect(badge).toHaveAttribute("data-gloss", "students at a lycée");
	await page.screenshot({ path: ".screenshots/tap-annotated.png" });
	// Again on the same word: its card, not a second note.
	await page.touchscreen.tap(20, 880);
	await page.waitForTimeout(500);
	await page.touchscreen.tap(box.x, box.y);
	await expect(page.locator(".ann-answer.placed")).toBeVisible({
		timeout: 5_000
	});
	await expect(badge).toHaveCount(1);
	await expect(page.locator(".ann-answer-head")).toHaveText(
		"students at a lycée"
	);
	await page.screenshot({ path: ".screenshots/tap-card.png" });
});

for (const taps of [2, 3]) {
	test(taps + " taps select without annotating", async ({ page }) => {
		await seedChat(page, [
			{ role: "assistant", content: "Ce qui va changer pour les lycéens." }
		]);
		await page.goto("/");
		await expect(
			page.locator("article.assistant .rendered").first()
		).toBeVisible({
			timeout: 60_000
		});
		const box = await page
			.locator("article.assistant .rendered")
			.first()
			.boundingBox();
		if (!box) throw new Error("no message");
		const [x, y] = [box.x + 12, box.y + box.height / 2];
		for (let i = 0; i < taps; i++) {
			await page.touchscreen.tap(x, y);
			await page.waitForTimeout(110);
		}
		await page.waitForTimeout(700);
		await expect(page.locator("button.ccez-ann-badge")).toHaveCount(0);
		expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(
			taps === 2 ? "Ce" : "Ce qui va changer pour les lycéens."
		);
		await expect(page.locator(".sel-menu")).toBeVisible();
	});
}

test("adjacent glosses stay above their own phrases and open aligned parts", async ({
	page
}) => {
	const content =
		"Le C1 allemand ne se joue pas d’abord sur des mots exotiques. Ce sont surtout les faux-amis, les collocations figées et les connecteurs.";
	await seedChat(page, [{ role: "assistant", content }], null, {
		theme: "dark",
		fontScale: 1.35
	});
	await page.addInitScript(() => {
		const notes = [
			{
				quote: "joue",
				meaning: "plays",
				phrase: { words: "ne se joue pas", meaning: "doesn’t hinge on" }
			},
			{ quote: "d’abord", meaning: "first" },
			{
				quote: "collocations",
				meaning: "collocations",
				parts: [
					{
						text: "collocation",
						label: "collocation",
						meaning: "collocation",
						kind: "core"
					},
					{ text: "s", label: "plural", kind: "agree" }
				],
				facts: [{ text: "la collocation", kind: "agree" }],
				construction: {
					name: "plural",
					words: "collocation + s",
					gloss: "collocation + plural"
				},
				phrase: {
					words: "les collocations figées",
					meaning: "fixed collocations"
				},
				watch: "A collocation is a group of words that commonly occur together."
			}
		];
		localStorage.setItem(
			"ccez-llm-annotations-v1",
			JSON.stringify({
				"e2e-chat": notes.map(({ quote, ...card }, i) => ({
					id: "ann-" + i,
					messageId: "e2e-m0",
					comment: "",
					quote,
					answer: card.meaning,
					card: { parts: [], facts: [], lang: "fr", ...card }
				}))
			})
		);
	});
	await page.goto("/");
	const labels = page.locator("button[data-gloss]");
	await expect(labels).toHaveCount(3);
	await expect(labels.nth(0)).toHaveAttribute("data-gloss", "doesn’t hinge on");
	await expect(page.locator("article .rendered").first()).toHaveText(content);
	for (const width of [412, 320]) {
		await page.setViewportSize({ width, height: 915 });
		await page.evaluate(
			() =>
				new Promise<void>((resolve) =>
					requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
				)
		);
		const fits = await labels.evaluateAll((els) => {
			const boxes = els.map((e) => e.getBoundingClientRect());
			return boxes.every(
				(r, i) =>
					r.width > 0 &&
					r.left >= -0.5 &&
					r.right <= innerWidth + 0.5 &&
					boxes.every(
						(b, j) =>
							j === i ||
							b.left >= r.right ||
							b.right <= r.left ||
							b.bottom <= r.top ||
							b.top >= r.bottom
					)
			);
		});
		expect(fits).toBe(true);
	}
	await page.setViewportSize({ width: 412, height: 915 });
	await page.evaluate(
		() =>
			new Promise<void>((resolve) =>
				requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
			)
	);
	await page.screenshot({ path: ".screenshots/phone-glosses.png" });
	const aligned = await labels.evaluateAll((els) =>
		els.map((el) => {
			const node = el.parentElement?.previousSibling;
			if (!node || node.nodeType !== Node.TEXT_NODE) return false;
			const range = document.createRange();
			range.setStart(node, Math.max(0, (node.textContent?.length ?? 0) - 1));
			range.setEnd(node, node.textContent?.length ?? 0);
			const text = range.getBoundingClientRect(),
				tag = el.getBoundingClientRect();
			return {
				line: Math.abs(tag.bottom - text.top) < 6,
				overWord:
					el.getAttribute("data-gloss") !== "first" ||
					(tag.left < text.right && tag.right > text.left - 56)
			};
		})
	);
	expect(aligned).toEqual(
		Array.from({ length: 3 }, () => ({ line: true, overWord: true }))
	);
	await labels.nth(2).tap();
	const card = page.locator(".ann-answer.placed");
	await expect(card).toBeVisible();
	await expect(card.locator(".wc-phrase > span")).toHaveText([
		"les collocations figées",
		"fixed collocations"
	]);
	await expect(card.locator(".wc-form")).toHaveCount(0);
	await expect(card.locator(".wc-symbol")).toHaveCount(2);
	await expect(card.locator(".wc-watch")).not.toContainText("Watch:");
	await page.screenshot({ path: ".screenshots/phone-parts.png" });
});
