import { test, expect, type Page } from "./fixtures";
import { seedChat } from "./helpers";
import { pressAndroidBack, seedMockShell } from "./mock-shell";

test.use({
	hasTouch: true,
	userAgent:
		"Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
	viewport: { width: 412, height: 915 }
});

async function seedEmpty(page: Page): Promise<void> {
	await page.addInitScript(() => {
		window.localStorage.setItem("ccez-mock-provider", "1");
		window.localStorage.setItem("ccez-llm-settings-v1", JSON.stringify({}));
		window.localStorage.setItem(
			"ccez-llm-chats-v1",
			JSON.stringify([
				{ id: "e2e-chat", createdAt: 1, replyLang: null, messages: [] }
			])
		);
	});
	await page.goto("/");
	await expect(page.locator(".lang-menus")).toBeVisible();
}

test.describe("share", () => {
	/**
	 * Share-into-chat (Android ACTION_SEND): the system Share sheet lists
	 * the app via the MainActivity SEND filter, MainActivity forwards
	 * EXTRA_TEXT through the annotate-external bridge, and the frontend
	 * prefills the composer (see MainActivity.handleSend and the
	 * annotate-external listener in +page.svelte). The native intent half
	 * is device-only and NOT covered here — no Android toolchain runs in
	 * this harness, so verify on a real device/CI with: share a URL from
	 * Chrome into the app cold (killed) and warm (running), and confirm
	 * the composer prefills exactly once each time. These specs pin the
	 * user-visible end state the bridge produces, through the
	 * web-reachable equivalent: shared text arriving in the phone
	 * composer lands verbatim, stays editable, and sends as a message.
	 */
	const SHARE = "Look at this\nhttps://example.com/menu";

	test("shared text lands verbatim in an empty phone composer", async ({
		page
	}) => {
		await seedEmpty(page);
		// The bridge prefills an empty draft with the share as-is.
		const box = page.locator(".prompt .ta-input");
		await box.click();
		await box.fill(SHARE);
		await expect(box).toHaveValue(SHARE);
		// Still editable: the user can add a question above the share.
		await box.evaluate((el) => {
			if (el instanceof HTMLTextAreaElement) el.setSelectionRange(0, 0);
		});
		await page.keyboard.type("what is this? ");
		await expect(box).toHaveValue(`what is this? ${SHARE}`);
	});

	test("a share into an empty app sends as the first message", async ({
		page
	}) => {
		await seedEmpty(page);
		// Cold-start share outcome: the app opens on a chat whose first
		// user message carries the shared text.
		const box = page.locator(".prompt .ta-input");
		await box.click();
		await box.fill(SHARE);
		await page.locator(".send-btn").click();
		const sent = page
			.locator("article.user")
			.filter({ hasText: "example.com/menu" });
		await expect(sent).toBeVisible({ timeout: 15000 });
	});
});

test.describe("touch", () => {
	/**
	 * Android touch batch: one-line region pills, the chats drawer, the
	 * touch selection menu with Speak, three-finger chat steps,
	 * no double-tap scroll, three-finger message delete plus hold
	 * wipe, sidebar mutual exclusion, and the theme pin. Same
	 * UA-gated branches as android.e2e.ts, S24-class viewport.
	 */
	/** Touch-summon a highlight: a tap plus a programmatic range, the
	same dance the dock tests below share (trusted taps only reach
	button handlers; the selection itself is drawn by hand). */
	async function summonTouchSelection(page: Page): Promise<void> {
		const box = await page.locator("article .rendered").first().boundingBox();
		if (!box) throw new Error("no message box");
		await page.evaluate(
			({ x, y }: { x: number; y: number }) => {
				const touch = (id: number) =>
					new Touch({
						identifier: id,
						target: document.body,
						clientX: x,
						clientY: y
					});
				window.dispatchEvent(
					new TouchEvent("touchstart", {
						bubbles: true,
						cancelable: true,
						composed: true,
						touches: [touch(1)]
					})
				);
				const rendered = document.querySelector("article .rendered");
				const sel = window.getSelection();
				sel?.removeAllRanges();
				const range = document.createRange();
				if (rendered) range.selectNodeContents(rendered);
				sel?.addRange(range);
				window.dispatchEvent(
					new TouchEvent("touchend", {
						bubbles: true,
						cancelable: true,
						composed: true,
						touches: [],
						changedTouches: [touch(1)]
					})
				);
			},
			{ x: box.x + box.width / 2, y: box.y + box.height / 2 }
		);
	}

	async function seedTwoChats(page: Page): Promise<void> {
		await page.addInitScript(() => {
			window.localStorage.setItem("ccez-mock-provider", "1");
			window.localStorage.setItem("ccez-llm-settings-v1", JSON.stringify({}));
			const msg = (id: string, content: string) => ({
				id,
				role: "assistant",
				content,
				usage: null,
				error: null
			});
			window.localStorage.setItem(
				"ccez-llm-chats-v1",
				JSON.stringify([
					{
						id: "chat-a",
						createdAt: 1,
						replyLang: null,
						messages: [msg("m1", "alpha-aaa")]
					},
					{
						id: "chat-b",
						createdAt: 2,
						replyLang: null,
						messages: [msg("m2", "beta-bbb")]
					}
				])
			);
		});
		await page.goto("/");
		await expect(page.locator("article .rendered").first()).toBeVisible();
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

	/** Synthetic two-finger double-tap (a no-op scroll-wise on Android). */
	async function doubleTapTwoFinger(page: Page): Promise<void> {
		for (let tap = 0; tap < 2; tap++) {
			await page.evaluate(() => {
				const touch = (id: number, x: number, y: number) =>
					new Touch({
						identifier: id,
						target: document.body,
						clientX: x,
						clientY: y
					});
				window.dispatchEvent(
					new TouchEvent("touchstart", {
						bubbles: true,
						cancelable: true,
						composed: true,
						touches: [touch(1, 200, 500), touch(2, 240, 500)]
					})
				);
				window.dispatchEvent(
					new TouchEvent("touchend", {
						bubbles: true,
						cancelable: true,
						composed: true,
						touches: [],
						changedTouches: [touch(1, 200, 500), touch(2, 240, 500)]
					})
				);
			});
			if (tap === 0) await page.waitForTimeout(120);
		}
	}

	/** Synthetic two-finger swipe: left opens settings, right summons the list. */
	async function swipeTwoFinger(
		page: Page,
		x0: number,
		x1: number
	): Promise<void> {
		await page.evaluate(
			({ x0, x1 }: { x0: number; x1: number }) => {
				const touch = (id: number, x: number, y: number) =>
					new Touch({
						identifier: id,
						target: document.body,
						clientX: x,
						clientY: y
					});
				window.dispatchEvent(
					new TouchEvent("touchstart", {
						bubbles: true,
						cancelable: true,
						composed: true,
						touches: [touch(1, x0, 500), touch(2, x0 + 40, 500)]
					})
				);
				window.dispatchEvent(
					new TouchEvent("touchmove", {
						bubbles: true,
						cancelable: true,
						composed: true,
						touches: [touch(1, x1, 500), touch(2, x1 + 40, 500)]
					})
				);
				window.dispatchEvent(
					new TouchEvent("touchend", {
						bubbles: true,
						cancelable: true,
						composed: true,
						touches: [],
						changedTouches: [touch(1, x1, 500), touch(2, x1 + 40, 500)]
					})
				);
			},
			{ x0, x1 }
		);
	}

	test("swipes summon and fold on a phone", async ({ page }) => {
		await seedEmpty(page);
		const aside = page.locator("aside:has(button.new)");
		const panel = page.locator(".settings-panel");
		// A one-finger swipe from the right edge opens settings
		// (anything off a message or the prompt does)...
		await swipeX(page, 408, 268);
		await expect(panel).not.toHaveClass(/closed/);
		// ...a rightward stroke closes settings instead of summoning chats.
		await swipeX(page, 4, 144);
		await expect(panel).toHaveClass(/closed/);
		// ...settings opens from a two-finger swipe left instead; a
		// rightward stroke closes settings instead of summoning chats.
		await swipeTwoFinger(page, 300, 150);
		await expect(panel).not.toHaveClass(/closed/);
		// The composer stays mounted under open drawers (no park
		// slide): visible behind both the panel and the list below.
		await expect(page.locator(".prompt")).toBeVisible();
		await swipeX(page, 4, 144);
		await expect(panel).toHaveClass(/closed/);
		await expect(aside).toHaveClass(/collapsed/);
		// A rightward stroke with everything shut summons the list...
		await swipeX(page, 4, 144);
		await expect(aside).not.toHaveClass(/collapsed/);
		// ...and the composer stays up behind it too.
		await expect(page.locator(".prompt")).toBeVisible();
		// ...and never toggles it shut; a leftward stroke folds it
		// without opening settings.
		await swipeX(page, 4, 144);
		await expect(aside).not.toHaveClass(/collapsed/);
		await swipeX(page, 268, 128);
		await expect(aside).toHaveClass(/collapsed/);
		await expect(panel).toHaveClass(/closed/);
		// Two-finger double-tap does nothing instead of summoning (and
		// never deletes): the list stays shut, the chat remains.
		const chats = await page.locator("aside button.side-chat").count();
		await doubleTapTwoFinger(page);
		await expect(aside).toHaveClass(/collapsed/);
		expect(await page.locator("aside button.side-chat").count()).toBe(chats);
		// Settings still opens from a two-finger swipe left after that.
		await swipeTwoFinger(page, 300, 150);
		await expect(panel).not.toHaveClass(/closed/);
	});

	test("three-finger swipe steps to the newer chat", async ({ page }) => {
		await seedTwoChats(page);
		const before = await page.locator("article .rendered").first().innerText();
		// Chat steps moved to three fingers (left steps newer, matching
		// the switcher veil); the lead finger's lift carries the travel,
		// so no move event needed.
		await page.evaluate(() => {
			const touch = (id: number, x: number, y: number) =>
				new Touch({
					identifier: id,
					target: document.body,
					clientX: x,
					clientY: y
				});
			window.dispatchEvent(
				new TouchEvent("touchstart", {
					bubbles: true,
					cancelable: true,
					composed: true,
					touches: [touch(1, 310, 500), touch(2, 350, 500), touch(3, 390, 500)]
				})
			);
			window.dispatchEvent(
				new TouchEvent("touchend", {
					bubbles: true,
					cancelable: true,
					composed: true,
					touches: [],
					changedTouches: [
						touch(1, 150, 500),
						touch(2, 190, 500),
						touch(3, 230, 500)
					]
				})
			);
		});
		// The step lands through a view transition: poll instead of a
		// one-shot read, or the assertion races the re-render and sees
		// the old chat. A broken step still fails the poll honestly.
		await expect
			.poll(async () => page.locator("article .rendered").first().innerText(), {
				timeout: 10_000
			})
			.not.toBe(before);
	});

	test("double two-finger tap never scrolls on Android, never deletes", async ({
		page
	}) => {
		// Long thread so the jump has somewhere to go; the pair lands
		// on the last message, whose end sits below the fold.
		await page.addInitScript(() => {
			window.localStorage.setItem("ccez-mock-provider", "1");
			window.localStorage.setItem("ccez-llm-settings-v1", JSON.stringify({}));
			const lines = Array.from(
				{ length: 80 },
				(_, n) => `line ${n} of a long assistant reply`
			).join("\n");
			window.localStorage.setItem(
				"ccez-llm-chats-v1",
				JSON.stringify([
					{
						id: "e2e-chat",
						createdAt: 1,
						replyLang: null,
						messages: [
							{
								id: "m1",
								role: "assistant",
								content: lines,
								usage: null,
								error: null
							}
						]
					}
				])
			);
		});
		await page.goto("/");
		await expect(page.locator("article .rendered").first()).toBeVisible();
		await page.evaluate(() =>
			document.querySelector(".messages")?.scrollTo({ top: 0 })
		);
		const box = await page.locator("article .rendered").last().boundingBox();
		if (!box) throw new Error("no message box");
		const x = box.x + box.width / 2;
		const y = box.y + box.height / 2;
		for (let tap = 0; tap < 2; tap++) {
			await page.evaluate(
				({ x, y }: { x: number; y: number }) => {
					const touch = (id: number) =>
						new Touch({
							identifier: id,
							target: document.body,
							clientX: x,
							clientY: y
						});
					window.dispatchEvent(
						new TouchEvent("touchstart", {
							bubbles: true,
							cancelable: true,
							composed: true,
							touches: [touch(1, x, y), touch(2, x + 40, y)]
						})
					);
					window.dispatchEvent(
						new TouchEvent("touchend", {
							bubbles: true,
							cancelable: true,
							composed: true,
							touches: [],
							changedTouches: [touch(1, x, y), touch(2, x + 40, y)]
						})
					);
				},
				{ x, y }
			);
			if (tap === 0) await page.waitForTimeout(120);
		}
		// Double-taps never scroll: the pair lands mid-thread and the
		// scroll position must not move — past the hold timer, so a
		// slow jump would still show. Nothing deleted either.
		await page.waitForTimeout(800);
		expect(
			await page.evaluate(
				() => document.querySelector(".messages")?.scrollTop ?? -1
			)
		).toBe(0);
		expect(await page.locator("aside button.side-chat").count()).toBe(1);
	});

	test("three-finger tap deletes the tapped message", async ({ page }) => {
		await page.addInitScript(() => {
			window.localStorage.setItem("ccez-mock-provider", "1");
			window.localStorage.setItem("ccez-llm-settings-v1", JSON.stringify({}));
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
							msg("m1", "user", "first"),
							msg("m2", "assistant", "second")
						]
					}
				])
			);
		});
		await page.goto("/");
		await expect(page.locator("article")).toHaveCount(2);
		const box = await page.locator("article .rendered").first().boundingBox();
		if (!box) throw new Error("no message box");
		await page.evaluate(
			({ x, y }: { x: number; y: number }) => {
				const touch = (id: number) =>
					new Touch({
						identifier: id,
						target: document.body,
						clientX: x,
						clientY: y
					});
				const fingers = [touch(1), touch(2), touch(3)];
				window.dispatchEvent(
					new TouchEvent("touchstart", {
						bubbles: true,
						cancelable: true,
						composed: true,
						touches: fingers
					})
				);
				window.dispatchEvent(
					new TouchEvent("touchend", {
						bubbles: true,
						cancelable: true,
						composed: true,
						touches: [],
						changedTouches: fingers
					})
				);
			},
			{ x: box.x + box.width / 2, y: box.y + box.height / 2 }
		);
		await expect(page.locator(".toast")).toHaveText("Message deleted");
		await expect(page.locator("article")).toHaveCount(1);
	});

	test("three-finger hold wipes the current chat", async ({ page }) => {
		await seedTwoChats(page);
		expect(await page.locator("aside button.side-chat").count()).toBe(2);
		await page.evaluate(() => {
			const touch = (id: number) =>
				new Touch({
					identifier: id,
					target: document.body,
					clientX: 200,
					clientY: 500
				});
			window.dispatchEvent(
				new TouchEvent("touchstart", {
					bubbles: true,
					cancelable: true,
					composed: true,
					touches: [touch(1), touch(2), touch(3)]
				})
			);
		});
		// The hold fires past tap range (600ms) while fingers rest.
		await page.waitForTimeout(750);
		await page.evaluate(() => {
			const touch = (id: number) =>
				new Touch({
					identifier: id,
					target: document.body,
					clientX: 200,
					clientY: 500
				});
			window.dispatchEvent(
				new TouchEvent("touchend", {
					bubbles: true,
					cancelable: true,
					composed: true,
					touches: [],
					changedTouches: [touch(1), touch(2), touch(3)]
				})
			);
		});
		await expect(page.locator("aside button.side-chat")).toHaveCount(1);
		await expect(page.locator("article")).toHaveCount(1);
		await expect(page.locator(".toast")).toHaveText("Chat deleted");
	});

	/** Giant text: the menu and the Speak/Inspect dock grow with the
	type but every button stays whole on screen (at 400% Annotate
	once filled the width and clipped Copy, and the dock never grew). */
	for (const fontScale of [4, 8]) {
		test(`touch selection menu fits the phone at ${fontScale * 100}% text`, async ({
			page
		}) => {
			await seedChat(page, [{ role: "assistant", content: "語" }], null, {
				fontScale
			});
			await page.goto("/");
			await expect(page.locator("article .rendered").first()).toBeVisible();
			await summonTouchSelection(page);
			const buttons = page.locator(".sel-menu button");
			await expect(buttons).toHaveText(["Annotate", "Copy"]);
			await expect(page.locator(".ann-dock")).toHaveText(["Speak", "Inspect"]);
			await page.waitForTimeout(250);
			await page.screenshot({
				path: `.screenshots/sel-menu-giant-${fontScale}.png`
			});
			const report = await page.evaluate(() => {
				const vw = document.documentElement.clientWidth;
				const menu = document.querySelector(".sel-menu");
				if (!(menu instanceof HTMLElement)) return ["no menu"];
				const box = menu.getBoundingClientRect();
				const out: string[] = [];
				if (box.left < 0 || box.right > vw)
					out.push(
						`menu ${Math.round(box.left)}..${Math.round(box.right)} of ${vw}`
					);
				for (const btn of menu.querySelectorAll("button")) {
					const r = btn.getBoundingClientRect();
					if (r.left < box.left - 1 || r.right > box.right + 1)
						out.push(`${btn.textContent} clipped by the menu`);
				}
				for (const btn of document.querySelectorAll(
					".sel-menu button, .ann-dock"
				)) {
					if (btn.scrollWidth > btn.clientWidth + 1)
						out.push(`${btn.textContent} label overflows`);
					if (btn.scrollHeight > btn.clientHeight + 1)
						out.push(`${btn.textContent} label spills vertically`);
					const r = btn.getBoundingClientRect();
					if (r.left < 0 || r.right > vw)
						out.push(`${btn.textContent} off screen`);
				}
				const dock = document.querySelector(".ann-dock");
				const root = parseFloat(
					getComputedStyle(document.documentElement).fontSize
				);
				if (
					dock &&
					parseFloat(getComputedStyle(dock).fontSize) < 1.3 * root * 1.5
				)
					out.push("dock label never grew");
				return out;
			});
			expect(report).toEqual([]);
		});
	}

	test.describe("dark phone", () => {
		test.use({
			viewport: { width: 360, height: 740 },
			colorScheme: "dark",
			hasTouch: true
		});

		/** A tap on the docked Annotate opens the comment box: taps near a
		selection handle are swallowed as handle nudges (no click ever
		arrives), so the button runs off touchend instead of waiting for
		onclick. */
		test("a tap on Annotate files the note through the composer", async ({
			page
		}) => {
			await seedTwoChats(page);
			const box = await page.locator("article .rendered").first().boundingBox();
			if (!box) throw new Error("no message box");
			await page.evaluate(
				({ x, y }: { x: number; y: number }) => {
					const touch = (id: number) =>
						new Touch({
							identifier: id,
							target: document.body,
							clientX: x,
							clientY: y
						});
					window.dispatchEvent(
						new TouchEvent("touchstart", {
							bubbles: true,
							cancelable: true,
							composed: true,
							touches: [touch(1)]
						})
					);
					const rendered = document.querySelector("article .rendered");
					const sel = window.getSelection();
					sel?.removeAllRanges();
					const range = document.createRange();
					if (rendered) range.selectNodeContents(rendered);
					sel?.addRange(range);
					window.dispatchEvent(
						new TouchEvent("touchend", {
							bubbles: true,
							cancelable: true,
							composed: true,
							touches: [],
							changedTouches: [touch(1)]
						})
					);
				},
				{ x: box.x + box.width / 2, y: box.y + box.height / 2 }
			);
			const btn = page.locator('.sel-menu button:has-text("Annotate")');
			await expect(btn).toBeVisible();
			// A real tap on the button: on-device the handle eats the click,
			// so the annotation must open off the touch sequence itself.
			// (Synthetic TouchEvents don't reach Svelte's touch handlers —
			// only trusted taps exercise this path.)
			const btnBox = await btn.boundingBox();
			if (!btnBox) throw new Error("no annotate box");
			await page.touchscreen.tap(
				btnBox.x + btnBox.width / 2,
				btnBox.y + btnBox.height / 2
			);
			// Phones file the annotation in the composer, never a floating
			// box: the tap consumes the menu and the composer takes the
			// note in an empty box with no staged placeholder (the
			// highlighted quote above it is the prompt).
			await expect(page.locator(".sel-menu")).toHaveCount(0);
			const composer = page.locator(".prompt textarea");
			await expect(composer).toHaveValue("");
			await expect(composer).not.toHaveAttribute(
				"placeholder",
				"Add an annotation"
			);
			// Typing files through the send arrow: the badge files
			// it (blue until the reply lands, orange after — the mock
			// may answer before the poll starts, so assert the badge
			// itself). No pill rises for an unpinned filing.
			await composer.click();
			await page.keyboard.type("nice point", { delay: 10 });
			await page.locator(".send-btn").click();
			await expect(page.locator(".toast")).toHaveText("Annotation sent");
			await expect(page.locator("button.ccez-ann-badge").first()).toBeVisible({
				timeout: 15_000
			});
			await expect(page.locator(".prompt-tools .ann-pill")).toHaveCount(0);
			// Filing dismisses the prompt: focus (and the keyboard)
			// leaves the composer.
			await expect(composer).not.toBeFocused();
		});

		/** An in-prompt note files mid-stream: the send arrow commits
		the annotation (never a chat turn) while the main reply still
		streams, instead of buzzing denial. The note's instant answer
		lands before the slowed stream finishes. */
		test("a note files mid-stream through the composer", async ({ page }) => {
			test.setTimeout(120_000);
			await seedChat(page, [
				{ role: "user", content: "first" },
				{
					role: "assistant",
					content: "the riverbank at dawn holds the fog over the field"
				}
			]);
			await page.addInitScript(() => {
				localStorage.setItem("ccez-mock-word-ms", "800");
			});
			await page.goto("/");
			await expect(page.locator("article .rendered").first()).toBeVisible({
				timeout: 60_000
			});
			// Phone composer: Enter is a newline, the arrow sends.
			const sent = "a long winding river road tale for slow streaming";
			await page.locator(".ta-input").click();
			await page.keyboard.type(sent, { delay: 0 });
			await page.locator(".send-btn").click();
			const full = `Mock reply to: ${sent}`;
			const last = page.locator("article.assistant .rendered").last();
			await expect(last).toContainText("Mock reply", { timeout: 60_000 });
			// Select the just-sent user turn (index 2, static while
			// the reply streams below it): same synthetic touch +
			// programmatic range as the Annotate test above.
			const box = await page.locator("article").nth(2).boundingBox();
			if (!box) throw new Error("no sent-message box");
			await page.evaluate(
				({ x, y }: { x: number; y: number }) => {
					const touch = (id: number) =>
						new Touch({
							identifier: id,
							target: document.body,
							clientX: x,
							clientY: y
						});
					window.dispatchEvent(
						new TouchEvent("touchstart", {
							bubbles: true,
							cancelable: true,
							composed: true,
							touches: [touch(1)]
						})
					);
					const rendered = document.querySelectorAll("article .rendered")[2];
					const sel = window.getSelection();
					sel?.removeAllRanges();
					const range = document.createRange();
					if (rendered) range.selectNodeContents(rendered);
					sel?.addRange(range);
					window.dispatchEvent(
						new TouchEvent("touchend", {
							bubbles: true,
							cancelable: true,
							composed: true,
							touches: [],
							changedTouches: [touch(1)]
						})
					);
				},
				{ x: box.x + box.width / 2, y: box.y + box.height / 2 }
			);
			const btn = page.locator('.sel-menu button:has-text("Annotate")');
			await expect(btn).toBeVisible({ timeout: 10_000 });
			const btnBox = await btn.boundingBox();
			if (!btnBox) throw new Error("no annotate box");
			await page.touchscreen.tap(
				btnBox.x + btnBox.width / 2,
				btnBox.y + btnBox.height / 2
			);
			// The composer takes the note; the arrow files it even
			// though the reply still streams.
			const composer = page.locator(".prompt textarea");
			await expect(composer).toHaveValue("", { timeout: 10_000 });
			await composer.click();
			await page.keyboard.type("why rivers?", { delay: 10 });
			await page.locator(".send-btn").click();
			await expect(page.locator(".toast")).toHaveText("Annotation sent");
			const badge = page.locator("button.ccez-ann-badge").first();
			await expect(badge).toBeVisible({ timeout: 15_000 });
			await expect(badge).toHaveClass(/ans-ready/, { timeout: 30_000 });
			// Answered while the main reply still streams (no false
			// pass on a reply that finished first).
			await expect(last).not.toContainText(full);
			await expect(last).toContainText(full, { timeout: 60_000 });
			await expect(badge).toBeVisible();
		});

		/** Double-tapping a message taller than the screen scrolls its
		action row into view: phones have no hover to reveal it. Rows
		already visible never move. */
		test("double-tapping a tall message never scrolls to its action row", async ({
			page
		}) => {
			const long = Array.from(
				{ length: 60 },
				(_, i) => `line ${i} of a very tall message`
			).join("\n");
			await page.addInitScript((content: string) => {
				window.localStorage.setItem("ccez-mock-provider", "1");
				window.localStorage.setItem("ccez-llm-settings-v1", JSON.stringify({}));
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
									content,
									usage: null,
									error: null
								}
							]
						}
					])
				);
			}, long);
			await page.goto("/");
			const article = page.locator("article.assistant").first();
			await expect(article).toBeVisible({ timeout: 60_000 });
			const actions = article.locator(".actions");
			// Park at the top so the action row starts below the fold.
			await article.evaluate((el) => el.scrollIntoView({ block: "start" }));
			await page.waitForTimeout(800);
			const below = await actions.boundingBox();
			expect(below?.y ?? 0).toBeGreaterThan(915);
			const scroller = page.locator("main .messages");
			const before = await scroller.evaluate((el) => el.scrollTop);
			await article.locator(".rendered").first().dblclick();
			// The menu owns the whole gesture: a word pick summons it,
			// and the view never drags down to the buttons.
			await expect(page.locator(".sel-menu")).toBeVisible({ timeout: 10_000 });
			await page.waitForTimeout(800);
			const after = await scroller.evaluate((el) => el.scrollTop);
			expect(Math.abs(after - before)).toBeLessThan(4);
		});
	});
});

test.describe("always-visible prompt", () => {
	test.use({ hasTouch: true, isMobile: true });

	const LONG = "Line of chat text for height. ".repeat(120);

	async function seed(
		page: Page,
		settings: Record<string, unknown>,
		bodies: string[]
	): Promise<void> {
		await page.addInitScript(
			({ s, texts }: { s: Record<string, unknown>; texts: string[] }) => {
				window.localStorage.setItem("ccez-mock-provider", "1");
				window.localStorage.setItem("ccez-llm-settings-v1", JSON.stringify(s));
				window.localStorage.setItem(
					"ccez-llm-chats-v1",
					JSON.stringify(
						texts.map((content, n) => ({
							id: `chat-${n}`,
							createdAt: n,
							replyLang: null,
							messages:
								content === ""
									? []
									: [
											{
												id: `m${n}`,
												role: "assistant",
												content,
												usage: null,
												error: null
											}
										]
						}))
					)
				);
			},
			{ s: settings, texts: bodies }
		);
	}

	/** Synthetic single-finger stroke: the window touch handlers read real TouchEvents. */
	async function flick(
		page: Page,
		targetSel: string,
		x0: number,
		y0: number,
		x1: number,
		y1: number
	): Promise<void> {
		await page.evaluate(
			({ targetSel, x0, y0, x1, y1 }) => {
				const target = document.querySelector(targetSel);
				if (!target) throw new Error(`no flick target: ${targetSel}`);
				const start = new Touch({
					identifier: 7,
					target,
					clientX: x0,
					clientY: y0
				});
				target.dispatchEvent(
					new TouchEvent("touchstart", {
						touches: [start],
						bubbles: true,
						cancelable: true
					})
				);
				const end = new Touch({
					identifier: 7,
					target,
					clientX: x1,
					clientY: y1
				});
				target.dispatchEvent(
					new TouchEvent("touchend", {
						touches: [],
						changedTouches: [end],
						bubbles: true,
						cancelable: true
					})
				);
			},
			{ targetSel, x0, y0, x1, y1 }
		);
	}

	/** A pinch in the thread is the text-size gesture, never page zoom,
	even when a one-finger scroll is already under way (its touchmoves
	are no longer cancelable, so only touch-action can refuse the zoom).
	A zoomed page panned to blank corners with native scrollbars on the
	S24. Raw CDP touches run the browser's own gesture recognizer. */
	test("scroll-then-pinch in messages never zooms the page", async ({
		page
	}) => {
		await seed(page, { fontScale: 1 }, [LONG]);
		await page.goto("/");
		await expect(page.locator("article .rendered").first()).toBeVisible();
		const cdp = await page.context().newCDPSession(page);
		const touch = (
			type: "touchStart" | "touchMove" | "touchEnd",
			points: { x: number; y: number }[]
		) =>
			cdp.send("Input.dispatchTouchEvent", {
				type,
				touchPoints: points.map((p, id) => ({ ...p, id }))
			});
		let ay = 500;
		await touch("touchStart", [{ x: 200, y: ay }]);
		for (let i = 0; i < 10; i++) {
			ay -= 12;
			await touch("touchMove", [{ x: 200, y: ay }]);
		}
		let by = 560;
		await touch("touchStart", [
			{ x: 200, y: ay },
			{ x: 200, y: by }
		]);
		for (let i = 0; i < 20; i++) {
			ay -= 10;
			by += 10;
			await touch("touchMove", [
				{ x: 200, y: ay },
				{ x: 200, y: by }
			]);
		}
		await touch("touchEnd", []);
		expect(await page.evaluate(() => window.visualViewport?.scale)).toBe(1);
	});

	/** A stroke starting on a message folds it either way, never summons. */
	test("message swipes fold with the toggle on, never summon", async ({
		page
	}) => {
		// Fold on swipe defaults off: the fold legs opt in explicitly.
		await seed(page, { foldOnSwipe: true }, [LONG]);
		await page.goto("/");
		await expect(page.locator("article .rendered").first()).toBeVisible();
		const aside = page.locator("aside").first();
		const article = page.locator("article.assistant").first();
		await expect(aside).toHaveClass(/collapsed/);
		await expect(article).not.toHaveClass(/folded-msg/);
		// Leftward: folds the message, sidebar stays shut.
		await flick(page, "article.assistant .rendered", 220, 500, 30, 505);
		await expect(article).toHaveClass(/folded-msg/);
		await expect(aside).toHaveClass(/collapsed/);
		// Rightward on the folded message unfolds it (swipe toggles),
		// still never summoning.
		await flick(page, "article.assistant", 30, 500, 220, 505);
		await expect(article).not.toHaveClass(/folded-msg/);
		await expect(aside).toHaveClass(/collapsed/);
		// Rightward on the open message folds it again: message
		// strokes fold either way while the toggle is on, so the
		// list can only be summoned off-message.
		await flick(page, "article.assistant", 30, 500, 220, 505);
		await expect(article).toHaveClass(/folded-msg/);
		await expect(aside).toHaveClass(/collapsed/);
	});

	/** Sideways pans inside code and latex blocks belong to the inner
	scroller: they fold neither the block nor the message around it. */
	test("code and latex pans never fold the message", async ({ page }) => {
		const code = "```python\nx = '" + "y".repeat(220) + "'\n```";
		const math =
			"$$\nE_{n} = " + "a".repeat(60) + " + " + "b".repeat(60) + "\n$$";
		await seed(page, {}, [`${code}\n\n${math}`]);
		await page.goto("/");
		const article = page.locator("article.assistant").first();
		await expect(article).toBeVisible({ timeout: 15_000 });
		const pre = article.locator(".ccez-code pre");
		await expect(pre).toBeVisible({ timeout: 20_000 });
		const pan = async (sel: string): Promise<void> => {
			// Math typesets after first paint and swaps its node: wait
			// for a laid-out box instead of reading one mid-swap.
			const target = page.locator(sel).first();
			await expect.poll(() => target.boundingBox()).not.toBeNull();
			const box = await target.boundingBox();
			if (!box) throw new Error(`no pan target: ${sel}`);
			await flick(
				page,
				sel,
				box.x + box.width - 30,
				box.y + box.height / 2,
				box.x + 30,
				box.y + box.height / 2
			);
		};
		await pan("article.assistant .rendered .ccez-code pre");
		await expect(article).not.toHaveClass(/folded-msg/);
		await expect(article.locator(".ccez-code")).not.toHaveAttribute(
			"data-folded",
			"1"
		);
		const block = article.locator(".ccez-math");
		await expect(block).toBeVisible({ timeout: 60_000 });
		await pan("article.assistant .rendered .ccez-math");
		await expect(article).not.toHaveClass(/folded-msg/);
		await expect(block).not.toHaveAttribute("data-folded", "1");
	});
});

test.describe("message chrome", () => {
	/** Tapping the phone composer never moves a settled thread: the
	WebView pans on textbox focus, and the focusin guard re-pins
	behind it when the field was already on screen. Force-click skips
	Playwright's own scroll-into-view so the tap is all app. */
	test("composer tap preserves a scrolled thread", async ({ page }) => {
		const body = "Line of chat text for height. ".repeat(120);
		await seedChat(page, [
			{ role: "user", content: `q ${body}` },
			{ role: "assistant", content: `a ${body}` },
			{ role: "user", content: `q2 ${body}` },
			{ role: "assistant", content: `a2 ${body}` }
		]);
		await page.goto("/");
		await expect(page.locator(".prompt")).toBeVisible();
		await page.waitForFunction(
			() => {
				const box = document.querySelector(".messages") as HTMLElement | null;
				return box !== null && box.scrollHeight > box.clientHeight + 800;
			},
			undefined,
			{ timeout: 15_000 }
		);
		const top = await page.evaluate(() => {
			const box = document.querySelector(".messages") as HTMLElement | null;
			if (!box) return -1;
			// Instant: the column eases programmatic jumps (smooth), so a
			// bare assignment would still be animating at the read below
			// (same guard the key-glide path uses).
			box.style.scrollBehavior = "auto";
			box.scrollTop = Math.max(0, box.scrollHeight - box.clientHeight - 600);
			return box.scrollTop;
		});
		expect(top).toBeGreaterThan(100);
		await page.locator(".prompt .ta-input").click({ force: true });
		await expect(page.locator(".prompt .ta-input")).toBeFocused();
		await page.waitForTimeout(400);
		const after = await page.evaluate(
			() =>
				(document.querySelector(".messages") as HTMLElement | null)
					?.scrollTop ?? -1
		);
		expect(after).toBe(top);
	});
});

test("Arabic lists keep markers in the column; mixed lines read in order", async ({
	page
}) => {
	await seedChat(page, [
		{
			role: "assistant",
			content: "مَا is what\n\n1. **مَا** — ما هذا؟\n2. **مَاذَا** — ماذا تفعل؟"
		}
	]);
	await page.goto("/");
	const list = page.locator("article.assistant ol");
	await expect(list).toBeVisible({ timeout: 60_000 });
	// An English sentence about an Arabic word stays LTR.
	await expect(page.locator("article.assistant p").first()).toHaveAttribute(
		"dir",
		"ltr"
	);
	await expect(list).toHaveAttribute("dir", "rtl");
	const fit = await page.evaluate(() => {
		const col = document
			.querySelector("article.assistant .rendered")!
			.getBoundingClientRect();
		const ol = document.querySelector("article.assistant ol")!;
		const li = ol.querySelector("li")!.getBoundingClientRect();
		const pad = parseFloat(getComputedStyle(ol).paddingRight);
		return {
			inside: li.right + pad <= col.right + 1,
			start: getComputedStyle(ol.querySelector("li")!).textAlign
		};
	});
	// Markers live in the list's right padding, inside the column, and
	// the items hug them.
	expect(fit).toEqual({ inside: true, start: "start" });
});

/** Back closes what is open before the app (owner, 2026-12-10: back
on an open note closed the app). */
test("back closes an open note card, then leaves the app", async ({ page }) => {
	await seedMockShell(page);
	await seedChat(page, [
		{ role: "assistant", content: "Il en a marre de tout ça." }
	]);
	await page.addInitScript(() => {
		localStorage.setItem(
			"ccez-llm-annotations-v1",
			JSON.stringify({
				"e2e-chat": [
					{
						id: "ann-fr",
						messageId: "e2e-m0",
						quote: "marre",
						comment: "",
						answer: "fed up",
						at: 0
					}
				]
			})
		);
	});
	await page.goto("/");
	const badge = page.locator("button.ccez-ann-badge.ans-ready");
	await expect(badge).toHaveCount(1, { timeout: 15_000 });
	// Nothing open: the system's back runs.
	expect(await pressAndroidBack(page)).toBe(false);
	const box = await badge.boundingBox();
	if (!box) throw new Error("badge has no box");
	await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
	const card = page.locator(".ann-answer");
	await expect(card).toBeVisible({ timeout: 15_000 });
	// Replying, too: back takes the card, field and all.
	await card.locator(".ann-answer-reply").tap();
	await expect(
		card.getByRole("textbox", { name: "Reply to this answer" })
	).toBeVisible();
	await expect.poll(() => pressAndroidBack(page)).toBe(true);
	await expect(card).toHaveCount(0);
	await expect.poll(() => pressAndroidBack(page)).toBe(false);
	// The chat list closes the same way.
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
				changedTouches: [touch(140, 604)]
			})
		);
	});
	await expect(page.locator("aside button.side-settings")).toBeVisible();
	await expect.poll(() => pressAndroidBack(page)).toBe(true);
	await expect(page.locator("aside button.side-settings")).not.toBeInViewport();
	await expect.poll(() => pressAndroidBack(page)).toBe(false);
});

/** The empty chat's panels close on back like everything else that
opens (owner, 2026-12-11: back with News or Listen open closed the
app). The chat keeps its language. */
test("back closes the News panel and the Listen panel before the app", async ({
	page
}) => {
	await seedMockShell(page);
	await page.addInitScript(() => {
		window.localStorage.setItem("ccez-mock-provider", "1");
		window.localStorage.setItem("ccez-llm-settings-v1", JSON.stringify({}));
		window.localStorage.setItem(
			"ccez-llm-chats-v1",
			JSON.stringify([
				{ id: "e2e-chat", createdAt: 1, replyLang: "fr", messages: [] }
			])
		);
	});
	await page.goto("/");
	const ways = page.locator(".empty-state .study-modes");
	await expect(ways).toBeVisible({ timeout: 60_000 });
	expect(await pressAndroidBack(page)).toBe(false);
	for (const [tab, panel] of [
		["News", ".news-panel"],
		["Listen", ".listen-panel"]
	] as const) {
		await ways.getByRole("tab", { name: tab }).tap();
		await expect(page.locator(panel), tab).toBeVisible({ timeout: 10_000 });
		await expect.poll(() => pressAndroidBack(page), tab).toBe(true);
		await expect(page.locator(panel), tab).toHaveCount(0);
		// Nothing left open: the next back is the system's.
		await expect.poll(() => pressAndroidBack(page), tab).toBe(false);
		await expect(page.locator(".send-btn")).toHaveAttribute(
			"aria-label",
			"Send in French"
		);
	}
});

/** The keyboard rising over the word being replied about (owner,
2026-12-10: the field hid behind it and only the keyboard's own strip
showed the typing): the card sits on the keyboard, field in sight. */
test("a phone reply stays above the keyboard when the word goes under it", async ({
	page
}) => {
	const lines = Array.from(
		{ length: 40 },
		(_, n) => `entry ${n} of a long assistant reply`
	).join("\n");
	await seedChat(page, [{ role: "assistant", content: lines }]);
	await page.addInitScript(() => {
		window.localStorage.setItem(
			"ccez-llm-annotations-v1",
			JSON.stringify({
				"e2e-chat": [
					{
						id: "ann-mid",
						messageId: "e2e-m0",
						quote: "entry 30 of a long assistant reply",
						comment: "?",
						answer:
							"deadlines, time limits\nthe dates a filing is due by\nsaid of taxes and forms alike",
						at: 0
					}
				]
			})
		);
	});
	await page.setViewportSize({ width: 412, height: 700 });
	await page.goto("/");
	const badge = page.locator("button.ccez-ann-badge.ans-ready");
	await expect(badge).toHaveCount(1, { timeout: 15_000 });
	// The word low on the screen, where a keyboard will cover it.
	await page.evaluate(() => {
		const scroller = document.querySelector(".messages");
		const b = document.querySelector("button.ccez-ann-badge.ans-ready");
		if (!(scroller instanceof HTMLElement) || !(b instanceof HTMLElement))
			return;
		scroller.scrollTo({
			top: Math.max(0, b.getBoundingClientRect().top + scroller.scrollTop - 520)
		});
	});
	let last = -1;
	await expect
		.poll(async () => {
			const y = (await badge.boundingBox())?.y ?? -1;
			const still = y === last && y > 0;
			last = y;
			return still;
		})
		.toBe(true);
	const box = await badge.boundingBox();
	if (!box) throw new Error("badge has no box");
	expect(box.y).toBeGreaterThan(420);
	await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
	const card = page.locator(".ann-answer");
	await expect(card).toBeVisible({ timeout: 15_000 });
	await card.locator(".ann-answer-reply").tap();
	const field = card.getByRole("textbox", { name: "Reply to this answer" });
	await expect(field).toBeVisible({ timeout: 15_000 });
	// The keyboard comes up: the WebView shrinks to what it leaves.
	await page.setViewportSize({ width: 412, height: 380 });
	await field.fill("Marre c'est littéralement quoi ?");
	await expect
		.poll(async () => {
			const r = await field.boundingBox();
			return r !== null && r.y >= 0 && r.y + r.height <= 380;
		})
		.toBe(true);
	await expect(card).toHaveClass(/docked/);
	const geo = await page.evaluate(() => {
		const c = document.querySelector(".ann-answer")!.getBoundingClientRect();
		const star = document
			.querySelector(".ann-answer-star")
			?.getBoundingClientRect();
		return { top: c.top, bottom: c.bottom, starTop: star?.top ?? 0 };
	});
	expect(geo.bottom).toBeLessThanOrEqual(380);
	expect(geo.starTop).toBeGreaterThanOrEqual(0);
	// The keyboard goes down and the reply closes: back by its word.
	await page.setViewportSize({ width: 412, height: 700 });
	await card.locator(".ann-answer-reply").tap();
	await expect(card).not.toHaveClass(/docked/);
});
