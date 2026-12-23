import { expect, test } from "./fixtures";
import { seedChat, setSettingValue } from "./helpers";

async function openWithMessages(
	page: import("@playwright/test").Page,
	messages: { role: "user" | "assistant"; content: string }[]
) {
	await seedChat(page, messages);
	await page.goto("/");
	await expect(page.locator(".ta-input").first()).toBeVisible({
		timeout: 60_000
	});
}

async function openSettings(page: import("@playwright/test").Page) {
	await page.keyboard.press("Meta+,");
	await expect(page.locator(".settings-panel")).not.toHaveClass(/closed/);
}

/** Button clicks never summon the hidden prompt (copy, run, fold). */
test("button clicks leave the hidden prompt alone", async ({ page }) => {
	await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
	const long = "lorem ipsum dolor sit amet consectetur adipiscing elit ".repeat(
		40
	);
	const turns = [0, 1, 2, 3, 4, 5].flatMap((n) => [
		{ role: "user" as const, content: `question ${n} ${long}` },
		{ role: "assistant" as const, content: `answer ${n} ${long}` }
	]);
	turns.push({
		role: "assistant" as const,
		content: 'run me:\n\n```python\nprint("hi")\n```'
	});
	await seedChat(page, turns);
	await page.addInitScript(() => {
		window.localStorage.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ promptIdleSec: 2 })
		);
	});
	await page.goto("/");
	await expect(page.locator(".ta-input").first()).toBeVisible({
		timeout: 60_000
	});
	const prompt = page.locator(".prompt");
	await expect(prompt).toHaveClass(/prompt-idle/, { timeout: 15_000 });
	const block = page.locator(".ccez-code").first();
	await expect(block).toBeVisible();
	// The waits give a regressed restore time to manifest: the
	// assertions below must still find the prompt hidden.
	await block.locator("button.ccez-code-copy").click();
	await page.waitForTimeout(600);
	await expect(prompt).toHaveClass(/prompt-idle/);
	await block.locator("button.ccez-code-run").click();
	await expect(block.locator(".ccez-code-output")).toBeVisible({
		timeout: 10_000
	});
	await page.waitForTimeout(600);
	await expect(prompt).toHaveClass(/prompt-idle/);
	// Plain message clicks leave it hidden too — summoning is keys-only.
	await page.locator("article.assistant .rendered").first().click();
	await page.waitForTimeout(600);
	await expect(prompt).toHaveClass(/prompt-idle/);
	await page.keyboard.press("i");
	await expect(prompt).not.toHaveClass(/prompt-idle/, { timeout: 5_000 });
});

/** Idle hide and restore never move the messages (reserved slot). */
test("idle hide keeps every offset stable", async ({ page }) => {
	const long = "lorem ipsum dolor sit amet consectetur adipiscing elit ".repeat(
		40
	);
	const turns = [0, 1, 2, 3, 4, 5].flatMap((n) => [
		{ role: "user" as const, content: `question ${n} ${long}` },
		{ role: "assistant" as const, content: `answer ${n} ${long}` }
	]);
	await seedChat(page, turns);
	await page.addInitScript(() => {
		window.localStorage.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ promptIdleSec: 2 })
		);
	});
	await page.goto("/");
	await expect(page.locator(".ta-input").first()).toBeVisible({
		timeout: 60_000
	});
	const offsets = () =>
		page.evaluate(() => ({
			prompt: document.querySelector(".prompt")?.offsetTop ?? -1,
			height: document.querySelector(".messages")?.clientHeight,
			first: document.querySelector("article.assistant")?.offsetTop ?? -1
		}));
	const before = await offsets();
	const prompt = page.locator(".prompt");
	await expect(prompt).toHaveClass(/prompt-idle/, { timeout: 15_000 });
	await expect(prompt).toHaveCSS("opacity", "0");
	// Hiding moves nothing: the prompt keeps its slot.
	expect(await offsets()).toEqual(before);
	// Restoring moves nothing either: no rise, no snap.
	await page.keyboard.press("i");
	await expect(prompt).not.toHaveClass(/prompt-idle/, { timeout: 5_000 });
	await page.waitForTimeout(600);
	expect(await offsets()).toEqual(before);
});

/** Always-hide mode: the prompt follows composer focus, not the clock. */
test("always-hide hides on blur and returns on i", async ({ page }) => {
	await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
	const long = "lorem ipsum dolor sit amet consectetur adipiscing elit ".repeat(
		40
	);
	const turns = [0, 1, 2, 3, 4, 5].flatMap((n) => [
		{ role: "user" as const, content: `question ${n} ${long}` },
		{ role: "assistant" as const, content: `answer ${n} ${long}` }
	]);
	turns.push({
		role: "assistant" as const,
		content: 'run me:\n\n```python\nprint("hi")\n```'
	});
	await seedChat(page, turns);
	await page.addInitScript(() => {
		window.localStorage.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ promptIdleSec: -1 })
		);
	});
	await page.goto("/");
	await expect(page.locator("article.assistant").first()).toBeVisible({
		timeout: 60_000
	});
	const prompt = page.locator(".prompt");
	// Focus the composer via the i key, then pin focus natively
	// (the restore focus lands on a tick — assert it before blurring).
	await page.keyboard.press("i");
	await expect(prompt).not.toHaveClass(/prompt-idle/, { timeout: 5_000 });
	await page.locator(".ta-input").click();
	await expect
		.poll(() =>
			page.evaluate(() => !!document.activeElement?.closest?.(".prompt"))
		)
		.toBe(true);
	// A control click blurs it: hidden at once, no timeout wait.
	await page
		.locator(".ccez-code")
		.first()
		.locator("button.ccez-code-copy")
		.click();
	await expect(prompt).toHaveClass(/prompt-idle/, { timeout: 5_000 });
	// Focus rests on the clicked button (where i correctly stays
	// silent): drop it to the page, then the i key summons back.
	await page.evaluate(() =>
		(document.activeElement as HTMLElement | null)?.blur?.()
	);
	await page.keyboard.press("i");
	await expect(prompt).not.toHaveClass(/prompt-idle/, { timeout: 5_000 });
});

/** Space with a panel owning the stage is a no-op: settings open but
focus outside it must not summon the prompt from behind. Closing the
panel restores the normal Space summons. */
test("space with settings open never summons the prompt", async ({ page }) => {
	const long = "lorem ipsum dolor sit amet consectetur adipiscing elit ".repeat(
		40
	);
	const turns = [0, 1, 2, 3].flatMap((n) => [
		{ role: "user" as const, content: `question ${n} ${long}` },
		{ role: "assistant" as const, content: `answer ${n} ${long}` }
	]);
	await seedChat(page, turns);
	await page.addInitScript(() => {
		window.localStorage.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ promptIdleSec: -1 })
		);
	});
	await page.goto("/");
	const prompt = page.locator(".prompt");
	await expect(page.locator("article.assistant").first()).toBeVisible({
		timeout: 60_000
	});
	await expect(prompt).toHaveClass(/prompt-idle/, { timeout: 10_000 });
	await page.keyboard.press("Meta+,");
	await expect(page.locator(".settings-panel")).not.toHaveClass(/closed/);
	// Focus sits outside the panel (the toggle moves no focus): Space
	// out there summons nothing.
	await page.evaluate(() =>
		(document.activeElement as HTMLElement | null)?.blur?.()
	);
	await expect
		.poll(() =>
			page.evaluate(
				() => (document.activeElement as HTMLElement | null)?.tagName ?? "NONE"
			)
		)
		.not.toBe("INPUT");
	await page.keyboard.press("Space");
	await page.waitForTimeout(800);
	await expect(prompt).toHaveClass(/prompt-idle/);
	// Panel closed, Space in the main chat summons exactly as before.
	await page.keyboard.press("Meta+,");
	await expect(page.locator(".settings-panel")).toHaveClass(/closed/);
	await page.keyboard.press("Space");
	await expect(prompt).not.toHaveClass(/prompt-idle/, { timeout: 5_000 });
});

/** Backslash is Space-equivalent: hidden it summons, on an empty
composer it stows (blur, and always-hide hides on blur). */
test("backslash summons and stows like Space", async ({ page }) => {
	const long = "lorem ipsum dolor sit amet consectetur adipiscing elit ".repeat(
		40
	);
	const turns = [0, 1, 2, 3].flatMap((n) => [
		{ role: "user" as const, content: `question ${n} ${long}` },
		{ role: "assistant" as const, content: `answer ${n} ${long}` }
	]);
	await seedChat(page, turns);
	await page.addInitScript(() => {
		window.localStorage.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ promptIdleSec: -1 })
		);
	});
	await page.goto("/");
	const prompt = page.locator(".prompt");
	await expect(page.locator("article.assistant").first()).toBeVisible({
		timeout: 60_000
	});
	await expect(prompt).toHaveClass(/prompt-idle/, { timeout: 10_000 });
	await page.evaluate(() =>
		(document.activeElement as HTMLElement | null)?.blur?.()
	);
	await page.keyboard.press("\\");
	await expect(prompt).not.toHaveClass(/prompt-idle/, { timeout: 5_000 });
	// Restore lands focus in the composer on a tick — wait for it,
	// then backslash stows instead of typing.
	await expect
		.poll(() =>
			page.evaluate(() => !!document.activeElement?.closest?.(".prompt"))
		)
		.toBe(true);
	await page.keyboard.press("\\");
	await expect(prompt).toHaveClass(/prompt-idle/, { timeout: 5_000 });
});

/** Always-hide: the click that clears a text highlight must not summon
the prompt. The press begins on a live selection, so its click only
dismisses — selecting and unselecting never touches the composer. */
test("clearing a highlight never summons the prompt", async ({ page }) => {
	const long = "lorem ipsum dolor sit amet consectetur adipiscing elit ".repeat(
		40
	);
	const turns = [0, 1, 2, 3].flatMap((n) => [
		{ role: "user" as const, content: `question ${n} ${long}` },
		{ role: "assistant" as const, content: `answer ${n} ${long}` }
	]);
	await seedChat(page, turns);
	await page.addInitScript(() => {
		window.localStorage.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ promptIdleSec: -1 })
		);
	});
	await page.goto("/");
	await expect(page.locator("article.assistant").first()).toBeVisible({
		timeout: 60_000
	});
	const prompt = page.locator(".prompt");
	await expect(prompt).toHaveClass(/prompt-idle/, { timeout: 10_000 });
	// Drag-select a word: the drag itself never summons (over 6px), the
	// menu takes the highlight.
	// A line of whichever message sits mid-window: the chat opens at
	// its end, and font metrics (Mac vs Linux) decide which reply that
	// is and where its first line falls.
	const line = await page.evaluate(() => {
		const mid = innerHeight / 2;
		for (const el of document.querySelectorAll("article .rendered")) {
			const r = el.getBoundingClientRect();
			if (r.top < mid && r.bottom > mid) return { x: r.left, y: mid };
		}
		return null;
	});
	if (!line) throw new Error("no message crosses the middle of the window");
	const box = { x: line.x, y: line.y - 12 };
	await page.mouse.move(box.x + 20, box.y + 12);
	await page.mouse.down();
	await page.mouse.move(box.x + 120, box.y + 12, { steps: 5 });
	await page.mouse.up();
	await expect(page.locator(".sel-menu")).toBeVisible({ timeout: 5_000 });
	await expect(prompt).toHaveClass(/prompt-idle/);
	// Click off to clear the highlight: stays hidden, selection gone.
	await page.locator("article.assistant .rendered").nth(1).click();
	await expect(prompt).toHaveClass(/prompt-idle/, { timeout: 5_000 });
	await page.waitForTimeout(800);
	await expect(prompt).toHaveClass(/prompt-idle/);
	const selected = await page.evaluate(
		() => window.getSelection()?.toString() ?? ""
	);
	expect(selected).toBe("");
});

/** Always-hide: double-clicking a word to select it never flashes the
prompt. The first click's press starts collapsed, which used to summon
before the second click hid it again. */
test("double-clicking text never flashes the prompt", async ({ page }) => {
	const long = "lorem ipsum dolor sit amet consectetur adipiscing elit ".repeat(
		40
	);
	const turns = [0, 1, 2, 3].flatMap((n) => [
		{ role: "user" as const, content: `question ${n} ${long}` },
		{ role: "assistant" as const, content: `answer ${n} ${long}` }
	]);
	await seedChat(page, turns);
	await page.addInitScript(() => {
		window.localStorage.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ promptIdleSec: -1 })
		);
	});
	await page.goto("/");
	await expect(page.locator("article.assistant").first()).toBeVisible({
		timeout: 60_000
	});
	const prompt = page.locator(".prompt");
	await expect(prompt).toHaveClass(/prompt-idle/, { timeout: 10_000 });
	const body = page.locator("article.assistant .rendered").first();
	const box = await body.boundingBox();
	if (!box) throw new Error("message has no box");
	await page.mouse.dblclick(box.x + 20, box.y + box.height / 2);
	// A word is selected, and the prompt never left hidden — no flash.
	const selected = await page.evaluate(
		() => window.getSelection()?.toString() ?? ""
	);
	expect(selected).not.toBe("");
	await expect(prompt).toHaveClass(/prompt-idle/);
	await page.waitForTimeout(800);
	await expect(prompt).toHaveClass(/prompt-idle/);
});

/** Always-hide: bare Space on an empty composer dismisses (no message
starts with a space), while Space after text types a space. */
test("space dismisses an empty composer, types after text", async ({
	page
}) => {
	await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
	const long = "lorem ipsum dolor sit amet consectetur adipiscing elit ".repeat(
		40
	);
	const turns = [0, 1, 2, 3].flatMap((n) => [
		{ role: "user" as const, content: `question ${n} ${long}` },
		{ role: "assistant" as const, content: `answer ${n} ${long}` }
	]);
	await seedChat(page, turns);
	await page.addInitScript(() => {
		window.localStorage.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ promptIdleSec: -1 })
		);
	});
	await page.goto("/");
	await expect(page.locator("article.assistant").first()).toBeVisible({
		timeout: 60_000
	});
	const prompt = page.locator(".prompt");
	await expect(prompt).toHaveClass(/prompt-idle/, { timeout: 10_000 });
	const inPrompt = () =>
		page.evaluate(() => !!document.activeElement?.closest?.(".prompt"));
	// Summon, then Space on empty: dismissed, nothing typed.
	await page.keyboard.press("i");
	await expect(prompt).not.toHaveClass(/prompt-idle/, { timeout: 5_000 });
	await expect.poll(inPrompt).toBe(true);
	await page.keyboard.press("Space");
	await expect(prompt).toHaveClass(/prompt-idle/, { timeout: 5_000 });
	await page.keyboard.press("i");
	await expect(prompt).not.toHaveClass(/prompt-idle/, { timeout: 5_000 });
	await expect.poll(inPrompt).toBe(true);
	// The browser clipboard outlives each test (an earlier spec copies
	// code there), so clear it: the "" below must mean the empty
	// composer copied nothing, not leftover state.
	await page.evaluate(() => navigator.clipboard.writeText(""));
	await page.keyboard.press("ControlOrMeta+a");
	await page.keyboard.press("ControlOrMeta+c");
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("");
	// With text, Space types and stays up.
	await page.keyboard.type("hi");
	await page.keyboard.press("Space");
	await expect(prompt).not.toHaveClass(/prompt-idle/);
	await page.keyboard.press("ControlOrMeta+a");
	await page.keyboard.press("ControlOrMeta+c");
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("hi ");
});

/** The prompt parks while a sidebar owns the stage: settings open
hides it, closing brings it back. */
test("prompt hides while settings are open", async ({ page }) => {
	const long = "lorem ipsum dolor sit amet consectetur adipiscing elit ".repeat(
		40
	);
	await seedChat(page, [{ role: "assistant", content: `answer ${long}` }]);
	// Timed idle: the always-hide default boots parked, which would
	// fail the visible setup below (parking is what this tests).
	await page.addInitScript(() => {
		window.localStorage.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ promptIdleSec: 10 })
		);
	});
	await page.goto("/");
	await expect(page.locator("article.assistant").first()).toBeVisible({
		timeout: 60_000
	});
	const prompt = page.locator(".prompt");
	await expect(prompt).not.toHaveClass(/prompt-idle/, { timeout: 5_000 });
	await page.keyboard.press("Meta+,");
	await expect(page.locator(".settings-panel")).not.toHaveClass(/closed/, {
		timeout: 5_000
	});
	await expect(prompt).toHaveClass(/prompt-idle/, { timeout: 5_000 });
	await page.keyboard.press("Meta+,");
	await expect(prompt).not.toHaveClass(/prompt-idle/, { timeout: 5_000 });
});

/** Message buttons track text size outright (85% of message size);
"Scale msg icons with text size" grows only the icon glyphs,
live: toggling the checkbox applies on the spot — no reload, no save. */
test("scale icons with text size applies immediately", async ({ page }) => {
	await seedChat(page, [{ role: "assistant", content: "hello" }]);
	await page.addInitScript(() => {
		window.localStorage.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({
				hoverAssistantActions: true,
				hoverUserActions: true,
				fontScale: 1.5
			})
		);
	});
	await page.goto("/");
	await expect(page.locator("article.assistant").first()).toBeVisible({
		timeout: 60_000
	});
	const button = page.locator("article.assistant .actions button").first();
	const glyph = page
		.locator("article.assistant .actions .icon-btn .action-glyph")
		.first();
	const px = (): Promise<number> =>
		button.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
	const glyphPx = (): Promise<number> =>
		glyph.evaluate((el) => parseFloat(getComputedStyle(el).height));
	// Buttons track the text (0.92rem × 1.5 × 0.85 ≈ 18.8px) with no opt-in.
	expect(await px()).toBeGreaterThan(16);
	await page.keyboard.press("Meta+,");
	const check = page.locator(
		'.settings-panel label:has-text("Scale msg icons with text size") input'
	);
	await expect(check).toBeVisible({ timeout: 5_000 });
	// Deterministic baseline first: the opt-in ships on by default.
	await check.uncheck();
	await expect(page.locator("main")).not.toHaveClass(/scale-actions/);
	// Icons hold their fixed height until the opt-in.
	expect(await glyphPx()).toBeLessThan(18);
	await check.check();
	await expect(page.locator("main")).toHaveClass(/scale-actions/);
	// 1.05rem × (1 + 0.5 × 0.8) ≈ 23.5px at 150%: visibly grown.
	expect(await glyphPx()).toBeGreaterThan(22);
	await check.uncheck();
	await expect(page.locator("main")).not.toHaveClass(/scale-actions/);
	expect(await glyphPx()).toBeLessThan(18);
});

/** Always-hide: dismissing a sidebar by outside click never summons
the prompt — neither from visible nor from already-hidden. Keys
summon (clicks never do on desktop), and an outside click from a
visible prompt click-off hides (always-hide) without summoning
back — the dismissing gesture leaves no summons behind. */
test("sidebar outside-click never summons the prompt", async ({ page }) => {
	const long = "lorem ipsum dolor sit amet consectetur adipiscing elit ".repeat(
		40
	);
	const turns = [0, 1, 2, 3].flatMap((n) => [
		{ role: "user" as const, content: `question ${n} ${long}` },
		{ role: "assistant" as const, content: `answer ${n} ${long}` }
	]);
	await seedChat(page, turns);
	await page.addInitScript(() => {
		window.localStorage.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ promptIdleSec: -1 })
		);
	});
	await page.goto("/");
	await expect(page.locator("article.assistant").first()).toBeVisible({
		timeout: 60_000
	});
	const prompt = page.locator(".prompt");
	const sidebar = page.locator("aside:not(.settings-panel)");
	// From already-hidden: stays hidden.
	await page.keyboard.press("Meta+Shift+[");
	await expect(sidebar).not.toHaveClass(/collapsed/, { timeout: 5_000 });
	// The chat list is a window over the chat: click the chat beside it.
	await page.mouse.click(60, 400);
	await expect(sidebar).toHaveClass(/collapsed/, { timeout: 5_000 });
	await expect(prompt).toHaveClass(/prompt-idle/);
	// From visible: restore with the sanctioned keys-only path, then
	// the dismissing click click-off hides (always-hide) and stays
	// hidden — never toggled or summoned back by the dismiss.
	await page.keyboard.press("i");
	await expect(prompt).not.toHaveClass(/prompt-idle/, { timeout: 5_000 });
	await page.keyboard.press("Meta+Shift+[");
	await expect(sidebar).not.toHaveClass(/collapsed/, { timeout: 5_000 });
	// The chat list is a window over the chat: click the chat beside it.
	await page.mouse.click(60, 400);
	await expect(sidebar).toHaveClass(/collapsed/, { timeout: 5_000 });
	await expect(prompt).toHaveClass(/prompt-idle/);
});

/** Always-hide mode: sending from the keyboard hides the prompt. */
test("always-hide hides after send", async ({ page }) => {
	const long = "lorem ipsum dolor sit amet consectetur adipiscing elit ".repeat(
		40
	);
	const turns = [0, 1, 2, 3].flatMap((n) => [
		{ role: "user" as const, content: `question ${n} ${long}` },
		{ role: "assistant" as const, content: `answer ${n} ${long}` }
	]);
	await seedChat(page, turns);
	await page.addInitScript(() => {
		window.localStorage.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ promptIdleSec: -1 })
		);
	});
	await page.goto("/");
	await expect(page.locator("article.assistant").first()).toBeVisible({
		timeout: 60_000
	});
	const prompt = page.locator(".prompt");
	await page.keyboard.press("i");
	await expect(prompt).not.toHaveClass(/prompt-idle/, { timeout: 5_000 });
	await page.locator(".ta-input").click();
	await expect
		.poll(() =>
			page.evaluate(() => !!document.activeElement?.closest?.(".prompt"))
		)
		.toBe(true);
	await page.keyboard.type("hello again");
	await page.keyboard.press("Enter");
	// The send blurs the composer (the bubbling Enter must not
	// summon it straight back): hidden behind the reply.
	await expect(prompt).toHaveClass(/prompt-idle/, { timeout: 10_000 });
});

/** Idle timeout is configurable in settings (always/2–10s/never). */
test("idle timeout stepper persists", async ({ page }) => {
	await openWithMessages(page, [{ role: "user", content: "hi" }]);
	await openSettings(page);
	const name = "Idle seconds before the prompt hides";
	const idle = page.getByRole("spinbutton", { name });
	// The seed parks idle at never (0): the top of the ladder.
	await expect(idle).toHaveText("Never");
	await expect(
		page.getByRole("button", { name: "Increase hide prompt after idle" })
	).toBeDisabled();
	await page
		.getByRole("button", { name: "Decrease hide prompt after idle" })
		.click();
	await expect(idle).toHaveText("10 s");
	await expect
		.poll(() =>
			page.evaluate(() => window.localStorage.getItem("ccez-llm-settings-v1"))
		)
		.toContain('"promptIdleSec":10');
	await idle.focus();
	await page.keyboard.press("Home");
	await expect(idle).toHaveText("Always");
	await expect
		.poll(() =>
			page.evaluate(() => window.localStorage.getItem("ccez-llm-settings-v1"))
		)
		.toContain('"promptIdleSec":-1');
	await page.keyboard.press("End");
	await expect
		.poll(() =>
			page.evaluate(() => window.localStorage.getItem("ccez-llm-settings-v1"))
		)
		.toContain('"promptIdleSec":0');
});

/** A folded message's row holds the resting size at any text size:
its one-line preview never scales, so tracking icons towered over it. */
test("folded message rows keep resting-size buttons", async ({ page }) => {
	await openWithMessages(page, [
		{ role: "user", content: "hi" },
		{ role: "assistant", content: "hello there" }
	]);
	await openSettings(page);
	await setSettingValue(page, "Text size percent", 300);
	await page.keyboard.press("Escape");
	await expect(page.locator(".settings-panel")).toBeHidden();
	const article = page.locator("article.assistant").first();
	await article.hover();
	await article.getByRole("button", { name: "Fold this message" }).click();
	await expect(article).toHaveClass(/folded-msg/);
	const sizes = await article.evaluate((el) => ({
		glyph: parseFloat(
			getComputedStyle(
				el.querySelector(".actions .icon-btn .action-glyph") as Element
			).height
		),
		button: parseFloat(
			getComputedStyle(el.querySelector(".actions button") as Element).fontSize
		)
	}));
	// 1.05rem ≈ 16.8px and 0.92rem × 0.85 ≈ 12.5px, as at 100%.
	expect(sizes.glyph).toBeLessThan(18);
	expect(sizes.button).toBeLessThan(13);
});

/** Huge type moves no width: the four knobs stay independent (36rem
sliders hold at 370% type), and the composer never exceeds the
column. The language pills slot under the hero on desktop too. */
test("huge type widens neither the column nor the composer", async ({
	page
}) => {
	await page.setViewportSize({ width: 1600, height: 900 });
	await seedChat(page, []);
	await page.addInitScript(() => {
		window.localStorage.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ fontScale: 3.7 })
		);
	});
	await page.goto("/");
	await expect(page.locator(".empty-state h1")).toBeVisible({
		timeout: 60_000
	});
	const vars = await page.evaluate(() => {
		const app = document.querySelector(".app") as HTMLElement;
		return {
			chat: parseFloat(getComputedStyle(app).getPropertyValue("--chat-width")),
			prompt: parseFloat(
				getComputedStyle(app).getPropertyValue("--prompt-width")
			)
		};
	});
	// The sliders own their widths at every size — type scales ride
	// their own sliders only.
	expect(vars.chat).toBeCloseTo(36, 1);
	expect(vars.prompt).toBeCloseTo(36, 1);
	// Rendered boxes (not max-width: engines report min() and
	// fit-content differently): the hero rides the column cap, the
	// prompt its own — both at the 36rem (576px) pin…
	const heroBox = await page.locator(".empty-state").boundingBox();
	const promptBox = await page.locator(".prompt").boundingBox();
	expect(heroBox!.width).toBeGreaterThan(500);
	expect(promptBox!.width).toBeGreaterThan(500);
	// …and the composer never exceeds the column.
	expect(promptBox!.width).toBeLessThanOrEqual(heroBox!.width + 1);
});

/** Picking a reply language updates the send button instantly — first
pick and re-pick alike, with no prompt hover in between. Empty-chat
picks open learner news (which parks the composer, so focus stays
out); clearing the pick closes news and hands focus to the composer. */
test("language re-pick updates send instantly and focuses prompt", async ({
	page
}) => {
	// Tall viewport: the 20-option Europe list escapes as a centered
	// sheet (keyboard number keys still reach on short windows).
	await page.setViewportSize({ width: 1280, height: 1000 });
	await seedChat(page, []);
	await page.goto("/");
	const send = page.locator(".send-btn");
	await expect(send.locator(".send-arrow")).toBeVisible({ timeout: 60_000 });
	const pill = page.locator(".lang-menus .lang-menu button").first();
	const panel = page.locator(".news-panel");
	const focusedComposer = () =>
		page.evaluate(
			() =>
				!!(document.activeElement as HTMLElement | null)?.closest(
					".prompt .ta-input"
				)
		);
	await pill.click();
	await page.locator('.lang-list button:has-text("Bulgarian")').click();
	await expect(send).toContainText("🇧🇬", { timeout: 10_000 });
	await expect(send.locator(".send-arrow")).toHaveCount(0);
	// A desktop pick only sets the language; News opens the panel.
	await expect(panel).toHaveCount(0);
	await page.locator('.study-modes button[aria-label="News"]').click();
	await expect(panel).toContainText("Български", { timeout: 10_000 });
	expect(await focusedComposer()).toBe(false);
	// Re-pick without ever touching the prompt: the badge swaps at once.
	await pill.click();
	await page.locator('.lang-list button:has-text("Czech")').click();
	await expect(send).toContainText("🇨🇿", { timeout: 10_000 });
	await expect(panel).toContainText("Čeština");
	expect(await focusedComposer()).toBe(false);
	// Re-picking the active option clears (no number key): news
	// closes and focus lands in the composer — even after reading the
	// headlines longer than the composer's 0.25s hide transition.
	await page.waitForTimeout(400);
	await pill.click();
	await page.locator(".lang-list button.selected").click();
	await expect(send.locator(".send-arrow")).toBeVisible();
	await expect(panel).toHaveCount(0);
	expect(await focusedComposer()).toBe(true);
});

/** Language menus lead with the most learned languages, then A-Z,
and typing with a menu open jumps to a language (Enter picks it). */
test("language menu: popular first, typing jumps, Enter picks", async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 1000 });
	await seedChat(page, []);
	await page.goto("/");
	await expect(page.locator(".send-btn")).toBeVisible({ timeout: 60_000 });
	await page.locator('.lang-menu button:has-text("Europe")').click();
	const items = page.locator(".lang-list").getByRole("menuitem");
	await expect(items.nth(0)).toContainText("French");
	await expect(items.nth(5)).toContainText("Russian");
	await expect(page.locator(".lang-list .lang-sep")).toHaveCount(1);
	await expect(items.nth(6)).toContainText("Bulgarian");
	await page.keyboard.type("po");
	await expect(page.locator(".lang-list button.typed")).toContainText(
		"Portuguese"
	);
	await page.keyboard.type("l");
	await expect(page.locator(".lang-list button.typed")).toContainText("Polish");
	await page.keyboard.press("ArrowDown");
	await expect(page.locator(".lang-list button.typed")).toContainText(
		"Romanian"
	);
	await page.keyboard.press("ArrowUp");
	await page.keyboard.press("Enter");
	await expect(page.locator(".lang-list")).toHaveCount(0);
	await expect(page.locator(".send-btn")).toContainText("🇵🇱");
});
