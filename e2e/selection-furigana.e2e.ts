import { expect, test, type Page } from "./fixtures";
import { seedChat } from "./helpers";

test.setTimeout(180_000);

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		(window as unknown as { __spoken: string[] }).__spoken = [];
		const synth = window.speechSynthesis;
		if (synth) {
			synth.speak = ((utterance: SpeechSynthesisUtterance) => {
				(window as unknown as { __spoken: string[] }).__spoken.push(
					utterance.text
				);
			}) as typeof synth.speak;
		}
	});
});

async function spoken(page: Page): Promise<string[]> {
	return page.evaluate(
		() => (window as unknown as { __spoken: string[] }).__spoken ?? []
	);
}

/** Click the middle of the live highlight: a right mousedown outside
it moves the caret and collapses it (native). */
async function clickInsideHighlight(page: Page) {
	const at = await page.evaluate(() => {
		const selection = window.getSelection();
		if (!selection || selection.rangeCount === 0) return null;
		const rect = selection.getRangeAt(0).getBoundingClientRect();
		return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
	});
	if (!at) throw new Error("no selection rect");
	await page.mouse.click(at.x, at.y, { button: "right" });
}

test("right-clicking kanji shows its sentence reading and speaks kana", async ({
	page
}) => {
	await seedChat(page, [{ role: "assistant", content: "彼は生まれる" }]);
	await page.goto("/");
	await expect(
		page.locator("article.assistant .rendered p").first()
	).toBeVisible({
		timeout: 60_000
	});
	// Highlight just 生: isolated it converts to せい, in 生まれる
	// it reads う — the popup must show the sentence reading.
	const selected = await page.evaluate(() => {
		const p = document.querySelector("article.assistant .rendered p");
		const text = p?.firstChild;
		if (!text) return "";
		window.getSelection()?.setBaseAndExtent(text, 2, text, 3);
		return window.getSelection()?.toString() ?? "";
	});
	expect(selected).toBe("生");
	await clickInsideHighlight(page);
	const panels = page.locator(".sel-pinyin");
	await expect(panels.locator(".spr").first()).toBeVisible({
		timeout: 120_000
	});
	await expect(panels).toContainText("う");
	await expect(panels).not.toContainText("せい");
	await expect(panels).not.toContainText("生");
	// Speech reads the kana, never the raw kanji — exactly the
	// highlight (う for 生, the sentence token's reading), never a
	// completed tail. Speech waits for the worker conversion, so
	// this covers a cold dictionary build like the panel wait above.
	await expect.poll(() => spoken(page), { timeout: 120_000 }).toEqual(["う"]);
});

/** Seed one paragraph, highlight `word` in it, right-click it. */
async function rightClickWordIn(page: Page, content: string, word: string) {
	await page.addInitScript(() => {
		(window as unknown as { __langs: string[] }).__langs = [];
		const synth = window.speechSynthesis;
		if (synth) {
			const speak = synth.speak.bind(synth);
			synth.speak = ((utterance: SpeechSynthesisUtterance) => {
				(window as unknown as { __langs: string[] }).__langs.push(
					utterance.lang
				);
				speak(utterance);
			}) as typeof synth.speak;
		}
	});
	await seedChat(page, [{ role: "assistant", content }]);
	await page.goto("/");
	await expect(
		page.locator("article.assistant .rendered p").first()
	).toBeVisible({ timeout: 60_000 });
	const selected = await page.evaluate((target) => {
		const p = document.querySelector("article.assistant .rendered p");
		const text = p?.firstChild;
		if (!(text instanceof Text)) return "";
		const i = text.data.indexOf(target);
		window.getSelection()?.setBaseAndExtent(text, i, text, i + target.length);
		return window.getSelection()?.toString() ?? "";
	}, word);
	expect(selected).toBe(word);
	await clickInsideHighlight(page);
}

test("hanja in Korean text read in Korean, in Chinese text in pinyin", async ({
	page
}) => {
	await rightClickWordIn(
		page,
		"한국어의 복수 접미사 들은 일본어로 接尾辞 라고 합니다.",
		"接尾辞"
	);
	const panel = page.locator(".sel-pinyin");
	await expect(panel).toHaveText("접미사", { timeout: 10_000 });
	await expect.poll(() => spoken(page)).toEqual(["접미사"]);
	const langs = await page.evaluate(
		() => (window as unknown as { __langs: string[] }).__langs
	);
	expect(langs.every((lang) => lang.startsWith("ko"))).toBe(true);
	await page.screenshot({ path: ".screenshots/hanja-in-korean.png" });

	await rightClickWordIn(page, "韩语的复数后缀是들，日语叫接尾辞。", "接尾辞");
	await expect(panel).toHaveText("jiē wěi cí", { timeout: 10_000 });
	await page.screenshot({ path: ".screenshots/hanzi-in-chinese.png" });
});
