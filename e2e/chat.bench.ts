import { writeFile } from "node:fs/promises";
import process from "node:process";
import { test, expect, type Page } from "./fixtures";
import { seedMockShell } from "./mock-shell";

const samples = 5;
function median(values: number[]) {
	return Number(
		[...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!.toFixed(1)
	);
}

// Seed before navigation so generating data is outside the startup clock.
async function seed(page: Page, chats: number, messages: number) {
	await page.goto("/logo.svg");
	await page.evaluate(
		({ chats, messages }) => {
			localStorage.clear();
			localStorage.setItem("ccez-mock-provider", "1");
			localStorage.setItem("ccez-mock-word-ms", "15");
			localStorage.setItem(
				"ccez-mock-reply",
				"bonjour ".repeat(79) + "terminé"
			);
			localStorage.setItem(
				"ccez-llm-settings-v1",
				JSON.stringify({
					promptIdleSec: 0,
					keepRecentOnly: false,
					aiTitles: false
				})
			);
			const archive = Array.from({ length: chats }, (_, c) => ({
				id: "chat-" + c,
				title: "Conversation " + c,
				createdAt: 1700000000000 + c,
				messages: Array.from({ length: messages }, (_, m) => ({
					id: c + "-" + m,
					role: m % 2 ? "assistant" : "user",
					usage: null,
					error: null,
					content:
						"Bonjour, je voudrais un café et un croissant. " +
						(c === chats - 1 ? "needle" + m : "sentence" + m)
				}))
			}));
			localStorage.setItem("ccez-llm-chats-v1", JSON.stringify(archive));
		},
		{ chats, messages }
	);
}

async function search(page: Page, n: number) {
	await page.keyboard.press("Control+p");
	const field = page.locator(".search-input");
	await field.fill("needle0");
	await expect(page.locator(".search-hit").first()).toContainText("needle0");
	// The first query warms the worker. Include the UI's debounce in the sample.
	return field.evaluate(async (input: HTMLInputElement, n) => {
		const term = "needle" + n;
		input.value = term;
		const start = performance.now();
		input.dispatchEvent(new Event("input", { bubbles: true }));
		while (
			!document.querySelector(".search-hit")?.textContent?.includes(term)
		) {
			if (performance.now() - start > 10000)
				throw new Error("Search result missing");
			await new Promise<number>(requestAnimationFrame);
		}
		return performance.now() - start;
	}, n);
}

async function stream(page: Page, messages: number) {
	const prompt = page.locator(".prompt .ta-input");
	await prompt.fill("Practice");
	return prompt.evaluate(async (input, messages) => {
		const start = performance.now();
		let first = 0;
		let updates = 0;
		let previous = "";
		const gaps: number[] = [];
		let last = start;
		input.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "Enter",
				code: "Enter",
				bubbles: true,
				cancelable: true
			})
		);
		for (;;) {
			await new Promise<number>(requestAnimationFrame);
			const now = performance.now();
			const text =
				document.querySelector("#msg-" + (messages + 1) + " .rendered")
					?.textContent ?? "";
			if (now - start > 15000) throw new Error("Stream did not finish");
			if (text.includes("bonjour") && text !== previous) {
				if (!first) first = now - start;
				else gaps.push(now - last);
				previous = text;
				updates++;
				last = now;
				if (text.includes("terminé")) break;
			}
		}
		return {
			firstMs: first,
			completeMs: last - start,
			updates,
			longestGapMs: Math.max(...gaps)
		};
	}, messages);
}

test("chat performance", async ({ page, context, browser, baseURL }, info) => {
	if (!baseURL || new URL(baseURL).hostname !== "127.0.0.1")
		throw new Error("Use the loopback preview");
	await seedMockShell(page);
	await page.route("**/*", (route) =>
		new URL(route.request().url()).origin === baseURL
			? route.continue()
			: route.abort()
	);
	const client = await context.newCDPSession(page);
	// Sample the first frame containing both the thread and editable composer.
	await page.addInitScript(() => {
		if (location.pathname !== "/") return;
		function ready() {
			if (
				document.querySelector("article .rendered") &&
				document.querySelector(".prompt .ta-input:enabled")
			)
				performance.mark("chat-ready");
			else requestAnimationFrame(ready);
		}
		requestAnimationFrame(ready);
	});
	const rows = [];
	for (const [chats, messages] of [
		[1, 20],
		[500, 20],
		[1, 300]
	] as const) {
		const runs: Record<string, number>[] = [];
		for (let i = 0; i < samples; i++) {
			await seed(page, chats, messages);
			await page.goto("/");
			await page.waitForFunction(
				() => performance.getEntriesByName("chat-ready").length > 0
			);
			const startMs = await page.evaluate(
				() => performance.getEntriesByName("chat-ready")[0]!.startTime
			);
			await expect(page.locator("article")).toHaveCount(messages);
			// Measure retained main-thread JS after the delayed index and initial layout.
			await page.waitForTimeout(1200);
			await client.send("HeapProfiler.collectGarbage");
			const heapMiB =
				(await client.send("Runtime.getHeapUsage")).usedSize / 1048576;
			const run: Record<string, number> = { startMs, heapMiB };
			if (messages === 300) {
				const profile = i === 0 && process.env.CCEZ_PROFILE === "1";
				if (profile) {
					await client.send("Profiler.enable");
					await client.send("Profiler.start");
				}
				const reply = await stream(page, messages);
				if (profile) {
					const { profile: cpu } = await client.send("Profiler.stop");
					await writeFile(
						info.outputPath("stream.cpuprofile"),
						JSON.stringify(cpu)
					);
					await client.send("Profiler.disable");
				}
				expect(reply.updates).toBeGreaterThan(1);
				Object.assign(run, reply);
			} else run.searchMs = await search(page, i + 1);
			runs.push(run);
		}
		const medians = Object.fromEntries(
			Object.keys(runs[0]!).map((key) => [
				key,
				median(runs.map((row) => row[key]!))
			])
		);
		console.log(JSON.stringify({ chats, messages, medians }));
		rows.push({ chats, messages, runs, medians });
	}
	const report = info.outputPath("benchmark.json");
	await writeFile(
		report,
		JSON.stringify({ browser: browser.version(), rows }, null, 2)
	);
	console.log("Raw samples", report);
});
