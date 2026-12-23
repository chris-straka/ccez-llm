// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import {
	relevelNewsOpener,
	newsLaunchImage,
	storeNewsLaunchImage,
	parseNewsLaunch,
	NEWS_FEEDS,
	cachedArticle,
	cachedNewsUrl,
	createRateGate,
	createStoryPages,
	extractArticleText,
	isPageNotice,
	fetchArticleText,
	isNewsFallback,
	loadNewsStories,
	mergeNewsStories,
	newsConversationInstruction,
	newsRegionsFor,
	newsRssUrl,
	newsStoriesFromXml,
	translateNewsTitles,
	resolveArticleText,
	storeArticle,
	stripMarkdownMedia,
	mergeTranslatedTitles
} from "./news";
import { MAX_FEED_ITEMS } from "./tools";
import {
	AFRICAN_LANGUAGES,
	ASIAN_LANGUAGES,
	CLASSICAL_LANGUAGES,
	EUROPEAN_LANGUAGES
} from "./languages";
import type { KeyValueStore } from "./settings";

const memStore = (): KeyValueStore => {
	const map = new Map<string, string>();
	return {
		getItem: (k) => map.get(k) ?? null,
		setItem: (k, v) => void map.set(k, v)
	};
};

describe("news feeds", () => {
	it("covers every reply language, fallback where no edition exists", () => {
		const languages = [
			...EUROPEAN_LANGUAGES,
			...ASIAN_LANGUAGES,
			...AFRICAN_LANGUAGES,
			...CLASSICAL_LANGUAGES
		];
		for (const { code } of languages) {
			const regions = newsRegionsFor(code)!;
			const home = NEWS_FEEDS[code]!.regions;
			expect(regions[0]?.gl, code).toBe(home[0]?.gl);
			expect(new Set(regions.map((r) => r.gl)).size, code).toBe(regions.length);
			for (const region of regions) {
				const url = newsRssUrl(code, region.gl);
				if (region.merge) {
					expect(url, code).toBeNull();
					expect(region.merge.length, code).toBeGreaterThan(0);
				} else {
					expect(url, code).toContain(`gl=${region.gl}`);
					if (isNewsFallback(code)) expect(url, code).toContain("hl=en");
				}
			}
		}
	});

	it("takes an enclosed photo over a video in the same story", () => {
		const stories =
			newsStoriesFromXml(`<rss xmlns:media="http://search.yahoo.com/mrss/"><channel>
			<item><title>On the river</title><link>https://desk.test/story</link>
				<enclosure type="image/jpeg" url="https://desk.test/photo.jpg"/>
				<media:content width="1920" medium="video" url="https://desk.test/report.mp4"/>
			</item></channel></rss>`);
		expect(stories[0]?.image).toBe("https://desk.test/photo.jpg");
	});

	it("merges editions round-robin, deduped and capped", () => {
		const story = (title: string) => ({
			title,
			source: "S",
			link: `https://${title}`,
			snippet: ""
		});
		const merged = mergeNewsStories(
			[[story("A"), story("B")], [story("C"), story("a!")], [story("D")]],
			10
		);
		// US, Europe, Asia, US, … — the case/punct twin of A drops out.
		expect(merged.map((s) => s.title)).toEqual(["A", "C", "D", "B"]);
		expect(
			mergeNewsStories([[story("A")], [story("B")]], 1).map((s) => s.title)
		).toEqual(["A"]);
		expect(mergeNewsStories([])).toEqual([]);
		// Default depth matches a single feed.
		const many = Array.from({ length: 20 }, (_, i) => story(`S${i}`));
		expect(mergeNewsStories([many, many])).toHaveLength(MAX_FEED_ITEMS);
	});

	it("degrades a merge when one desk dies", async () => {
		const xml = (title: string) =>
			`<?xml version="1.0"?><rss><channel><item><title>${title}</title><link>https://desk/${title}</link></item></channel></rss>`;
		const stories = await loadNewsStories("pl", "GBL", async (url) => {
			if (url.includes("aljazeera")) throw new Error("bad-status:403");
			return xml("Bbc");
		});
		expect(stories.map((s) => s.title)).toEqual(["Bbc"]);
		expect(stories.map((s) => s.source)).toEqual(["BBC"]);
		// Both desks dead: no cards, not an error.
		const empty = await loadNewsStories("pl", "GBL", async () => {
			throw new Error("timeout");
		});
		expect(empty).toEqual([]);
	});

	it("applies translated titles, dropping cross-language dupes", () => {
		const story = (title: string) => ({
			title,
			link: `https://x/${title}`,
			source: "s",
			snippet: "",
			pending: true as const
		});
		const stories = [story("Un"), story("Deux"), story("Trois")];
		const links = stories.map((s) => s.link);
		const titles = (list: { title: string }[]) => list.map((s) => s.title);
		expect(
			titles(mergeTranslatedTitles(stories, links, ["One", "Two", "Three"]))
		).toEqual(["One", "Two", "Three"]);
		// Same event in two languages collapses to the first telling.
		expect(
			titles(mergeTranslatedTitles(stories, links, ["One", "one!", "Three"]))
		).toEqual(["One", "Three"]);
		// A short list keeps the original rather than blanking a card.
		expect(titles(mergeTranslatedTitles(stories, links, ["One"]))).toEqual([
			"One",
			"Deux",
			"Trois"
		]);
	});

	it("translates titles in one call, failing loudly when short", async () => {
		const seen: string[] = [];
		const out = await translateNewsTitles(
			["Markets rally"],
			"French",
			async (prompt) => {
				seen.push(prompt);
				return "1. Les marchés montent";
			}
		);
		expect(out).toEqual(["Les marchés montent"]);
		expect(seen).toHaveLength(1);
		expect(seen[0]).toContain("French");
		await expect(
			translateNewsTitles(["A", "B"], "French", async () => "1. Seul")
		).rejects.toThrow("news-translate");
		expect(await translateNewsTitles([], "French", async () => "")).toEqual([]);
	});
});

describe("story shaping", () => {
	it("shapes stories out of raw feed markup, never throwing", () => {
		const xml = `<?xml version="1.0"?><rss><channel>
			<item><title>One - BBC</title><link>https://a</link><description><![CDATA[<p>First</p>]]></description></item>
			<item><title>No link here - BBC</title><description>x</description></item>
			<item><title>Solo</title><link>https://b</link></item>
		</channel></rss>`;
		expect(newsStoriesFromXml(xml)).toEqual([
			{ title: "One", source: "BBC", link: "https://a", snippet: "First" },
			{ title: "Solo", source: "", link: "https://b", snippet: "" }
		]);
		expect(newsStoriesFromXml("not xml at all {{{")).toEqual([]);
		expect(newsStoriesFromXml("")).toEqual([]);
	});
});

describe("article fetch", () => {
	const body = "x".repeat(500);

	it("joins a pending preview and retries failed and stale pages", async () => {
		const url = "https://outlet.test/a";
		const fetchPage = vi
			.fn()
			.mockRejectedValueOnce(new Error("timeout"))
			.mockResolvedValueOnce(body)
			.mockResolvedValueOnce("new article");
		const pages = createStoryPages(fetchPage);
		const pending = pages.preview(url);
		const staging = pages.read(url);
		await expect(pending).rejects.toThrow("timeout");
		await expect(staging).rejects.toThrow("timeout");
		expect(fetchPage).toHaveBeenCalledTimes(1);
		await pages.preview(url);
		const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 6 * 60_000);
		try {
			expect(await pages.read(url)).toBe("new article");
		} finally {
			now.mockRestore();
		}
	});

	it("retries reader when direct returns a stub, throws past both", async () => {
		const text = await fetchArticleText(
			"https://outlet.test/a",
			async (url) => {
				if (url.includes("jina")) return `# Head\n\n${body}`;
				return "<html><body><div id='root'></div></body></html>";
			}
		);
		expect(text.length).toBeGreaterThanOrEqual(400);
		await expect(
			fetchArticleText("https://outlet.test/a", async () => "stub")
		).rejects.toMatchObject({ code: "unreadable" });
		// Both legs erroring propagates the transport failure (so the
		// notice can say timeout/refused); stubs mean unreadable.
		await expect(
			fetchArticleText("https://outlet.test/a", async () => {
				throw new Error("timeout");
			})
		).rejects.toThrow("timeout");
	});

	it("extracts article scope, dropping chrome and crumbs", () => {
		const text = extractArticleText(`<html><body>
			<header>Site name</header><nav><a>Home</a><a>Politics</a></nav>
			<div class="cookie-wall">We value your privacy and use cookies to improve everything you see here daily.</div>
			<article><h1>A real headline here</h1><p>${body}</p><p>Ok</p>
			<aside>Related: other stories</aside></article>
			<footer>Copyright 2026</footer></body></html>`);
		expect(text).toContain(body.slice(0, 20));
		expect(text).not.toContain("Politics");
		expect(text).not.toContain("cookies");
		expect(text).not.toContain("Related");
		expect(text).not.toContain("Copyright");
		// Main/body scope when no article; crumbs fall away.
		expect(
			extractArticleText(
				`<html><body><main><p>${body}</p><p>Hi</p></main></body></html>`
			)
		).toContain(body.slice(0, 20));
		expect(extractArticleText("<html><body><p>Hi</p></body></html>")).toBe("");
		expect(extractArticleText("not html {{{")).toBe("");
	});

	it("drops player and blocker notices from the article", () => {
		const notice =
			"Une extension de votre navigateur semble bloquer le chargement du lecteur vidéo. Pour pouvoir regarder ce contenu, vous devez la désactiver ou la désinstaller.";
		const text = extractArticleText(
			`<html><body><article><p>${notice}</p><p>${body}</p></article></body></html>`
		);
		expect(text).toContain(body.slice(0, 20));
		expect(text).not.toContain("extension de votre navigateur");
		expect(stripMarkdownMedia(`${notice}\n\n${body}`)).toBe(body);
		expect(isPageNotice("Please enable JavaScript to view this page.")).toBe(
			true
		);
		expect(isPageNotice("Le conseil municipal a voté jeudi.")).toBe(false);
	});
});

describe("article resolution", () => {
	it("finds alternate pictures while reading the article, without another fetch or image URLs in the prompt", async () => {
		const body = "The bakery opens before sunrise every morning. ".repeat(24);
		const read = vi.fn(
			async () => `
			<meta property="og:image" content="data:image/gif;base64,AA">
			<meta property="og:image:secure_url" content="/first.jpg">
			<meta property="twitter:image" content="/first.jpg">
			<article><figure><img src="placeholder.gif" data-src="photo.jpg"></figure><p>${body}</p></article>`
		);
		const photos: string[] = [];
		const result = await resolveArticleText(
			"link",
			async () => "https://desk.test/news/story",
			read,
			memStore(),
			(urls) => photos.push(...urls)
		);
		expect(read).toHaveBeenCalledTimes(1);
		expect(photos).toEqual([
			"https://desk.test/first.jpg",
			"https://desk.test/news/photo.jpg"
		]);
		expect(result.text).toBe(body.trim());
	});

	it("keeps a reader photo when a direct page has no story", async () => {
		const photos: string[] = [];
		const result = await fetchArticleText(
			"https://desk.test/news",
			async (url) =>
				url.startsWith("https://r.jina.ai/")
					? "![Photo](https://desk.test/news.jpg)\n\n" +
						"The new station is open. ".repeat(45)
					: "<main></main>",
			(urls) => photos.push(...urls)
		);
		expect(photos).toEqual(["https://desk.test/news.jpg"]);
		expect(result).not.toContain("news.jpg");
	});

	it("propagates decode and fetch failures uncached", async () => {
		const store = memStore();
		await expect(
			resolveArticleText(
				"https://g",
				async () => {
					throw new Error("no-decoded-url");
				},
				async () => "x",
				store
			)
		).rejects.toThrow("no-decoded-url");
		expect(cachedNewsUrl(store, "https://g")).toBeNull();
		await expect(
			resolveArticleText(
				"https://g",
				async () => "https://outlet.test/a",
				async () => {
					throw new Error("timeout");
				},
				store
			)
		).rejects.toThrow("timeout");
		expect(cachedArticle(store, "https://g")).toBeNull();
		// But the mapping files even when the body fetch fails.
		expect(cachedNewsUrl(store, "https://g")).toBe("https://outlet.test/a");
	});

	it("serializes concurrent gated calls through one chain", async () => {
		let at = 0;
		const slept: number[] = [];
		const gate = createRateGate(
			100,
			() => at,
			async (ms) => {
				slept.push(ms);
				at += ms;
			}
		);
		await Promise.all([gate(), gate(), gate()]);
		expect(slept).toEqual([100, 100]);
	});
});

describe("article cache", () => {
	it("evicts oldest past the cap and survives corrupt stores", () => {
		const store = memStore();
		for (let i = 0; i < 25; i++) {
			storeArticle(store, `https://n${i}`, `b${i}`, 1000 + i);
		}
		expect(cachedArticle(store, "https://n0", 2000)).toBeNull();
		expect(cachedArticle(store, "https://n24", 2000)).toBe("b24");
		const broken = memStore();
		broken.setItem("ccez-news-cache-v1", "{{{nope");
		expect(cachedArticle(broken, "https://a")).toBeNull();
		// Writes into a hostile store never throw.
		const hostile: KeyValueStore = {
			getItem: () => null,
			setItem: () => {
				throw new Error("full");
			}
		};
		expect(() => storeArticle(hostile, "https://a", "b")).not.toThrow();
	});
});

describe("sent opener pictures", () => {
	it("keeps a launched story's picture by headline, http only", () => {
		const m = new Map<string, string>();
		const store: KeyValueStore = {
			getItem: (k) => m.get(k) ?? null,
			setItem: (k, v) => void m.set(k, v)
		};
		expect(newsLaunchImage(store, "T")).toBeNull();
		storeNewsLaunchImage(store, "T", "https://img/x.jpg");
		expect(newsLaunchImage(store, "T")).toBe("https://img/x.jpg");
		storeNewsLaunchImage(store, "U", "data:image/gif;base64,AA");
		expect(newsLaunchImage(store, "U")).toBeNull();
		m.set("ccez-news-launch-images-v1", "{broken");
		expect(newsLaunchImage(store, "T")).toBeNull();
	});
});

describe("relevelNewsOpener", () => {
	it("swaps the level phrase and shifts the folded article with it", () => {
		const story = { title: "T", source: "S", link: "l", snippet: "" };
		const head = `${newsConversationInstruction(story, "B2", "French")} `;
		const article = "ARTICLE BODY";
		const content = head + article;
		const folds = [
			{ start: head.length, end: content.length, chars: article.length }
		];
		const out = relevelNewsOpener(content, folds, "B1")!;
		expect(out.content).toContain("CEFR B1 (Intermediate)");
		expect(out.content).not.toContain("CEFR B2");
		const f = out.pasteFolds[0]!;
		expect(out.content.slice(f.start, f.end)).toBe(article);
		expect(parseNewsLaunch(out.content)?.level).toBe("B1");
		expect(relevelNewsOpener("no level here", [], "A1")).toBeNull();
	});
});
