import { test, expect } from "./fixtures";
import { seedChat } from "./helpers";

const ARTICLE = "article.assistant";
const AID_TITLE = "Add tashkeel";

test("clicking tashkeel pins it, and show-original restores the text", async ({
	page
}) => {
	await seedChat(page, [{ role: "assistant", content: "مرحبا بالعالم" }]);
	await page.goto("/");
	await expect(page.locator(`${ARTICLE} .actions`)).toBeVisible({
		timeout: 60_000
	});
	const body = page.locator(`${ARTICLE} .rendered`);
	const aidBtn = page.locator(
		`${ARTICLE} .actions button[data-tip="${AID_TITLE}"]`
	);

	await aidBtn.hover();
	await aidBtn.click();
	// The mock provider resolves immediately: the aid pins, and the
	// revert control reads in Arabic, not generic English.
	const showOriginal = page.locator(
		`${ARTICLE} .actions button[data-tip="Back to the original text"]`
	);
	await expect(showOriginal).toHaveText("إبداعي");
	await expect(body).toContainText("Mock reply to:");

	await showOriginal.click();
	await expect(aidBtn).toBeVisible();
	await expect(body).toHaveText("مرحبا بالعالم");
	await aidBtn.hover();
	await expect(body).toHaveText("مرحبا بالعالم");
	await aidBtn.click();
	await expect(showOriginal).toBeVisible();
	await expect(body).toContainText("Mock reply to:");
});
