import { expect, test } from "./fixtures";

for (const stage of ["before text", "during text"] as const) {
	test(
		"reload " + stage + " preserves a retryable turn without resending",
		async ({ page }) => {
			await page.addInitScript(() => {
				localStorage.setItem("ccez-mock-provider", "1");
				if (!localStorage.getItem("ccez-llm-settings-v1"))
					localStorage.setItem(
						"ccez-llm-settings-v1",
						JSON.stringify({ promptIdleSec: 0 })
					);
			});
			await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
			await page.clock.pauseAt(new Date("2026-01-01T00:01:00Z"));
			await page.goto("/");
			await expect(page.locator(".hero")).toBeVisible();
			await page.evaluate((first) => {
				localStorage.setItem("ccez-mock-first-ms", first ? "30000" : "20");
				localStorage.setItem("ccez-mock-word-ms", "400");
			}, stage === "before text");
			const prompt = page.locator(".prompt .ta-input");
			const text = "recover this question after closing the original tab";
			await prompt.fill(text);
			await prompt.press("Enter");
			const calls = () =>
				page.evaluate(
					() =>
						(window as unknown as { __ccezMockStreams?: number })
							.__ccezMockStreams ?? 0
				);
			await expect.poll(calls).toBe(1);
			const body = page.locator("article.assistant .rendered");
			let partial = "";
			if (stage === "during text") {
				await page.clock.runFor(1000);
				await expect(body).toContainText("Mock");
				partial = (await body.innerText()).trim();
				expect(partial).not.toContain("original tab");
			}
			await page.evaluate(() => {
				localStorage.removeItem("ccez-mock-first-ms");
				localStorage.removeItem("ccez-mock-word-ms");
			});
			await page.reload();
			await expect(page.locator("article.assistant .error")).toContainText(
				"unfinished"
			);
			if (partial) await expect(body).toHaveText(partial);
			expect(await calls()).toBe(0);
			await page.clock.resume();
			await page.getByRole("button", { name: "Retry", exact: true }).click();
			await expect(body).toHaveText("Mock reply to: " + text);
			await expect(page.locator("article.user")).toHaveCount(1);
			await expect(page.locator("article.assistant")).toHaveCount(1);
			expect(await calls()).toBe(1);
			await page.reload();
			await expect(body).toHaveText("Mock reply to: " + text);
			await expect(page.locator("article.assistant .error")).toHaveCount(0);
		}
	);
}
