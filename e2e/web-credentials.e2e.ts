import { expect, test, type Page } from "./fixtures";

const example = "fake-browser-credential";
const store = "ccez-llm-settings-v1";
const bundle = "ccez-keychain:providers";

async function openLegacy(
	page: Page,
	failure: "none" | "encrypt" | "database"
) {
	// Exercise the real web vault with local responses for every service.
	await page.route(/^https:\/\//, (route) =>
		route.fulfill({
			status: 503,
			headers: { "Access-Control-Allow-Origin": "*" }
		})
	);
	await page.addInitScript(
		({ failure, example, store }) => {
			if (failure === "encrypt")
				Object.defineProperty(crypto.subtle, "encrypt", {
					value: async () => {
						throw new Error("unavailable");
					}
				});
			if (failure === "database")
				Object.defineProperty(window, "indexedDB", {
					get: () => {
						throw new Error("blocked");
					}
				});
			if (localStorage.getItem(store)) return;
			localStorage.setItem(
				store,
				JSON.stringify({
					activeProviderId: "deepseek",
					providers: {
						deepseek: {
							apiKey: example,
							model: "deepseek-flash",
							models: [],
							baseUrl: "https://api.deepseek.com"
						}
					}
				})
			);
		},
		{ failure, example, store }
	);
	await page.goto("/");
	await expect(page.locator(".prompt .ta-input")).toBeEditable({
		timeout: 45000
	});
	await expect
		.poll(() =>
			page.evaluate(
				(example) => JSON.stringify(localStorage).includes(example),
				example
			)
		)
		.toBe(false);
}

test("migrates a legacy key to an encrypted bundle and unlocks after reload", async ({
	page
}) => {
	await openLegacy(page, "none");
	await expect
		.poll(() =>
			page.evaluate(
				(name) => localStorage.getItem(name)?.startsWith("gcm1:"),
				bundle
			)
		)
		.toBe(true);
	await page.reload();
	await expect(page.locator(".prompt .ta-input")).toBeEditable();
	// A real request is intercepted in the browser. Only check the synthetic key.
	const request = page.waitForRequest("**/chat/completions");
	await page.locator(".prompt .ta-input").fill("Hello");
	await page.locator(".prompt .ta-input").press("Enter");
	expect(
		(await request).headers()["authorization"] === "Bearer " + example
	).toBe(true);
});

for (const failure of ["encrypt", "database"] as const) {
	test(`keeps the key in the current tab when ${failure} fails`, async ({
		page
	}) => {
		await openLegacy(page, failure);
		expect(
			await page.evaluate((name) => localStorage.getItem(name), bundle)
		).toBeNull();
		await page.reload();
		await expect(page.locator(".prompt .ta-input")).toBeDisabled();
	});
}
