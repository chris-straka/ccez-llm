// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { fetchPageText, FetchPageError } from "./fetchPage";

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("fetchPageText", () => {
	it("rejects unfetchable URLs without touching the network", async () => {
		const fetchMock = vi.fn(async () => new Response("x"));
		vi.stubGlobal("fetch", fetchMock);
		await expect(fetchPageText("file:///etc/passwd")).rejects.toThrow(
			FetchPageError
		);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("stops a pending shell fetch immediately and skips work after cancellation", async () => {
		const controller = new AbortController();
		const url = "https://example.com/";
		let finish!: (html: string) => void;
		const invoke = vi.fn(
			() =>
				new Promise<string>((resolve) => {
					finish = resolve;
				})
		);
		vi.stubGlobal("__TAURI_INTERNALS__", { invoke });
		const pending = fetchPageText(url, controller.signal);
		controller.abort();
		await expect(pending).rejects.toMatchObject({ name: "AbortError" });
		finish("<p>late answer</p>");
		await expect(fetchPageText(url, controller.signal)).rejects.toMatchObject({
			name: "AbortError"
		});
		expect(invoke).toHaveBeenCalledTimes(1);
	});

	it("cleans browser-fetched HTML to text", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response(
						"<html><body><nav>n</nav><article><p>Words.</p></article></body></html>",
						{
							status: 200
						}
					)
			)
		);
		await expect(fetchPageText("https://example.com/")).resolves.toBe("Words.");
	});

	it("reads feeds as headlines and errors read short", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response(
						`<rss><channel><item><title>H</title><link>https://example.com/h</link></item></channel></rss>`,
						{ status: 200 }
					)
			)
		);
		const text = await fetchPageText("https://example.com/feed.xml");
		expect(text).toContain("H");
		expect(text).toContain("https://example.com/h");
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response("x", { status: 404 }))
		);
		await expect(fetchPageText("https://example.com/")).rejects.toThrow(
			"HTTP 404"
		);
	});

	it("formats search pages as result lines, empty searches error short", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response(
						`<div class="result"><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa">A</a><a class="result__snippet">Snip</a></div>`,
						{ status: 200 }
					)
			)
		);
		await expect(
			fetchPageText("https://html.duckduckgo.com/html/?q=a")
		).resolves.toBe("- A — Snip (https://example.com/a)");
		vi.stubGlobal(
			"fetch",
			vi.fn(
				async () =>
					new Response("<html><body>robot?</body></html>", { status: 200 })
			)
		);
		await expect(
			fetchPageText("https://html.duckduckgo.com/html/?q=a")
		).rejects.toThrow("That search returned no results.");
	});
});
