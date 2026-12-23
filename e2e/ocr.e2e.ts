import { test, expect, type Page } from "./fixtures";
import { seedChat } from "./helpers";

/**
 * Text recognition: the native bridge where one exists (macOS Vision,
 * Windows WinRT, Linux system Tesseract), otherwise the in-client
 * Tesseract fallback. The action's text lands in the composer as
 * selectable text for the pinyin/furigana pipeline. These specs run in
 * the browser preview (no Tauri shell), so they exercise the fallback
 * live — engine fetch included — while the native pass stays
 * unverified on device by design.
 */

/** Drop a canvas-painted text image onto the composer (high-contrast
 * print the fallback engine reads reliably). */
async function dropTextImage(page: Page, text: string): Promise<void> {
	await page.evaluate((words) => {
		const canvas = document.createElement("canvas");
		canvas.width = 600;
		canvas.height = 160;
		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error("Canvas 2D unavailable");
		ctx.fillStyle = "#ffffff";
		ctx.fillRect(0, 0, 600, 160);
		ctx.fillStyle = "#000000";
		ctx.font = "64px sans-serif";
		ctx.fillText(words, 30, 105);
		return new Promise<void>((resolve, reject) => {
			canvas.toBlob((blob) => {
				try {
					if (!blob) throw new Error("canvas produced no blob");
					const transfer = new DataTransfer();
					transfer.items.add(
						new File([blob], "words.png", { type: "image/png" })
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
	}, text);
}

test.beforeEach(async ({ page }) => {
	await seedChat(page, [
		{ role: "assistant", content: "alpha beta gamma delta" }
	]);
	await page.goto("/");
	await expect(page.locator(".ta-input").first()).toBeVisible({
		timeout: 60_000
	});
});

test("recognition falls back live without the Mac shell", async ({ page }) => {
	// The in-client OCR engine loads on first use: the 120s wait
	// below needs a test budget past the 60s default.
	test.slow();
	await dropTextImage(page, "hello 123");
	const item = page.locator(".attachments li").first();
	await expect(item).toBeVisible({ timeout: 10_000 });
	const ocr = item.locator('button[aria-label="Recognize text in image"]');
	await ocr.click();
	// No shell here, so the in-client fallback runs (engine fetch on
	// first use — generous timeout): the words land in the composer
	// and the button re-enables, no stuck busy state.
	await expect(page.locator(".ta-input").first()).toHaveValue(/hello/, {
		ignoreCase: true,
		timeout: 120_000
	});
	await expect(ocr).toBeEnabled({ timeout: 10_000 });
	await expect(page.locator('p.error[role="alert"]')).toHaveCount(0);
});
