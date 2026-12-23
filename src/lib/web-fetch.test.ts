import { describe, expect, it } from "vitest";
import {
	googleFeedUrl,
	parseBatchexecute,
	parseSignature,
	publicUrl
} from "./web-fetch";

describe("publicUrl", () => {
	it("takes public http(s) pages only", () => {
		expect(publicUrl("https://www.lemonde.fr/rss/une.xml")?.href).toBe(
			"https://www.lemonde.fr/rss/une.xml"
		);
		expect(publicUrl("https://93.184.215.14/")).not.toBeNull();
		for (const bad of [
			"file:///etc/passwd",
			"javascript:alert(1)",
			"https://user:pass@example.com/",
			"https://example.com/a b",
			"",
			"https://",
			"http://localhost:1420/",
			"http://app.localhost/",
			"http://127.0.0.1:11434/api/tags",
			"http://192.168.1.1/",
			"http://10.0.0.5/",
			"http://169.254.169.254/latest/",
			"http://100.101.102.103/",
			"http://[::1]/",
			"http://[::ffff:127.0.0.1]/",
			"http://0x7f.1/"
		]) {
			expect(publicUrl(bad), bad).toBeNull();
		}
	});
});

describe("Google News links", () => {
	it("reads the signature and the publisher URL", () => {
		expect(parseSignature('<div data-n-a-sg="SIG" data-n-a-ts="123">')).toEqual(
			{ sig: "SIG", ts: "123" }
		);
		expect(parseSignature("<div>")).toBeNull();
		const inner = JSON.stringify([
			"garturlres",
			"https://www.lemonde.fr/article.html",
			1
		]);
		expect(
			parseBatchexecute(
				")]}'\n\n" +
					JSON.stringify([
						["wrb.fr", "Fbv4je", inner, null, null, null, "generic"],
						["di", 42]
					])
			)
		).toBe("https://www.lemonde.fr/article.html");
		expect(parseBatchexecute(")]}'\n\n[]")).toBeNull();
	});
});

describe("googleFeedUrl", () => {
	it("takes every Google feed the news makes", async () => {
		const { NEWS_FEEDS, newsRegionsFor, newsRssUrl } = await import("./news");
		const urls = new Set<string>();
		const collect = (value: unknown): void => {
			if (typeof value === "string") {
				if (value.startsWith("https://news.google.com")) urls.add(value);
			} else if (value && typeof value === "object") {
				for (const v of Object.values(value)) collect(v);
			}
		};
		for (const code of Object.keys(NEWS_FEEDS)) {
			const regions = newsRegionsFor(code) ?? [];
			collect(regions);
			for (const region of regions) collect(newsRssUrl(code, region.gl));
		}
		collect(NEWS_FEEDS);
		expect(urls.size).toBeGreaterThan(20);
		for (const url of urls) expect(googleFeedUrl(url), url).not.toBeNull();
	});

	it("takes each feed in one spelling, and only the news's own searches", () => {
		const a = googleFeedUrl(
			"https://news.google.com/rss?ceid=FR:fr&gl=FR&hl=fr"
		);
		const b = googleFeedUrl(
			"https://news.google.com/rss?hl=fr&gl=FR&ceid=FR%3Afr"
		);
		expect(a?.href).toBe(b?.href);
		for (const url of [
			"https://news.google.com/rss/search?q=site:example.com+when:3d&hl=fr&gl=FR&ceid=FR:fr",
			"https://news.google.com/rss/search?q=site:zaobao.com.sg/news/singapore+when:9d&hl=zh-CN&gl=CN&ceid=CN:zh-Hans",
			"https://news.google.com/rss?hl=fr&gl=FR&ceid=DE:fr",
			"https://news.google.com/rss?hl=fr&gl=fr&ceid=fr:fr"
		])
			expect(googleFeedUrl(url), url).toBeNull();
	});

	it("refuses other Google calls and any search but one site's news", () => {
		for (const url of [
			"https://news.google.com/rss/search?q=anything+at+all",
			"https://news.google.com/rss/search?q=site:example.com+when:3d&q=x",
			"https://news.google.com/rss/search?hl=en-US",
			"https://news.google.com/rss?hl=en-US&extra=1",
			"https://news.google.com/rss/topics/CAAqJggKIiBDQkFTRWdv",
			"https://news.google.com/rss/articles/CBMiabc",
			"https://news.google.com/rss?hl=%3Cscript%3E",
			"https://news.google.com:8443/rss?hl=en-US",
			"http://news.google.com/rss?hl=en-US",
			"https://www.google.com/rss?hl=en-US"
		])
			expect(googleFeedUrl(url), url).toBeNull();
		expect(
			googleFeedUrl(
				"https://news.google.com/rss/search?q=site:zaobao.com.sg/news/singapore+when:3d&hl=zh-CN&gl=CN&ceid=CN:zh-Hans"
			)
		).not.toBeNull();
	});
});
