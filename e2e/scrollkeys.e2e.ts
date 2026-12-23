import { expect, test, type Page } from "./fixtures";
import { seedChat } from "./helpers";

test.setTimeout(90_000);

const LONG = "lorem ipsum dolor sit amet consectetur adipiscing elit ".repeat(
	40
);

function turns(): Array<{ role: "user" | "assistant"; content: string }> {
	return [0, 1, 2, 3, 4, 5].flatMap((n) => [
		{ role: "user" as const, content: `question ${n} ${LONG}` },
		{ role: "assistant" as const, content: `answer ${n} ${LONG}` }
	]);
}

async function scrollTop(page): Promise<number> {
	return page.evaluate(
		() =>
			(document.querySelector(".messages") as HTMLElement | null)?.scrollTop ??
			-1
	);
}

async function deselectToBody(page): Promise<void> {
	// Single click on the right gutter: no message, no control, so
	// focus lands on the body with nothing selected (edit mode,
	// selectedIdx -1). Double-click would open sidebars; a single
	// click only drops focus.
	await page.mouse.click(1240, 400);
	await page.waitForFunction(() => document.activeElement === document.body, {
		timeout: 10_000
	});
}

test.beforeEach(async ({ page }) => {
	await seedChat(page, turns());
	await page.goto("/");
	// The composer is a plain textarea on every platform now.
	await page.locator(".prompt .ta-input").waitFor({ timeout: 60_000 });
	await page.waitForFunction(
		() => {
			const box = document.querySelector(".messages") as HTMLElement | null;
			return box !== null && box.scrollHeight > box.clientHeight + 500;
		},
		{ timeout: 15_000 }
	);
	await deselectToBody(page);
});

// holdGlideVelocity has unit coverage for the ramp. In the browser a
// single keydown should keep moving past the 216px tap without repeats.
async function holdPastTap(page: Page) {
	const before = await scrollTop(page);
	await page.keyboard.down("d");
	try {
		await expect.poll(() => scrollTop(page)).toBeGreaterThan(before + 300);
	} finally {
		await page.keyboard.up("d");
	}
}

test("d hold glides in scroll mode, cursor stays put", async ({ page }) => {
	// Park mid-chat first so both directions have room (instant: the
	// column eases programmatic jumps, and a smooth park would still
	// be animating under the assertions below).
	await page.evaluate(() => {
		const box = document.querySelector(".messages") as HTMLElement | null;
		if (box)
			box.scrollTo({
				top: Math.max(0, box.scrollHeight - box.clientHeight * 2),
				behavior: "instant"
			});
	});
	await page.keyboard.press("Control+g");
	await expect(page.locator(".app[data-focus-mode='scroll']")).toHaveCount(1, {
		timeout: 5_000
	});
	const sel = await page.evaluate(
		() => document.querySelector("article.selected")?.id ?? null
	);
	expect(sel).not.toBeNull();
	await holdPastTap(page);
	expect(
		await page.evaluate(
			() => document.querySelector("article.selected")?.id ?? null
		)
	).toBe(sel);
});
