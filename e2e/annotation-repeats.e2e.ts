import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";
import { seedChat } from "./helpers";

/**
 * Repeat ink: an annotated quote takes a solid underline in its ink
 * and the same text further down the chat a dotted one (Custom
 * Highlights, no DOM moves); text above the annotation stays plain.
 */

const MESSAGES = [
	{ role: "assistant" as const, content: "Ein Haus am See ist teuer." },
	{
		role: "assistant" as const,
		content:
			"Das Haus ist alt, aber das Haus ist schön.\n\n露軍の攻撃が続く。露の首都は遠い。"
	},
	{ role: "user" as const, content: "Wie alt ist das Haus am See?" },
	{
		role: "assistant" as const,
		content: "Das Haus ist hundert Jahre alt. Haushalt ist ein anderes Wort."
	}
];

async function seedNotes(page: Page): Promise<void> {
	await page.addInitScript(() => {
		window.localStorage.setItem(
			"ccez-llm-annotations-v1",
			JSON.stringify({
				"e2e-chat": [
					// The second Haus in its message: the first stays plain.
					{
						id: "ann-haus",
						messageId: "e2e-m1",
						quote: "Haus",
						comment: "",
						at: 1,
						answer: "house"
					},
					{
						id: "ann-ro",
						messageId: "e2e-m1",
						quote: "露",
						comment: "",
						answer: "Russia"
					},
					{
						id: "ann-see",
						messageId: "e2e-m2",
						quote: "See",
						comment: "",
						answer: "lake"
					}
				]
			})
		);
	});
}

/** Inked text per highlight name (`ccez-rep-N` solid, `-again`
dotted), with the message each range sits in; empty names left out. */
async function inked(page: Page): Promise<Record<string, string[]>> {
	return page.evaluate(() => {
		const out: Record<string, string[]> = {};
		const rows = [...document.querySelectorAll("article")];
		const reg = (
			CSS as unknown as {
				highlights: Map<string, Iterable<Range>>;
			}
		).highlights;
		for (const [name, hl] of reg) {
			if (!name.startsWith("ccez-rep-")) continue;
			const texts = [...hl].map((r) => {
				const row = r.startContainer.parentElement?.closest("article");
				return `e2e-m${row ? rows.indexOf(row) : "?"}:${r.toString()}`;
			});
			if (texts.length > 0) out[name] = texts;
		}
		return out;
	});
}

test("annotated quotes underline their repeats below, never above", async ({
	page
}) => {
	await seedChat(page, MESSAGES);
	await seedNotes(page);
	await page.goto("/");
	await expect(page.locator('[data-ann-badge="ann-see"]')).toBeAttached({
		timeout: 30_000
	});
	await expect
		.poll(() => inked(page))
		.toEqual({
			// Haus: the annotated (second) one solid, then later
			// messages dotted; Haushalt is another word.
			"ccez-rep-0": ["e2e-m1:Haus"],
			"ccez-rep-0-again": ["e2e-m2:Haus", "e2e-m3:Haus"],
			// 露 inks inside 露軍 too: spaceless scripts have no words.
			"ccez-rep-1": ["e2e-m1:露"],
			"ccez-rep-1-again": ["e2e-m1:露"],
			// See: the user's question onward, never the first message.
			"ccez-rep-2": ["e2e-m2:See"]
		});
	const shot = (name: string): Promise<Buffer> =>
		page.locator("main").screenshot({ path: `.screenshots/${name}.png` });
	await shot("repeat-ink-light");
	await page.evaluate(() => {
		document.documentElement.dataset.theme = "dark";
	});
	await shot("repeat-ink-dark");
});
