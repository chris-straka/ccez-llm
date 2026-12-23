import { expect, test, type Page } from "./fixtures";
import { seedChat, toggleSidebar } from "./helpers";

/** New chat mid-stream: the fresh chat stays clean, the origin keeps
its reply, and the sidebar count always matches visible messages. */
test("thinking stays in its own chat across a switch", async ({ page }) => {
	await seedChat(page, []);
	await page.addInitScript(() => {
		localStorage.setItem("ccez-mock-word-ms", "400");
	});
	await page.goto("/");
	await expect(page.locator(".hero")).toBeVisible({ timeout: 60_000 });
	await page.locator(".ta-input").click();
	await page.keyboard.type("please write a long slow reply for this prompt");
	await page.keyboard.press("Enter");
	// Thinking shows in the sending chat.
	await expect(page.locator(".sending")).toBeVisible({ timeout: 10_000 });
	// Locked while thinking: the send button is dead, and Enter keeps
	// the draft (user + empty placeholder = 2 articles, nothing more).
	await expect(page.locator("button.send-btn")).toBeDisabled();
	await page.locator(".ta-input").click();
	await page.keyboard.type("second draft");
	await page.keyboard.press("Enter");
	await expect(page.locator(".ta-input")).toHaveValue("second draft");
	await expect(page.locator("article")).toHaveCount(2);
	// Away: the new chat is pristine — no borrowed Thinking.
	await toggleSidebar(page);
	await expect(page.locator("aside").first()).not.toHaveClass(/collapsed/);
	await page.locator('button[aria-label="New chat"]').click();
	await expect(page.locator(".hero")).toBeVisible();
	await expect(page.locator(".sending")).toHaveCount(0);
	await expect(page.locator("article")).toHaveCount(0);
	// Back: the origin kept streaming (or finished) in place.
	// (Minting brings you home, so the list closed like a row-pick:
	// reopen it first — a lingering open list would park the prompt.)
	await toggleSidebar(page);
	await expect(page.locator("aside").first()).not.toHaveClass(/collapsed/);
	const rows = page.locator("aside ul li button.side-chat");
	await rows.first().click();

	await expect(page.locator("article.user .rendered")).toContainText(
		"please write",
		{
			timeout: 10_000
		}
	);
	await expect(page.locator("article.assistant .rendered")).toContainText(
		"Mock reply to:",
		{
			timeout: 15_000
		}
	);
	// Count matches visible: one user message, one assistant reply, and
	// the list holds both chats with the origin back on top and active.
	// (Desktop rows carry no per-chat count — the span is phone-only —
	// so the contract here is row presence, order, and active state.)
	await expect(page.locator("article")).toHaveCount(2);
	await expect(page.locator("aside ul li button.side-chat")).toHaveCount(2);
	await expect(rows.first()).toHaveClass(/active/);
});

/** Rows name each chat by its opening question, the time under it;
a chat with no messages yet reads New chat. */
test("sidebar rows read the opening question over the time", async ({
	page
}) => {
	await page.addInitScript(() => {
		localStorage.setItem("ccez-mock-provider", "1");
		localStorage.setItem("ccez-llm-settings-v1", "{}");
		const msg = (id: string, role: string, content: string) => ({
			id,
			role,
			content,
			usage: null,
			error: null
		});
		localStorage.setItem(
			"ccez-llm-chats-v1",
			JSON.stringify([
				{ id: "c-new", createdAt: 3, replyLang: null, messages: [] },
				{
					id: "c-de",
					createdAt: 2,
					replyLang: null,
					messages: [
						msg("1", "user", "## Was heißt **über** auf Englisch?"),
						msg("2", "assistant", "Über means over.")
					]
				},
				{
					id: "c-fr",
					createdAt: 1,
					replyLang: null,
					messages: [
						msg("3", "user", "Comment dit-on « window » en français ?")
					]
				}
			])
		);
	});
	await page.goto("/");
	await expect(page.locator(".send-btn")).toBeVisible({ timeout: 60_000 });
	await toggleSidebar(page);
	const titles = page.locator("aside ul li .side-title");
	await expect(titles).toHaveText([
		"New chat",
		"Was heißt über auf Englisch?",
		"Comment dit-on « window » en français ?"
	]);
	await expect(page.locator("aside ul li .side-time").first()).not.toBeEmpty();
	await page.waitForTimeout(400);
	await page.screenshot({ path: ".screenshots/sidebar-titles.png" });
});

/** A first reply names the chat (mock model title); the pencil
renames it, Esc cancels, and the rename persists. */
test("model titles a chat; the pencil renames it", async ({ page }) => {
	await seedChat(page, []);
	await page.goto("/");
	await expect(page.locator(".hero")).toBeVisible({ timeout: 60_000 });
	await page.locator(".ta-input").click();
	await page.keyboard.type("Was heißt über bitte");
	await page.keyboard.press("Enter");
	await expect(page.locator("article.assistant .rendered")).toContainText(
		"Mock reply",
		{
			timeout: 15_000
		}
	);
	await toggleSidebar(page);
	const title = page.locator("aside ul li .side-title").first();
	await expect(title).toHaveText("Mock title Was heißt über", {
		timeout: 10_000
	});
	const row = page.locator("aside ul li").first();
	await row.hover();
	await row.getByRole("button", { name: "Rename chat" }).click();
	const field = page.getByLabel("Chat name");
	await expect(field).toBeFocused();
	await field.fill("Throwaway");
	await page.keyboard.press("Escape");
	await expect(title).toHaveText("Mock title Was heißt über");
	await row.hover();
	await row.getByRole("button", { name: "Rename chat" }).click();
	await page.getByLabel("Chat name").fill("German prepositions");
	await page.keyboard.press("Enter");
	await expect(title).toHaveText("German prepositions");
	// Persisted with the chat (the seed init script re-runs on a
	// reload, so read storage instead of reloading).
	const stored = await page.evaluate(
		() => localStorage.getItem("ccez-llm-chats-v1") ?? ""
	);
	expect(stored).toContain('"title":"German prepositions"');
	expect(stored).toContain('"titleBy":"user"');
});

/** Shift+R over the open list reads the hovered chat's name. */
test("Shift+R reads the hovered chat's name", async ({ page }) => {
	await page.addInitScript(() => {
		const spoken: string[] = [];
		(window as unknown as { __spoken: string[] }).__spoken = spoken;
		const synth = window.speechSynthesis;
		if (synth) {
			synth.speak = ((utterance: SpeechSynthesisUtterance) => {
				spoken.push(utterance.text);
				window.setTimeout(
					() => utterance.onend?.(new Event("end") as SpeechSynthesisEvent),
					50
				);
			}) as typeof synth.speak;
		}
	});
	await seedChat(page, [
		{ role: "user", content: "Comment dit-on window en français ?" },
		{ role: "assistant", content: "On dit « fenêtre »." }
	]);
	await page.goto("/");
	await expect(page.locator(".send-btn")).toBeVisible({ timeout: 60_000 });
	await toggleSidebar(page);
	await page.locator("aside ul li .side-chat").first().hover();
	await page.keyboard.press("Shift+R");
	await expect
		.poll(() =>
			page.evaluate(() =>
				(window as unknown as { __spoken: string[] }).__spoken.join("|")
			)
		)
		.toContain("Comment dit-on window");
});

/** A folded message's preview shows only its opening, so a match
further in has no words on screen to flash: a filtered pick landing
there tints the whole message instead. */
test("a filtered pick into a folded message pulses it", async ({ page }) => {
	await seedChat(page, [
		{ role: "user", content: "Wie sagt man street?" },
		{
			role: "assistant",
			content: `Kurz gesagt. ${"Noch ein Satz dazu. ".repeat(30)}Am Ende: die Straße ist lang.`
		}
	]);
	await page.goto("/");
	await expect(page.locator(".send-btn")).toBeVisible({ timeout: 60_000 });
	const article = page.locator("article.assistant").last();
	await article.hover();
	await article
		.locator('.actions button[aria-label="Fold this message"]')
		.click();
	await expect(article.locator(".folded-preview")).toBeVisible();
	await expect(article.locator(".folded-preview")).not.toContainText("Straße");
	await toggleSidebar(page);
	await page.locator("aside .side-search").fill("strasse");
	await page.locator("aside ul li button.side-chat").first().click();
	await expect(page.locator("article.landed")).toHaveCount(1, {
		timeout: 3_000
	});
});

/** Two long chats, the prompt always shown, and a reply that thinks
for a long while before its first token. */
async function seedThinkingPair(page: Page): Promise<void> {
	await page.addInitScript(() => {
		window.localStorage.setItem("ccez-mock-provider", "1");
		window.localStorage.setItem("ccez-mock-first-ms", "30000");
		window.localStorage.setItem(
			"ccez-llm-settings-v1",
			JSON.stringify({ promptIdleSec: 0 })
		);
		const body = (tag: string) =>
			Array.from({ length: 40 }, (_, i) => `${tag} line ${i}`).join("\n\n");
		const chat = (id: string, createdAt: number, tag: string) => ({
			id,
			createdAt,
			replyLang: null,
			messages: [0, 1, 2, 3].map((i) => ({
				id: `${id}-m${i}`,
				role: i % 2 ? "assistant" : "user",
				content: i % 2 ? body(tag) : `${tag} question ${i}`,
				usage: null,
				error: null
			}))
		});
		window.localStorage.setItem(
			"ccez-llm-chats-v1",
			JSON.stringify([chat("e2e-a", 1, "Alpha"), chat("e2e-b", 2, "Beta")])
		);
	});
}

/** Leaving a thinking chat and coming back: the request is not sent
again, the count shows its true age, the box lands at the bottom
where the reply will appear, and each chat keeps its own unsent
prompt text. */
test("a thinking chat keeps its draft, age, and place across a switch", async ({
	page
}) => {
	await seedThinkingPair(page);
	await page.goto("/");
	await expect(page.locator("article .rendered").first()).toContainText(
		"Alpha question",
		{ timeout: 60_000 }
	);
	const input = page.locator(".ta-input");
	await input.click();
	await page.keyboard.type("hello there");
	await page.keyboard.press("Enter");
	await expect(page.locator(".sending")).toBeVisible();
	await page.keyboard.type("draft for alpha");
	const elapsed = page.locator(".sending-elapsed");
	await expect(elapsed).toHaveText(/· [3-9]s/, { timeout: 10_000 });
	// Away: Beta's prompt is its own (empty), and gets its own draft.
	await page.keyboard.press("ControlOrMeta+Shift+J");
	await expect(page.locator("article .rendered").first()).toContainText(
		"Beta question"
	);
	await expect(input).toHaveValue("");
	await page.keyboard.type("draft for beta");
	await page.waitForTimeout(1200);
	// Back: Alpha's draft, the true age, and the bottom of the thread.
	await page.keyboard.press("ControlOrMeta+Shift+K");
	await expect(page.locator("article .rendered").first()).toContainText(
		"Alpha question"
	);
	await expect(input).toHaveValue("draft for alpha");
	await expect(elapsed).toHaveText(/· ([4-9]|\d\d)s/);
	const gap = await page
		.locator("main .messages")
		.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop);
	expect(gap).toBeLessThan(8);
	// Never resent: one request, one question, one pending reply.
	expect(
		await page.evaluate(
			() =>
				(window as unknown as { __ccezMockStreams?: number }).__ccezMockStreams
		)
	).toBe(1);
	await expect(page.locator("article")).toHaveCount(6);
	// And Beta still has its own.
	await page.keyboard.press("ControlOrMeta+Shift+J");
	await expect(input).toHaveValue("draft for beta");
});

/** ⇧⌘J onto an existing empty newest chat is a fresh chat too: the
prompt takes focus, never a visible but unfocused composer. */
test("shift-cmd-j onto an empty chat focuses the prompt", async ({ page }) => {
	await page.addInitScript(() => {
		window.localStorage.setItem("ccez-mock-provider", "1");
		window.localStorage.setItem(
			"ccez-llm-chats-v1",
			JSON.stringify([
				{
					id: "e2e-full",
					createdAt: 1,
					replyLang: null,
					messages: [
						{
							id: "e2e-full-m0",
							role: "assistant",
							content: "full chat here",
							usage: null,
							error: null
						}
					]
				},
				{ id: "e2e-empty", createdAt: 2, replyLang: null, messages: [] }
			])
		);
	});
	await page.goto("/");
	await expect(page.locator("article .rendered")).toContainText(
		"full chat here",
		{ timeout: 60_000 }
	);
	await page.keyboard.press("Meta+Shift+J");
	await expect(page.locator(".hero")).toBeVisible({ timeout: 10_000 });
	await expect
		.poll(() =>
			page.evaluate(() => !!document.activeElement?.closest?.(".prompt"))
		)
		.toBe(true);
});

/** The peek is quick and sticky: it lands within ~150 ms of ⇧⌘ going
down with a ~100 ms fade, and ⇧⌘ chords keep it up until a key is
released (or the window blurs). Timed in the page. */
test("Shift+Cmd peek shows fast and survives the chat steps", async ({
	page
}) => {
	await seedThinkingPair(page);
	await page.goto("/");
	await expect(page.locator("article .rendered").first()).toContainText(
		"Alpha question",
		{ timeout: 60_000 }
	);
	const counter = page.locator(".chat-counter");
	await page.evaluate(() => {
		(document.activeElement as HTMLElement | null)?.blur();
		const el = document.querySelector(".chat-counter")!;
		const w = window as unknown as Record<string, number>;
		window.addEventListener(
			"keydown",
			(e) => {
				if (e.key === "Meta" && !e.repeat) w["__shiftAt"] = performance.now();
			},
			true
		);
		new MutationObserver(() => {
			if (el.classList.contains("shown") && !w["__shownAt"])
				w["__shownAt"] = performance.now();
		}).observe(el, { attributes: true, attributeFilter: ["class"] });
	});
	// It snaps: no fade either way.
	expect(
		await counter.evaluate((el) => getComputedStyle(el).transitionDuration)
	).toBe("0s");
	await page.keyboard.down("Shift");
	await page.keyboard.down("Meta");
	await expect(counter).toHaveClass(/shown/);
	expect(await counter.evaluate((el) => getComputedStyle(el).visibility)).toBe(
		"visible"
	);
	const shown = await page.evaluate(() => {
		const w = window as unknown as Record<string, number>;
		return w["__shownAt"]! - w["__shiftAt"]!;
	});
	expect(shown).toBeLessThan(200);
	// Chat steps keep it up, and it follows them.
	await page.keyboard.press("KeyJ");
	await page.waitForTimeout(300);
	await expect(counter).toHaveClass(/shown/);
	await expect(counter).toHaveText("2 / 2");
	await page.keyboard.up("Meta");
	await expect(counter).not.toHaveClass(/shown/);
	// Window blur hides it while the keys are still down.
	await page.keyboard.down("Meta");
	await expect(counter).toHaveClass(/shown/);
	await page.evaluate(() => window.dispatchEvent(new Event("blur")));
	await expect(counter).not.toHaveClass(/shown/);
	await page.keyboard.up("Meta");
	await page.keyboard.up("Shift");
});
