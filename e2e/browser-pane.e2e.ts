import { expect, test, type Page } from "./fixtures";
import { seedChat } from "./helpers";
import { emitShellEvent, seedMockShell } from "./mock-shell";

/**
 * The browser pane's own HTML (docs/design/browser-pane.md): its pages
 * are native views the stand-in shell only records, so these check what
 * the app asks of them: where, when shown, what URL. The real pages are
 * checked on the Mac app (scripts/drive.ts).
 */

type Call = { cmd: string; args: Record<string, unknown> };

const calls = (page: Page) =>
	page.evaluate(
		() =>
			((window as unknown as { __browserCalls?: Call[] }).__browserCalls ??
				[]) as Call[]
	);

/** The last call of `cmd`, waited for. */
async function last(page: Page, cmd: string): Promise<Record<string, unknown>> {
	await expect
		.poll(async () => (await calls(page)).some((c) => c.cmd === cmd))
		.toBe(true);
	return (await calls(page)).filter((c) => c.cmd === cmd).pop()!.args;
}

async function open(page: Page): Promise<void> {
	await seedMockShell(page);
	await seedChat(page, [
		{ role: "user", content: "Where can I read French news?" },
		{
			role: "assistant",
			content:
				"Try [Le Monde](https://www.lemonde.fr/) or [France Info](https://www.francetvinfo.fr/)."
		}
	]);
	await page.goto("/");
	await expect(page.locator("article .rendered").first()).toBeVisible();
}

test.use({ viewport: { width: 1400, height: 860 } });

test("⇧⌘B opens the pane on a new tab, the address bar ready; Enter goes there", async ({
	page
}) => {
	await open(page);
	await emitShellEvent(page, "menu-action", "browser-toggle");
	const pane = page.locator("aside.browser");
	await expect(pane).toBeVisible();
	await expect(pane.getByRole("tab")).toHaveCount(1);
	const address = pane.getByLabel("Address");
	await expect(address).toBeFocused();
	// The page sits exactly in the box the pane leaves for it.
	const made = await last(page, "browser_open");
	const box = await pane.locator(".page").boundingBox();
	expect(Math.abs(Number(made.x) - box!.x)).toBeLessThan(1.5);
	expect(Math.abs(Number(made.y) - box!.y)).toBeLessThan(1.5);
	expect(Math.abs(Number(made.w) - box!.width)).toBeLessThan(1.5);
	expect(Math.abs(Number(made.h) - box!.height)).toBeLessThan(1.5);
	await address.fill("lemonde.fr");
	await address.press("Enter");
	expect((await last(page, "browser_navigate")).url).toBe(
		"https://lemonde.fr/"
	);
	// At rest the host shows, not the field.
	await expect(pane.locator(".shown .host")).toHaveText("lemonde.fr");
	await page.screenshot({ path: ".screenshots/browser-pane-open.png" });
});

test("a link in a reply opens a new tab while the pane is open; the app never leaves itself", async ({
	page
}) => {
	await open(page);
	await emitShellEvent(page, "menu-action", "browser-toggle");
	await page.locator("article .rendered a", { hasText: "Le Monde" }).click();
	const pane = page.locator("aside.browser");
	await expect(pane.getByRole("tab")).toHaveCount(2);
	await expect
		.poll(async () => (await last(page, "browser_open")).url)
		.toBe("https://www.lemonde.fr/");
	await expect(page).toHaveURL(/127\.0\.0\.1|localhost/);
});

test("tabs, the active one and the split come back after a relaunch", async ({
	page
}) => {
	await open(page);
	await emitShellEvent(page, "menu-action", "browser-toggle");
	const pane = page.locator("aside.browser");
	await pane.getByLabel("Address").fill("spiegel.de");
	await pane.getByLabel("Address").press("Enter");
	await pane.getByRole("button", { name: "New tab" }).click();
	await pane.getByLabel("Address").fill("lemonde.fr");
	await pane.getByLabel("Address").press("Enter");
	await pane.getByRole("tab").first().click();
	await page.reload();
	await expect(page.locator("aside.browser")).toBeVisible();
	await expect(page.locator("aside.browser").getByRole("tab")).toHaveCount(2);
	await expect(
		page.locator("aside.browser").getByRole("tab").first()
	).toHaveAttribute("aria-selected", "true");
	await expect
		.poll(async () => (await last(page, "browser_open")).url)
		.toBe("https://spiegel.de/");
});
