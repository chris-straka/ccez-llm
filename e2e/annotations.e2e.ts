import { expect, test, type Page } from "./fixtures";
import { openSeededThread, seedChat } from "./helpers";

const SENTENCE = "テストを確認しました。何かお手伝いできることはありますか？";

async function openSample(page: Page, content = SENTENCE): Promise<void> {
	await seedChat(page, [{ role: "assistant", content }]);
	await openSeededThread(page);
}

/** Repeats anchor where selected: annotating the second "a" in
"a a" stamps the badge on the second "a", not the first. A
single-character word keeps the range on word edges, so the
create marker's word-snap (which intentionally expands mid-word
cuts like the last "c" of "ccc" to the whole word) leaves it
alone and the repeat disambiguation is what gets exercised. */
test("annotating a repeated character anchors the selected repeat", async ({
	page
}) => {
	await seedChat(page, [{ role: "assistant", content: "a a" }]);
	await page.goto("/");
	const body = page.locator("article .rendered").first();
	await expect(body).toBeVisible();
	const box = await body.boundingBox();
	if (!box) throw new Error("message has no box");
	const y = box.y + box.height / 2;
	// Real press to normalize the click guard, then a real range over
	// the second "a" before the matching mouseup summons the menu.
	await page.mouse.click(box.x + 10, y);
	await page.mouse.move(box.x + box.width - 2, y);
	await page.mouse.down();
	await page.evaluate(() => {
		const text = document.querySelector("article .rendered p")?.firstChild;
		if (!(text instanceof Text)) throw new Error("no message text");
		window.getSelection()?.setBaseAndExtent(text, 2, text, 3);
	});
	await page.mouse.up();
	await expect(page.locator(".sel-menu")).toBeVisible();
	await page.locator('.sel-menu button:has-text("Annotate")').click();
	await expect(page.locator(".ann-pop")).toBeVisible();
	await page.keyboard.press("Enter");
	const offset = await page.evaluate(() => {
		const badge = document.querySelector("article .rendered [data-ann-badge]");
		const anchor = badge?.parentElement;
		const host = anchor?.closest("p") ?? undefined;
		if (!anchor || !host) return -1;
		let n = 0;
		const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
		while (walker.nextNode()) {
			const node = walker.currentNode;
			if (anchor.contains(node)) return n;
			n += node.textContent?.length ?? 0;
		}
		return -1;
	});
	// Gap parking (unit-pinned): a lone word parks AFTER itself, so the
	// second "a" anchors at 3 — still the selected repeat (the first
	// would anchor at 1), never on the letter.
	expect(offset).toBe(3);
});

/** Open the dock on the freshly filed note: focus its badge (still
waiting — see openAnnotate's slow ask; a ready answer opens its card
instead), Enter opens the dock on its row, and the pill rises. */
async function pinFiled(page: Page): Promise<void> {
	const badge = page.locator("button.ccez-ann-badge").first();
	await expect(badge).toBeVisible({ timeout: 30_000 });
	await badge.focus();
	await page.keyboard.press("Enter");
	await expect(page.locator(".ann-wrap.pinned .review")).toBeVisible({
		timeout: 5_000
	});
}

/** Let the mock answer at once: tests that need the orange badge
(answer card, edit card) call this before filing. */
async function fastAsks(page: Page): Promise<void> {
	await page.evaluate(() => localStorage.removeItem("ccez-mock-chat-ms"));
}

/** Select a quote and open its comment box through the real UI. The
ask is slowed first so the filed badge stays waiting: dock flows
open on the badge, and only a waiting badge opens the dock. */
async function openAnnotate(
	page: Page,
	quote: string,
	content = SENTENCE
): Promise<void> {
	await openSample(page, content);
	await page.evaluate(() => localStorage.setItem("ccez-mock-chat-ms", "60000"));
	await page
		.locator(`article .rendered:has-text("${quote}")`)
		.first()
		.selectText();
	await page.mouse.up();
	await expect(page.locator(".sel-menu")).toBeVisible();
	await page.locator('.sel-menu button:has-text("Annotate")').click();
	await expect(page.locator(".ann-pop")).toBeVisible();
}

/** Escape closes the dock without losing the note (filed notes
never edit: there is no edit box to write into). */
test("escape closes the dock without losing the note", async ({ page }) => {
	await openAnnotate(page, "確認しました");
	await page.locator(".ann-pop textarea").fill("go");
	// Filing asks at once but keeps the note filed: the badge stands
	// (blue while waiting, orange on the reply). Pinning lists it in
	// the dock; the pin path leaves the answer card open.
	await page.keyboard.press("Enter");
	await pinFiled(page);
	await expect(page.locator("button.ccez-ann-badge")).toHaveCount(1);
	const dock = page.locator(".ann-wrap .review");
	await expect(page.locator(".ann-wrap .review-item")).toHaveCount(1);
	// Escape closes the dock; the note stands, and the badge opens
	// the dock again on its row.
	await page.keyboard.press("Escape");
	await expect(page.locator(".ann-wrap.pinned")).toHaveCount(0);
	await expect(page.locator("button.ccez-ann-badge")).toHaveCount(1);
	await pinFiled(page);
	await expect(dock).toHaveCSS("opacity", "1");
	await expect(page.locator(".review-comment").first()).toHaveText("go");
	// Leaving the badge must unwash (the pill click above left the
	// mouse far from it; park off-message and the hover wash dies).
	await page.mouse.move(4, 4);
	await page.waitForTimeout(600);
	const leftover = await page.evaluate(() => {
		const reg = (
			window as unknown as {
				CSS?: { highlights?: { get(name: string): Set<Range> | undefined } };
			}
		).CSS?.highlights;
		const names = ["ccez-ann", "ccez-ann-d1", "ccez-ann-d2", "ccez-ann-d3"];
		return names.flatMap((n) => [...(reg?.get(n) ?? [])]).length;
	});
	expect(leftover).toBe(0);
});

/** Flooding the comment box never spills past it: unbroken text wraps. */
test("flooding the comment box stays inside it", async ({ page }) => {
	await openAnnotate(page, "確認しました");
	const box = page.locator(".ann-pop textarea");
	await box.fill("a".repeat(500));
	const sizes = await box.evaluate((el) => ({
		scroll: el.scrollWidth,
		client: el.clientWidth
	}));
	expect(sizes.scroll).toBeLessThanOrEqual(sizes.client + 1);
});

/** Draft annotations survive a restart: reload restores the badge
with nothing docked. */
test("draft annotations survive a reload", async ({ page }) => {
	await openAnnotate(page, "確認しました");
	await page.locator(".ann-pop textarea").fill("go");
	await page.keyboard.press("Enter");
	await expect(page.locator("button.ccez-ann-badge")).toHaveCount(1);
	await page.reload();
	await expect(page.locator("article .rendered").first()).toBeVisible({
		timeout: 60_000
	});
	await expect(page.locator("button.ccez-ann-badge")).toHaveCount(1);
	await expect(page.locator(".prompt-tools .ann-pill")).toHaveCount(0);
});

/** E on the open answer card rewords the question and re-asks at
once (the edit card reopens carrying the new wording). */
test("the answer card's edit rewords and re-asks the annotation", async ({
	page
}) => {
	test.setTimeout(120_000);
	await openAnnotate(page, "確認しました");
	await fastAsks(page);
	await page.locator(".ann-pop textarea").fill("why here?");
	await page.keyboard.press("Enter");
	const badge = page.locator("button.ccez-ann-badge.ans-ready").first();
	await expect(badge).toBeVisible({ timeout: 30_000 });
	// Keyboard-activate (the sticky header intercepts pointer hits
	// over badges): the card opens, E opens the edit card on it.
	await badge.focus();
	await page.keyboard.press("Enter");
	await expect(page.locator(".ann-answer")).toBeVisible({ timeout: 10_000 });
	await page.keyboard.press("e");
	const card = page.locator(".ann-pop");
	await expect(card).toBeVisible();
	await expect(card.locator("textarea")).toHaveValue("why here?");
	await card.locator("textarea").fill("why there?");
	await page.keyboard.press("Enter");
	// Saving rewrites the comment and fires a fresh request: the
	// toast confirms, the badge asks again, and the edit card
	// carries the new wording next time.
	await expect(page.locator(".toast:not(.error)")).toHaveText(
		"Annotation edited",
		{ timeout: 10_000 }
	);
	await expect(badge).toBeVisible({ timeout: 30_000 });
	await badge.focus();
	await page.keyboard.press("Enter");
	await expect(page.locator(".ann-answer")).toBeVisible({ timeout: 10_000 });
	await page.keyboard.press("e");
	await expect(card.locator("textarea")).toHaveValue("why there?");
});

test("pencil edit saves without resending", async ({ page }) => {
	await seedChat(page, [
		{ role: "user", content: "helo world" },
		{ role: "assistant", content: "hi" }
	]);
	await page.goto("/");
	const article = page.locator("article.user");
	await expect(article).toBeVisible();
	await article.hover();
	await article
		.locator('.actions button[aria-label="Edit this message"]')
		.click();
	// Nothing is deleted; the text opens in an in-place editor where the
	// message sat (the composer keeps its own empty draft).
	const inline = page.locator(".msg-edit .ta-input");
	await expect(inline).toHaveValue(/helo world/);
	await expect(page.locator("article.user")).toHaveCount(1);
	await expect(page.locator("article.assistant")).toHaveCount(1);
	await expect(page.locator(".prompt .ta-input")).not.toHaveValue(/helo world/);
	// Fix the typo and save: the message rewrites in place, nothing
	// resends — the old reply stands untouched.
	await inline.click();
	await page.keyboard.press("Control+a");
	await page.keyboard.type("hello world");
	await page.keyboard.press("Enter");
	await expect(page.locator("article.user .rendered")).toContainText(
		"hello world"
	);
	await expect(page.locator("article.user")).toHaveCount(1);
	await expect(page.locator("article.assistant")).toHaveCount(1);
	await expect(page.locator("article.assistant .rendered")).toContainText("hi");
	await expect(page.locator(".sending")).toHaveCount(0);
});

/** RTL paragraphs lay out right-to-left (dir=auto), so a top-right to
bottom drag starts at the text's start instead of mid-text. */
test("rtl drag from the top-right selects the whole paragraph", async ({
	page
}) => {
	const para =
		"القط السمين يجلس على السجادة القديمة في غرفة المعيشة المشمسة. الكلب الصغير يركض بسرعة في الحديقة الخضراء الواسعة. الطائر الأزرق يغرد بصوت عال فوق الأشجار العالية.";
	await seedChat(page, [{ role: "assistant", content: para }]);
	await page.goto("/");
	const body = page.locator("article .rendered").first();
	await expect(body).toBeVisible();
	// Majority-Arabic text settles to rtl (render.ts bidiDirection).
	await expect(body.locator("p").first()).toHaveAttribute("dir", "rtl");
	const box = await body.boundingBox();
	if (!box) throw new Error("message has no box");
	await page.mouse.move(box.x + box.width - 4, box.y + 8);
	await page.mouse.down();
	await page.mouse.move(box.x + 4, box.y + box.height - 4, { steps: 15 });
	await page.mouse.up();
	const sel = await page.evaluate(
		() => window.getSelection()?.toString() ?? ""
	);
	// Was 47 of 162 before per-block direction: the first sentence dropped.
	expect(sel.length).toBeGreaterThan(150);
	await expect(page.locator(".sel-menu")).toBeVisible();
});

/** Message copy excludes the baked annotation block. */
test("message copy excludes baked annotations", async ({ page }) => {
	await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
	await seedChat(page, [
		{
			role: "user",
			content: 'explain this\n\nAnnotated selections:\n1. "bonjour" — ?'
		}
	]);
	await page.goto("/");
	const row = page.locator("article.user .actions");
	await row.hover();
	await page
		.locator('article.user .actions button[data-tip="Copy as plain text"]')
		.click();
	await expect(page.locator(".toast")).toHaveText("Copied", {
		timeout: 10_000
	});
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
		"explain this"
	);
});

test("saving and canceling a sent note return focus to the correct message", async ({
	page
}) => {
	await seedChat(page, [
		{
			role: "user",
			content: 'first\n\nAnnotated selections:\n1. "bonjour" — greeting?'
		},
		{ role: "assistant", content: "Yes." },
		{
			role: "user",
			content: 'second\n\nAnnotated selections:\n1. "salut" — informal?'
		}
	]);
	await openSeededThread(page);
	const cards = page.locator("article.user .ann-refs");
	const second = cards.nth(1);
	await second.locator(".ann-refs-pill").click();
	const pencil = second.locator('[data-refs-pencil="1"]');
	const field = second.locator(".ann-refs-input");
	await pencil.click();
	await expect(field).toBeFocused();
	await expect(field).toHaveValue("informal?");
	await field.fill("also goodbye?");
	await field.press("Enter");
	await expect(pencil).toBeFocused();
	await expect(second.locator(".ann-refs-comment")).toHaveText("also goodbye?");
	await pencil.click();
	await field.fill("discard this");
	await field.press("Escape");
	await expect(pencil).toBeFocused();
	await expect(second.locator(".ann-refs-comment")).toHaveText("also goodbye?");
	await expect(cards.first().locator(".ann-refs-comment")).toHaveText(
		"greeting?"
	);
});

/** Sent-refs Clear-all strips the baked block, keeping the prompt. */
test("sent-refs Clear-all strips the baked block", async ({ page }) => {
	await seedChat(page, [
		{ role: "assistant", content: "noted" },
		{
			role: "user",
			content: 'explain this\n\nAnnotated selections:\n1. "bonjour" — greeting?'
		}
	]);
	await page.goto("/");
	await page.locator(".ann-refs-pill").first().click();
	await page.locator(".ann-refs-clear").first().click();
	await expect(page.locator(".toast")).toHaveText("Sent annotations cleared", {
		timeout: 10_000
	});
	await expect(page.locator(".ann-refs-pill")).toHaveCount(0);
	const body = await page.locator("article.user .rendered").first().innerText();
	expect(body).toContain("explain this");
	expect(body).not.toContain("Annotated selections");
});

/** Sent-refs Clear-all on a refs-only message deletes the message. */
test("sent-refs Clear-all deletes a refs-only message", async ({ page }) => {
	await seedChat(page, [
		{ role: "assistant", content: "noted" },
		{ role: "user", content: 'Annotated selections:\n1. "bonjour" — greeting?' }
	]);
	await openSeededThread(page);
	await expect(page.locator("article.user")).toHaveCount(1);
	await page.locator(".ann-refs-pill").first().click();
	await page.locator(".ann-refs-clear").first().click();
	await expect(page.locator(".toast")).toHaveText("Sent annotations cleared", {
		timeout: 10_000
	});
	await expect(page.locator("article.user")).toHaveCount(0);
});

test("mid-word drags keep their highlight but file whole words", async ({
	page
}) => {
	await seedChat(page, [
		{ role: "assistant", content: "hello world from Kyoto" }
	]);
	await page.goto("/");
	const body = page.locator("article.assistant .rendered").first();
	await expect(body).toBeVisible({ timeout: 60_000 });
	const box = await body.boundingBox();
	if (!box) throw new Error("message has no box");
	const y = box.y + box.height / 2;
	// Real press to normalize the click guard, then a range cut
	// mid-word on both ends ("ell|o worl|d") before mouseup.
	await page.mouse.click(box.x + 10, y);
	await page.mouse.move(box.x + box.width - 2, y);
	await page.mouse.down();
	await page.evaluate(() => {
		const text = document.querySelector(
			"article.assistant .rendered p"
		)?.firstChild;
		if (!(text instanceof Text)) throw new Error("no message text");
		window.getSelection()?.setBaseAndExtent(text, 1, text, 10);
	});
	await page.mouse.up();
	await expect(page.locator(".sel-menu")).toBeVisible();
	// The highlight stays exactly as drawn: no snap out to the words.
	expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(
		"ello worl"
	);
	// Slow the ask: only a waiting badge opens the dock.
	await page.evaluate(() => localStorage.setItem("ccez-mock-chat-ms", "60000"));
	await page.locator('.sel-menu button:has-text("Annotate")').click();
	await expect(page.locator(".ann-pop")).toBeVisible();
	await page.keyboard.press("Enter");
	// The filed quote is the whole words, never the cut fragment: open
	// the dock on its badge and read the row's quote.
	await pinFiled(page);
	await expect(page.locator(".prompt-tools .review-quote").first()).toHaveText(
		/hello world/
	);
});
