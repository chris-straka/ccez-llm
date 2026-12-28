// Canned OpenAI-compatible endpoint for device and Simulator checks:
// GET /v1/models and POST /v1/chat/completions (SSE when `stream` is set)
// answer with a fixed reply, so a real chat can be screenshotted without
// an API key. Loopback only.
//   bun scripts/mock-llm.ts [port]   (default 8787)
//   bun run demo                    (web build and scripted word card)

import { demoReply } from "../src/lib/demo-replies";

const REPLY =
	"Bonjour ! « Je voudrais un café » is the polite way to order: " +
	"*voudrais* is the conditional of *vouloir*, softer than *je veux*. " +
	"Add « s'il vous plaît » and you are set.";

const demo = process.argv[2] === "--demo";
const port = demo ? 1422 : Number(process.argv[2] ?? 8787);
// Only serve files listed in the static build. Keep the demo on its
// own origin, separate from the dev server's chats and settings.
const assets = new Map<string, string>();
if (demo) {
	for (const file of new Bun.Glob("**/*").scanSync({
		cwd: "build",
		onlyFiles: true
	}))
		assets.set("/" + file, "build/" + file);
	assets.set("/", "build/index.html");
}
const cors = {
	"Access-Control-Allow-Origin": "*",
	"Access-Control-Allow-Headers": "*"
};

function chunk(delta: Record<string, string>, finish: string | null): string {
	const body = {
		id: "mock",
		object: "chat.completion.chunk",
		model: "mock-tutor",
		choices: [{ index: 0, delta, finish_reason: finish }]
	};
	return `data: ${JSON.stringify(body)}\n\n`;
}

Bun.serve({
	hostname: "127.0.0.1",
	port,
	async fetch(req) {
		const url = new URL(req.url);
		const asset = assets.get(url.pathname);
		if (asset)
			return new Response(Bun.file(asset), {
				headers: { "Content-Security-Policy": "connect-src 'self'" }
			});
		if (req.method === "OPTIONS")
			return new Response(null, { status: 204, headers: cors });
		if (url.pathname.endsWith("/models")) {
			return Response.json(
				{ object: "list", data: [{ id: "mock-tutor", object: "model" }] },
				{ headers: cors }
			);
		}
		if (!url.pathname.endsWith("/chat/completions"))
			return new Response("not found", { status: 404 });
		const body = (await req.json()) as {
			stream?: boolean;
			messages?: { content: unknown }[];
		};
		const reply = demo ? demoReply(body.messages ?? [], !!body.stream) : REPLY;
		console.log("chat request");
		if (!body.stream) {
			return Response.json(
				{
					id: "mock",
					object: "chat.completion",
					model: "mock-tutor",
					choices: [
						{
							index: 0,
							message: { role: "assistant", content: reply },
							finish_reason: "stop"
						}
					],
					usage: { prompt_tokens: 12, completion_tokens: 40, total_tokens: 52 }
				},
				{ headers: cors }
			);
		}
		const words = reply.split(" ");
		const stream = new ReadableStream({
			async start(controller) {
				const enc = new TextEncoder();
				for (const word of words) {
					controller.enqueue(enc.encode(chunk({ content: `${word} ` }, null)));
					await Bun.sleep(40);
				}
				controller.enqueue(enc.encode(chunk({}, "stop")));
				controller.enqueue(enc.encode("data: [DONE]\n\n"));
				controller.close();
			}
		});
		return new Response(stream, {
			headers: { ...cors, "Content-Type": "text/event-stream" }
		});
	}
});
console.log(
	demo
		? `Ccez LLM demo at http://127.0.0.1:${port}/\nAsk “How do I order a coffee politely in French?” then select “voudrais” and press A.`
		: `mock LLM on http://127.0.0.1:${port}/v1`
);
