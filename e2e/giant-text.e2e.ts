import { expect, test, type Page } from "./fixtures";
import { seedChat } from "./helpers";

/**
 * Giant text (low-vision use, up to 2000%): a realistic thread must
 * never scroll sideways, and every message's text stays inside the
 * column. Screenshots land in .screenshots/ for eyeballing.
 */
const THREAD = [
	{
		role: "user" as const,
		content: "Was bedeutet Donaudampfschifffahrtsgesellschaftskapitän?"
	},
	{
		role: "assistant" as const,
		content:
			"Das ist ein Kapitän der Donaudampfschifffahrtsgesellschaft. Mehr unter https://de.wikipedia.org/wiki/Donaudampfschifffahrtsgesellschaft\n\n" +
			"| Wort | Bedeutung |\n| --- | --- |\n| Donau | Danube |\n| Kapitän | captain |\n\n" +
			"```python\nprint('Donaudampfschifffahrtsgesellschaft')\n```\n\n" +
			"日本語でも説明します。これは長い言葉です。"
	}
];

async function overflowReport(page: Page): Promise<string[]> {
	return page.evaluate(() => {
		const out: string[] = [];
		const vw = document.documentElement.clientWidth;
		if (document.documentElement.scrollWidth > vw + 1)
			out.push(
				`page scrolls sideways: ${document.documentElement.scrollWidth} > ${vw}`
			);
		const box = document.querySelector(".messages");
		// Phones clip the thread sideways (overflow-x: clip): a wide
		// tooltip there can't scroll it, so only a scrollable box counts.
		const scrolls =
			box && !["clip", "hidden"].includes(getComputedStyle(box).overflowX);
		if (box && scrolls && box.scrollWidth > box.clientWidth + 1)
			out.push(
				`.messages scrolls sideways: ${box.scrollWidth} > ${box.clientWidth}`
			);
		for (const el of document.querySelectorAll(".messages *")) {
			const r = el.getBoundingClientRect();
			if (r.width === 0) continue;
			// Content inside code blocks, tables, and the action row
			// scrolls within its own box; the boxes themselves must fit.
			if (el.parentElement?.closest("pre, table, .actions")) continue;
			if (r.right > vw + 1 || r.left < -1)
				out.push(
					`${el.tagName.toLowerCase()}.${[...el.classList].join(".")} spills: ${Math.round(r.left)}..${Math.round(r.right)} of ${vw}`
				);
		}
		return [...new Set(out)].slice(0, 20);
	});
}

test("reply tables use the surrounding text size and scroll locally when wide", async ({
	page
}) => {
	await seedChat(page, THREAD, null, { fontScale: 2.5 });
	await page.goto("/");
	const reply = page.locator("article.assistant .rendered");
	const table = reply.locator("table");
	await expect(table).toBeVisible();
	const size = await reply
		.locator("p")
		.first()
		.evaluate((p) => getComputedStyle(p).fontSize);
	await expect(table.locator("th").first()).toHaveCSS("font-size", size);
	await expect(table.locator("td").first()).toHaveCSS("font-size", size);

	await page.setViewportSize({ width: 360, height: 800 });
	await expect
		.poll(() =>
			table.evaluate((el) => {
				el.scrollLeft = 50;
				return el.scrollLeft;
			})
		)
		.toBeGreaterThan(0);
	expect(await overflowReport(page)).toEqual([]);
});

async function checkGiantThread(page: Page, device: "desktop" | "phone") {
	await seedChat(page, THREAD, null, { fontScale: 20 });
	await page.goto("/");
	await expect(page.locator("article.assistant")).toBeVisible({
		timeout: 60_000
	});
	await page.screenshot({ path: `.screenshots/giant-${device}-20.png` });
	expect(await overflowReport(page)).toEqual([]);
}

test("desktop thread fits at 2000% text", async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await checkGiantThread(page, "desktop");
});

/** Settings stay usable at 2000%: the panel fits the window and its
sliders (text size included) stay reachable. */
test("desktop settings fit at 2000% text", async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await seedChat(page, THREAD, null, { fontScale: 20 });
	await page.goto("/");
	// The send button marks a fully mounted app (keys are live).
	await expect(page.locator(".send-btn")).toBeVisible({ timeout: 60_000 });
	await page.keyboard.press("Meta+,");
	const panel = page.locator(".settings-panel");
	await expect(panel).not.toHaveClass(/closed/);
	// The panel slides in: poll until it settles inside the window.
	await expect
		.poll(async () => {
			const box = await panel.boundingBox();
			return box ? box.x + box.width : Infinity;
		})
		.toBeLessThanOrEqual(1281);
	await page.screenshot({ path: ".screenshots/giant-desktop-settings-20.png" });
	expect.soft(await overflowReport(page)).toEqual([]);
});

test.describe("phone", () => {
	test.use({
		hasTouch: true,
		userAgent:
			"Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36",
		viewport: { width: 412, height: 915 }
	});
	test("phone thread fits at 2000% text", async ({ page }) => {
		await checkGiantThread(page, "phone");
	});
});
