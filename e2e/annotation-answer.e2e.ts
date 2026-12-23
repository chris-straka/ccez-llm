import { expect, test, type Page } from "./fixtures";
import { dragQuote, seedChat } from "./helpers";

/**
 * Instant annotation questions: filing fires the annotation's own
 * separate request at once (the badge holds blue while waiting,
 * never blinking), and the reply lands as its answer (orange) —
 * no send involved, nothing staged.
 */
async function askAtFile(page: Page, question: string): Promise<void> {
	const pop = page.locator(".ann-pop.fresh");
	await expect(pop).toBeVisible({ timeout: 10_000 });
	await pop.locator("textarea").fill(question);
	await page.keyboard.press("Enter");
	await expect(pop).toHaveCount(0);
	// The reply lands as the answer: blue turns orange. A failed
	// ask banners in the composer instead — surface its text, not
	// a bare timeout.
	await page.waitForFunction(
		() =>
			document.querySelector("button.ccez-ann-badge.ans-ready") ||
			document.querySelector(".error-banner"),
		{ timeout: 30_000 }
	);
	// Absent banners never resolve: bound the read, or its default
	// auto-wait burns the test budget and the real assertion below
	// evaluates during teardown.
	const bannered = await page
		.locator(".error-banner")
		.textContent({ timeout: 1_000 })
		.catch(() => null);
	expect(bannered, "annotation ask failed").toBeNull();
	await expect(page.locator("button.ccez-ann-badge.ans-ready")).toBeVisible({
		timeout: 10_000
	});
}

test("staged question asks on send and the reply lands as its answer", async ({
	page
}) => {
	test.setTimeout(120_000);
	await seedChat(page, [
		{ role: "assistant", content: "the riverbank at dawn holds the fog" }
	]);
	await page.addInitScript(() => {
		localStorage.setItem("ccez-mock-chat-ms", "2500");
	});
	await page.goto("/");
	const article = page.locator("article.assistant");
	await expect(article).toBeVisible({ timeout: 60_000 });
	await dragQuote(page, 0, "riverbank");
	const selText = await page.evaluate(
		() => window.getSelection()?.toString() ?? ""
	);
	expect(selText.trim().length).toBeGreaterThan(0);
	await expect(page.locator(".sel-menu")).toBeVisible({ timeout: 10_000 });
	// Shift+A opens the box (bare A files and sends at once now).
	await page.keyboard.press("A");
	await askAtFile(page, "what lives here?");
	const ready = page.locator("button.ccez-ann-badge.ans-ready");
	// The thread sits top-scrolled under the sticky header, which
	// intercepts pointer events over the badge: keyboard-activate
	// instead (buttons act on Enter without hit-testing).
	await ready.focus();
	await page.keyboard.press("Enter");
	const card = page.locator(".ann-answer");
	await expect(card).toBeVisible({ timeout: 10_000 });
	await expect(card).toContainText("Mock reply to:");
	// No quote title, no close button: the highlighted word
	// upstream is the title, click-off closes.
	await expect(card.locator(".ann-answer-quote")).toHaveCount(0);
	await expect(card.getByRole("button", { name: "Close answer" })).toHaveCount(
		0
	);
	// The card fades in below the word, never covering it.
	const fade = await card.evaluate((el) => getComputedStyle(el).animationName);
	expect(fade).toContain("ann-answer-in");
	const badgeBox = await ready.boundingBox();
	const cardBox = await card.boundingBox();
	expect(badgeBox).toBeTruthy();
	expect(cardBox).toBeTruthy();
	expect(cardBox!.y).toBeGreaterThanOrEqual(badgeBox!.y + badgeBox!.height);
	// Nothing docks or rides the prompt: the card is the answer's
	// one home, and a second Enter closes it again.
	await expect(page.locator(".prompt-tools .ann-pill")).toHaveCount(0);
	await page.keyboard.press("Enter");
	await expect(card).toHaveCount(0);
});

/** Annotations never reach the send: filing and answering leave
the prompt bare, and nothing rides along as context. */
test("annotations never bake into a send", async ({ page }) => {
	test.setTimeout(120_000);
	await seedChat(page, [
		{ role: "assistant", content: "the riverbank at dawn holds the fog" }
	]);
	await page.addInitScript(() => {
		localStorage.setItem("ccez-mock-chat-ms", "2500");
	});
	await page.goto("/");
	const article = page.locator("article.assistant");
	await expect(article).toBeVisible({ timeout: 60_000 });
	await dragQuote(page, 0, "riverbank");
	await expect(page.locator(".sel-menu")).toBeVisible({ timeout: 10_000 });
	// Shift+A opens the box (bare A files and sends at once now).
	await page.keyboard.press("A");
	await askAtFile(page, "what lives here?");
	await expect(page.locator(".prompt-tools .ann-pill")).toHaveCount(0);
	await page.locator(".prompt .ta-input").click();
	await page.keyboard.type("go");
	await page.locator(".send-btn").click();
	// The text goes out bare with no sent-refs card: nothing rode
	// along (display splits baked blocks out, so the card's absence
	// is the proof, not the raw text).
	const sent = page.locator("article.user .rendered").last();
	await expect(sent).toContainText("go", { timeout: 30_000 });
	await expect(page.locator("article.user .ann-refs")).toHaveCount(0);
});

/** A restart relaunches filed-but-unanswered asks: the waiting
badge fires on boot and turns orange on its own, while an already
answered draft never refires (its seeded answer survives). */
test("restart resumes unanswered annotation asks", async ({ page }) => {
	test.setTimeout(120_000);
	await seedChat(page, [
		{ role: "assistant", content: "the riverbank at dawn holds the fog" }
	]);
	await page.addInitScript(() => {
		window.localStorage.setItem(
			"ccez-llm-annotations-v1",
			JSON.stringify({
				"e2e-chat": [
					{
						id: "ann-wait",
						messageId: "e2e-m0",
						quote: "riverbank",
						comment: "what lives here?",
						at: 0
					},
					{
						id: "ann-done",
						messageId: "e2e-m0",
						quote: "fog",
						comment: "?",
						answer: "seeded answer",
						at: 0
					}
				]
			})
		);
	});
	await page.addInitScript(() => {
		localStorage.setItem("ccez-mock-chat-ms", "2500");
	});
	await page.goto("/");
	const article = page.locator("article.assistant").first();
	await expect(article).toBeVisible({ timeout: 60_000 });
	// Both badges stamp; the answered one is orange from boot.
	const badges = page.locator("button.ccez-ann-badge");
	await expect(badges).toHaveCount(2, { timeout: 10_000 });
	// The waiting ask relaunches on boot: blue turns orange alone.
	await expect(page.locator("button.ccez-ann-badge.ans-ready")).toHaveCount(2, {
		timeout: 30_000
	});
	// And the answered draft never refired: opening its badge
	// shows the seeded answer (a refire would mock-overwrite it).
	const done = page.locator("button.ccez-ann-badge.ans-ready").nth(1);
	await done.focus();
	await page.keyboard.press("Enter");
	const card = page.locator(".ann-answer");
	await expect(card).toBeVisible({ timeout: 10_000 });
	await expect(card).toContainText("seeded answer");
});

/** A quote living in two same-reply paragraphs resolves its own: the
Chinese 旅行 (second match) opens its paragraph's pinyin, never the
Japanese paragraph's furigana. */
test("second-occurrence quote opens its own paragraph's readings", async ({
	page
}) => {
	test.setTimeout(120_000);
	await seedChat(page, [
		{
			role: "assistant",
			content: "日本語の旅行は楽しいです。\n\n北京旅行很好。"
		}
	]);
	await page.addInitScript(() => {
		localStorage.setItem("ccez-mock-chat-ms", "2500");
	});
	await page.goto("/");
	const article = page.locator("article.assistant");
	await expect(article).toBeVisible({ timeout: 60_000 });
	// Rect of the second 旅行 (the Chinese one): badge chrome stays
	// out so offsets map onto visible text, like quoteRect.
	const rect = await page.evaluate(() => {
		const root = document.querySelectorAll("article .rendered")[0];
		if (!root) throw new Error("no article");
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		const texts: Text[] = [];
		while (walker.nextNode()) {
			const node = walker.currentNode;
			const parent = node.parentNode;
			if (parent instanceof Element && parent.closest("[data-ann-badge]"))
				continue;
			if (node instanceof Text) texts.push(node);
		}
		const hay = texts.map((t) => t.textContent ?? "").join("");
		const first = hay.indexOf("旅行");
		const at = hay.indexOf("旅行", first + 1);
		if (at < 0) throw new Error("second match missing");
		const nodeAt = (flat: number): [Text, number] => {
			let rest = flat;
			for (const t of texts) {
				const len = (t.textContent ?? "").length;
				if (rest <= len) return [t, rest];
				rest -= len;
			}
			const last = texts[texts.length - 1];
			if (!last) throw new Error("no text");
			return [last, (last.textContent ?? "").length];
		};
		const [startNode, startOff] = nodeAt(at);
		const [endNode, endOff] = nodeAt(at + 2);
		const range = document.createRange();
		range.setStart(startNode, startOff);
		range.setEnd(endNode, endOff);
		return range.getBoundingClientRect().toJSON() as {
			x: number;
			y: number;
			width: number;
			height: number;
		};
	});
	await page.mouse.move(rect.x + 1, rect.y + rect.height / 2);
	await page.mouse.down();
	await page.mouse.move(rect.x + rect.width - 1, rect.y + rect.height / 2, {
		steps: 8
	});
	await page.mouse.up();
	await expect(page.locator(".sel-menu")).toBeVisible({ timeout: 10_000 });
	// Shift+A opens the box (bare A files and sends at once now).
	await page.keyboard.press("A");
	await askAtFile(page, "what does this mean?");
	const ready = page.locator("button.ccez-ann-badge.ans-ready");
	await ready.click();
	const card = page.locator(".ann-answer");
	await expect(card).toBeVisible({ timeout: 10_000 });
	// Pinyin for the Chinese quote (lǚ), never Japanese furigana.
	const panel = page.locator(".sel-pinyin");
	await expect(panel).toBeVisible({ timeout: 10_000 });
	await expect(panel).toContainText("lǚ");
});

/** ⌘D is the notes' (owner, 2026-11-05: never a bookmark): over a
badge that note goes, over a message every note on it while the
message stays, and with nothing under the pointer it still never
reaches the browser (no bookmark). This preview has no shell, so it is
the website's path. */
test("⌘D deletes notes, never the message, never a bookmark", async ({
	page
}) => {
	// A message of the owner's first: the reply's badges sit below the
	// sticky header, where the pointer can reach them.
	await seedChat(page, [
		{ role: "user", content: "Describe a quiet morning by the river." },
		{ role: "assistant", content: "the riverbank at dawn holds the fog" }
	]);
	await page.goto("/");
	const article = page.locator("article.assistant");
	await expect(article).toBeVisible({ timeout: 60_000 });
	for (const word of ["riverbank", "dawn", "fog"]) {
		await dragQuote(page, 1, word);
		await page.keyboard.press("a");
	}
	const badges = page.locator("button.ccez-ann-badge");
	await expect(badges).toHaveCount(3, { timeout: 10_000 });
	await page.evaluate(() => {
		const w = window as unknown as { cmdD: boolean[] };
		w.cmdD = [];
		window.addEventListener("keydown", (e) => {
			if (e.metaKey && e.key.toLowerCase() === "d")
				w.cmdD.push(e.defaultPrevented);
		});
	});
	const blur = () =>
		page.evaluate(() =>
			(document.activeElement as HTMLElement | null)?.blur?.()
		);
	// Over one badge: that note alone.
	const box = await badges.first().boundingBox();
	if (!box) throw new Error("badge has no box");
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.waitForTimeout(300);
	await blur();
	await page.keyboard.press("Meta+d");
	await expect(badges).toHaveCount(2);
	// Over the message: the rest of its notes; the message stays.
	const row = await article.boundingBox();
	if (!row) throw new Error("article has no box");
	await page.mouse.move(row.x + row.width - 12, row.y + row.height / 2);
	await page.waitForTimeout(300);
	await blur();
	await page.keyboard.press("Meta+d");
	await expect(badges).toHaveCount(0);
	await expect(article).toContainText("the riverbank at dawn holds the fog");
	// Nothing under the pointer: nothing happens, and no bookmark.
	await page.mouse.move(2, 2);
	await page.keyboard.press("Meta+d");
	await expect(article).toHaveCount(1);
	const prevented = await page.evaluate(
		() => (window as unknown as { cmdD: boolean[] }).cmdD
	);
	// Every ⌘D that reached the page's bubble phase was already claimed
	// (the message's is stopped outright): none was left to the browser.
	expect(prevented.length).toBeGreaterThan(0);
	expect(prevented.every(Boolean)).toBe(true);
});

/** Arguing with an answer: Reply opens the field, a reply joins a
thread under the answer (never a second card), its answer lands there,
and the thread survives a reload. Typing in the field never fires
shortcuts. */
test("replies thread under the answer in the same card", async ({ page }) => {
	await seedChat(page, [
		{ role: "assistant", content: "the riverbank at dawn holds the fog" }
	]);
	await page.addInitScript(() => {
		const key = "ccez-llm-annotations-v1";
		if (localStorage.getItem(key)) return;
		localStorage.setItem(
			key,
			JSON.stringify({
				"e2e-chat": [
					{
						id: "ann-1",
						messageId: "e2e-m0",
						quote: "riverbank",
						comment: "",
						answer: "Riverbank."
					}
				]
			})
		);
	});
	await page.goto("/");
	const ready = page.locator("button.ccez-ann-badge.ans-ready");
	await expect(ready).toBeVisible({ timeout: 60_000 });
	await ready.focus();
	await page.keyboard.press("Enter");
	const card = page.locator(".ann-answer");
	await expect(card).toBeVisible({ timeout: 10_000 });
	const field = card.getByRole("textbox", { name: "Reply to this answer" });
	// The field waits for R; desktop shows no Reply button.
	await expect(field).toHaveCount(0);
	await expect(card.getByRole("button", { name: "Reply" })).toHaveCount(0);
	await page.keyboard.press("r");
	await expect(field).toBeFocused();
	// The card takes its width once; typing never stretches it.
	// Layout width: the open ramp scales the box for its first frames.
	const width = (): Promise<number> =>
		card.evaluate((el) => (el as HTMLElement).offsetWidth);
	const opened = await width();
	// Letters that are shortcuts elsewhere (e edits, a annotates).
	await page.keyboard.type("are you sure about that?");
	await expect(field).toHaveValue("are you sure about that?");
	expect(await width()).toBe(opened);
	await page.keyboard.press("Enter");
	await expect(page.locator(".ann-answer")).toHaveCount(1);
	await expect(card.locator(".ann-thread-q")).toHaveText(
		"are you sure about that?"
	);
	await expect(card.locator(".ann-thread-a").first()).toContainText(
		"Mock reply",
		{ timeout: 15_000 }
	);
	await expect(field).toHaveValue("");
	// The thread is saved with the note.
	await page.reload();
	await expect(ready).toBeVisible({ timeout: 60_000 });
	await ready.focus();
	await page.keyboard.press("Enter");
	await expect(page.locator(".ann-answer .ann-thread-q")).toHaveText(
		"are you sure about that?"
	);
});
