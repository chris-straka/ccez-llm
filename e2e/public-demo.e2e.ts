import { expect, test, type Page } from "./fixtures";
import { seedMockShell } from "./mock-shell";

test.beforeEach(async ({ page, baseURL }) => {
	if (baseURL !== "https://llm.ccez.uk") return;
	// Pages injects its analytics tag after the build. Block that exact
	// script before the context checks the demo's own network requests.
	await page.route(
		/^https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js\/[a-zA-Z0-9]+$/,
		(route) => {
			const request = route.request();
			if (request.method() === "GET" && request.resourceType() === "script")
				return route.abort();
			return route.fallback();
		}
	);
});

// The full app syncs on startup. Keep the normal landing page and
// simulate an unavailable practice server, even on the owner's network.
async function openWorkspace(page: Page) {
	await page.route(/\/(words|review|grammar)(\?|$)/, (route) =>
		route.fulfill({
			status: 503,
			headers: { "Access-Control-Allow-Origin": "*" }
		})
	);
	await page.goto("/");
}

test("a fresh web visitor can find the demo and return to the app", async ({
	page
}) => {
	await openWorkspace(page);
	const link = page.getByRole("link", {
		name: "Try the demo without an API key"
	});
	await expect(link).toBeInViewport({ timeout: 45_000 });
	await link.click();
	await expect(page).toHaveURL(/\/demo$/);
	await expect(page.getByText(/Scripted demo/)).toBeVisible();
	await page.getByRole("link", { name: "Open app" }).click();
	await expect(page.locator(".hero")).toBeVisible();
	await expect(page.getByText(/order a coffee politely/)).toHaveCount(0);
});

test("the installed app keeps its usual empty chat", async ({ page }) => {
	await seedMockShell(page);
	await openWorkspace(page);
	await expect(page.locator(".hero")).toBeVisible({ timeout: 45_000 });
	await expect(page.locator('a[href="/demo"]')).toHaveCount(0);
});

test("the café works directly with no provider, sync or workspace changes", async ({
	page,
	baseURL
}) => {
	const requests: string[] = [];
	await page.context().route("**/*", async (route) => {
		const req = route.request();
		const url = new URL(req.url());
		if (
			url.origin !== baseURL ||
			url.pathname.startsWith("/api/") ||
			req.method() !== "GET"
		) {
			requests.push(url.href);
			return route.abort();
		}
		await route.continue();
	});
	const workspace = {
		"ccez-llm-chats-v1": "private conversation",
		"ccez-keychain:provider": "existing credential",
		"ccez-llm-settings-v1": JSON.stringify({
			theme: "light",
			keepRecentOnly: false
		})
	};
	await page.addInitScript((data) => {
		for (const [key, value] of Object.entries(data))
			localStorage.setItem(key, value);
	}, workspace);
	await page.goto("/demo");
	const first = page
		.getByRole("region", { name: "Café conversation" })
		.getByRole("button", { name: "Word card for voudrais" });
	await expect(first).toBeVisible({ timeout: 45_000 });
	await first.press("Enter");
	const card = page.getByRole("dialog");
	await expect(card).toContainText("would like");
	await expect(card).toContainText("conditional");
	const star = card.getByRole("button", { name: "Add to my words" });
	await expect(star).toBeFocused();
	await star.press("Enter");
	await page.keyboard.press("Escape");
	await expect(card).toHaveCount(0);
	await expect(first).toBeFocused();
	const note = page.getByRole("textbox", { name: "Note for voudrais" });
	await note.fill("Polite request");
	await page.getByRole("button", { name: "Station", exact: true }).click();
	await expect(note).toHaveCount(0);
	await page.getByRole("button", { name: "Café", exact: true }).click();
	await expect(note).toHaveValue("Polite request");
	await page.getByRole("button", { name: /croissant too/ }).click();
	await expect(page.locator("article").last()).toContainText(
		"café et un croissant"
	);
	await page.getByRole("button", { name: /for the bill/ }).click();
	await expect(page.locator("article").last()).toContainText("L’addition");
	await page.getByRole("button", { name: "Start over" }).click();
	await expect(page.locator("article")).toHaveCount(1);
	await expect(page.getByText("Saved in this demo")).toHaveCount(0);
	expect(await page.evaluate(() => ({ ...localStorage }))).toEqual(workspace);
	expect(requests).toEqual([]);
});

test("switching during a stream keeps each draft and answer in its own chat", async ({
	page
}) => {
	// Keep the first reply in flight regardless of how long the test runner
	// takes to click through the two conversations.
	await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
	await page.clock.pauseAt(new Date("2026-01-01T00:01:00Z"));
	await page.goto("/demo");
	const message = page.getByRole("textbox", { name: "Message" });
	const station = page.getByRole("button", { name: /^Station/ });
	const cafe = page.getByRole("button", { name: /^Café/ });
	await message.fill("Coffee, please");
	await page.getByRole("button", { name: /croissant too/ }).click();
	await page.clock.runFor(450);
	const latest = page.locator("article").last();
	await expect(latest).toContainText("Add");
	await expect(latest).not.toContainText("café et un croissant");
	await station.click();
	await expect(message).toHaveValue("");
	await message.fill("When does it leave?");
	await message.press("Enter");
	await expect(message).toHaveValue("");
	await message.fill("Which platform?");
	await page.clock.runFor(4000);
	await expect(latest).toContainText("À quelle heure");
	await expect(page.locator("section")).not.toContainText("croissant");
	await cafe.click();
	await expect(latest).toContainText("café et un croissant");
	await expect(message).toHaveValue("Coffee, please");
	await page.reload();
	await expect(page.locator("article")).toHaveCount(1);
	await expect(message).toHaveValue("Coffee, please");
	await station.click();
	await expect(message).toHaveValue("Which platform?");
	await message.press("Enter");
	await page.clock.runFor(2200);
	await expect(latest).toContainText("De quel quai");
	await message.fill("Another ticket");
	await page.getByRole("button", { name: "Start over" }).click();
	await page.reload();
	await expect(message).toHaveValue("");
	await station.click();
	await expect(message).toHaveValue("");
});

test("keyboard users can hear the reply once and keep focus at narrow widths", async ({
	page
}) => {
	await page.emulateMedia({ reducedMotion: "reduce" });
	await page.setViewportSize({ width: 320, height: 650 });
	await page.goto("/demo");
	const input = page.getByRole("textbox", { name: "Message" });
	await input.fill("coffee");
	await page.keyboard.press("Tab");
	const send = page.getByRole("button", { name: "Send", exact: true });
	await expect(send).toBeFocused();
	await expect(send).toHaveCSS("outline-style", "solid");
	const contrast = await send.evaluate((el) => {
		const rgb = getComputedStyle(el)
			.color.match(/[0-9.]+/g)!
			.map(Number);
		const colors = getComputedStyle(el).color.startsWith("color(")
			? rgb
			: rgb.map((channel) => channel / 255);
		const [r, g, b] = colors.map((channel) =>
			channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
		);
		return 1.05 / (0.2126 * r! + 0.7152 * g! + 0.0722 * b! + 0.05);
	});
	expect(contrast).toBeGreaterThanOrEqual(4.5);
	await page.keyboard.press("Enter");
	await expect(page.getByRole("status")).toContainText("voudrais");
	await expect(input).toBeFocused();
	await expect(
		page.getByRole("region", { name: "Café conversation" })
	).toHaveAttribute("aria-busy", "false");
	expect(
		await page
			.locator(".demo")
			.evaluate((el) => el.scrollWidth <= el.clientWidth)
	).toBe(true);
});

test("the demo still works when tab storage is unavailable", async ({
	page
}) => {
	await page.addInitScript(() => {
		Object.defineProperty(window, "sessionStorage", {
			get() {
				throw new DOMException("Unavailable", "SecurityError");
			}
		});
	});
	await page.goto("/demo");
	const message = page.getByRole("textbox", { name: "Message" });
	await message.fill("Something outside the script");
	await message.press("Enter");
	await expect(page.locator("article").last()).toContainText(
		"This demo follows a script"
	);
	await page.getByRole("button", { name: /croissant too/ }).click();
	await page.getByRole("button", { name: "Start over" }).click();
	await expect(page.locator("article")).toHaveCount(1);
	await expect(
		page.getByRole("button", { name: /croissant too/ })
	).toBeEnabled();
});

test.describe("phone", () => {
	test.use({
		viewport: { width: 360, height: 640 },
		hasTouch: true,
		colorScheme: "dark",
		reducedMotion: "reduce"
	});
	test("stars are usable on a small screen and disappear on reload", async ({
		page
	}) => {
		await page.goto("/demo");
		await page.getByRole("button", { name: "Word card for café" }).tap();
		const card = page.getByRole("dialog");
		await expect(card).toBeInViewport({ ratio: 1 });
		await expect(card).toContainText("coffee");
		await card.getByRole("button", { name: "Add to my words" }).tap();
		await page.getByRole("heading", { name: "At a French café" }).tap();
		await expect(card).toHaveCount(0);
		await expect(page.getByText("Saved in this demo")).toBeVisible();
		expect(
			await page
				.locator(".demo")
				.evaluate((el) => el.scrollWidth <= el.clientWidth)
		).toBe(true);
		await page.reload();
		await expect(
			page.getByRole("heading", { name: "At a French café" })
		).toBeVisible();
		await expect(page.getByText("Saved in this demo")).toHaveCount(0);
	});
});
