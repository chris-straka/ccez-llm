import { expect, test } from "./fixtures";
import { seedChat, toggleSidebar } from "./helpers";

const ASSISTANT = `The energy levels:

$$E_n = -\\frac{13.6\\text{ eV}}{n^2}$$

where \\(n = 1, 2, \\dots\\) counts the level.

Not math, just a price: $$totally broken \\sqrt{.

\`\`\`tex
$$E = mc^2$$
\`\`\``;

test.beforeEach(async ({ page }) => {
	await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
	await seedChat(page, [
		{ role: "user", content: "show me the levels" },
		{ role: "assistant", content: ASSISTANT }
	]);
	await page.goto("/");
	await expect(page.locator(".ccez-math").first()).toBeVisible({
		timeout: 60_000
	});
	// The reply's tex fence highlights async (painted in place): start
	// every test with the page fully settled, code colors included.
	await expect(page.locator(".ccez-code .shiki span").first()).toBeAttached({
		timeout: 60_000
	});
});

/** Equation granularity decision: a partial pick inside one equation
snaps to the whole equation (a glyph shard never re-matches, so the
entry point expands the range before quoting). Stale-highlight and
double-highlight rendering stay with the annotation/render lanes. */
test("partial equation pick snaps to the whole equation", async ({ page }) => {
	// The fixture carries a code fence, so shiki swaps the whole HTML
	// once after mount — a drag drawn before that swap loses its live
	// selection when the nodes detach. Settle it first (attached, not
	// visible: this fence's block renders empty, so it has no box).
	await expect(page.locator(".ccez-code code.shiki").first()).toBeAttached({
		timeout: 20_000
	});
	const body = page.locator(".ccez-math-body").first();
	const box = await body.boundingBox();
	if (!box) throw new Error("math body has no box");
	// A short drag covering only the left part of the equation's
	// denominator row: numerator-zone drags never extend natively in
	// Chromium (fraction struts swallow the gesture and leave a bare
	// caret), so the snap's entry point needs a row whose glyphs the
	// engine actually selects.
	const yy = box.y + box.height * 0.6;
	await page.mouse.move(box.x + 8, yy);
	await page.mouse.down();
	await page.mouse.move(box.x + box.width * 0.4, yy, { steps: 5 });
	await page.mouse.up();
	const full = await body.evaluate((el) => el.textContent ?? "");
	expect(full.trim().length).toBeGreaterThan(0);
	// KaTeX splits glyphs across layout spans, so raw strings differ
	// in whitespace — compare whitespace-stripped: the snap must have
	// expanded the partial drag over the whole body.
	const flat = (s: string) => s.replace(/\s+/g, "");
	await expect
		.poll(
			() =>
				page
					.evaluate(() => window.getSelection()?.toString() ?? "")
					.then((s) => flat(s)),
			{ timeout: 8000 }
		)
		.toBe(flat(full));
});

/** Hovering another chat previews its equations with settled chrome:
no entrance animation runs over the copy button or its ancestors,
and its box never moves. Both chats carry the same equation, so any
delta across the hover is pure chrome motion, never content. */
test("preview settles latex chrome", async ({ page }) => {
	await page.addInitScript(() => {
		const msg = (id: string, content: string) => ({
			id,
			role: "assistant",
			content,
			usage: null,
			error: null
		});
		const eq = "$$\\sum_{i=0}^{n} \\frac{x_i^2}{\\sqrt{1 + x_i^2}}$$";
		window.localStorage.setItem(
			"ccez-llm-chats-v1",
			JSON.stringify([
				{
					id: "chat-a",
					createdAt: 1,
					replyLang: null,
					messages: [msg("a-m", `Alpha.\n\n${eq}\n\ntail.`)]
				},
				{
					id: "chat-b",
					createdAt: 2,
					replyLang: null,
					messages: [msg("b-m", `Beta.\n\n${eq}\n\ntail.`)]
				}
			])
		);
	});
	await page.goto("/");
	await expect(page.locator(".ccez-math-copy").first()).toBeVisible({
		timeout: 60_000
	});
	// KaTeX webfonts shift equation widths (and the centered chrome
	// with them) while loading: settle first so any delta across the
	// hover is chrome motion, never a font swap.
	await page.evaluate(() => document.fonts.ready);
	// The load-time entrance fade (aid-swap, 0.18s) can still be
	// running on a fast boot: let it finish so the trace reads only
	// what the hover itself animates.
	await page.evaluate(() =>
		Promise.all(
			document
				.getAnimations()
				.filter(
					(a) =>
						a instanceof CSSAnimation && a.animationName.endsWith("aid-swap")
				)
				.map((a) => a.finished)
		)
	);
	await toggleSidebar(page);
	await expect(page.locator("aside").first()).not.toHaveClass(/collapsed/);
	// Trace the chrome box at 60fps across the hover instant.
	const tracePromise = page.evaluate(
		() =>
			new Promise(
				(
					resolve: (
						samples: { x: number; y: number; chain: string[] }[]
					) => void
				) => {
					const out: { x: number; y: number; chain: string[] }[] = [];
					let n = 0;
					const tick = (): void => {
						const target = document.querySelector("main .ccez-math-copy");
						if (target) {
							const rect = target.getBoundingClientRect();
							const chain: string[] = [];
							let el: Element | null = target;
							while (el && el !== document.body) {
								for (const anim of document.getAnimations({ subtree: true })) {
									const effectTarget =
										(anim.effect as KeyframeEffect | null)?.target ?? null;
									if (effectTarget === el && anim instanceof CSSAnimation)
										chain.push(anim.animationName);
								}
								el = el.parentElement;
							}
							out.push({ x: rect.x, y: rect.y, chain });
						}
						if (++n < 40) requestAnimationFrame(tick);
						else resolve(out);
					};
					requestAnimationFrame(tick);
				}
			)
	);
	await page.waitForTimeout(100);
	await page.locator("aside ul li button.side-chat").nth(1).hover();
	const trace = await tracePromise;
	expect(trace.length).toBeGreaterThan(10);
	// The preview mounts settled bodies: the aid-swap entrance fade
	// stays off, so nothing animates over the chrome...
	expect(trace.flatMap((sample) => sample.chain)).toEqual([]);
	// ...and with identical equations the box sits perfectly still.
	for (const sample of trace) {
		expect(sample.x).toBe(trace[0]?.x ?? 0);
		expect(sample.y).toBe(trace[0]?.y ?? 0);
	}
});
