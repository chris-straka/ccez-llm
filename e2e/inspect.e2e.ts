import { expect, test, type Page } from "./fixtures";
import { seedChat } from "./helpers";

/**
 * Character Inspect.
 *
 * Gating: the Inspect button appears next to Annotate only when the
 * settings checkbox is on AND the highlight is a single Han
 * character. It opens a modal-veil/modal overlay (same pattern as the
 * shortcuts overlay) with radicals, stroke count, and definition.
 */

async function seedWithInspect(
	page: Page,
	enabled: boolean,
	content: string
): Promise<void> {
	await seedChat(page, [{ role: "assistant", content }], null, {
		inspectEnabled: enabled
	});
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

test("no Inspect button anywhere when the setting is off", async ({ page }) => {
	await seedWithInspect(page, false, "語");
	await selectWord(page);
	const menu = page.locator(".sel-menu");
	await expect(menu.locator("button")).toHaveCount(1);
	await expect(menu.locator('button:has-text("Annotate")')).toBeVisible();
	await expect(menu.locator('button:has-text("Inspect")')).toHaveCount(0);
});

test("Inspect opens the overlay with radicals, strokes, and definition", async ({
	page
}) => {
	await seedWithInspect(page, true, "語");
	await selectWord(page);
	await page.locator('.sel-menu button:has-text("Inspect")').click();
	const modal = page.locator(".inspect-modal");
	await expect(modal).toBeVisible();
	await expect(modal).toContainText("語");
	await expect(modal).toContainText("言");
	await expect(modal).toContainText("14");
	await expect(modal).toContainText("language");
	await expect(page.locator(".modal-veil")).toBeVisible();
	// Esc closes the overlay (same contract as the shortcuts modal).
	await page.keyboard.press("Escape");
	await expect(modal).toHaveCount(0);
});

test("stepper arrows and h/l step manually, never autoplay", async ({
	page
}) => {
	// The timers below run on the test's clock, not the wall's.
	await page.clock.install();
	await seedWithInspect(page, true, "語");
	await selectWord(page);
	await page.locator('.sel-menu button:has-text("Inspect")').click();
	const modal = page.locator(".inspect-modal");
	await expect(modal).toBeVisible();
	const count = modal.locator(".inspect-count");
	// The stepper never shows without its drawing: arrows wait for vectors.
	await expect(modal.locator(".inspect-svg")).toBeVisible({ timeout: 60_000 });
	await expect(count).toHaveText("1 / 14");
	// No autoplay: still on step 1 after the old interval elapsed twice.
	await page.clock.fastForward(1500);
	await expect(count).toHaveText("1 / 14");
	await modal.locator('button[aria-label="Next stroke (l)"]').click();
	await expect(count).toHaveText("2 / 14");
	await page.keyboard.press("l");
	await expect(count).toHaveText("3 / 14");
	await page.keyboard.press("h");
	await expect(count).toHaveText("2 / 14");
	await modal.locator('button[aria-label="Previous stroke (h)"]').click();
	await expect(count).toHaveText("1 / 14");
});

test("holding an arrow repeats strokes, taps still single-step", async ({
	page
}) => {
	await seedWithInspect(page, true, "語");
	await selectWord(page);
	await page.locator('.sel-menu button:has-text("Inspect")').click();
	const modal = page.locator(".inspect-modal");
	await expect(modal).toBeVisible();
	const count = modal.locator(".inspect-count");
	await expect(modal.locator(".inspect-svg")).toBeVisible({ timeout: 60_000 });
	await expect(count).toHaveText("1 / 14");
	const next = modal.locator('button[aria-label="Next stroke (l)"]');
	await next.hover();
	await page.mouse.down();
	// Beat 280ms plus ~85ms ticks: well past several strokes.
	await page.waitForTimeout(700);
	await page.mouse.up();
	const stepped = await count.textContent();
	const at = Number(stepped?.split("/")[0]?.trim() ?? "1");
	expect(at).toBeGreaterThanOrEqual(3);
	expect(at).toBeLessThanOrEqual(14);
});

test("readings are kana chips that read themselves aloud", async ({ page }) => {
	await page.addInitScript(() => {
		const seen: string[] = [];
		(window as unknown as Record<string, unknown>).__spoken = seen;
		const synth = window.speechSynthesis;
		synth.speak = ((u: SpeechSynthesisUtterance) => {
			seen.push(`${u.lang}|${u.text}`);
		}) as typeof synth.speak;
	});
	await seedWithInspect(page, true, "語");
	await selectWord(page);
	await page.locator('.sel-menu button:has-text("Inspect")').click();
	const modal = page.locator(".inspect-modal");
	await expect(modal).toBeVisible();
	// Mandarin: the pinyin chip speaks the character itself.
	const mandarin = modal.locator(".inspect-readings .inspect-reading");
	await expect(mandarin).toHaveText("yǔ");
	await mandarin.click();
	const spoken = () =>
		page.evaluate(
			() =>
				((window as unknown as Record<string, unknown>).__spoken as string[]) ??
				[]
		);
	await expect.poll(spoken).toEqual(["zh-CN|語"]);
	// Japanese: on in katakana, kun in hiragana, each one a voice.
	await modal.locator('button:has-text("日本語")').click();
	const line = modal.locator(".inspect-onkun");
	await expect(line).toBeVisible();
	await expect(line).toContainText("On:");
	await expect(line).toContainText("Kun:");
	const chips = line.locator(".inspect-reading");
	await expect(chips.first()).toHaveText("ゴ");
	const kataru = chips.filter({ hasText: "かたる" });
	await expect(kataru).toHaveCount(1);
	await kataru.click();
	await expect.poll(spoken).toEqual(["zh-CN|語", "ja-JP|かたる"]);
});

/** A component in the decomposition opens in place, with Back
returning to the character it came from. */
test("components open in place and Back returns", async ({ page }) => {
	await seedWithInspect(page, true, "語");
	await selectWord(page);
	await page.locator('.sel-menu button:has-text("Inspect")').click();
	const modal = page.locator(".inspect-modal");
	await expect(modal).toBeVisible();
	await expect(modal.locator("#inspect-heading")).toContainText("語");
	await expect(modal.locator(".inspect-back")).toHaveCount(0);
	await modal.locator('.inspect-decomp button:has-text("吾")').first().click();
	await expect(modal.locator("#inspect-heading")).toContainText("吾");
	// One more level down, then Back twice lands home.
	await modal.locator('.inspect-decomp button:has-text("口")').first().click();
	await expect(modal.locator("#inspect-heading")).toContainText("口");
	await expect(modal).toContainText("mouth");
	await modal.locator(".inspect-back").click();
	await expect(modal.locator("#inspect-heading")).toContainText("吾");
	await modal.locator(".inspect-back").click();
	await expect(modal.locator("#inspect-heading")).toContainText("語");
	await expect(modal.locator(".inspect-back")).toHaveCount(0);
	// The Components line opens parts the same way.
	await modal.locator('.inspect-components button:has-text("言")').click();
	await expect(modal.locator("#inspect-heading")).toContainText("言");
	await expect(modal).toContainText("speech");
	await expect(modal.locator(".inspect-back")).toBeVisible();
});
