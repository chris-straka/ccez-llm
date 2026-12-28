import { afterEach, describe, expect, it, vi } from "vitest";
import contract from "../../../fixtures/provider-turns.json";
import { OpenAICompatProvider } from "./openai-compat";

afterEach(() => {
	vi.unstubAllGlobals();
});

// turn.rs replays these same provider responses against its HTTP client.
// Record what a caller actually sees, including the provisional prefix.
describe("shared provider contract", () => {
	it.each(contract.cases)("$name", async (scenario) => {
		const requests: {
			stream: boolean;
			tools?: unknown[];
			messages: { role: string }[];
		}[] = [];
		vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
			const round = scenario.rounds[requests.length];
			if (typeof init.body !== "string")
				throw new Error("Expected a JSON request");
			requests.push(JSON.parse(init.body) as (typeof requests)[number]);
			if (!round) throw new Error("Unexpected extra request");
			const frames = round.response;
			if (Array.isArray(frames)) {
				const body = frames
					.map((frame) => "data: " + JSON.stringify(frame) + "\n\n")
					.join("");
				return Promise.resolve(
					new Response(body + "data: [DONE]\n\n", {
						headers: { "Content-Type": "text/event-stream" }
					})
				);
			}
			return Promise.resolve(
				Response.json(frames, {
					status: "status" in round ? round.status : 200
				})
			);
		});
		const provider = new OpenAICompatProvider(
			"test",
			{
				baseUrl: "https://provider.test/v1",
				model: "m",
				apiKey: "k"
			},
			{
				fetchPage: (url) => {
					if (url !== contract.page.url) throw new Error("Unexpected page");
					return Promise.resolve(contract.page.result.content);
				}
			}
		);
		const events: string[] = [];
		const answer = await provider.stream(
			[
				{ role: "system", content: "sys" },
				{ role: "user", content: "hi" }
			],
			{
				onToken: (word) => events.push("token " + word),
				onRoundRetract: () => events.push("retract"),
				onFetchStart: (url) => events.push("fetch " + url),
				onFetchEnd: () => events.push("fetched")
			}
		);
		expect(events).toEqual(scenario.events);
		expect(answer.content).toBe(scenario.content);
		expect(answer.usage).toEqual(scenario.usage);
		expect(requests).toHaveLength(scenario.rounds.length);
		for (const [i, round] of scenario.rounds.entries()) {
			const request = requests[i]!;
			expect(request.stream).toBe(round.stream);
			expect(request.tools).toEqual(round.tools ? [contract.tool] : undefined);
			const results = request.messages.filter(
				(message) => message.role === "tool"
			);
			expect(results).toEqual(round.toolResult ? [contract.page.result] : []);
		}
	});
});
