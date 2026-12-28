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
		await page.reload();
		await expect(
			page.getByRole("heading", { name: "At a French café" })
		).toBeVisible();
		await expect(page.getByText("Saved in this demo")).toHaveCount(0);
	});
});
