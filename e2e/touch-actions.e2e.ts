import { test, expect, type Page } from "./fixtures";

test.use({
	userAgent:
		"Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
	viewport: { width: 412, height: 915 }
});

async function seedChat(
	page: Page,
	settings: Record<string, unknown>
): Promise<void> {
	await page.addInitScript((extra: Record<string, unknown>) => {
		window.localStorage.setItem("ccez-mock-provider", "1");
		window.localStorage.setItem("ccez-llm-settings-v1", JSON.stringify(extra));
		const msg = (id: string, role: string, content: string) => ({
			id,
			role,
			content,
			usage: null,
			error: null
		});
		window.localStorage.setItem(
			"ccez-llm-chats-v1",
			JSON.stringify([
				{
					id: "e2e-chat",
					createdAt: 1,
					replyLang: null,
					messages: [
						msg(
							"m1",
							"user",
							"do it with a much longer message so the bubble spans the full phone width"
						),
						msg("m2", "assistant", "done")
					]
				}
			])
		);
	}, settings);
	await page.goto("/");
	await expect(page.locator("article .rendered").first()).toBeVisible({
		timeout: 60_000
	});
}

/** Synthetic horizontal swipe (untrusted TouchEvents hit window listeners). */
async function swipeX(page: Page, x0: number, x1: number): Promise<void> {
	await page.evaluate(
		({ x0, x1 }: { x0: number; x1: number }) => {
			const touch = (x: number, y: number) =>
				new Touch({
					identifier: 9,
					target: document.body,
					clientX: x,
					clientY: y
				});
			window.dispatchEvent(
				new TouchEvent("touchstart", {
					bubbles: true,
					cancelable: true,
					composed: true,
					touches: [touch(x0, 600)]
				})
			);
			window.dispatchEvent(
				new TouchEvent("touchend", {
					bubbles: true,
					cancelable: true,
					composed: true,
					touches: [],
					changedTouches: [touch(x1, 604)]
				})
			);
		},
		{ x0, x1 }
	);
}

/** Synthetic left-edge swipe: the only stroke that summons the chats
list (mid-screen rightward never opens it — those collide with
message gestures). */
async function swipeFromLeftEdge(page: Page): Promise<void> {
	await page.evaluate(() => {
		const touch = (x: number, y: number) =>
			new Touch({
				identifier: 7,
				target: document.body,
				clientX: x,
				clientY: y
			});
		window.dispatchEvent(
			new TouchEvent("touchstart", {
				bubbles: true,
				cancelable: true,
				composed: true,
				touches: [touch(4, 600)]
			})
		);
		window.dispatchEvent(
			new TouchEvent("touchend", {
				bubbles: true,
				cancelable: true,
				composed: true,
				touches: [],
				changedTouches: [touch(144, 604)]
			})
		);
	});
}

/** Synthetic swipe starting on one element (the app decides fold vs
sidebar from where the stroke begins — window dispatch can't test that). */
async function swipeFrom(
	page: Page,
	selector: string,
	dx: number
): Promise<void> {
	await page
		.locator(selector)
		.first()
		.evaluate((el, dx) => {
			const r = el.getBoundingClientRect();
			const x0 = r.x + r.width / 2;
			const y = r.y + r.height / 2;
			const touch = (x: number) =>
				new Touch({ identifier: 9, target: el, clientX: x, clientY: y });
			el.dispatchEvent(
				new TouchEvent("touchstart", {
					bubbles: true,
					cancelable: true,
					composed: true,
					touches: [touch(x0)]
				})
			);
			window.dispatchEvent(
				new TouchEvent("touchend", {
					bubbles: true,
					cancelable: true,
					composed: true,
					touches: [],
					changedTouches: [touch(x0 + dx)]
				})
			);
		}, dx);
}

test("scrolling the action row folds nothing and summons no sidebar", async ({
	page
}) => {
	await seedChat(page, {});
	const row = "article.assistant .actions";
	// Open the row like a tap would, so the stroke starts on live buttons.
	await page.locator("article.assistant .rendered").first().click();
	await expect(page.locator(row).first()).toHaveCSS("opacity", "1");
	// Leftward (the overflow scroll that used to open settings)...
	await swipeFrom(page, `${row} >> nth=0`, -150);
	await expect(page.locator(".settings-panel")).toHaveClass(/closed/);
	// ...and rightward (message fold is the leftward stroke now; the
	// row swipe folds nothing either way).
	await swipeFrom(page, `${row} >> nth=0`, 150);
	await expect(page.locator(".settings-panel")).toHaveClass(/closed/);
	await expect(
		page.locator("article.assistant .actions .icon-btn").first()
	).not.toHaveClass(/folded/);
	// Control: a leftward stroke off the row DOES open settings (the
	// remap kept mid-screen one-finger left as the settings stroke —
	// see the edge-swipes spec and the shortcuts menu), proving the
	// harness gesture reaches the app.
	await swipeX(page, 300, 150);
	await expect(page.locator(".settings-panel")).not.toHaveClass(/closed/);
	// A rightward stroke dismisses the open settings; the list itself
	// summons from the left edge only (mid-screen rightward never
	// opens it — those strokes collide with message gestures).
	await swipeX(page, 100, 250);
	await expect(page.locator(".settings-panel")).toHaveClass(/closed/);
	await swipeFromLeftEdge(page);
	await expect(
		page.locator("aside:has(button.side-chat)").first()
	).not.toHaveClass(/collapsed/);
});
