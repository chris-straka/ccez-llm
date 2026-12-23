import { expect, test } from "./fixtures";
import { seedChat } from "./helpers";

/**
 * Pressing a badge opens its answer and marks nothing else: no stray
 * selection, no new note, no ink on another line. At big text the
 * badge rides up over the line above, where a press once also caught
 * that line.
 */
const TEXT =
	"Mais si l'allégation est que son père, qui est décédé, s'est livré à une activité qu'ils estiment illégale en ce qui concerne le remplissage de documents relatifs à sa citoyenneté.";

for (const scale of [1, 3.7]) {
	test(`a badge press at ${scale}x opens its card and nothing else`, async ({
		page
	}) => {
		await page.setViewportSize({ width: 1000, height: 630 });
		await page.addInitScript(() => {
			localStorage.setItem(
				"ccez-llm-annotations-v1",
				JSON.stringify({
					"e2e-chat": [
						{
							id: "a1",
							messageId: "e2e-m0",
							quote: "décédé",
							comment: "",
							answer: "passed away",
							card: {
								meaning: "passed away",
								lang: "fr",
								parts: [
									{ text: "décéd", label: "die", kind: "core" },
									{ text: "é", label: "past participle", kind: "tense" }
								],
								facts: []
							}
						},
						{
							id: "a2",
							messageId: "e2e-m0",
							quote: "estiment",
							comment: "",
							answer: "they consider"
						}
					]
				})
			);
		});
		await seedChat(page, [{ role: "assistant", content: TEXT }], null, {
			fontScale: scale,
			theme: "dark"
		});
		await page.goto("/");
		const badge = page.locator('button.ccez-ann-badge[data-ann-badge="a1"]');
		await expect(badge).toBeVisible({ timeout: 60_000 });
		await badge.scrollIntoViewIfNeeded();
		const box = (await badge.boundingBox())!;
		// The pointer comes in from the text and presses the badge's
		// lower half, as a hand does.
		await page.mouse.move(box.x - 40, box.y + box.height + 10);
		await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.7, {
			steps: 5
		});
		await page.mouse.down();
		await page.mouse.up();
		await expect(page.locator(".ann-answer.placed")).toBeVisible();
		await page.waitForTimeout(400);
		const state = await page.evaluate(() => {
			const inks: Record<string, string[]> = {};
			for (const [name, hl] of CSS.highlights)
				inks[name] = [...hl].map((r) => (r as Range).toString());
			return {
				selection: window.getSelection()?.toString() ?? "",
				notes: (
					JSON.parse(
						localStorage.getItem("ccez-llm-annotations-v1") ?? "{}"
					) as Record<string, { quote: string }[]>
				)["e2e-chat"]?.map((a) => a.quote),
				inks
			};
		});
		expect(state.selection).toBe("");
		expect(state.notes).toEqual(["décédé", "estiment"]);
		// Both notes wear their badge.
		await expect(page.locator("button.ccez-ann-badge")).toHaveCount(2);
		const marked = Object.entries(state.inks)
			.filter(([name]) => name.startsWith("ccez-"))
			.flatMap(([, texts]) => texts);
		expect(new Set(marked)).toEqual(new Set(["décédé", "estiment"]));
		await page.screenshot({ path: `.screenshots/badge-open-${scale}x.png` });
	});
}
