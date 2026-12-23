import { expect, test, type Page } from "./fixtures";
import { Buffer } from "node:buffer";
import { dragQuote, quoteRect, seedChat } from "./helpers";

const SENTENCE = "テストを確認しました。何かお手伝いできることはありますか？";

async function openSample(page: Page, content = SENTENCE): Promise<void> {
	await seedChat(page, [{ role: "assistant", content }]);
	await page.goto("/");
	await expect(page.locator("article .rendered").first()).toBeVisible();
}

/** The sentence pick holds wherever in it the triple-click lands. */
test("triple-click on the second sentence selects that sentence", async ({
	page
}) => {
	await openSample(page);
	const body = page.locator("article .rendered").first();
	const box = await body.boundingBox();
	if (!box) throw new Error("message has no box");
	await page.mouse.click(box.x + box.width * 0.7, box.y + box.height / 2, {
		clickCount: 3
	});
	await expect(page.locator(".sel-menu")).toBeVisible();
	const selected = await page.evaluate(
		() => window.getSelection()?.toString() ?? ""
	);
	expect(selected).toBe("何かお手伝いできることはありますか？");
});

/** Clicking inside a live highlight clears the highlight AND the menu —
neither strands the other. */
test("clicking inside the highlight clears it with the menu", async ({
	page
}) => {
	await openSample(page);
	const body = page.locator("article .rendered").first();
	const box = await body.boundingBox();
	if (!box) throw new Error("message has no box");
	const y = box.y + box.height / 2;
	await page.mouse.move(box.x + 10, y);
	await page.mouse.down();
	await page.mouse.move(box.x + 150, y, { steps: 5 });
	await page.mouse.up();
	await expect(page.locator(".sel-menu")).toBeVisible();
	await page.mouse.click(box.x + 60, y);
	const selected = await page.evaluate(
		() => window.getSelection()?.toString() ?? ""
	);
	expect(selected).toBe("");
	await expect(page.locator(".sel-menu")).toHaveCount(0);
});

/** Clicking a stale highlight (menu already faded) clears it without
re-summoning the menu. */
test("clicking a stale highlight never brings the menu back", async ({
	page
}) => {
	await openSample(page);
	// The timers below run on the test's clock, not the wall's.
	await page.clock.install();
	const body = page.locator("article .rendered").first();
	const box = await body.boundingBox();
	if (!box) throw new Error("message has no box");
	const y = box.y + box.height / 2;
	await page.mouse.move(box.x + 170, y);
	await page.mouse.down();
	await page.mouse.move(box.x + 300, y, { steps: 5 });
	await page.mouse.up();
	await expect(page.locator(".sel-menu")).toBeVisible();
	await page.clock.fastForward(2700);
	await expect(page.locator(".sel-menu")).toHaveCount(0);
	await page.mouse.click(box.x + 200, y);
	const selected = await page.evaluate(
		() => window.getSelection()?.toString() ?? ""
	);
	expect(selected).toBe("");
	await expect(page.locator(".sel-menu")).toHaveCount(0);
});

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

/** Clicking off an empty draft cancels: no ghost annotation is filed. */
test("clicking off an empty draft cancels the annotation", async ({ page }) => {
	await openAnnotate(page, "確認しました");
	await page.mouse.click(10, 300);
	await expect(page.locator(".ann-pop")).toHaveCount(0);
	await expect(page.locator(".prompt-tools .ann-pill")).toHaveCount(0);
});

/** Escape cancels the fresh pill: no badge, no pill. */
test("escape cancels the fresh annotation pill", async ({ page }) => {
	await openAnnotate(page, "確認しました");
	await page.keyboard.press("Escape");
	await expect(page.locator(".ann-pop")).toHaveCount(0);
	await expect(page.locator("button.ccez-ann-badge")).toHaveCount(0);
	// Cancel must not strand a wash: the fade ramp settles (hysteresis
	// plus ramp), then no graded name may hold ranges and no DOM marks
	// may remain — an orphaned dim/faint twin reads as a stuck wash
	// and blinks on the next paint.
	await page.waitForTimeout(600);
	const leftover = await page.evaluate(() => {
		const reg = (
			window as unknown as {
				CSS?: { highlights?: { get(name: string): Set<Range> | undefined } };
			}
		).CSS?.highlights;
		const names = ["ccez-ann", "ccez-ann-d1", "ccez-ann-d2", "ccez-ann-d3"];
		return {
			ranges: names.flatMap((n) => [...(reg?.get(n) ?? [])]).length,
			marks: document.querySelectorAll("mark.ccez-ann").length
		};
	});
	expect(leftover.ranges).toBe(0);
	expect(leftover.marks).toBe(0);
});

/** Escape cancels an Arabic draft with no stranded highlight or wash:
RTL washes stamp DOM marks (the registry overpaints Arabic), so an
unwashed mark here reads as a highlight that never went away. */
test("escape cancels an arabic draft cleanly", async ({ page }) => {
	await openAnnotate(page, "والأفكار", "اللغة العربية جميلة والأفكار عميقة");
	await expect(page.locator(".ann-pop")).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(page.locator(".ann-pop")).toHaveCount(0);
	await expect(page.locator("button.ccez-ann-badge")).toHaveCount(0);
	await page.waitForTimeout(600);
	const leftover = await page.evaluate(() => {
		const reg = (
			window as unknown as {
				CSS?: { highlights?: { get(name: string): Set<Range> | undefined } };
			}
		).CSS?.highlights;
		const names = ["ccez-ann", "ccez-ann-d1", "ccez-ann-d2", "ccez-ann-d3"];
		return {
			ranges: names.flatMap((n) => [...(reg?.get(n) ?? [])]).length,
			marks: document.querySelectorAll("mark.ccez-ann").length
		};
	});
	expect(leftover.ranges).toBe(0);
	expect(leftover.marks).toBe(0);
});

const AR_PARAGRAPH =
	"Here is an arabic paragraph for you:\n\nاللغة العربية من أجمل لغات العالم وأغناها، فهي لغة القرآن الكريم ولغة الشعر والأدب والحكمة. تتميز بثراء مفرداتها وجمال أسلوبها وقدرتها على التعبير عن أدق المشاعر والأفكار. من تعلمها أدرك سحر بيانها، ومن قرأ أدبها اكتشف كنوزًا من المعرفة والثقافة تمتد عبر قرون طويلة.";

/** Hovering an answered Arabic badge moves nothing: no duplicated
words, no reflow — hovering والأفكار once pulled أدرك up a line
and shoved the quote sideways. */
test("hovering an arabic badge moves no text", async ({ page }) => {
	test.setTimeout(120_000);
	await seedChat(page, [{ role: "assistant", content: AR_PARAGRAPH }]);
	await page.addInitScript(() => {
		const raw = window.localStorage.getItem("ccez-llm-settings-v1");
		const prev = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
		window.localStorage.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ ...prev, fontScale: 3.7 })
		);
	});
	await page.goto("/");
	await expect(page.locator("article .rendered").first()).toBeVisible({
		timeout: 60_000
	});
	// Two annotations on the message: filing asks at once (the
	// mock provider answers), so both badges land orange. The
	// shift showed with two badges up, mid-restyle — hover must
	// move nothing even then.
	await dragQuote(page, 0, "العربية");
	await page.locator('.sel-menu button:has-text("Annotate")').click();
	await expect(page.locator(".ann-pop")).toBeVisible();
	await page.keyboard.press("Enter");
	await expect(page.locator("button.ccez-ann-badge")).toHaveCount(1);
	await dragQuote(page, 0, "والأفكار");
	await page.locator('.sel-menu button:has-text("Annotate")').click();
	await expect(page.locator(".ann-pop")).toBeVisible();
	await page.locator(".ann-pop textarea").fill("what does this mean?");
	await page.keyboard.press("Enter");
	const readies = page.locator("button.ccez-ann-badge.ans-ready");
	await expect(readies).toHaveCount(2, { timeout: 20_000 });
	const steady = await readies
		.nth(1)
		.evaluate((el) => getComputedStyle(el).animationName);
	expect(steady).not.toContain("ann-badge-wait");
	const ready = readies.nth(1);
	const snap = (): Promise<{
		base: string;
		adrak: number;
		anchors: number;
		marks: number;
		lines: number;
		anchorRect: { x: number; y: number; width: number; height: number } | null;
		sameBadge: boolean;
	}> =>
		page.evaluate(() => {
			const w = window as unknown as {
				__b?: Element | null;
				CSS?: { highlights?: { get(name: string): Set<Range> | undefined } };
			};
			const root = document.querySelector("article .rendered");
			// The badge wash paints the shared Highlight registry (no DOM
			// marks), so count registry ranges plus any DOM marks.
			const reg = w.CSS?.highlights;
			const washed = [
				"ccez-ann",
				"ccez-ann-d1",
				"ccez-ann-d2",
				"ccez-ann-d3"
			].flatMap((n) => [...(reg?.get(n) ?? [])]).length;
			const walker = document.createTreeWalker(
				root ?? document.body,
				NodeFilter.SHOW_TEXT
			);
			const parts: string[] = [];
			let node: Node | null;
			while ((node = walker.nextNode())) {
				const parent = node.parentElement;
				if (parent?.closest("[data-ann-badge], rt, rp, .frt, .frb, button"))
					continue;
				parts.push(node.textContent ?? "");
			}
			const base = parts.join("");
			const anchor = document.querySelector(
				"article .rendered span.ccez-ann-anchor"
			);
			const rect = anchor?.getBoundingClientRect();
			const badge = document.querySelector("button.ccez-ann-badge");
			const sameBadge = w.__b === undefined ? true : w.__b === badge;
			w.__b = badge;
			const para = [...(root?.querySelectorAll("p") ?? [])].find((p) =>
				(p.textContent ?? "").includes("والأفكار")
			);
			return {
				base,
				adrak: base.split("أدرك").length - 1,
				anchors: document.querySelectorAll(
					"article .rendered span.ccez-ann-anchor"
				).length,
				marks:
					washed +
					document.querySelectorAll("article .rendered mark.ccez-ann").length,
				lines: para?.getClientRects().length ?? -1,
				anchorRect: rect
					? { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
					: null,
				sameBadge
			};
		});
	const hoverReady = async (): Promise<void> => {
		// At loupe type the badge rides below the fold: hover()
		// scrolls it into view and checks the hit target, so a
		// covered badge fails loudly instead of passing vacuously.
		// The scroll can still be settling when the pointer arrives
		// (the badge glides out from under it and no wash paints):
		// re-hover until the wash reads, then let layout settle.
		// The badge sits centered and still (the one scroll of this
		// test happened before the before-shot, so every rect below
		// shares its viewport): hover it in place.
		await ready.hover();
		// The pointer must genuinely sit on the badge: a miss
		// passes the no-reflow asserts vacuously, so fail here.
		const hovered = await page.evaluate(() => {
			const el = document.querySelector("button.ccez-ann-badge:hover");
			return el?.textContent ?? null;
		});
		// Badge 2's quote is the one under test (its hover once
		// pulled أدرك up a line).
		expect(hovered).toBe("2");
		// RTL quotes wash through legacy DOM marks, LTR through the
		// Highlight registry: either proves the hover landed on a
		// painted quote (and settles the layout before the snap).
		await page.waitForFunction(
			() => {
				const reg = (
					window as unknown as {
						CSS?: {
							highlights?: { get(name: string): Set<Range> | undefined };
						};
					}
				).CSS?.highlights;
				const painted =
					(reg?.get("ccez-ann")?.size ?? 0) +
					document.querySelectorAll("mark.ccez-ann").length;
				return painted > 0;
			},
			null,
			{ timeout: 2_000 }
		);
		await page.waitForTimeout(600);
	};
	// At loupe type the badge rides below the fold: center it first
	// (instant, no glide) so the pointer can land. Everything after
	// shares this scroll position, so rects stay comparable.
	await ready.evaluate((el) =>
		el.scrollIntoView({ block: "center", behavior: "instant" })
	);
	// Park the pointer off-message so the before shot is wash-free.
	await page.mouse.move(4, 4);
	await page.waitForTimeout(600);
	const before = await snap();
	// Cycle the hover: off, on, off, on — a reflow that accumulates
	// (or only shows after a leaving fade) must fail here, not just
	// on the first paint.
	await hoverReady();
	const once = await snap();
	await page.mouse.move(4, 4);
	await page.waitForTimeout(600);
	await hoverReady();
	const after = await snap();
	// The wash legitimately appears; the text must not change.
	expect(after.marks).toBeGreaterThan(0);
	expect(after.base).toBe(before.base);
	expect(after.adrak).toBe(1);
	expect(after.anchors).toBe(2);
	expect(after.sameBadge).toBe(true);
	expect(after.lines).toBe(before.lines);
	expect(once.lines).toBe(before.lines);
	if (!before.anchorRect || !after.anchorRect)
		throw new Error("anchor lost its box on hover");
	for (const key of ["x", "y", "width", "height"] as const) {
		expect(
			Math.abs(after.anchorRect[key] - before.anchorRect[key]),
			`anchor ${key} moved on hover`
		).toBeLessThanOrEqual(1);
	}
});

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

/** The in-place edit keeps the raw text: fenced code edits plain (the
composer is a textarea now — highlighting lives in history only). */
test("in-place edit keeps the raw fence text", async ({ page }) => {
	await seedChat(page, [
		{ role: "user", content: "```python\nprint('hi')\n```" }
	]);
	await page.goto("/");
	const article = page.locator("article.user");
	await expect(article).toBeVisible();
	await article.hover();
	await article
		.locator('.actions button[aria-label="Edit this message"]')
		.click();
	const inline = page.locator(".msg-edit .ta-input");
	await expect(inline).toHaveValue("```python\nprint('hi')\n```");
	// Cancel keeps history untouched.
	await page.keyboard.press("Escape");
	await expect(page.locator(".msg-edit")).toHaveCount(0);
	await expect(page.locator("article.user .rendered")).toContainText("print");
});

/** Hovering an own message and hitting E starts editing it. */
test("E key edits the hovered own message", async ({ page }) => {
	await seedChat(page, [{ role: "user", content: "helo world" }]);
	await page.goto("/");
	const article = page.locator("article.user");
	await expect(article).toBeVisible();
	// Click first: focus starts in the prompt, which owns keystrokes.
	await article.locator(".rendered").click();
	await article.hover();
	await page.keyboard.press("e");
	await expect(page.locator(".msg-edit .ta-input")).toHaveValue("helo world");
	// Esc cancels: history untouched, the inline editor unmounts, the
	// composer stays empty.
	await page.keyboard.press("Escape");
	await expect(page.locator(".msg-edit")).toHaveCount(0);
	await expect(page.locator(".prompt .ta-input")).not.toHaveValue(/helo world/);
	await expect(page.locator("article.user .rendered")).toContainText(
		"helo world"
	);
});

/** Multi-paragraph quotes wash without painting the paragraph gaps: no
whitespace-only marks, no layout growth while the wash is on, and a
live highlight survives hovering the badge on and off. */
test("multi-paragraph wash paints no gaps and keeps the highlight", async ({
	page
}) => {
	await seedChat(page, [
		{
			role: "assistant",
			content:
				"First paragraph here.\n\nSecond paragraph here.\n\nThird paragraph here."
		}
	]);
	await page.goto("/");
	const body = page.locator("article .rendered").first();
	await expect(body).toBeVisible();
	// Selectable text nodes: skip badge chrome and inter-block gaps.
	const selectAcross = (from: number, to: number) =>
		page.evaluate(
			([a, b]: number[]) => {
				const texts: Text[] = [];
				const walker = document.createTreeWalker(
					document.querySelector("article .rendered"),
					NodeFilter.SHOW_TEXT
				);
				while (walker.nextNode()) {
					const node = walker.currentNode;
					const parent = node.parentNode;
					if (parent instanceof Element && parent.closest("[data-ann-badge]"))
						continue;
					if (node instanceof Text && /\S/.test(node.textContent ?? ""))
						texts.push(node);
				}
				const first = texts[0];
				const last = texts[texts.length - 1];
				if (!first || !last || a === undefined || b === undefined)
					throw new Error("no text");
				window.getSelection()?.setBaseAndExtent(first, a, last, b);
				return window.getSelection()?.toString() ?? "";
			},
			[from, to] as [number, number]
		);
	expect(await selectAcross(6, 5)).toBe(
		"paragraph here.\n\nSecond paragraph here.\n\nThird"
	);
	await page.mouse.up();
	await expect(page.locator(".sel-menu")).toBeVisible();
	await page.locator('.sel-menu button:has-text("Annotate")').click();
	await expect(page.locator(".ann-pop")).toBeVisible();
	await page.keyboard.press("Enter");
	const badge = page.locator("button.ccez-ann-badge");
	await expect(badge).toHaveCount(1);
	const snapshot = () =>
		page.evaluate(() => {
			const root = document.querySelector("article .rendered");
			// The preview wash paints Highlight ranges (no DOM marks) —
			// under any graded ramp name mid-fade, so union all three.
			const reg = (
				window as unknown as {
					CSS?: { highlights?: { get(name: string): Set<Range> | undefined } };
				}
			).CSS?.highlights;
			const names = ["ccez-ann", "ccez-ann-d1", "ccez-ann-d2", "ccez-ann-d3"];
			const ranges = names
				.flatMap((n) => [...(reg?.get(n) ?? [])])
				.map((r) => r.toString());
			const box = root
				?.querySelector("button.ccez-ann-badge")
				?.getBoundingClientRect();
			return {
				rangeCount: ranges.length,
				blankRanges: ranges.filter((text) => !/\S/.test(text ?? "")).length,
				badgeY: box ? Math.round(box.y) : -1,
				height: root?.getBoundingClientRect().height
			};
		});
	const washed = await snapshot();
	expect(washed.rangeCount).toBeGreaterThan(0);
	expect(washed.blankRanges).toBe(0);
	// A live highlight inside the washed region survives hover on/off
	// (re-anchor by content: the badge anchor splits text nodes, so
	// node order never survives stamping).
	const reselected = await page.evaluate(() => {
		const walker = document.createTreeWalker(
			document.querySelector("article .rendered"),
			NodeFilter.SHOW_TEXT
		);
		while (walker.nextNode()) {
			const node = walker.currentNode;
			const text = node instanceof Text ? (node.textContent ?? "") : "";
			const at = text.indexOf("paragraph here.");
			if (at >= 0) {
				window.getSelection()?.setBaseAndExtent(node, at, node, at + 9);
				return window.getSelection()?.toString() ?? "";
			}
		}
		throw new Error("no target");
	});
	expect(reselected).toBe("paragraph");
	const box = await badge.boundingBox();
	if (!box) throw new Error("badge has no box");
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.waitForTimeout(300);
	const hovered = await snapshot();
	expect(hovered.rangeCount).toBeGreaterThan(0);
	expect(hovered.blankRanges).toBe(0);
	expect(hovered.height).toBe(washed.height);
	expect(hovered.badgeY).toBe(washed.badgeY);
	expect(
		await page.evaluate(() => window.getSelection()?.toString() ?? "")
	).toBe("paragraph");
	await page.mouse.move(4, 4);
	await page.waitForTimeout(400);
	const left = await snapshot();
	expect(left.height).toBe(washed.height);
	expect(left.badgeY).toBe(washed.badgeY);
	expect(
		await page.evaluate(() => window.getSelection()?.toString() ?? "")
	).toBe("paragraph");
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

/** Saving a bullet-spanning annotation with Enter leaves no native
highlight behind: the quote keeps its badge and wash, but the
selection itself is gone. */
test("annotating bullets and saving with Enter clears the highlight", async ({
	page
}) => {
	await seedChat(page, [
		{
			role: "assistant",
			content:
				"Points:\n\n- 越えた (koeta) = crossed\n- 友情 (yujo) = friendship"
		}
	]);
	await page.goto("/");
	const body = page.locator("article .rendered").first();
	await expect(body).toBeVisible();
	const first = body.locator("li").nth(0);
	const second = body.locator("li").nth(1);
	const a = await first.boundingBox();
	const b = await second.boundingBox();
	if (!a || !b) throw new Error("bullets have no boxes");
	// Real press to normalize the click guard, then a real range over
	// both bullets before the matching mouseup summons the menu.
	await page.mouse.click(a.x + 5, a.y + 5);
	await page.mouse.move(b.x + b.width - 5, b.y + 5);
	await page.mouse.down();
	await page.evaluate(() => {
		const items = [...document.querySelectorAll("article .rendered li")];
		if (items.length < 2) throw new Error("no bullets");
		const range = document.createRange();
		range.setStart(items[0].firstChild, 0);
		const last = items[1].lastChild;
		range.setEnd(last, last.textContent?.length ?? 0);
		window.getSelection()?.removeAllRanges();
		window.getSelection()?.addRange(range);
	});
	await page.mouse.up();
	await expect(page.locator(".sel-menu")).toBeVisible();
	await page.locator('.sel-menu button:has-text("Annotate")').click();
	await expect(page.locator(".ann-pop")).toBeVisible();
	await page.keyboard.press("Enter");
	await expect(page.locator(".ann-pop")).toHaveCount(0);
	expect(
		await page.evaluate(() => window.getSelection()?.toString() ?? "")
	).toBe("");
	// The save itself worked: one badge stamped on the quote, and the
	// steady state carries no wash — badges alone mark saved quotes.
	expect(await page.locator("article .rendered [data-ann-badge]").count()).toBe(
		1
	);
	// Past the pill fade (160ms): steady state carries no wash —
	// badges alone mark saved quotes (the Highlight wash clears
	// instantly, no fade-out).
	await page.waitForTimeout(600);
	expect(
		await page.evaluate(
			() =>
				(
					window as unknown as {
						CSS?: { highlights?: { has(name: string): boolean } };
					}
				).CSS?.highlights?.has("ccez-ann") ?? false
		)
	).toBe(false);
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

/** Each baked annotation copies from the sent-refs card's icon button. */
test("sent-refs card copies one annotation", async ({ page }) => {
	await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
	// A leading assistant message pushes the user article down: the
	// count pill floats above its message and is unhittable at the
	// viewport's top edge.
	await seedChat(page, [
		{ role: "assistant", content: "noted" },
		{
			role: "user",
			content: 'explain this\n\nAnnotated selections:\n1. "bonjour" — greeting?'
		}
	]);
	await page.goto("/");
	// Click-toggled (hover never opens it).
	await page.locator(".ann-refs-pill").first().click();
	await page.locator(".ann-refs-copy").first().click();
	await expect(page.locator(".toast")).toHaveText("Copied", {
		timeout: 10_000
	});
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
		'"bonjour" — greeting?'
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
	await page.goto("/");
	await expect(page.locator("article.user")).toHaveCount(1);
	await page.locator(".ann-refs-pill").first().click();
	await page.locator(".ann-refs-clear").first().click();
	await expect(page.locator(".toast")).toHaveText("Sent annotations cleared", {
		timeout: 10_000
	});
	await expect(page.locator("article.user")).toHaveCount(0);
});

/** Sent-refs quote jumps to the quoted message — not the sender — and
flashes the quote through the Highlight registry (zero DOM churn, so
the badge anchor never moves; the jump clears the hover wash first,
so no twin layers under the flash). */
test("sent-refs quote jumps to the quoted text with a flash", async ({
	page
}) => {
	const sentence =
		"The quick brown fox jumps over the lazy dog near the riverbank.";
	const filler = Array.from(
		{ length: 10 },
		(_, i) => `Filler ${i}. ${sentence} ${sentence}`
	).join("\n\n");
	await seedChat(page, [
		{
			role: "assistant",
			content: `Kyoto in spring is lovely and bright\n\n${filler}`
		},
		{
			role: "user",
			content: 'explain this\n\nAnnotated selections:\n1. "spring" — ?'
		}
	]);
	await page.goto("/");
	await expect(page.locator("article .rendered").first()).toBeVisible();
	// Park at the bottom (on the sender) so the jump travels back up.
	await page.evaluate(() => {
		const box = document.querySelector(".messages") as HTMLElement;
		box.style.scrollBehavior = "auto";
		box.scrollTo({ top: 999999 });
	});
	const top = await page.evaluate(
		() => document.querySelector(".messages")?.scrollTop ?? 0
	);
	expect(top).toBeGreaterThan(100);
	await page.locator(".ann-refs-pill").first().click();
	await page.locator(".ann-refs-quote").first().click();
	// The flash paints on the jump: a draft-yellow registry highlight
	// on the quote (polled — the lit phase counts). No DOM mark ever
	// mounts, so the badge anchor cannot move mid-blink.
	const flashSize = (): Promise<number> =>
		page.evaluate(() => {
			const reg = (
				window.CSS as unknown as {
					highlights?: { get(n: string): { size: number } | undefined };
				}
			).highlights;
			return reg?.get("ccez-ann-flash")?.size ?? 0;
		});
	await expect.poll(flashSize, { timeout: 5_000 }).toBeGreaterThan(0);
	// No Highlight twin layers under the flash (one landing, one shape):
	// the jump clears the hover wash first.
	const washed = await page.evaluate(() => {
		const reg = (
			window.CSS as unknown as {
				highlights?: { get(n: string): { size: number } | undefined };
			}
		).highlights;
		return ["ccez-ann", "ccez-ann-d1", "ccez-ann-d2", "ccez-ann-d3"].some(
			(name) => (reg?.get(name)?.size ?? 0) > 0
		);
	});
	expect(washed).toBe(false);
	await page.waitForTimeout(800);
	const after = await page.evaluate(
		() => document.querySelector(".messages")?.scrollTop ?? 0
	);
	expect(after).toBeLessThan(top - 50);
	// The flash releases itself: no highlight lingers in the registry
	// and no mark lingers in the message, and a failed re-locate
	// clears rather than stranding yellow.
	await expect.poll(flashSize, { timeout: 5_000 }).toBe(0);
	await expect(page.locator("mark.ccez-ann-flash")).toHaveCount(0, {
		timeout: 5_000
	});
});

/** A sent quote edited away everywhere falls back to the sending
message (cleared refs have no badge left to blink). Long messages
fold, so the landing reads off the scroll call itself, not movement. */
test("sent-refs missing quote falls back to the sender", async ({ page }) => {
	await page.addInitScript(() => {
		const seen: string[] = [];
		const orig = Element.prototype.scrollIntoView;
		Element.prototype.scrollIntoView = function (
			opts?: ScrollIntoViewOptions | boolean
		): void {
			seen.push(`${(this as Element).id}:${JSON.stringify(opts)}`);
			(window as unknown as { __siv?: string[] }).__siv = seen;
			orig.call(this, opts);
		};
	});
	await seedChat(page, [
		{ role: "assistant", content: "noted" },
		{
			role: "user",
			content: 'explain this\n\nAnnotated selections:\n1. "bonjour" — greeting?'
		}
	]);
	await page.goto("/");
	await page.locator(".ann-refs-pill").first().click();
	await page.locator(".ann-refs-quote").first().click();
	await page.waitForTimeout(500);
	const seen = await page.evaluate(
		() => (window as unknown as { __siv?: string[] }).__siv ?? []
	);
	expect(seen).toContain('msg-1:{"block":"center","behavior":"smooth"}');
});

/** The sent-refs pencil edits the note in the row (desktop): Enter
rebakes the message in place — no resend, no composer detour — and
focus parks back on the pencil. */
test("sent-refs pencil edits the note in the row", async ({ page }) => {
	await seedChat(page, [
		{ role: "assistant", content: "noted" },
		{
			role: "user",
			content: 'explain this\n\nAnnotated selections:\n1. "bonjour" — greeting?'
		}
	]);
	await page.goto("/");
	await page.locator(".ann-refs-pill").first().click();
	await page.locator(".ann-refs-pencil").first().click();
	const field = page.locator(".ann-refs-input");
	await expect(field).toHaveValue("greeting?");
	await field.click();
	await page.keyboard.press("End");
	await page.keyboard.type("!!");
	await page.keyboard.press("Enter");
	await expect(page.locator(".ann-refs-comment").first()).toHaveText(
		"greeting?!!"
	);
	// The pill count stands, focus is back on the pencil, nothing resent.
	await expect(page.locator(".ann-refs-pencil").first()).toBeFocused();
	await expect(page.locator(".ann-refs-pill").first()).toHaveText("1");
	await expect(page.locator("article.assistant")).toHaveCount(1);
});

/** Escape cancels the sent-refs row edit: the stored note stands and
the card stays open for a second Esc. */
test("sent-refs row edit cancels on Escape", async ({ page }) => {
	await seedChat(page, [
		{ role: "assistant", content: "noted" },
		{
			role: "user",
			content: 'explain this\n\nAnnotated selections:\n1. "bonjour" — greeting?'
		}
	]);
	await page.goto("/");
	await page.locator(".ann-refs-pill").first().click();
	await page.locator(".ann-refs-pencil").first().click();
	const field = page.locator(".ann-refs-input");
	await expect(field).toHaveValue("greeting?");
	await field.click();
	await page.keyboard.type("!!");
	await page.keyboard.press("Escape");
	await expect(field).toHaveCount(0);
	await expect(page.locator(".ann-refs-comment").first()).toHaveText(
		"greeting?"
	);
	await expect(page.locator(".ann-refs-pop").first()).toHaveCSS("opacity", "1");
});

/**
 * Annotation UX bucket (e2e; NOT run in the agent loop — the shared
 * dev-server port belongs to the human's session).
 *
 * Covers, with real layout:
 * 1. a mid-word drag keeps its highlight but files whole words;
 * 2. create textbox centers over narrow highlights, keeps cursor
 *    placement for wide ones; the Annotate button never moves;
 * 3. numbered badges scale with the message font size;
 * 4. empty annotations bake a "?" so the model sees the confusion;
 * 5. annotations-only messages render as an em-dash with the count UI above;
 * 6. review edit box: Enter saves, Save animates symmetrically, and the
 *    textarea stays readable in dark mode;
 * 7. off-chat drags never highlight above the cursor's current line.
 */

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

test("empty questions file and ask; rows never edit inline", async ({
	page
}) => {
	await seedChat(page, [
		{ role: "assistant", content: "alpha beta gamma delta" }
	]);
	await page.goto("/");
	const para = page.locator("article.assistant .rendered p").first();
	await expect(para).toBeVisible({ timeout: 60_000 });
	await para.dblclick({ position: { x: 10, y: 10 } });
	await expect(page.locator(".sel-menu")).toBeVisible();
	await page.locator('.sel-menu button:has-text("Annotate")').click();
	// Slow the ask so the badge stays waiting (a ready answer opens
	// its card, never the dock).
	await page.evaluate(() => localStorage.setItem("ccez-mock-chat-ms", "60000"));
	// Enter with no text files the empty question (no ghost): filing
	// asks it as "?" at once.
	await page.keyboard.press("Enter");
	await expect(
		page.locator("button.ccez-ann-badge.ans-waiting").first()
	).toBeVisible({ timeout: 30_000 });
	// A chat draft is already underway: filing must not clobber it.
	await page.locator(".prompt .ta-input").click();
	await page.keyboard.type("chat draft");
	// The badge opens the dock on its row: the empty comment shows
	// as a dash — no inline editor, no staged box (rewording opens
	// the edit card instead).
	await pinFiled(page);
	await expect(page.locator(".ann-wrap .review")).toHaveCSS("opacity", "1");
	await expect(page.locator(".review-comment").first()).toHaveText("—");
	await expect(page.locator(".review textarea")).toHaveCount(0);
	await expect(page.locator(".staged-pill")).toHaveCount(0);
	// The composer draft survived untouched (the pill fields its own box).
	const draft = await page.evaluate(
		() =>
			(
				document.querySelector(
					".prompt .ta-input"
				) as HTMLTextAreaElement | null
			)?.value ?? ""
	);
	expect(draft).toBe("chat draft");
});

test("gutter drags never highlight above the cursor line", async ({ page }) => {
	await seedChat(page, [
		{ role: "assistant", content: "aaa one\n\nbbb two\n\nccc three" }
	]);
	await page.goto("/");
	const body = page.locator("article.assistant .rendered").first();
	await expect(body).toBeVisible({ timeout: 60_000 });
	const target = body.locator("p").nth(2);
	const tbox = await target.boundingBox();
	if (!tbox) throw new Error("third paragraph has no box");
	// Press in the left gutter beside the third paragraph (off-chat),
	// drag into its middle, then run to the top edge (off-screen path
	// shares the same selectionchange trim).
	await page.mouse.move(6, tbox.y + tbox.height / 2);
	await page.mouse.down();
	await page.mouse.move(tbox.x + tbox.width / 2, tbox.y + tbox.height / 2, {
		steps: 8
	});
	await page.mouse.move(tbox.x + tbox.width / 2, 4, { steps: 4 });
	await page.mouse.move(tbox.x + tbox.width / 2, tbox.y + tbox.height / 2, {
		steps: 4
	});
	await page.mouse.up();
	const selected = await page.evaluate(
		() => window.getSelection()?.toString() ?? ""
	);
	// Nothing above the cursor's line ("aaa", "bbb") may highlight.
	expect(selected).not.toContain("aaa");
	expect(selected).not.toContain("bbb");
});

/** Filed-annotations card dismisses: Escape closes it, and so does a
press anywhere outside the card (the pill alone toggles). The pill
also shows the pointer hand. */
test("sent refs card dismisses on Escape and outside press", async ({
	page
}) => {
	await seedChat(page, [
		{ role: "assistant", content: "alpha beta gamma delta" },
		{ role: "user", content: 'go\n\nAnnotated selections:\n1. "alpha" — ?' }
	]);
	await page.goto("/");
	const user = page.locator("article.user").first();
	await expect(user).toBeVisible();
	const pill = user.locator(".ann-refs-pill");
	const pop = user.locator(".ann-refs-pop");
	await expect(pill).toHaveCSS("cursor", "pointer");
	await pill.click();
	await expect(pop).toHaveCSS("opacity", "1");
	await page.keyboard.press("Escape");
	// The card opens under the cursor, and hover alone holds opacity
	// at 1: step off first — only a still-open card survives that.
	await page.mouse.move(10, 300);
	await expect(pop).toHaveCSS("opacity", "0");
	await pill.click();
	await expect(pop).toHaveCSS("opacity", "1");
	await page.mouse.click(10, 300);
	await expect(pop).toHaveCSS("opacity", "0");
});

/** Tabbing through the badge edit card keeps it open: blur-save only
fires when focus leaves the card, not between its own buttons. */
test("tab through the badge edit card keeps it open", async ({ page }) => {
	test.setTimeout(120_000);
	await openAnnotate(page, "確認しました");
	await fastAsks(page);
	await page.locator(".ann-pop textarea").fill("typed");
	await page.keyboard.press("Enter");
	const badge = page.locator("button.ccez-ann-badge.ans-ready").first();
	await expect(badge).toBeVisible({ timeout: 30_000 });
	// Keyboard-activate the card, then E: the edit card opens
	// carrying the filed wording, focus landing in its field.
	await badge.focus();
	await page.keyboard.press("Enter");
	await expect(page.locator(".ann-answer")).toBeVisible({ timeout: 10_000 });
	await page.keyboard.press("e");
	const card = page.locator(".ann-pop");
	await expect(card).toBeVisible();
	const field = card.locator("textarea");
	await expect(field).toHaveValue("typed");
	// Tab walks the card's own controls (delete, mic, save — mic only
	// where dictation exists) and the card must never close under
	// keyboard traversal: focus stays inside throughout.
	await expect(field).toBeFocused();
	const insideCard = () =>
		page.evaluate(() => {
			const card = document.querySelector(".ann-pop");
			const active = document.activeElement;
			return !!card && !!active && card.contains(active);
		});
	for (let i = 0; i < 3; i++) {
		await page.keyboard.press("Tab");
		await expect(card).toBeVisible();
		expect(await insideCard()).toBe(true);
	}
	await expect(
		card.locator('button[aria-label="Save annotation"]')
	).toBeVisible();
	// Escape cancels the card itself.
	await page.keyboard.press("Escape");
	await expect(card).toHaveCount(0);
});

/** Hovering badges across two messages washes every quote: the shared
Highlight registry is painted by every message body, so a body holding
no ranges for the hovered id must never clear a wash another body
painted (assistant-to-user slides left the user quote dark), and
hovering must never re-stamp badges (rebuilt nodes read as marker
flicker). */
test("badge hover washes every quote across both messages", async ({
	page
}) => {
	await seedChat(page, [
		{
			role: "user",
			content:
				"The quick brown fox jumps over the lazy dog near the river bank."
		},
		{
			role: "assistant",
			content:
				"Pack my box with five dozen liquor jugs before the long winter voyage ends."
		}
	]);
	await page.goto("/");
	await expect(page.locator("article .rendered").first()).toBeVisible();
	const annotate = async (article: number, quote: string): Promise<void> => {
		await dragQuote(page, article, quote);
		await expect(page.locator(".sel-menu")).toBeVisible();
		await page.locator('.sel-menu button:has-text("Annotate")').click();
		await expect(page.locator(".ann-pop")).toBeVisible();
		await page.keyboard.press("Enter");
	};
	const badges = (role: "user" | "assistant") =>
		page.locator(`article.${role} button.ccez-ann-badge`);
	await annotate(0, "quick brown fox");
	await annotate(0, "lazy dog");
	await annotate(1, "five dozen liquor");
	await annotate(1, "winter voyage");
	await expect(badges("user")).toHaveCount(2);
	await expect(badges("assistant")).toHaveCount(2);
	// Tag the live badge nodes: any re-stamp (the flicker) swaps
	// nodes and drops the tags.
	await page.evaluate(() => {
		document.querySelectorAll("button.ccez-ann-badge").forEach((b, i) => {
			if (b instanceof HTMLElement) b.dataset.probe = `badge-${i}`;
		});
	});
	const washedText = () =>
		page.evaluate(() => {
			const reg = (
				window as unknown as {
					CSS?: { highlights?: { get(name: string): Set<Range> | undefined } };
				}
			).CSS?.highlights;
			// The badge anchors mid-quote, so its digit rides inside
			// the washed range text ("quick br1own fox"): strip digits
			// before matching the quote back.
			return [...(reg?.get("ccez-ann") ?? [])]
				.map((r) => r.toString().replace(/\d/g, ""))
				.join(" ");
		});
	const hoverBadge = async (
		role: "user" | "assistant",
		nth: number,
		word: string,
		visible: { article: number; quote: string } | null = null
	): Promise<void> => {
		if (visible) {
			// Registry ranges are not visible paint: clip the quote's
			// lines unhovered, then hovered — the wash must change
			// pixels (badges carry no :hover styling, so any change in
			// the static clip is the yellow).
			const clip = await quoteRect(page, visible.article, visible.quote);
			await page.mouse.move(4, 4);
			await page.waitForTimeout(400);
			const bare = await page.screenshot({ clip });
			const badge = badges(role).nth(nth);
			const box = await badge.boundingBox();
			if (!box) throw new Error("badge has no box");
			await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
			await page.waitForTimeout(300);
			expect(await washedText()).toContain(word);
			const washed = await page.screenshot({ clip });
			expect(Buffer.compare(bare, washed) !== 0).toBe(true);
			return;
		}
		const badge = badges(role).nth(nth);
		const box = await badge.boundingBox();
		if (!box) throw new Error("badge has no box");
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		await page.waitForTimeout(300);
		expect(await washedText()).toContain(word);
	};
	// User to assistant, then back: every slide must wash its quote.
	// The first slide on each side also proves visible paint, not
	// just registry ranges.
	await hoverBadge("user", 0, "quick brown fox", {
		article: 0,
		quote: "quick brown fox"
	});
	await hoverBadge("assistant", 0, "five dozen", {
		article: 1,
		quote: "five dozen liquor"
	});
	await hoverBadge("assistant", 1, "winter voyage");
	await hoverBadge("user", 1, "lazy dog");
	// Gapped slide across plain text: the stepped cursor crosses
	// non-badge ground between the messages, arming the shared
	// hysteresis mid-slide — the arrival must cancel it, so the
	// fresh wash survives past the clear window.
	const slideFrom = await badges("user").nth(1).boundingBox();
	const slideTo = await badges("assistant").nth(1).boundingBox();
	if (!slideFrom || !slideTo) throw new Error("slide badges have no box");
	await page.mouse.move(
		slideFrom.x + slideFrom.width / 2,
		slideFrom.y + slideFrom.height / 2
	);
	await page.mouse.move(
		slideTo.x + slideTo.width / 2,
		slideTo.y + slideTo.height / 2,
		{ steps: 12 }
	);
	await page.waitForTimeout(400);
	expect(await washedText()).toContain("winter voyage");
	// No badge node churned under the hovers.
	const probes = await page.evaluate(() =>
		[...document.querySelectorAll("button.ccez-ann-badge")].map((b) =>
			b instanceof HTMLElement ? (b.dataset.probe ?? "") : ""
		)
	);
	expect(probes).toEqual(["badge-0", "badge-1", "badge-2", "badge-3"]);
	// Hovering off clears the wash: park away past the hysteresis
	// window and the registry must hold nothing.
	await page.mouse.move(4, 4);
	await page.waitForTimeout(600);
	expect(await washedText()).toBe("");
});

/** RTL quotes wash through DOM marks, Latin through the registry: the
shell overlay paints a tight RTL registry range past its end, so the
wash must never reach the registry for those quotes. */
test("rtl quotes wash through dom marks, latin through the registry", async ({
	page
}) => {
	await seedChat(page, [
		{
			role: "assistant",
			content:
				"Tall filler so badges can scroll clear of the sticky header. ".repeat(
					60
				)
		},
		{ role: "assistant", content: "اللغة العربية من أجمل لغات العالم" },
		{ role: "assistant", content: "the quick brown fox jumps" }
	]);
	await page.addInitScript(() => {
		window.localStorage.setItem(
			"ccez-llm-annotations-v1",
			JSON.stringify({
				"e2e-chat": [
					{
						id: "ann-ar",
						messageId: "e2e-m1",
						quote: "اللغة العربية",
						comment: ""
					},
					{
						id: "ann-en",
						messageId: "e2e-m2",
						quote: "quick brown",
						comment: ""
					}
				]
			})
		);
	});
	await page.goto("/");
	await expect(page.locator("article .rendered").first()).toBeVisible();
	const badges = page.locator("button.ccez-ann-badge");
	await expect(badges).toHaveCount(2);
	const paint = () =>
		page.evaluate(() => {
			const reg = (
				window as unknown as {
					CSS?: { highlights?: { get(name: string): Set<Range> | undefined } };
				}
			).CSS?.highlights;
			const names = ["ccez-ann", "ccez-ann-d1", "ccez-ann-d2", "ccez-ann-d3"];
			return {
				ranges: names.flatMap((n) => [...(reg?.get(n) ?? [])]).length,
				marks: [...document.querySelectorAll("mark.ccez-ann")].map((m) =>
					(m.textContent ?? "").replace(/\d/g, "")
				)
			};
		});
	const hover = async (nth: number): Promise<void> => {
		// Center-scroll first: a top badge hides under the sticky
		// header, and the pointer would land on chrome instead. The
		// scroll glides (smooth behavior), so read the box only after
		// it settles or the pointer chases a stale position.
		await badges
			.nth(nth)
			.evaluate((b) => b.scrollIntoView({ block: "center" }));
		await page.waitForTimeout(600);
		await badges.nth(nth).hover({ timeout: 8_000 });
		await page.waitForTimeout(400);
	};
	// Arabic first in document order: its wash wraps the quote in
	// marks and never touches the registry.
	await hover(0);
	const arabic = await paint();
	expect(arabic.ranges).toBe(0);
	expect(arabic.marks.join("")).toBe("اللغة العربية");
	// Latin washes the registry way, and the Arabic marks unwrap.
	await hover(1);
	const latin = await paint();
	expect(latin.ranges).toBeGreaterThan(0);
	expect(latin.marks).toEqual([]);
});

/** Opening an answered badge keeps its wash after the readings tint
wraps the quote: tint wraps yank quoted text nodes out from under
the registry ranges (a removed endpoint collapses to its parent
and the paint goes blank), so the live wash re-locates off the
post-surgery DOM. Annotating the repeated 新羅 pins the occurrence
too. */
test("answered badge keeps its wash past the readings tint", async ({
	page
}) => {
	test.setTimeout(180_000);
	const SENT =
		"7世紀に新羅が政治的に統一したため、新羅の言葉が一番よく残っています。4世紀頃から漢文が使われ、6世紀には吏読（りとう）という漢字を使った表記法が発達しました。";
	await seedChat(page, [{ role: "assistant", content: SENT }], null, {});
	await page.goto("/");
	const para = page.locator("article.assistant .rendered p").first();
	await expect(para).toBeVisible({ timeout: 60_000 });
	// Select the second 新羅 through the real menu path.
	await para.evaluate((el) => {
		const text = el.firstChild;
		if (!text || text.nodeType !== Node.TEXT_NODE)
			throw new Error("no text node");
		const full = text.textContent ?? "";
		const idx = full.indexOf("新羅", full.indexOf("新羅") + 1);
		if (idx < 0) throw new Error("no second 新羅");
		const range = document.createRange();
		range.setStart(text, idx);
		range.setEnd(text, idx + 2);
		const live = window.getSelection();
		live?.removeAllRanges();
		live?.addRange(range);
		const r = range.getBoundingClientRect();
		el.dispatchEvent(
			new MouseEvent("mouseup", {
				bubbles: true,
				button: 0,
				detail: 1,
				clientX: r.x + r.width / 2,
				clientY: r.y + r.height / 2
			})
		);
	});
	await expect(page.locator(".sel-menu")).toBeVisible({ timeout: 10_000 });
	await page.locator('.sel-menu button:has-text("Annotate")').click();
	await expect(page.locator(".ann-pop")).toBeVisible();
	await page.locator(".ann-pop textarea").fill("which unification?");
	await page.keyboard.press("Enter");
	const badge = page.locator("button.ccez-ann-badge.ans-ready").first();
	await expect(badge).toBeVisible({ timeout: 90_000 });
	await badge.focus();
	await page.keyboard.press("Enter");
	await expect(page.locator(".ann-answer")).toBeVisible({ timeout: 10_000 });
	// Readings resolve (mock) and tint the quote; the wash must survive
	// the wrap surgery. The fade ramp restarts on every re-stamp while
	// the mock resolves, so poll the live name past the churn.
	const readWash = () =>
		page.evaluate(() => {
			const out: Record<string, string> = {};
			try {
				const g = window as unknown as { CSS?: unknown };
				out.typeofCSS = typeof CSS;
				const css = CSS as unknown as {
					highlights?: {
						keys: () => Iterable<string>;
						get: (
							k: string
						) => { forEach: (cb: (r: Range) => void) => void } | undefined;
					};
				};
				out.hasHighlights = String(!!css.highlights);
				const keys: string[] = [];
				try {
					for (const k of css.highlights?.keys() ?? []) keys.push(k);
				} catch (e) {
					keys.push(`keys-threw:${String(e)}`);
				}
				out.keys = keys.join(",");
				for (const k of keys) {
					if (k.startsWith("keys-threw")) continue;
					let text = "";
					try {
						css.highlights?.get(k)?.forEach((r: Range) => {
							try {
								text += r.toString();
							} catch (e) {
								text += `[range-threw:${String(e)}]`;
							}
						});
					} catch (e) {
						text = `[get-threw:${String(e)}]`;
					}
					out[k] = text;
				}
				void g;
			} catch (e) {
				out.outer = `threw:${String(e)}`;
			}
			return out;
		});
	await expect
		.poll(async () => JSON.stringify(await readWash()), { timeout: 30_000 })
		.toContain('"ccez-ann":"新羅"');
});
