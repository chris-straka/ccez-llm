import { expect, test } from "./fixtures";

for (const stage of ["before text", "during text"] as const) {
	test(
		"reload " + stage + " preserves a retryable turn without resending",
		async ({ page, context, pageErrors }) => {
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
			// Rendering the final token can precede the shared storage write.
			// Check the durable result from a new tab while this one finishes
			// indexing the reply. A second immediate reload interrupts WebKit's
			// worker module load.
			await expect
				.poll(() =>
					page.evaluate(() => {
						const chats = JSON.parse(
							localStorage.getItem("ccez-llm-chats-v1") ?? "[]"
						) as { messages: { content: string; error: string | null }[] }[];
						return chats[0]?.messages.at(-1);
					})
				)
				.toMatchObject({ content: "Mock reply to: " + text, error: null });
			const reopened = await context.newPage();
			reopened.on("pageerror", (error) => pageErrors.push(error.message));
			await reopened.goto("/");
			await expect(reopened.locator("article.assistant .rendered")).toHaveText(
				"Mock reply to: " + text
			);
			await expect(reopened.locator("article.assistant .error")).toHaveCount(0);
			await reopened.close();
		}
	);
}
