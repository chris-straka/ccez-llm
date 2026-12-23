import { expect, test } from "./fixtures";
import { seedChat } from "./helpers";

const ASSISTANT = `Here is a script:

\`\`\`python
print("hi")
\`\`\`

And one nobody can run:

\`\`\`haskell
main = return ()
\`\`\``;

test.beforeEach(async ({ page }) => {
	await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
	await seedChat(page, [
		{ role: "user", content: "give me code" },
		{ role: "assistant", content: ASSISTANT }
	]);
	await page.goto("/");
	await expect(page.locator(".ccez-code").first()).toBeVisible({
		timeout: 60_000
	});
});

/** Run never folds the block, never copies, and stays silent. */
test("Run in a browser explains the missing backend without folding or copying", async ({
	page
}) => {
	await page.evaluate(() => navigator.clipboard.writeText("SENTINEL"));
	const block = page.locator(".ccez-code").first();
	await block.locator("button.ccez-code-run").click();
	await expect(block.locator(".ccez-code-output")).toBeVisible({
		timeout: 10_000
	});
	await expect(block.locator(".ccez-code-output")).toContainText("desktop app");
	await expect(block).not.toHaveAttribute("data-folded", "1");
	await expect(block.locator("pre")).toBeVisible();
	await expect(page.locator(".toast", { hasText: "Copied" })).toHaveCount(0);
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
		"SENTINEL"
	);
});
