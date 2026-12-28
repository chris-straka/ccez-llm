import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";
import { expect, test } from "./fixtures";
import { seedChat } from "./helpers";

test("download, inspect, cancel, then restore a chat with its word note", async ({
	page
}) => {
	await seedChat(
		page,
		[{ role: "assistant", content: "Bonjour à tous." }],
		null,
		{ theme: "dark" }
	);
	await page.addInitScript(() =>
		localStorage.setItem(
			"ccez-llm-annotations-v1",
			JSON.stringify({
				"e2e-chat": [
					{
						id: "a",
						messageId: "e2e-m0",
						quote: "Bonjour",
						comment: "Greeting",
						answer: "Hello",
						at: 0
					}
				]
			})
		)
	);
	await page.goto("/");
	await expect(page.locator(".ccez-ann-badge")).toHaveCount(1);
	await page.keyboard.press("Meta+,");
	await page
		.locator(".settings-nav")
		.getByRole("button", { name: "Chat", exact: true })
		.click();
	const group = page.getByRole("group", { name: "Backup", exact: true });
	const downloaded = page.waitForEvent("download");
	await group.getByRole("button", { name: "Download", exact: true }).click();
	const file = await downloaded;
	const path = await file.path();
	const contents = await readFile(path, "utf8");
	expect(contents).not.toContain("apiKey");
	const picker = group.locator("input[type=file]");
	await picker.setInputFiles({
		name: "broken.json",
		mimeType: "application/json",
		buffer: Buffer.from("{")
	});
	await expect(group.getByRole("alert")).toBeVisible();
	const backup = {
		name: file.suggestedFilename(),
		mimeType: "application/json",
		buffer: Buffer.from(contents)
	};
	await picker.setInputFiles(backup);
	const cancel = group.getByRole("button", { name: "Cancel" });
	await expect(cancel).toBeFocused();
	await cancel.press("Enter");
	const count = () =>
		page.evaluate(
			() => JSON.parse(localStorage.getItem("ccez-llm-chats-v1") ?? "[]").length
		);
	expect(await count()).toBe(1);
	await picker.setInputFiles(backup);
	await group.getByRole("button", { name: "Restore copies" }).click();
	await expect(group.getByRole("status")).toContainText("Restored");
	expect(await count()).toBe(2);
	expect(
		await page.evaluate(() => {
			const chats = JSON.parse(
				localStorage.getItem("ccez-llm-chats-v1") ?? "[]"
			);
			const notes = JSON.parse(
				localStorage.getItem("ccez-llm-annotations-v1") ?? "{}"
			);
			return notes[chats[1].id][0].messageId === chats[1].messages[0].id;
		})
	).toBe(true);
});
