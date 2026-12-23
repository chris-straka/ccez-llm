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
