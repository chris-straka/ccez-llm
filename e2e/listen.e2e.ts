import { test, expect, type Page } from "./fixtures";
import { seedChat, toggleSidebar } from "./helpers";

/**
 * Listening drills through the app's backend (the `listen_*`
 * commands, stubbed on a mock shell): browse the learner's channel,
 * start a video, move past clip 1 and land on clip 2 at once, reveal with
 * ⌘Enter, reach the tally. Grading goes to a stub provider whose replies
 * the spec serves, so translations land on the clips.
 */
const CHANNEL = "https://www.youtube.com/@learner-channel";
const VIDEO = "abcdefghijk";

const info = {
	id: VIDEO,
	title: "Une vidéo doublée",
	channel: "Learner Channel",
	channel_url: CHANNEL,
	duration: 12,
	thumbnail: "",
	original_lang: "en-US",
	audio: {
		kind: "dub",
		lang: "fr-FR",
		itag: 139,
		track: "fr-FR.10",
		mime: "audio/mp4",
		auto: true
	},
	captions: { key: "a.fr", kind: "asr" }
};

/** Three spoken sentences (each past the 2.2 s clip minimum), one
 * word seg each, a pause between. */
function captions(): string {
	const sentence = (start: number, words: string[]) => ({
		tStartMs: start,
		dDurationMs: words.length * 600,
		segs: words.map((w, k) =>
			k === 0 ? { utf8: w } : { utf8: ` ${w}`, tOffsetMs: k * 600 }
		)
	});
	return JSON.stringify({
		events: [
			sentence(0, ["Bonjour", "à", "tous", "et", "bienvenue."]),
			sentence(4000, ["Nous", "parlons", "de", "la", "peste."]),
			sentence(8000, ["Merci", "de", "votre", "attention."])
		]
	});
}

/** A shell whose `listen_*` commands answer from fixtures. */
async function mockListenShell(page: Page): Promise<void> {
	await page.addInitScript(
		(seed: { info: typeof info; captions: string; channel: string }) => {
			/** A short silent WAV: the drill only needs something decodable. */
			const silentWav = (seconds: number): ArrayBuffer => {
				const rate = 8000;
				const n = rate * seconds;
				const buf = new DataView(new ArrayBuffer(44 + n));
				const text = (at: number, s: string) => {
					for (let k = 0; k < s.length; k++)
						buf.setUint8(at + k, s.charCodeAt(k));
				};
				text(0, "RIFF");
				buf.setUint32(4, 36 + n, true);
				text(8, "WAVEfmt ");
				buf.setUint32(16, 16, true);
				buf.setUint16(20, 1, true);
				buf.setUint16(22, 1, true);
				buf.setUint32(24, rate, true);
				buf.setUint32(28, rate, true);
				buf.setUint16(32, 1, true);
				buf.setUint16(34, 8, true);
				text(36, "data");
				buf.setUint32(40, n, true);
				for (let k = 0; k < n; k++) buf.setUint8(44 + k, 128);
				return buf.buffer;
			};
			const row = {
				kind: "video",
				id: seed.info.id,
				title: seed.info.title,
				channel: seed.info.channel,
				channel_url: seed.channel,
				duration: 12,
				thumbnail: ""
			};
			const shell = {
				invoke: async (
					cmd: string,
					args?: Record<string, unknown>
				): Promise<unknown> => {
					if (cmd === "listen_channel")
						return {
							name: "Learner Channel",
							url: seed.channel,
							videos: [row]
						};
					if (cmd === "listen_videos") return [seed.info];
					if (cmd === "listen_search") return [row];
					if (cmd === "listen_fetch") {
						// A spec can hold the video's fetch to catch it loading.
						const w = window as unknown as {
							__holdFetch?: boolean;
							__releaseFetch?: () => void;
						};
						if (w.__holdFetch)
							await new Promise<void>((resolve) => {
								w.__releaseFetch = () => {
									w.__holdFetch = false;
									resolve();
								};
							});
						return {
							info: seed.info,
							audio_mime: "audio/wav",
							captions: seed.captions,
							caption_kind: "asr",
							storyboard: null
						};
					}
					if (cmd === "listen_audio") return silentWav(12);
					// A spec can stand in for the speech recognizer.
					if (cmd === "listen_heard") {
						const heard = (
							window as unknown as {
								__heard?: (args?: Record<string, unknown>) => unknown;
							}
						).__heard;
						if (!heard) throw new Error("listen-heard-unsupported");
						return heard(args);
					}
					// The picture muxed with the track: a spec opts in (a WAV
					// stands in; the drill only needs one file that plays).
					if (cmd === "listen_clip") {
						if (!(window as unknown as { __withVideo?: boolean }).__withVideo)
							throw new Error("listen-no-video");
						return silentWav(12);
					}
					// Launch-time calls the app tolerates failing.
					if (cmd === "keychain_get") return null;
					if (cmd === "keychain_set" || cmd === "keychain_delete") return null;
					if (cmd === "plugin:event|listen") return 1;
					throw new Error(`mock-shell: unhandled ${cmd}`);
				},
				transformCallback: (): number => 0,
				unregisterCallback: (): void => {}
			};
			(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ =
				shell;
		},
		{ info, captions: captions(), channel: CHANNEL }
	);
}

/** Every grading reply: a translation plus one note. */
const GRADE = {
	translation: "Hello everyone and welcome.",
	notes: [{ expr: "bienvenue", meaning: "welcome" }]
};

/** Translation requests the grading stub answered. */
let graded = 0;

test.beforeEach(async ({ page }) => {
	await mockListenShell(page);
	graded = 0;
	// The whole stub host answers, the model list included: WebKit
	// reports an unanswered cross-origin fetch as a page error.
	await page.route("http://grade.test/**", (route) => {
		const headers = {
			"access-control-allow-origin": "*",
			"access-control-allow-headers": "*"
		};
		if (!route.request().url().endsWith("/chat/completions"))
			return route.fulfill({ headers, json: { data: [] } });
		if (route.request().method() === "POST") graded++;
		return route.fulfill({
			headers,
			json: { choices: [{ message: { content: JSON.stringify(GRADE) } }] }
		});
	});
	await seedChat(page, [], "fr", {
		listenChannels: [{ url: CHANNEL, name: "Learner Channel" }],
		activeProviderId: "deepseek",
		providers: {
			deepseek: {
				baseUrl: "http://grade.test/v1",
				apiKey: "test-key",
				model: "stub",
				models: []
			}
		}
	});
	await page.goto("/");
	await expect(page.locator(".empty-state")).toBeVisible({ timeout: 60_000 });
});

/** Move on from the waiting clip the way a hand does: pointer away,
nothing focused, a. */
async function nextClip(page: Page): Promise<void> {
	await page.mouse.move(2, 2);
	await page.evaluate(() =>
		(document.activeElement as HTMLElement | null)?.blur()
	);
	await page.keyboard.press("a");
}

test("a drill runs: show text, next clip at once, tally", async ({ page }) => {
	await page.getByRole("tab", { name: "Écouter" }).click();
	const panel = page.locator(".listen-panel");
	await expect(panel).toContainText("Learner Channel");
	const row = panel.locator(".video", { hasText: info.title });
	await expect(row).toContainText("Doublage automatique en français");
	await row.click();

	// Clip 1 waits with no buttons and no guess field: Space steps it.
	const clips = page.locator(".clip");
	await expect(clips).toHaveCount(1, { timeout: 10_000 });
	await expect(clips.first()).toContainText("1 / 3");
	await expect(page.locator(".steps")).toHaveCount(0);
	await expect(
		page.getByRole("textbox", { name: /what you hear/ })
	).toHaveCount(0);

	// Space shows clip 1's text once it has played, then moves on.
	await expect(clips.first().locator(".controls button.play")).toHaveAttribute(
		"aria-label",
		"Lire l’extrait",
		{ timeout: 10_000 }
	);
	await page.mouse.move(2, 2);
	await page.evaluate(() =>
		(document.activeElement as HTMLElement | null)?.blur()
	);
	await page.keyboard.press("Space");
	await expect(page.locator(".messages")).toContainText(
		"Bonjour à tous et bienvenue."
	);
	await expect(clips).toHaveCount(1);
	// Shift+Space is the prompt's: ask about the clip, nothing moves.
	await page.keyboard.press("Shift+Space");
	await expect(page.locator(".prompt textarea").first()).toBeFocused();
	await expect(clips).toHaveCount(1);
	await page.evaluate(() =>
		(document.activeElement as HTMLElement | null)?.blur()
	);
	await page.keyboard.press("Space");
	await expect(clips).toHaveCount(2);
	await expect(clips.nth(1)).toContainText("2 / 3");

	// A over clip 2 shows its words while it still waits; a moves on.
	await page.locator("#msg-1").hover();
	await page.keyboard.press("Shift+A");
	await expect(page.locator(".messages")).toContainText(
		"Nous parlons de la peste."
	);
	await expect(clips).toHaveCount(2);
	await nextClip(page);
	await expect(clips).toHaveCount(3);

	// The last one ends the video: the tally.
	await nextClip(page);
	const end = page.locator(".end");
	await expect(end).toContainText("Fin de la vidéo");
	await expect(end.getByRole("button", { name: "Autre vidéo" })).toBeVisible();

	// Nothing translated on the way: the body stays the French, and
	// opening a clip's English asks for that clip alone.
	const first = page.locator("#msg-0");
	const english = first.getByRole("button", { name: "Anglais" });
	await expect(english).toBeVisible();
	await expect(first).not.toContainText(GRADE.translation);
	expect(graded).toBe(0);
	await english.click();
	await expect(english).toHaveAttribute("aria-expanded", "true");
	await expect(first).toContainText(GRADE.translation);
	await expect(first).toContainText("welcome");
	expect(graded).toBe(1);

	// The pill is sized like the message's own text buttons: at 2.5x
	// text it reads at 85% of the message type, not a fixed chip.
	await page.evaluate(() =>
		document
			.querySelector<HTMLElement>(".app")
			?.style.setProperty("--font-scale", "2.5")
	);
	const size = (el: Element) => parseFloat(getComputedStyle(el).fontSize);
	const [pill, text] = await Promise.all([
		english.evaluate(size),
		first.locator(".rendered").evaluate(size)
	]);
	expect(pill).toBeCloseTo(text * 0.85, 0);
	await first.screenshot({ path: ".screenshots/listen-english-2.5x.png" });
});

test("the composer is a chat: a question reads against the heard clips", async ({
	page
}) => {
	const bodies: string[] = [];
	page.on("request", (r) => {
		if (r.url().startsWith("http://grade.test/") && r.method() === "POST")
			bodies.push(r.postData() ?? "");
	});
	await page.getByRole("tab", { name: "Écouter" }).click();
	await page.locator(".listen-panel .video", { hasText: info.title }).click();
	const clips = page.locator(".clip");
	await expect(clips).toHaveCount(1, { timeout: 10_000 });
	await nextClip(page);
	await expect(clips).toHaveCount(2);
	const box = page.locator(".prompt textarea").first();
	await box.fill("what does bienvenue mean?");
	await box.press("Enter");
	// Sent as a chat turn, never graded as a guess: clip 2 still waits.
	await expect(page.locator("article.user")).toContainText(
		"what does bienvenue mean?"
	);
	await expect(clips).toHaveCount(2);
	await expect
		.poll(() => bodies.find((b) => b.includes("Listening drill on the video")))
		.toBeTruthy();
	const body =
		bodies.find((b) => b.includes("Listening drill on the video")) ?? "";
	expect(body).toContain("Bonjour à tous et bienvenue.");
	// Clip 2 waits: its words never reach the model.
	expect(body).not.toContain("Nous parlons de la peste.");
});

test("a video loads in the background: a new chat meanwhile is free, and the drill lands in its own chat", async ({
	page
}) => {
	await page.evaluate(() => {
		(window as unknown as { __holdFetch: boolean }).__holdFetch = true;
	});

	await page.getByRole("tab", { name: "Écouter" }).click();
	const row = page.locator(".listen-panel .video", { hasText: info.title });
	await row.click();
	await expect(row).toContainText("Chargement…");

	await page.keyboard.press("Control+Alt+KeyN");
	// The new chat has no language: no browse screen, nothing loading.
	await expect(page.locator(".listen-panel")).toHaveCount(0);
	// The fetch is held once the mock has it; then let it through.
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					typeof (window as unknown as { __releaseFetch?: () => void })
						.__releaseFetch
			)
		)
		.toBe("function");
	await page.evaluate(() =>
		(window as unknown as { __releaseFetch: () => void }).__releaseFetch()
	);
	// The drill lands in the chat it was started from, named for its
	// video (the closed list keeps its rows, just hidden).
	await expect(
		page.locator("aside:not(.settings-panel)").getByText(info.title)
	).toHaveCount(1, { timeout: 10_000 });
	await expect(page.locator(".clip")).toHaveCount(0);
	await toggleSidebar(page);
	await page
		.locator("aside:not(.settings-panel)")
		.getByText(info.title)
		.click();
	await expect(page.locator(".clip")).toHaveCount(1);
});
