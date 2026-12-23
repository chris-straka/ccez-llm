import { expect, test, type Page } from "./fixtures";
import { seedChat } from "./helpers";

const excerpt = Array.from(
	{ length: 30 },
	(_, i) =>
		`Line ${i + 1}: Au lendemain de la fusillade, les investigations se poursuivent.`
).join("\n");

async function pasteExcerpt(page: Page): Promise<void> {
	await seedChat(
		page,
		Array.from({ length: 30 }, (_, i) => ({
			role: "assistant" as const,
			content: `History paragraph ${i + 1}. `.repeat(10)
		}))
	);
	await page.goto("/");
	const field = page.locator(".prompt .ta-input");
	await expect(field).toBeVisible();
	await field.focus();
	await field.evaluate((el, text) => {
		const transfer = new DataTransfer();
		transfer.setData("text/plain", text);
		const event = new ClipboardEvent("paste", {
			bubbles: true,
			cancelable: true
		});
		Object.defineProperty(event, "clipboardData", { value: transfer });
		el.dispatchEvent(event);
	}, excerpt);
	await expect(
		page.getByRole("textbox", { name: "Pasted text preview" })
	).toHaveValue(excerpt);
}

test("paste preview scrolls with the keyboard and cannot edit the attachment", async ({
	page
}) => {
	await pasteExcerpt(page);
	const preview = page.getByRole("textbox", { name: "Pasted text preview" });
	await preview.focus();
	await page.keyboard.press("ControlOrMeta+End");
	await expect
		.poll(() => preview.evaluate((el) => el.scrollTop))
		.toBeGreaterThan(0);
	await page.keyboard.type("accidental typing");
	await expect(preview).toHaveValue(excerpt);
	await page
		.locator('.attachments button[aria-label="Remove attachment"]')
		.click();
	await expect(preview).toHaveCount(0);
	await expect(page.locator(".prompt .ta-input")).toHaveValue("");
});
