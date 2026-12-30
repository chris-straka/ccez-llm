import { expect, test } from "./fixtures";
import { dragQuote, seedChat } from "./helpers";

/** A bare one-word note asks for a word card: the literal meaning
leads in bold, the word splits into labeled pieces, and the card
survives a reload. */
test("a one-word note files and renders a word card", async ({ page }) => {
	await seedChat(page, [
		{ role: "assistant", content: "the riverbank at dawn holds the fog" }
	]);
	await page.addInitScript(() => {
		localStorage.setItem(
			"ccez-mock-reply",
			JSON.stringify({
				meaning: "the bank of a river",
				parts: [
					{ text: "river", label: "river", kind: "core" },
					{ text: "bank", label: "edge of land", kind: "core" }
				],
				facts: [{ text: "noun", kind: "agree" }],
				construction: {
					name: "compound",
					words: "the riverbank",
					gloss: "the river-bank"
				},
				phrase: {
					words: "the riverbank at dawn",
					meaning: "the shore at sunrise"
				},
				watch: "Not the bank that keeps money."
			})
		);
	});
	await page.goto("/");
	await expect(page.locator("article.assistant")).toBeVisible({
		timeout: 60_000
	});
	await dragQuote(page, 0, "riverbank");
	await page.keyboard.press("a");
	const ready = page.locator("button.ccez-ann-badge.ans-ready");
	await expect(ready).toBeVisible({ timeout: 10_000 });
	const open = async (): Promise<void> => {
		await ready.focus();
		await page.keyboard.press("Enter");
		await expect(page.locator(".ann-answer.placed")).toBeVisible();
	};
	await open();
	const card = page.locator(".ann-answer");
	await expect(card.locator(".ann-answer-head")).toHaveText(
		"the bank of a river"
	);
	await expect(card.locator(".wc-piece")).toHaveText(["river", "bank"]);
	// "river" labeled river only repeats its piece: no label.
	await expect(card.locator(".wc-label")).toHaveText(["edge of land"]);
	await expect(card.locator(".wc-fact")).toHaveText(["noun"]);
	await expect(card.locator(".wc-watch")).toHaveText(
		"Not the bank that keeps money."
	);
	// The phrase and its gloss sit on separate lines.
	await expect(card.locator(".wc-form > span")).toHaveText([
		"compound",
		"the riverbank",
		"the river-bank"
	]);
	await expect(card.locator(".wc-phrase > span")).toHaveText([
		"the riverbank at dawn",
		"the shore at sunrise"
	]);
	await page.keyboard.press("Escape");
	await page.reload();
	await expect(ready).toBeVisible({ timeout: 60_000 });
	await open();
	await expect(page.locator(".ann-answer .wc-piece")).toHaveText([
		"river",
		"bank"
	]);
});

test("a phrase star sends its exact occurrence to Words", async ({ page }) => {
	await seedChat(
		page,
		[{ role: "assistant", content: "Le bateau s'est éloigné du port." }],
		"fr"
	);
	const posted: unknown[] = [];
	await page.route("https://words.test/**", async (route) => {
		const req = route.request();
		const cors = { "access-control-allow-origin": "*" };
		const path = new URL(req.url()).pathname;
		// Headword lookups and review reports (replies' Learning words) aren't stars.
		if (req.method() === "POST" && path !== "/review/selection")
			return route.fulfill({
				status: 200,
				headers: cors,
				contentType: "application/json",
				body: "{}"
			});
		if (req.method() === "POST") {
			const star = req.postDataJSON() as { status: string };
			if (star.status) posted.push(star);
			return route.fulfill({
				headers: cors,
				json: {
					word: "s'éloigner",
					meaning: "moved away",
					status: star.status ?? "new"
				}
			});
		}
		return route.fulfill({
			status: 200,
			headers: cors,
			contentType: "application/json",
			body: JSON.stringify({ words: [], seq: 0 })
		});
	});
	await page.addInitScript(() => {
		localStorage.setItem("ccez-words-server", "https://words.test");
		// This answer isn't the form to save.
		localStorage.setItem("ccez-mock-reply", "a conflicting guess");
	});
	await page.goto("/");
	await expect(page.locator("article.assistant")).toBeVisible({
		timeout: 60_000
	});
	await dragQuote(page, 0, "s'est éloigné");
	await page.keyboard.press("a");
	const ready = page.locator("button.ccez-ann-badge.ans-ready");
	await expect(ready).toBeVisible({ timeout: 10_000 });
	await ready.focus();
	await page.keyboard.press("Enter");
	await expect(page.locator(".ann-answer.placed")).toBeVisible();
	await expect(page.locator(".ann-answer-head")).toHaveText("moved away");
	const star = page.locator(".ann-answer-star");
	await expect(star).toHaveAttribute("aria-pressed", "false");
	await star.click();
	await expect(star).toHaveAttribute("aria-pressed", "true");
	await expect
		.poll(() => posted)
		.toMatchObject([
			{
				lang: "fr",
				term: "s'est éloigné",
				sentence: "Le bateau s'est éloigné du port.",
				start: 10,
				expectedWord: "s'éloigner",
				expectedMeaning: "moved away",
				status: "learning"
			}
		]);
	// A second tap refers to the same occurrence.
	await star.click();
	await expect(star).toHaveAttribute("aria-pressed", "false");
	await expect
		.poll(() => posted.at(-1))
		.toMatchObject({
			lang: "fr",
			term: "s'est éloigné",
			sentence: "Le bateau s'est éloigné du port.",
			start: 10,
			status: "new"
		});
});

/** Readings sit above the pieces where the script hides the sound,
and right-to-left languages split right to left. */
test("word cards carry readings and run right to left", async ({ page }) => {
	await seedChat(page, [
		{ role: "assistant", content: "その本はよく読まれていた。" },
		{ role: "assistant", content: "ذهبت إلى المكتبة." }
	]);
	await page.addInitScript(() => {
		localStorage.setItem(
			"ccez-llm-annotations-v1",
			JSON.stringify({
				"e2e-chat": [
					{
						id: "ann-ja",
						messageId: "e2e-m0",
						quote: "読まれていた",
						comment: "",
						answer: "was read",
						card: {
							meaning: "was read",
							lang: "ja",
							parts: [
								{ text: "読ま", reading: "よま", label: "読む", kind: "core" },
								{ text: "れ", label: "passive", kind: "voice" },
								{ text: "てい", label: "ongoing", kind: "tense" },
								{ text: "た", label: "past", kind: "tense" }
							],
							facts: []
						}
					},
					{
						id: "ann-ar",
						messageId: "e2e-m1",
						quote: "المكتبة",
						comment: "",
						answer: "the library",
						card: {
							meaning: "the library",
							lang: "ar",
							parts: [
								{ text: "ال", reading: "al", label: "the", kind: "agree" },
								{
									text: "مكتب",
									reading: "maktab",
									label: "k-t-b",
									kind: "core"
								},
								{ text: "ة", reading: "a", label: "feminine", kind: "agree" }
							],
							facts: []
						}
					}
				]
			})
		);
	});
	await page.goto("/");
	const badges = page.locator("button.ccez-ann-badge.ans-ready");
	await expect(badges).toHaveCount(2, { timeout: 60_000 });
	await badges.nth(0).focus();
	await page.keyboard.press("Enter");
	const card = page.locator(".ann-answer.placed");
	await expect(card).toBeVisible();
	await expect(card.locator(".wc-read")).toHaveText(["よま", "", "", ""]);
	await expect(card.locator(".wc-word")).toHaveAttribute("dir", "ltr");
	await page.keyboard.press("Escape");
	await expect(page.locator(".ann-answer")).toHaveCount(0);
	await badges.nth(1).focus();
	await page.keyboard.press("Enter");
	await expect(card).toBeVisible();
	await expect(card.locator(".wc-word")).toHaveAttribute("dir", "rtl");
	// Right to left: the article sits rightmost.
	const xs = await card
		.locator(".wc-piece")
		.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().left));
	expect(xs[0]).toBeGreaterThan(xs[2]!);
});
