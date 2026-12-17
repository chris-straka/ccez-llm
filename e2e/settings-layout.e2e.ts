import { expect, test, type Page } from "./fixtures";
import { seedChat, setSettingValue } from "./helpers";

/**
 * Settings rows, measured in a real engine (WebKit too: it pinned
 * fieldset legends to the card's top edge where Chromium didn't). A
 * row's name and control share a line unless the row stacks or the
 * sheet is too narrow; steppers line up; Reset never grows a row;
 * every name sits inside its own card row.
 */
type Box = { top: number; bottom: number; left: number; right: number };

async function rowParts(page: Page, name: string) {
	return page.evaluate((name) => {
		const rows = [
			...document.querySelectorAll<HTMLElement>(".settings-panel .setting")
		];
		const row = rows.find(
			(r) =>
				r.querySelector(":scope > .setting-label")?.textContent?.trim() === name
		);
		if (!row) return null;
		const box = (el: Element | null): Box | null => {
			if (!el) return null;
			const r = el.getBoundingClientRect();
			return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
		};
		return {
			row: box(row)!,
			label: box(row.querySelector(":scope > .setting-label"))!,
			control: box(row.querySelector(":scope > .setting-control"))!
		};
	}, name);
}

const middle = (b: Box): number => (b.top + b.bottom) / 2;

async function openSettings(page: Page): Promise<void> {
	await seedChat(page, [{ role: "assistant", content: "hello" }]);
	await page.addInitScript(() => {
		const raw = localStorage.getItem("ccez-llm-settings-v1");
		const s = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
		localStorage.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ ...s, readerMode: "follow", promptIdleSec: -1 })
		);
	});
	await page.goto("/");
	await expect(page.locator("article .rendered").first()).toBeVisible({
		timeout: 60_000
	});
	await page.keyboard.press("ControlOrMeta+,");
	await expect(page.locator(".settings-panel")).not.toHaveClass(/closed/);
	// The window scales in (the sheet slides): rows are measured at rest.
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					getComputedStyle(document.querySelector(".settings-panel")!).transform
			)
		)
		.toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
}

test.describe("desktop window", () => {
	test.use({ viewport: { width: 1440, height: 900 } });
	test.beforeEach(async ({ page }) => openSettings(page));

	test("inline rows keep the control on the name's line", async ({ page }) => {
		for (const name of [
			"Text size",
			"Voice speed",
			"Voice volume",
			"Chat width",
			"Color scheme",
			"Thinking level",
			"Fold older messages",
			"Msg buttons on hover"
		]) {
			const parts = await rowParts(page, name);
			expect(parts, name).not.toBeNull();
			expect(
				Math.abs(middle(parts!.label) - middle(parts!.control)),
				name
			).toBeLessThan(12);
			expect(parts!.control.left, name).toBeGreaterThan(parts!.label.right);
		}
	});

	/** A checkbox like every other on/off (owner, 2026-12-11: it was the
	one switch in Settings). */
	test("the big-word reader is a checkbox: its ways only while it's on", async ({
		page
	}) => {
		const box = page.getByRole("checkbox", { name: "Big-word reader" });
		const ways = page.getByRole("radiogroup", { name: "How it moves on" });
		await box.scrollIntoViewIfNeeded();
		await expect(box).toBeChecked();
		await expect(page.locator(".settings-panel [role=switch]")).toHaveCount(0);
		await page.getByRole("radio", { name: "Tap for next" }).click();
		await page.waitForTimeout(250);
		await page
			.locator(".reader-setting")
			.screenshot({ path: ".screenshots/reader-check-on.png" });
		await box.click();
		await expect(box).not.toBeChecked();
		await expect(ways).toHaveCount(0);
		await page.waitForTimeout(250);
		await page
			.locator(".reader-setting")
			.screenshot({ path: ".screenshots/reader-check-off.png" });
		// Back on: the way it had.
		await box.click();
		await expect(
			page.getByRole("radio", { name: "Tap for next" })
		).toHaveAttribute("aria-checked", "true");
		// It lines up with the other lone checkbox rows.
		const left = (name: string) =>
			page
				.getByRole("checkbox", { name })
				.evaluate((el) => Math.round(el.getBoundingClientRect().left));
		expect(await left("Big-word reader")).toBe(
			await left("Scale msg icons with text size")
		);
	});

	test("stacked rows put the control under the name", async ({ page }) => {
		for (const name of ["My msg color", "Enable"]) {
			const parts = await rowParts(page, name);
			expect(parts, name).not.toBeNull();
			expect(parts!.control.top, name).toBeGreaterThanOrEqual(
				parts!.label.bottom
			);
		}
	});

	test("Reset appears beside the stepper without growing its row", async ({
		page
	}) => {
		const before = await rowParts(page, "Text size");
		await setSettingValue(page, "Text size percent", 110);
		const reset = page
			.locator(".settings-panel .stepper-setting", { hasText: "Text size" })
			.first()
			.getByRole("button", { name: "Reset" });
		await expect(reset).toBeVisible();
		// Within a pixel of rounding (Reset under the name added ~16px).
		// Polled: under load the row is read before the stepper settles.
		const height = (b: Box): number => b.bottom - b.top;
		await expect
			.poll(async () => {
				const after = await rowParts(page, "Text size");
				return Math.abs(height(after!.row) - height(before!.row));
			})
			.toBeLessThanOrEqual(1);
	});

	test("a stepper at its default shows no Reset", async ({ page }) => {
		// Hide prompt after idle defaults to Always, ranked -Infinity.
		const idle = page.locator(".settings-panel .stepper-setting", {
			hasText: "Hide prompt after idle"
		});
		await expect(idle.locator(".step-value")).toHaveText("Always");
		// The element, not its role: an offscreen row isn't rendered.
		await expect(idle.locator(".setting-reset")).toHaveCount(0);
	});

	test("every name sits inside its own row", async ({ page }) => {
		const outside = await page.evaluate(() =>
			[...document.querySelectorAll(".settings-panel .setting")]
				.map((row) => {
					const label = row.querySelector(":scope > .setting-label");
					if (!label) return null;
					const r = row.getBoundingClientRect();
					const l = label.getBoundingClientRect();
					return l.top < r.top || l.bottom > r.bottom
						? (label.textContent ?? "")
						: null;
				})
				.filter(Boolean)
		);
		expect(outside).toEqual([]);
	});
});

test.describe("phone sheet", () => {
	test.use({
		hasTouch: true,
		userAgent:
			"Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
		viewport: { width: 412, height: 915 }
	});
	test.beforeEach(async ({ page }) => openSettings(page));

	test("grammar history keeps scores and visibility separate across languages", async ({
		page
	}) => {
		await page.evaluate(() => {
			localStorage.setItem(
				"ccez-llm-grammar-v2",
				JSON.stringify(
					["fr", "de"].map((lang, i) => ({
						id: crypto.randomUUID(),
						lang,
						pattern: "passive voice with an explicit agent",
						points: 2 - i,
						at: Date.now() - 10,
						seed: false
					}))
				)
			);
		});
		const panel = page.locator(".settings-panel");
		const review = panel.getByRole("button", { name: "Review past chats" });
		await expect(review).toHaveAccessibleDescription(/API credit/);
		await panel.getByText("Practice history", { exact: true }).click();
		const picker = panel.getByRole("combobox", { name: "Practice language" });
		await expect(picker).toHaveValue("fr");
		const list = panel
			.locator("details")
			.filter({ hasText: "Practice history" });
		await expect(list.getByText(/Correction ·/)).toBeVisible();
		const hide = list.getByRole("button", { name: /Hide passive/ });
		for (const action of [review, hide]) {
			expect(
				await action.evaluate((el) => el.getBoundingClientRect().height)
			).toBeGreaterThanOrEqual(40);
		}
		await hide.click();
		await expect(list.getByText("Hidden", { exact: true })).toBeVisible();
		expect(
			await list.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)
		).toBe(true);
		await picker.selectOption("de");
		await expect(list.getByText(/Study interest ·/)).toBeVisible();
		await expect(list.getByText("Hidden", { exact: true })).toHaveCount(0);
		await picker.selectOption("fr");
		await list.getByRole("button", { name: /Restore passive/ }).click();
		await expect(list.getByText("Higher priority")).toBeVisible();
	});

	test("a slider takes the whole line under its name", async ({ page }) => {
		const parts = await rowParts(page, "Voice volume");
		expect(parts).not.toBeNull();
		expect(parts!.control.top).toBeGreaterThanOrEqual(parts!.label.bottom);
		const rowWidth = parts!.row.right - parts!.row.left;
		const controlWidth = parts!.control.right - parts!.control.left;
		expect(controlWidth).toBeGreaterThan(rowWidth * 0.8);
	});
});
