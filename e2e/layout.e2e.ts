import { expect, test } from "./fixtures";
import { seedChat, setSettingValue } from "./helpers";

/** Text size scales messages, never the composer input; annotation
badges track it at a dampened rate (30%: 600% reads ≈2.5× badges).
The composer follows only its own Prompt text size slider. */
test("text size scales messages and badges, prompt slider scales the composer", async ({
	page
}) => {
	await seedChat(page, [{ role: "assistant", content: "hello" }]);
	await page.goto("/");
	await expect(page.locator("article .rendered").first()).toBeVisible();
	const px = (sel: string) =>
		page.evaluate((s) => {
			const el = document.querySelector(s);
			if (!el) throw new Error(`missing ${s}`);
			return parseFloat(getComputedStyle(el as HTMLElement).fontSize);
		}, sel);
	// A badge in the message rides the same scale var at the dampened rate.
	await page.evaluate(() => {
		const rendered = document.querySelector("article .rendered");
		const badge = document.createElement("button");
		badge.className = "ccez-ann-badge";
		badge.textContent = "1";
		rendered?.appendChild(badge);
	});
	const msgBefore = await px("article .rendered");
	const editorBefore = await px(".prompt .ta-input");
	const badgeBefore = await px("button.ccez-ann-badge");
	// Shell-only chord (browser owns page zoom): drive the setting.
	await page.keyboard.press("Meta+,");
	await expect(
		page.locator('.settings-panel [aria-label="Text size percent"]')
	).toBeVisible({ timeout: 5_000 });
	await setSettingValue(page, "Text size percent", 110);
	await expect
		.poll(() => px("article .rendered"), { timeout: 5_000 })
		.toBeCloseTo(msgBefore * 1.1, 1);
	expect(await px(".prompt .ta-input")).toBeCloseTo(editorBefore, 1);
	expect(await px("button.ccez-ann-badge")).toBeCloseTo(badgeBefore * 1.03, 1);
	// The prompt slider moves only the composer: messages stay put.
	await setSettingValue(page, "Prompt text size percent", 200);
	await expect
		.poll(() => px(".prompt .ta-input"), { timeout: 5_000 })
		.toBeCloseTo(editorBefore * 2, 1);
	expect(await px("article .rendered")).toBeCloseTo(msgBefore * 1.1, 1);
});
