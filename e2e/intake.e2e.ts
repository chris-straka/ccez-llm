import { test, expect, type Page } from "./fixtures";
import { seedChat, toggleSidebar } from "./helpers";

/** Drop a canvas-painted PNG onto the composer (in-page: DataTransfer
is not serializable across the protocol, so dispatchEvent can't carry
it from the test runner). */
async function dropImage(page: Page, name = "blue.png"): Promise<void> {
	await page.evaluate((fileName) => {
		const canvas = document.createElement("canvas");
		canvas.width = 8;
		canvas.height = 8;
		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error("Canvas 2D unavailable");
		ctx.fillStyle = "#336699";
		ctx.fillRect(0, 0, 8, 8);
		return new Promise<void>((resolve, reject) => {
			canvas.toBlob((blob) => {
				try {
					if (!blob) throw new Error("canvas produced no blob");
					const transfer = new DataTransfer();
					transfer.items.add(new File([blob], fileName, { type: "image/png" }));
					const target = document.querySelector(".prompt");
					if (!target) throw new Error("missing composer");
					target.dispatchEvent(
						new DragEvent("drop", {
							bubbles: true,
							cancelable: true,
							dataTransfer: transfer
						})
					);
					resolve();
				} catch (error) {
					reject(error);
				}
			}, "image/png");
		});
	}, name);
}

test.beforeEach(async ({ page }) => {
	await seedChat(page, [
		{ role: "assistant", content: "alpha beta gamma delta" }
	]);
	// Force the download-blob export path: a native save picker cannot
	// be driven headless, so the picker must read as unavailable here.
	await page.addInitScript(() => {
		Object.defineProperty(window, "showSaveFilePicker", {
			value: undefined,
			configurable: true
		});
	});
	await page.goto("/");
	await expect(page.locator("article.assistant .rendered")).toBeVisible({
		timeout: 60_000
	});
});

test("composer accepts dropped files into the attachments path", async ({
	page
}) => {
	// A .md drop lands as a text attachment pill under the composer.
	// The event is dispatched in-page: DataTransfer is not serializable
	// across the protocol, so dispatchEvent cannot carry it.
	await page.evaluate(() => {
		const transfer = new DataTransfer();
		transfer.items.add(
			new File(["# hello"], "notes.md", { type: "text/markdown" })
		);
		const target = document.querySelector(".prompt");
		if (!target) throw new Error("missing composer");
		target.dispatchEvent(
			new DragEvent("drop", {
				bubbles: true,
				cancelable: true,
				dataTransfer: transfer
			})
		);
	});
	await expect(page.locator(".attachments .name")).toHaveText("notes.md", {
		timeout: 15_000
	});
});

test("sidebar row export button downloads the chat as markdown", async ({
	page
}) => {
	// Export lives per sidebar row now (icon-only, left of delete);
	// the header button is gone.
	await expect(
		page.locator('header button[aria-label="Export chat as Markdown"]')
	).toHaveCount(0);
	await toggleSidebar(page);
	const row = page.locator("aside li").first();
	await expect(row).toBeVisible();
	await row.hover();
	const downloadPromise = page.waitForEvent("download", { timeout: 15_000 });
	await row.locator('button[aria-label="Export chat as Markdown"]').click();
	const download = await downloadPromise;
	expect(download.suggestedFilename()).toMatch(/^chat-\d{4}-\d{2}-\d{2}\.md$/);
	const path = await download.path();
	expect(path).toBeTruthy();
});

test("attachment strip never covers message text", async ({ page }) => {
	const long = "lorem ipsum dolor sit amet consectetur adipiscing elit ".repeat(
		40
	);
	const turns = [0, 1, 2].flatMap((n) => [
		{ role: "user" as const, content: `question ${n} ${long}` },
		{ role: "assistant" as const, content: `answer ${n} ${long}` }
	]);
	await seedChat(page, turns);
	await page.goto("/");
	await expect(page.locator("article.assistant").first()).toBeVisible({
		timeout: 60_000
	});
	await dropImage(page);
	const strip = page.locator(".attachments");
	await expect(strip).toBeVisible({ timeout: 15_000 });
	// Worst case: scrolled to the very bottom with the strip open —
	// the last article still ends above it. The thumbnail is inert
	// (the big preview is gone): clicking it opens nothing.
	await page.locator(".attachments .thumb").click();
	await expect(page.locator("img.preview")).toHaveCount(0);
	await expect(strip).toBeVisible();
	// Instant (not the eased smooth scroll): measure only once the
	// scroller has settled at the bottom.
	await page.evaluate(() => {
		document
			.querySelector(".messages")
			?.scrollTo({ top: 1e9, behavior: "instant" });
	});
	await expect
		.poll(() =>
			page.evaluate(() => {
				const box = document.querySelector(".messages");
				return box ? box.scrollHeight - box.scrollTop - box.clientHeight : 99;
			})
		)
		.toBeLessThanOrEqual(1);
	const stripBox = await strip.boundingBox();
	const lastBox = await page.locator("article").last().boundingBox();
	if (!stripBox || !lastBox) throw new Error("missing boxes");
	expect(stripBox.y).toBeGreaterThanOrEqual(lastBox.y + lastBox.height - 1);
});

test("image pill and tag remove each other", async ({ page }) => {
	await dropImage(page);
	const card = page.locator(".attachments li.card");
	await expect(card).toBeVisible({ timeout: 15_000 });
	// Pill → tag: the pill's X takes the marker line with it.
	await page
		.locator('.attachments button[aria-label="Remove attachment"]')
		.click();
	await expect(card).toHaveCount(0);
	await expect(page.locator(".ta-input")).not.toHaveValue(/\[Pasted image\]/);
});

test("long paste becomes a pill with a positional tag", async ({ page }) => {
	// A >100-char paste becomes a text pill above the composer plus a
	// positional [Pasted N chars] tag where the caret was — never raw
	// text in the box.
	const pasted = "lorem ipsum dolor sit amet ".repeat(20);
	await page.locator(".ta-input").first().click();
	await page.evaluate((text) => {
		const target = document.querySelector(".ta-input");
		if (!target) throw new Error("missing editor");
		const transfer = new DataTransfer();
		transfer.setData("text/plain", text);
		const event = new ClipboardEvent("paste", {
			bubbles: true,
			cancelable: true
		});
		Object.defineProperty(event, "clipboardData", { value: transfer });
		target.dispatchEvent(event);
	}, pasted);
	// PASTE-kind pill with excerpt preview plus char count…
	const pill = page.locator(".attachments .paste-body");
	await expect(pill).toBeVisible();
	await expect(page.locator(".attachments .file-kind")).toHaveText("PASTE");
	await expect(page.locator(".attachments .tok")).toHaveText("540 chars");
	// …and the tag rides the caret line with one trailing space.
	const box = page.locator(".ta-input").first();
	await expect(box).toHaveValue("[Pasted 540 chars] ");
	// The full text is available immediately in the scrolling preview.
	await expect(pill).toHaveValue(pasted);
	await expect(pill).toHaveAttribute("readonly", "");
	// …while Ctrl+O leaves the tag alone (no in-box collapse to toggle).
	await box.click();
	await page.keyboard.press("Control+o");
	await expect(box).toHaveValue("[Pasted 540 chars] ");
});

test("expanded pasted content contracts from either blue bracket", async ({
	page
}) => {
	// A stored closed fold expands in place framed by blue collapse
	// brackets; clicking either bracket contracts back to the tag.
	await page.addInitScript(() => {
		window.localStorage.setItem(
			"ccez-llm-chats-v1",
			JSON.stringify([
				{
					id: "e2e-chat",
					createdAt: 1,
					replyLang: null,
					messages: [
						{
							id: "e2e-m0",
							role: "user",
							content: "aa BBBB cc",
							pasteFolds: [{ start: 3, end: 7, chars: 4 }],
							usage: null,
							error: null
						},
						{
							id: "e2e-m1",
							role: "assistant",
							content: "got it",
							usage: null,
							error: null
						}
					]
				}
			])
		);
	});
	await page.reload();
	const body = page.locator("article.user .rendered").first();
	await expect(body).toBeVisible({ timeout: 60_000 });
	const marker = body.locator("button.paste-fold", {
		hasText: "[Pasted 4 chars]"
	});
	await expect(marker).toBeVisible();
	// Composer-tag voice (ink bold), not link blue: the tag reads as
	// message text that happens to click. Collapse brackets keep blue.
	await expect(marker).toHaveCSS("font-weight", "700");
	await expect(body).not.toContainText("BBBB");
	await marker.click();
	await expect(body).toContainText("BBBB");
	const open = body.locator("button.paste-fold", { hasText: "[" }).first();
	await expect(open).toBeVisible();
	await open.click();
	await expect(body).not.toContainText("BBBB");
	await expect(
		body.locator("button.paste-fold", { hasText: "[Pasted 4 chars]" })
	).toBeVisible();
});

/** Strip-turn seed: image attachments carry no literal (they ride the
inline flow since sends store literals), so strip tests seed file
attachments, which are the strip's only residents. */
const PIXEL =
	"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

async function seedStripTurn(
	page: Page,
	imageCount: number,
	textBodies: string[] = []
): Promise<void> {
	await page.addInitScript(
		(args: { url: string; imageCount: number; textBodies: string[] }) => {
			window.localStorage.setItem("ccez-mock-provider", "1");
			window.localStorage.setItem(
				"ccez-llm-settings-v1",
				JSON.stringify({
					hoverAssistantActions: true,
					hoverUserActions: true,
					promptIdleSec: 0
				})
			);
			const attachments = [
				...Array.from({ length: args.imageCount }, (_, i) => ({
					id: `e2e-img-${i}`,
					name: `shot-${i}.png`,
					mime: "image/png",
					kind: "image",
					dataUrl: args.url,
					text: null,
					width: 1,
					height: 1,
					tokens: 85
				})),
				...args.textBodies.map((text, i) => ({
					id: `e2e-txt-${i}`,
					name: `notes-${i}.md`,
					mime: "text/markdown",
					kind: "text",
					dataUrl: null,
					text,
					width: null,
					height: null,
					tokens: 85
				}))
			];
			window.localStorage.setItem(
				"ccez-llm-chats-v1",
				JSON.stringify([
					{
						id: "e2e-chat",
						createdAt: 1,
						replyLang: null,
						messages: [
							{
								id: "e2e-m0",
								role: "assistant",
								content: "Welcome.",
								usage: null,
								error: null
							},
							{
								id: "e2e-m1",
								role: "user",
								content: "What do you see here?",
								usage: null,
								error: null,
								attachments
							}
						]
					}
				])
			);
		},
		{ url: PIXEL, imageCount, textBodies }
	);
	await page.reload();
}

test("strip popup opens above the tag, centered on it", async ({ page }) => {
	await seedStripTurn(page, 0, ["What do you see here?"]);
	const article = page.locator("article.user").last();
	const tag = article.locator(".sent-tags .paste-fold").first();
	await expect(tag).toBeVisible({ timeout: 60_000 });
	await tag.click();
	const card = article.locator(".sent-open").first();
	await expect(card).toBeVisible();
	const geometry = await article.evaluate((root) => {
		const t = root.querySelector(
			".sent-tags .paste-fold"
		) as HTMLElement | null;
		const c = root.querySelector(".sent-open") as HTMLElement | null;
		if (!t || !c) throw new Error("missing tag or card");
		const tb = t.getBoundingClientRect();
		const cb = c.getBoundingClientRect();
		return {
			tagTop: tb.top,
			cardBottom: cb.bottom,
			tagCenterX: tb.left + tb.width / 2,
			cardCenterX: cb.left + cb.width / 2
		};
	});
	expect(geometry.cardBottom).toBeLessThanOrEqual(geometry.tagTop + 1);
	// Straddles its anchor instead of spilling right.
	expect(
		Math.abs(geometry.cardCenterX - geometry.tagCenterX)
	).toBeLessThanOrEqual(6);
});

test("one preview per message, contents centered", async ({ page }) => {
	// Opening a second tag closes the first (stacked popups jar), and
	// the uniform card centers its contents: no stranded wash on one
	// side, footer riding the middle beneath the preview.
	await seedStripTurn(page, 0, ["alpha", "beta"]);
	const article = page.locator("article.user").last();
	const tags = article.locator(".sent-tags .paste-fold");
	await expect(tags.first()).toBeVisible({ timeout: 60_000 });
	await tags.nth(0).click();
	await expect(article.locator(".sent-open")).toHaveCount(1);
	await tags.nth(1).click();
	const cards = article.locator(".sent-open");
	await expect(cards).toHaveCount(1);
	const centered = await article
		.locator(".sent-card")
		.first()
		.evaluate((el) => {
			const foot = el.querySelector(".sent-foot") as HTMLElement | null;
			return {
				card: window.getComputedStyle(el).textAlign,
				foot: foot ? window.getComputedStyle(foot).justifyContent : "missing"
			};
		});
	expect(centered.card).toBe("center");
	expect(centered.foot).toBe("center");
	// Toggling the open tag still closes it.
	await tags.nth(1).click();
	await expect(cards).toHaveCount(0);
});

test("removing the image pill keeps the pasted-text pill", async ({ page }) => {
	// Long paste first: text pill plus positional tag…
	const pasted = "lorem ipsum dolor sit amet ".repeat(20);
	await page.locator(".ta-input").first().click();
	await page.evaluate((text) => {
		const target = document.querySelector(".ta-input");
		if (!target) throw new Error("missing editor");
		const transfer = new DataTransfer();
		transfer.setData("text/plain", text);
		const event = new ClipboardEvent("paste", {
			bubbles: true,
			cancelable: true
		});
		Object.defineProperty(event, "clipboardData", { value: transfer });
		target.dispatchEvent(event);
	}, pasted);
	const pill = page.locator(".attachments .paste-body");
	await expect(pill).toBeVisible();
	const box = page.locator(".ta-input").first();
	await expect(box).toHaveValue("[Pasted 540 chars] ");
	// …then an image: its own card joins the strip (the text pill
	// is a card too now, so scope to the thumbnail card)…
	await dropImage(page);
	const card = page.locator(".attachments li.card", {
		has: page.locator(".thumb")
	});
	await expect(card).toBeVisible({ timeout: 15_000 });
	// …and removing the image pill keeps the pasted-text pill and tag.
	await card.locator('button[aria-label="Remove attachment"]').click();
	await expect(card).toHaveCount(0);
	await expect(box).not.toHaveValue(/\[Pasted image\]/);
	await expect(pill).toBeVisible();
	// The image tag (and its seat) is gone; the pasted-text tag stays.
	await expect(box).toHaveValue("[Pasted 540 chars]");
});

test("pasted-text preview contains the full text and stays read-only", async ({
	page
}) => {
	const pasted = "lorem ipsum dolor sit amet ".repeat(20);
	await page.locator(".ta-input").first().click();
	await page.evaluate((text) => {
		const target = document.querySelector(".ta-input");
		if (!target) throw new Error("missing editor");
		const transfer = new DataTransfer();
		transfer.setData("text/plain", text);
		const event = new ClipboardEvent("paste", {
			bubbles: true,
			cancelable: true
		});
		Object.defineProperty(event, "clipboardData", { value: transfer });
		target.dispatchEvent(event);
	}, pasted);
	const pill = page.locator(".attachments .paste-body");
	await expect(pill).toBeVisible();
	await expect(pill).toHaveValue(pasted);
	await expect(pill).toHaveAttribute("readonly", "");
	await pill.click();
	await page.keyboard.type("extra text");
	await expect(pill).toHaveValue(pasted);
});

/** Gap from the strip's bottom down to the text field, both inside
the card (negative: the strip escaped the card or sits under the text). */
async function trayInset(page: Page): Promise<number> {
	return page.evaluate(() => {
		const strip = document.querySelector("ul.attachments");
		const prompt = document.querySelector("main .prompt");
		const field = document.querySelector("main .prompt .ta-input");
		if (!strip || !prompt || !field) throw new Error("missing tray or prompt");
		if (!prompt.contains(strip)) return -1;
		const s = strip.getBoundingClientRect();
		if (s.top < prompt.getBoundingClientRect().top) return -1;
		return field.getBoundingClientRect().top - s.bottom;
	});
}

test("tray returns inside the prompt after cut and paste", async ({ page }) => {
	// Cut empties the tray (unmount); pasting the tags back remounts
	// it in the same seat.
	await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
	await dropImage(page);
	const tray = page.locator("ul.attachments").first();
	await expect(tray).toBeVisible({ timeout: 15_000 });
	await expect.poll(() => trayInset(page)).toBeGreaterThanOrEqual(0);
	await page.locator(".prompt .ta-input").click();
	await page.keyboard.press("ControlOrMeta+a");
	await page.keyboard.press("ControlOrMeta+x");
	await expect(tray).toHaveCount(0);
	// The enriched clipboard write is async (blob fetch + HTML
	// encode): wait for the picture before pasting it back.
	await expect
		.poll(
			() =>
				page.evaluate(() =>
					navigator.clipboard
						.read()
						.then(async (items) => {
							const html = items.find((item) =>
								item.types.includes("text/html")
							);
							if (!html) return -1;
							const text = await (await html.getType("text/html")).text();
							return text.split("<img").length - 1;
						})
						.catch(() => -1)
				),
			{ timeout: 10_000 }
		)
		.toBe(1);
	await page.keyboard.press("ControlOrMeta+v");
	await expect(tray).toBeVisible({ timeout: 15_000 });
	await expect.poll(() => trayInset(page)).toBeGreaterThanOrEqual(0);
	expect(await trayInset(page)).toBeLessThan(24);
});

test("overflowing strip drag-pans under a grab cursor", async ({ page }) => {
	for (let i = 0; i < 8; i++) await dropImage(page, `shot-${i}.png`);
	const strip = page.locator("ul.attachments").first();
	await expect(strip).toBeVisible({ timeout: 15_000 });
	// The row really overflows: without that the pan has nothing to do.
	await expect
		.poll(() => strip.evaluate((el) => el.scrollWidth - el.clientWidth))
		.toBeGreaterThan(50);
	// Cards show the hand, never the bar: scrollbars stay hidden.
	const cursor = await page
		.locator("ul.attachments li.card")
		.first()
		.evaluate((el) => window.getComputedStyle(el).cursor);
	expect(cursor).toBe("grab");
	// A press-drag across a card pans the row (no scrollbar needed).
	const box = await strip.boundingBox();
	if (!box) throw new Error("missing strip box");
	const startX = box.x + box.width / 2;
	const startY = box.y + box.height / 2;
	const before = await strip.evaluate((el) => el.scrollLeft);
	await page.mouse.move(startX, startY);
	await page.mouse.down();
	await page.mouse.move(startX - 160, startY, { steps: 8 });
	await page.mouse.up();
	await expect
		.poll(() => strip.evaluate((el) => el.scrollLeft))
		.not.toBe(before);
});

test("cutting three tags pastes back three images, not one", async ({
	page
}) => {
	// Multi-tag cuts carry every picture (clipboard order); the paste
	// hook used to take only the first file and strand the rest.
	await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
	for (const name of ["shot-0.png", "shot-1.png", "shot-2.png"])
		await dropImage(page, name);
	await expect(page.locator(".attachments li.card")).toHaveCount(3, {
		timeout: 15_000
	});
	await page.locator(".prompt .ta-input").click();
	await page.keyboard.press("ControlOrMeta+a");
	await page.keyboard.press("ControlOrMeta+x");
	await expect(page.locator(".attachments li.card")).toHaveCount(0);
	// The enriched clipboard write is async (blob fetch + HTML
	// encode): wait for all three pictures before pasting back.
	await expect
		.poll(
			() =>
				page.evaluate(() =>
					navigator.clipboard
						.read()
						.then(async (items) => {
							const html = items.find((item) =>
								item.types.includes("text/html")
							);
							if (!html) return -1;
							const text = await (await html.getType("text/html")).text();
							return text.split("<img").length - 1;
						})
						.catch(() => -1)
				),
			{ timeout: 10_000 }
		)
		.toBe(3);
	await page.keyboard.press("ControlOrMeta+v");
	await expect(page.locator(".attachments li.card")).toHaveCount(3, {
		timeout: 15_000
	});
	const tags = await page.evaluate(
		() =>
			(
				(
					document.querySelector(
						".prompt .ta-input"
					) as HTMLTextAreaElement | null
				)?.value.match(/\[Pasted image\]/g) ?? []
			).length
	);
	expect(tags).toBe(3);
});

test("backspacing a pasted-text tag drops its pill", async ({ page }) => {
	// Over-threshold paste: pill plus positional tag, not a fold.
	const pasted =
		"lorem ipsum dolor sit amet consectetur adipiscing elit ".repeat(4);
	await page.evaluate((text) => {
		const target = document.querySelector(".ta-input");
		if (!target) throw new Error("missing editor");
		const transfer = new DataTransfer();
		transfer.setData("text/plain", text);
		const event = new ClipboardEvent("paste", {
			bubbles: true,
			cancelable: true
		});
		Object.defineProperty(event, "clipboardData", { value: transfer });
		target.dispatchEvent(event);
	}, pasted);
	const pill = page.locator(".attachments .paste-body");
	await expect(pill).toBeVisible();
	const box = page.locator(".prompt .ta-input");
	await expect(box).toHaveValue("[Pasted 220 chars] ");
	await box.click();
	await page.keyboard.press("End");
	// The first Backspace eats the separator space past the tag; the
	// tag still matches, so the pill stays…
	await page.keyboard.press("Backspace");
	await expect(box).toHaveValue("[Pasted 220 chars]");
	await expect(pill).toBeVisible();
	// …the second breaks the tag text, and the pill goes with it.
	await page.keyboard.press("Backspace");
	await expect(pill).toHaveCount(0);
	await expect(box).not.toHaveValue(/\[Pasted 220 chars\]/);
});

test("cutting an image tag keeps its bytes for another chat", async ({
	page
}) => {
	await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
	await dropImage(page);
	const card = page.locator(".attachments li.card");
	await expect(card).toBeVisible({ timeout: 15_000 });
	// Cut the tag in the composer: the tray empties with it...
	await page.locator(".prompt .ta-input").click();
	await page.keyboard.press("ControlOrMeta+a");
	await page.keyboard.press("ControlOrMeta+x");
	await expect(card).toHaveCount(0);
	// ...but the clipboard kept the picture: a new chat pastes it back
	// as a live image, not a dead tag.
	await toggleSidebar(page);
	await expect(page.locator("aside").first()).not.toHaveClass(/collapsed/, {
		timeout: 10_000
	});
	await page.locator('button[aria-label="New chat"]').click();
	await page.locator(".prompt .ta-input").click();
	await page.keyboard.press("ControlOrMeta+v");
	const fresh = page.locator(".attachments li.card");
	await expect(fresh).toBeVisible({ timeout: 15_000 });
	await expect(fresh.locator(".thumb img")).toBeVisible();
	await expect(page.locator(".prompt .ta-input").first()).toHaveValue(
		/\[Pasted image\]/
	);
});

test("deleting the first of two tags drops its own preview", async ({
	page
}) => {
	// Indexed pairing (Nth tag owns the Nth attachment): removing the
	// first tag used to drop the second image's preview instead.
	await dropImage(page, "first.png");
	await page.locator(".prompt .ta-input").click();
	// Tags are plain text (no atomic unit): park the caret past the
	// tag first, or the edit splits it mid-token.
	await page.keyboard.press("End");
	await page.keyboard.press("Shift+Enter");
	await dropImage(page, "second.png");
	const cards = page.locator(".attachments li.card");
	await expect(cards).toHaveCount(2, { timeout: 15_000 });
	// Caret sits after the second tag: up a line, select the first
	// line's tag, delete it. (Shift+End reaches text end in this
	// harness, so take the line with Shift+Down instead.)
	await page.keyboard.press("ArrowUp");
	await page.keyboard.press("Home");
	await page.keyboard.down("Shift");
	await page.keyboard.press("ArrowDown");
	await page.keyboard.up("Shift");
	await page.keyboard.press("Backspace");
	await expect(cards).toHaveCount(1);
	await expect(cards.first().locator(".name")).toContainText("second.png");
	await expect(cards.first().locator(".thumb img")).toBeVisible();
});

test("cut pastes back previews when rich clipboard writes fail", async ({
	page
}) => {
	// Shell behavior: the enriched clipboard write rejects, so the
	// paste lands as plain text — the in-app stash still rehydrates
	// the pictures with their preview cards, never dead tags.
	await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
	await dropImage(page, "first.png");
	await dropImage(page, "second.png");
	const cards = page.locator(".attachments li.card");
	await expect(cards).toHaveCount(2, { timeout: 15_000 });
	// The exact selected text, read back from a working copy first
	// (the enriched copy writes async — poll for it like the
	// three-tag roundtrip spec does, or the capture races empty).
	await page.locator(".prompt .ta-input").click();
	await page.keyboard.press("ControlOrMeta+a");
	await page.keyboard.press("ControlOrMeta+c");
	await expect
		.poll(() => page.evaluate(() => navigator.clipboard.readText()), {
			timeout: 10_000
		})
		.toContain("[Pasted image]");
	const cutText = await page.evaluate(() => navigator.clipboard.readText());
	// Now every clipboard write rejects (the shell's rich-write wall).
	await page.evaluate(() => {
		const denied = () =>
			Promise.reject(new DOMException("denied", "NotAllowedError"));
		Object.defineProperty(navigator.clipboard, "write", {
			value: denied,
			configurable: true
		});
		Object.defineProperty(navigator.clipboard, "writeText", {
			value: denied,
			configurable: true
		});
	});
	await page.keyboard.press("ControlOrMeta+x");
	await expect(cards).toHaveCount(0);
	// Plain-text clipboard, as the shell leaves it: restore the text
	// write only, so the paste carries words without pictures.
	await page.evaluate((text) => {
		const clipboard = navigator.clipboard as unknown as Record<string, unknown>;
		delete clipboard["writeText"];
		return (navigator.clipboard.writeText as (s: string) => Promise<void>)(
			text
		);
	}, cutText);
	await page.keyboard.press("ControlOrMeta+v");
	await expect(cards).toHaveCount(2, { timeout: 15_000 });
	await expect(cards.first().locator(".thumb img")).toBeVisible();
	await expect(cards.nth(1).locator(".thumb img")).toBeVisible();
});

/** Sent pastes keep the tag: a pill-backed long paste sends as
collapsed prose — the user message shows the [Pasted N chars] fold
button, never unfolded prose — and opens in place on click. */
test("sent pasted text keeps its collapsed tag", async ({ page }) => {
	const pasted = "lorem ipsum dolor sit amet ".repeat(20);
	await page.locator(".ta-input").first().click();
	await page.evaluate((text) => {
		const target = document.querySelector(".ta-input");
		if (!target) throw new Error("missing editor");
		const transfer = new DataTransfer();
		transfer.setData("text/plain", text);
		const event = new ClipboardEvent("paste", {
			bubbles: true,
			cancelable: true
		});
		Object.defineProperty(event, "clipboardData", { value: transfer });
		target.dispatchEvent(event);
	}, pasted);
	await expect(page.locator(".attachments .paste-body")).toBeVisible();
	await expect(page.locator(".ta-input").first()).toHaveValue(
		"[Pasted 540 chars] "
	);
	await page.keyboard.press("Enter");
	const user = page.locator("article.user").first();
	const tag = user.locator("button.paste-fold", {
		hasText: "[Pasted 539 chars]"
	});
	await expect(tag).toBeVisible({ timeout: 15_000 });
	await expect(user.locator(".rendered")).not.toContainText("lorem ipsum");
	await tag.click();
	await expect(user.locator(".rendered")).toContainText("lorem ipsum");
});

/** A second image tag after typed prose stays on the line: drop, type
"test ", drop again — both tags read on one composer line, the second
never stranded below the first. */
test("second image tag rides the typed line", async ({ page }) => {
	await dropImage(page, "first.png");
	const box = page.locator(".prompt .ta-input");
	await box.click();
	await page.keyboard.press("End");
	await page.keyboard.type("test ");
	await expect(box).toHaveValue("[Pasted image] test ");
	await dropImage(page, "second.png");
	// One composer line: both tags plus the prose, no newline anywhere.
	await expect(box).toHaveValue("[Pasted image] test [Pasted image] ");
});

test("sent images ride inline with the text", async ({ page }) => {
	await dropImage(page, "first.png");
	await page.locator(".prompt .ta-input").click();
	await page.keyboard.type("look at this");
	await page.keyboard.press("Enter");
	const user = page.locator("article.user");
	await expect(user.locator(".rendered")).toContainText("look at this", {
		timeout: 15_000
	});
	const tag = user.locator(".rendered .sent-fold");
	await expect(tag).toContainText("[Pasted image]", { timeout: 15_000 });
	await expect(user.locator(".rendered img.sent-img")).toHaveCount(0);
	await tag.click();
	await expect(user.locator(".rendered img.sent-img")).toBeVisible({
		timeout: 15_000
	});
	await expect(user.locator(".rendered .sent-name")).toContainText("first.png");
	// No strip for images: the above-message tags are files only.
	await expect(user.locator(".sent-tags")).toHaveCount(0);
});
