import { test, expect, type Page } from "./fixtures";
import { seedChat } from "./helpers";

test.beforeEach(async ({ page }) => {
	await seedChat(page, [
		{ role: "assistant", content: "alpha beta gamma delta" }
	]);
	await page.goto("/");
	await expect(page.locator("article.assistant .rendered")).toBeVisible({
		timeout: 60_000
	});
});

test("paperclip opens the file picker and files a card", async ({ page }) => {
	// The button itself fires (drop coverage never touches it): the
	// native picker opens, and choosing the bmp fixture runs the full
	// attach path to a tray card with its composer tag.
	const btn = page.locator(".prompt-tools .attach-btn");
	await expect(btn).toBeVisible();
	const [chooser] = await Promise.all([
		page.waitForEvent("filechooser", { timeout: 10_000 }),
		btn.click()
	]);
	await chooser.setFiles("e2e/fixtures/attach.bmp");
	const card = page.locator(".attachments li");
	await expect(card).toBeVisible({ timeout: 15_000 });
	await expect(page.locator(".ta-input")).toHaveValue(/\[Pasted image\]/);
});

/** Drop a canvas-painted PNG onto the composer (in-page DataTransfer). */
async function dropImage(page: Page): Promise<void> {
	await page.evaluate(() => {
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
					transfer.items.add(
						new File([blob], "blue.png", { type: "image/png" })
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
					resolve();
				} catch (error) {
					reject(error);
				}
			}, "image/png");
		});
	});
}

test("send clears pills and files an inline tag in the message", async ({
	page
}) => {
	await dropImage(page);
	const card = page.locator(".attachments li.card");
	await expect(card).toBeVisible({ timeout: 15_000 });
	// Off the tag itself (the click can land mid-tag, and typing
	// inside it would damage it and drop the pill) — ArrowDown is a
	// no-op in the one-line box, so typing lands beside the tag,
	// which the marker contract keeps safe — then send through the
	// mock provider.
	await page.locator(".ta-input").first().click();
	await page.keyboard.press("ArrowDown");
	await page.keyboard.type("hello");
	// The send button submits (phone keyboards never send).
	await page.locator(".send-btn").click();
	// Pills empty with the prompt at send time…
	await expect(page.locator(".attachments")).toHaveCount(0);
	// …and the sent turn carries the tag in its text flow (sends store
	// the literal): a body-size ink fold button like the composer tag.
	const tag = page.locator("article.user .rendered .sent-fold").last();
	await expect(tag).toContainText("[Pasted image]", { timeout: 30_000 });
	// Clicking floats the preview popup above the tag (image, name,
	// compact tokens, copy icon, OCR, X) without moving any message
	// content.
	const article = page.locator("article.user").last();
	const before = await article.boundingBox();
	await tag.click();
	const popup = page.locator("article.user .rendered .sent-open").last();
	await expect(popup).toBeVisible();
	await expect(popup.locator(".sent-img")).toBeVisible();
	await expect(popup).toContainText("blue.png");
	await expect(popup.locator(".sent-tok")).toHaveAttribute("title", /tokens/);
	await expect(
		popup.locator('button[aria-label="Copy attachment"] svg')
	).toBeVisible();
	await expect(popup.locator("button", { hasText: "OCR" })).toBeVisible();
	await expect(
		popup.locator('button[aria-label="Close preview"] svg')
	).toBeVisible();
	// Overlay by construction: opening moves nothing visible (1px
	// covers sub-pixel line-box noise, not content reflow).
	const after = await article.boundingBox();
	expect(
		Math.abs((after?.height ?? 0) - (before?.height ?? 0))
	).toBeLessThanOrEqual(1);
	// Above the tag (inline tags carry text above them), above the
	// messages but under the floating composer in z.
	const boxes = await popup.evaluate((el) => {
		const tagEl = el.closest(".sent-wrap")?.querySelector(".sent-fold");
		const prompt = document.querySelector(".prompt");
		const r = el.getBoundingClientRect();
		const t = tagEl?.getBoundingClientRect();
		if (!t || !prompt) throw new Error("missing tag or prompt");
		return {
			popupBottom: r.y + r.height,
			tagTop: t.y,
			popupZ: getComputedStyle(el).zIndex,
			promptZ: getComputedStyle(prompt).zIndex
		};
	});
	expect(boxes.popupBottom).toBeLessThanOrEqual(boxes.tagTop + 1);
	expect(Number(boxes.popupZ)).toBeLessThan(Number(boxes.promptZ));
	// X closes; clicking away closes; the message actions never open.
	await popup.locator('button[aria-label="Close preview"]').click();
	await expect(popup).toBeHidden();
	await tag.click();
	await expect(popup).toBeVisible();
	await page.locator(".ta-input").first().click();
	await expect(popup).toBeHidden();
	await expect(
		page.locator('article.user [data-actions-open="true"]')
	).toHaveCount(0);
});
