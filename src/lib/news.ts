import { webFetch } from "./web-fetch";
import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { tauriBackendAvailable } from "./secrets";
import { MAX_FEED_ITEMS, parseFeedItems, type FeedItem } from "./tools";
import type { KeyValueStore } from "./settings";
import { CEFR_LEVELS, type CefrLevel } from "./cefr";

/**
 * Learner news: Google News RSS per reply language, region chips,
 * and the story-session prompts (📰 summary, 🗣️ conversation).
 * Transport stays injected (the shell's `fetch_page`), so this
 * module is pure logic plus thin fetch/cache wrappers.
 */

/**
 * One Google News edition: `gl` region plus its chip label. `hl`
 * overrides the feed language for cross-language editions, and
 * `translate` marks headlines shown translated into the learner's
 * language (the U.S. feed, which only Spanish has natively).
 */
export interface NewsRegion {
	gl: string;
	label: string;
	hl?: string;
	translate?: true;
	icon?: string;
	merge?: { url: string; source?: string; lang?: string }[];
}

/**
 * Feed config for one app language: `hl` plus editions, default
 * first. `fallback` marks a language with no edition of its own —
 * a home-country English edition where one exists (ur → Pakistani
 * English), else US English. Fallback headlines translate into the
 * learner's language (the model key gates it); sessions run there too.
 */
export interface NewsFeed {
	hl: string;
	regions: NewsRegion[];
	fallback?: true;
}

/**
 * Google News editions per app language code, every `hl` verified
 * live (unknown codes redirect to English or a neighbor language —
 * da → Norwegian, hy → Russian, la/grc/sa → Italian/Greek/Hindi —
 * so anything unverified stays OUT rather than mislabel). Chips
 * show plain country labels, default first. Absent codes (unknown
 * to the app) keep the honest empty state.
 */
export const NEWS_FEEDS: Record<string, NewsFeed> = {
	fr: {
		hl: "fr",
		regions: [
			{ gl: "FR", label: "France" },
			{ gl: "CA", label: "Canada" },
			{ gl: "BE", label: "Belgium" },
			{ gl: "CH", label: "Switzerland" }
		]
	},
	de: {
		hl: "de",
		regions: [
			{ gl: "DE", label: "Germany" },
			{ gl: "AT", label: "Austria" },
			{ gl: "CH", label: "Switzerland" }
		]
	},
	es: {
		hl: "es",
		regions: [
			{ gl: "ES", label: "Spain" },
			{ gl: "MX", label: "Mexico" },
			{ gl: "AR", label: "Argentina" },
			{ gl: "CO", label: "Colombia" },
			{ gl: "US", label: "United States" }
		]
	},
	pt: {
		hl: "pt",
		regions: [
			{ gl: "BR", label: "Brazil" },
			{ gl: "PT", label: "Portugal" }
		]
	},
	ru: {
		hl: "ru",
		regions: [
			{ gl: "RU", label: "Russia" },
			{ gl: "UA", label: "Ukraine" },
			{ gl: "KZ", label: "Kazakhstan" }
		]
	},
	pl: { hl: "pl", regions: [{ gl: "PL", label: "Poland" }] },
	it: {
		hl: "it",
		regions: [
			{ gl: "IT", label: "Italy" },
			{ gl: "CH", label: "Switzerland" }
		]
	},
	no: { hl: "no", regions: [{ gl: "NO", label: "Norway" }] },
	cs: { hl: "cs", regions: [{ gl: "CZ", label: "Czechia" }] },
	el: {
		hl: "el",
		regions: [
			{ gl: "GR", label: "Greece" },
			{ gl: "CY", label: "Cyprus" }
		]
	},
	ro: {
		hl: "ro",
		regions: [
			{ gl: "RO", label: "Romania" },
			{ gl: "MD", label: "Moldova" }
		]
	},
	bg: { hl: "bg", regions: [{ gl: "BG", label: "Bulgaria" }] },
	hu: { hl: "hu", regions: [{ gl: "HU", label: "Hungary" }] },
	uk: { hl: "uk", regions: [{ gl: "UA", label: "Ukraine" }] },
	nl: {
		hl: "nl",
		regions: [
			{ gl: "NL", label: "Netherlands" },
			{ gl: "BE", label: "Belgium" }
		]
	},
	sv: { hl: "sv", regions: [{ gl: "SE", label: "Sweden" }] },
	fi: { hl: "fi", regions: [{ gl: "FI", label: "Finland" }] },
	sr: {
		hl: "sr",
		regions: [
			{ gl: "RS", label: "Serbia" },
			{ gl: "BA", label: "Bosnia" }
		]
	},
	sk: { hl: "sk", regions: [{ gl: "SK", label: "Slovakia" }] },
	zh: {
		hl: "zh-TW",
		regions: [
			{ gl: "TW", label: "Taiwan" },
			{ gl: "CN", label: "China" },
			{ gl: "HK", label: "Hong Kong" },
			{ gl: "SG", label: "Singapore" }
		]
	},
	ja: { hl: "ja", regions: [{ gl: "JP", label: "Japan" }] },
	ko: { hl: "ko", regions: [{ gl: "KR", label: "South Korea" }] },
	ar: {
		hl: "ar",
		regions: [
			{ gl: "SA", label: "Saudi Arabia" },
			{ gl: "EG", label: "Egypt" },
			{ gl: "AE", label: "UAE" }
		]
	},
	hi: { hl: "hi", regions: [{ gl: "IN", label: "India" }] },
	pa: { hl: "pa-IN", regions: [{ gl: "IN", label: "India" }] },
	id: { hl: "id", regions: [{ gl: "ID", label: "Indonesia" }] },
	tr: { hl: "tr", regions: [{ gl: "TR", label: "Türkiye" }] },
	th: { hl: "th", regions: [{ gl: "TH", label: "Thailand" }] },
	vi: { hl: "vi", regions: [{ gl: "VN", label: "Vietnam" }] },
	he: { hl: "he", regions: [{ gl: "IL", label: "Israel" }] },
	bn: {
		hl: "bn",
		regions: [
			{ gl: "BD", label: "Bangladesh" },
			{ gl: "IN", label: "India" }
		]
	},
	ta: { hl: "ta", regions: [{ gl: "IN", label: "India" }] },
	ms: { hl: "ms-MY", regions: [{ gl: "MY", label: "Malaysia" }] },
	// Fallback editions (verified redirect targets above): no
	// in-language edition exists, so English carries the headlines.
	da: { hl: "en-US", regions: [{ gl: "US", label: "U.S." }], fallback: true },
	hy: { hl: "en-US", regions: [{ gl: "US", label: "U.S." }], fallback: true },
	fa: { hl: "en-US", regions: [{ gl: "US", label: "U.S." }], fallback: true },
	is: { hl: "en-US", regions: [{ gl: "US", label: "U.S." }], fallback: true },
	yue: { hl: "en-US", regions: [{ gl: "US", label: "U.S." }], fallback: true },
	la: { hl: "en-US", regions: [{ gl: "US", label: "U.S." }], fallback: true },
	grc: { hl: "en-US", regions: [{ gl: "US", label: "U.S." }], fallback: true },
	non: { hl: "en-US", regions: [{ gl: "US", label: "U.S." }], fallback: true },
	sux: { hl: "en-US", regions: [{ gl: "US", label: "U.S." }], fallback: true },
	akk: { hl: "en-US", regions: [{ gl: "US", label: "U.S." }], fallback: true },
	lzh: { hl: "en-US", regions: [{ gl: "US", label: "U.S." }], fallback: true },
	hbo: { hl: "en-US", regions: [{ gl: "US", label: "U.S." }], fallback: true },
	ur: {
		hl: "en-PK",
		regions: [{ gl: "PK", label: "Pakistan" }],
		fallback: true
	},
	tl: {
		hl: "en-PH",
		regions: [{ gl: "PH", label: "Philippines" }],
		fallback: true
	},
	am: {
		hl: "en-ET",
		regions: [{ gl: "ET", label: "Ethiopia" }],
		fallback: true
	},
	sw: { hl: "en-KE", regions: [{ gl: "KE", label: "Kenya" }], fallback: true },
	sa: { hl: "en-IN", regions: [{ gl: "IN", label: "India" }], fallback: true },
	ang: {
		hl: "en-GB",
		regions: [{ gl: "GB", label: "Britain" }],
		fallback: true
	}
};

/** True when the language reads a fallback English edition. */
export function isNewsFallback(code: string): boolean {
	return NEWS_FEEDS[code]?.fallback === true;
}

/** Editions for a language, default first; null when unsupported. */
/** A Google edition as a merge target (single-sourced URL shape). */
const editionTarget = (
	hl: string,
	gl: string
): { url: string; lang: string } => ({
	url: feedUrl(hl, gl),
	lang: hl.split("-")[0]!
});

/**
 * World headlines in the learner's language, derived for every
 * feed, ordered Global, U.S., Canada, Europe, U.K.,
 * Australia, Latin America, Asia: Global mixes the BBC and Al Jazeera
 * world desks (Google has no true global edition, and these link
 * straight to articles — no redirect decoding); Europe mixes the
 * French, German, Spanish, Italian, and Russian editions, Asia
 * the Indian (English), Japanese, Korean, and mainland Chinese
 * ones, Latin America the Mexican, Brazilian, and Argentine ones
 * (each minus the learner's own feed when it is one of the mix —
 * the home chips cover that); the rest read their country's
 * English edition. World chips show `icon`, home chips their
 * country's flag (`regionFlag`). Appended after the native regions, skipping any `gl`
 * the feed already carries natively (es-US, ang-GB, fr-CA —
 * every other `hl`+US request redirects home).
 */
const WORLD_REGIONS: NewsRegion[] = [
	{
		gl: "GBL",
		label: "Global",
		translate: true,
		icon: "🌐",
		merge: [
			{ url: "https://feeds.bbci.co.uk/news/world/rss.xml", source: "BBC" },
			{ url: "https://www.aljazeera.com/xml/rss/all.xml", source: "Al Jazeera" }
		]
	},
	{ gl: "US", label: "U.S.", hl: "en-US", translate: true, icon: "🇺🇸" },
	{ gl: "CA", label: "Canada", hl: "en-CA", translate: true, icon: "🇨🇦" },
	{
		gl: "EUR",
		label: "Europe",
		translate: true,
		icon: "🇪🇺",
		merge: [
			editionTarget("fr", "FR"),
			editionTarget("de", "DE"),
			editionTarget("es", "ES"),
			editionTarget("it", "IT"),
			editionTarget("ru", "RU")
		]
	},
	{ gl: "GB", label: "U.K.", hl: "en-GB", translate: true, icon: "🇬🇧" },
	{ gl: "AU", label: "Australia", hl: "en-AU", translate: true, icon: "🇦🇺" },
	{
		gl: "LAT",
		label: "Latin America",
		translate: true,
		icon: "🌎",
		merge: [
			editionTarget("es-MX", "MX"),
			editionTarget("pt-BR", "BR"),
			editionTarget("es-AR", "AR")
		]
	},
	{
		gl: "ASI",
		label: "Asia",
		translate: true,
		icon: "🌏",
		merge: [
			editionTarget("en-IN", "IN"),
			editionTarget("ja", "JP"),
			editionTarget("ko", "KR"),
			editionTarget("zh-CN", "CN")
		]
	}
];

/**
 * Native-desk overrides for world regions, by learner language
 * then `gl`: where a world service publishes a live feed in the
 * learner's language, the chip reads it instead of the
 * translated English feed (native phrasing beats machine
 * translation; feed images ride along). Every URL verified
 * live with items and thumbnails.
 */
const NATIVE_REGIONS: Record<string, Record<string, NewsRegion>> = {
	fr: {
		US: {
			gl: "US",
			label: "U.S.",
			icon: "🇺🇸",
			merge: [
				{
					url: "https://www.france24.com/fr/am%C3%A9riques/rss",
					source: "France 24"
				},
				{ url: "https://www.rfi.fr/fr/am%C3%A9riques/rss", source: "RFI" }
			]
		},
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [
				{ url: "https://www.france24.com/fr/rss", source: "France 24" },
				{ url: "https://www.rfi.fr/fr/rss", source: "RFI" }
			]
		},
		EUR: {
			gl: "EUR",
			label: "Europe",
			icon: "🇪🇺",
			merge: [
				{ url: "https://www.france24.com/fr/europe/rss", source: "France 24" },
				{ url: "https://www.rfi.fr/fr/europe/rss", source: "RFI" }
			]
		},
		GB: {
			gl: "GB",
			label: "U.K.",
			icon: "🇬🇧",
			merge: [
				{
					url: "https://www.france24.com/fr/tag/royaume-uni/rss",
					source: "France 24"
				},
				{ url: "https://www.rfi.fr/fr/tag/royaume-uni/rss", source: "RFI" }
			]
		},
		AU: {
			gl: "AU",
			label: "Australia",
			icon: "🇦🇺",
			merge: [
				{
					url: "https://www.france24.com/fr/tag/australie/rss",
					source: "France 24"
				},
				{ url: "https://www.rfi.fr/fr/tag/australie/rss", source: "RFI" }
			]
		},
		LAT: {
			gl: "LAT",
			label: "Latin America",
			icon: "🌎",
			merge: [
				{
					url: "https://www.france24.com/fr/tag/am%C3%A9rique-latine/rss",
					source: "France 24"
				}
			]
		},
		ASI: {
			gl: "ASI",
			label: "Asia",
			icon: "🌏",
			merge: [
				{
					url: "https://www.france24.com/fr/asie-pacifique/rss",
					source: "France 24"
				}
			]
		}
	},
	es: {
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [
				{ url: "https://feeds.bbci.co.uk/mundo/rss.xml", source: "BBC Mundo" },
				{ url: "https://www.france24.com/es/rss", source: "France 24" }
			]
		},
		LAT: {
			gl: "LAT",
			label: "Latin America",
			icon: "🌎",
			merge: [
				{
					url: "https://www.france24.com/es/am%C3%A9rica-latina/rss",
					source: "France 24"
				}
			]
		},
		EUR: {
			gl: "EUR",
			label: "Europe",
			icon: "🇪🇺",
			merge: [
				{ url: "https://www.france24.com/es/europa/rss", source: "France 24" },
				{ url: "https://www.rfi.fr/es/europa/rss", source: "RFI" }
			]
		},
		GB: {
			gl: "GB",
			label: "U.K.",
			icon: "🇬🇧",
			merge: [
				{
					url: "https://www.france24.com/es/tag/reino-unido/rss",
					source: "France 24"
				},
				{ url: "https://www.rfi.fr/es/tag/reino-unido/rss", source: "RFI" }
			]
		},
		AU: {
			gl: "AU",
			label: "Australia",
			icon: "🇦🇺",
			merge: [
				{
					url: "https://www.france24.com/es/tag/australia/rss",
					source: "France 24"
				},
				{ url: "https://www.rfi.fr/es/tag/australia/rss", source: "RFI" }
			]
		},
		CA: {
			gl: "CA",
			label: "Canada",
			icon: "🇨🇦",
			merge: [
				{
					url: "https://www.france24.com/es/tag/canad%C3%A1/rss",
					source: "France 24"
				}
			]
		},
		ASI: {
			gl: "ASI",
			label: "Asia",
			icon: "🌏",
			merge: [
				{ url: "https://www.france24.com/es/tag/asia/rss", source: "France 24" }
			]
		}
	},
	ar: {
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [
				{
					url: "https://feeds.bbci.co.uk/arabic/rss.xml",
					source: "BBC Arabic"
				},
				{ url: "https://www.france24.com/ar/rss", source: "France 24" }
			]
		},
		EUR: {
			gl: "EUR",
			label: "Europe",
			icon: "🇪🇺",
			merge: [
				{
					url: "https://www.france24.com/ar/%D8%A3%D9%88%D8%B1%D9%88%D8%A8%D8%A7/rss",
					source: "France 24"
				}
			]
		},
		ASI: {
			gl: "ASI",
			label: "Asia",
			icon: "🌏",
			merge: [
				{
					url: "https://www.france24.com/ar/%D8%A2%D8%B3%D9%8A%D8%A7/rss",
					source: "France 24"
				}
			]
		}
	},
	ru: {
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [
				{
					url: "https://feeds.bbci.co.uk/russian/rss.xml",
					source: "BBC Russian"
				},
				{ url: "https://www.rfi.fr/ru/rss", source: "RFI" }
			]
		},
		US: {
			gl: "US",
			label: "U.S.",
			icon: "🇺🇸",
			merge: [
				{
					url: "https://www.golosameriki.com/api/zjj_rl-vomx-tpeb_to",
					source: "VOA"
				}
			]
		},
		GB: {
			gl: "GB",
			label: "U.K.",
			icon: "🇬🇧",
			merge: [
				{
					url: "https://www.rfi.fr/ru/%D1%82%D0%B5%D0%B3/%D0%B2%D0%B5%D0%BB%D0%B8%D0%BA%D0%BE%D0%B1%D1%80%D0%B8%D1%82%D0%B0%D0%BD%D0%B8%D1%8F/rss",
					source: "RFI"
				}
			]
		},
		AU: {
			gl: "AU",
			label: "Australia",
			icon: "🇦🇺",
			merge: [
				{
					url: "https://www.rfi.fr/ru/%D1%82%D0%B5%D0%B3/%D0%B0%D0%B2%D1%81%D1%82%D1%80%D0%B0%D0%BB%D0%B8%D1%8F/rss",
					source: "RFI"
				}
			]
		},
		EUR: {
			gl: "EUR",
			label: "Europe",
			icon: "🇪🇺",
			merge: [
				{
					url: "https://www.rfi.fr/ru/%D1%82%D0%B5%D0%B3/%D0%B5%D0%B2%D1%80%D0%BE%D0%BF%D0%B0/rss",
					source: "RFI"
				}
			]
		},
		CA: {
			gl: "CA",
			label: "Canada",
			icon: "🇨🇦",
			merge: [
				{
					url: "https://www.rfi.fr/ru/%D1%82%D0%B5%D0%B3/%D0%BA%D0%B0%D0%BD%D0%B0%D0%B4%D0%B0/rss",
					source: "RFI"
				}
			]
		}
	},
	fa: {
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [
				{
					url: "https://feeds.bbci.co.uk/persian/rss.xml",
					source: "BBC Persian"
				},
				{ url: "https://www.rfi.fr/fa/rss", source: "RFI" }
			]
		},
		US: {
			gl: "US",
			label: "U.S.",
			icon: "🇺🇸",
			merge: [{ url: "https://ir.voanews.com/api/", source: "VOA" }]
		},
		GB: {
			gl: "GB",
			label: "U.K.",
			icon: "🇬🇧",
			merge: [
				{
					url: "https://www.rfi.fr/fa/%DA%AF%D8%B1%D9%88%D9%87-%D9%88%D8%A7%DA%98%D9%87/%D8%A8%D8%B1%DB%8C%D8%AA%D8%A7%D9%86%DB%8C%D8%A7/rss",
					source: "RFI"
				}
			]
		},
		EUR: {
			gl: "EUR",
			label: "Europe",
			icon: "🇪🇺",
			merge: [
				{
					url: "https://www.rfi.fr/fa/%DA%AF%D8%B1%D9%88%D9%87-%D9%88%D8%A7%DA%98%D9%87/%D8%A7%D8%B1%D9%88%D9%BE%D8%A7/rss",
					source: "RFI"
				}
			]
		},
		AU: {
			gl: "AU",
			label: "Australia",
			icon: "🇦🇺",
			merge: [
				{
					url: "https://www.rfi.fr/fa/%DA%AF%D8%B1%D9%88%D9%87-%D9%88%D8%A7%DA%98%D9%87/%D8%A7%D8%B3%D8%AA%D8%B1%D8%A7%D9%84%DB%8C%D8%A7/rss",
					source: "RFI"
				}
			]
		},
		CA: {
			gl: "CA",
			label: "Canada",
			icon: "🇨🇦",
			merge: [
				{
					url: "https://www.rfi.fr/fa/%DA%AF%D8%B1%D9%88%D9%87-%D9%88%D8%A7%DA%98%D9%87/%DA%A9%D8%A7%D9%86%D8%A7%D8%AF%D8%A7/rss",
					source: "RFI"
				}
			]
		},
		ASI: {
			gl: "ASI",
			label: "Asia",
			icon: "🌏",
			merge: [
				{
					url: "https://www.rfi.fr/fa/%DA%AF%D8%B1%D9%88%D9%87-%D9%88%D8%A7%DA%98%D9%87/%D8%A2%D8%B3%DB%8C%D8%A7/rss",
					source: "RFI"
				}
			]
		},
		LAT: {
			gl: "LAT",
			label: "Latin America",
			icon: "🌎",
			merge: [
				{
					url: "https://www.rfi.fr/fa/%DA%AF%D8%B1%D9%88%D9%87-%D9%88%D8%A7%DA%98%D9%87/%D8%A2%D9%85%D8%B1%DB%8C%DA%A9%D8%A7%DB%8C-%D9%84%D8%A7%D8%AA%DB%8C%D9%86/rss",
					source: "RFI"
				}
			]
		}
	},
	vi: {
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [
				{
					url: "https://feeds.bbci.co.uk/vietnamese/rss.xml",
					source: "BBC Vietnamese"
				},
				{ url: "https://www.rfi.fr/vi/rss", source: "RFI" }
			]
		},
		US: {
			gl: "US",
			label: "U.S.",
			icon: "🇺🇸",
			merge: [
				{
					url: "https://www.voatiengviet.com/api/zruyyl-vomx-tpeoiut",
					source: "VOA"
				},
				{
					url: "https://www.rfi.fr/vi/t%E1%BB%AB-kh%C3%B3a/m%E1%BB%B9/rss",
					source: "RFI"
				}
			]
		},
		EUR: {
			gl: "EUR",
			label: "Europe",
			icon: "🇪🇺",
			merge: [
				{
					url: "https://www.rfi.fr/vi/t%E1%BB%AB-kh%C3%B3a/ch%C3%A2u-%C3%A2u/rss",
					source: "RFI"
				}
			]
		},
		AU: {
			gl: "AU",
			label: "Australia",
			icon: "🇦🇺",
			merge: [
				{
					url: "https://www.rfi.fr/vi/t%E1%BB%AB-kh%C3%B3a/%C3%BAc/rss",
					source: "RFI"
				}
			]
		},
		CA: {
			gl: "CA",
			label: "Canada",
			icon: "🇨🇦",
			merge: [
				{
					url: "https://www.rfi.fr/vi/t%E1%BB%AB-kh%C3%B3a/canada/rss",
					source: "RFI"
				}
			]
		}
	},
	sw: {
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [
				{
					url: "https://feeds.bbci.co.uk/swahili/rss.xml",
					source: "BBC Swahili"
				},
				{ url: "https://www.rfi.fr/sw/rss", source: "RFI" }
			]
		},
		US: {
			gl: "US",
			label: "U.S.",
			icon: "🇺🇸",
			merge: [{ url: "https://www.rfi.fr/sw/lebo/marekani/rss", source: "RFI" }]
		},
		GB: {
			gl: "GB",
			label: "U.K.",
			icon: "🇬🇧",
			merge: [
				{ url: "https://www.rfi.fr/sw/lebo/uingereza/rss", source: "RFI" }
			]
		},
		EUR: {
			gl: "EUR",
			label: "Europe",
			icon: "🇪🇺",
			merge: [{ url: "https://www.rfi.fr/sw/lebo/ulaya/rss", source: "RFI" }]
		},
		AU: {
			gl: "AU",
			label: "Australia",
			icon: "🇦🇺",
			merge: [
				{ url: "https://www.rfi.fr/sw/lebo/australia/rss", source: "RFI" }
			]
		},
		CA: {
			gl: "CA",
			label: "Canada",
			icon: "🇨🇦",
			merge: [{ url: "https://www.rfi.fr/sw/lebo/canada/rss", source: "RFI" }]
		}
	},
	ur: {
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [
				{ url: "https://feeds.bbci.co.uk/urdu/rss.xml", source: "BBC Urdu" }
			]
		}
	},
	hi: {
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [
				{ url: "https://feeds.bbci.co.uk/hindi/rss.xml", source: "BBC Hindi" }
			]
		}
	},
	id: {
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [
				{
					url: "https://feeds.bbci.co.uk/indonesia/rss.xml",
					source: "BBC Indonesia"
				}
			]
		},
		US: {
			gl: "US",
			label: "U.S.",
			icon: "🇺🇸",
			merge: [
				{
					url: "https://www.voaindonesia.com/api/z_qroml-vomx-tpevuoom",
					source: "VOA"
				}
			]
		}
	},
	uk: {
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [
				{
					url: "https://feeds.bbci.co.uk/ukrainian/rss.xml",
					source: "BBC Ukrainian"
				}
			]
		}
	},
	bn: {
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [
				{
					url: "https://feeds.bbci.co.uk/bengali/rss.xml",
					source: "BBC Bengali"
				}
			]
		}
	},
	pa: {
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [
				{
					url: "https://feeds.bbci.co.uk/punjabi/rss.xml",
					source: "BBC Punjabi"
				}
			]
		}
	},
	ta: {
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [
				{ url: "https://feeds.bbci.co.uk/tamil/rss.xml", source: "BBC Tamil" }
			]
		}
	},
	th: {
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [
				{ url: "https://feeds.bbci.co.uk/thai/rss.xml", source: "BBC Thai" }
			]
		},
		US: {
			gl: "US",
			label: "U.S.",
			icon: "🇺🇸",
			merge: [
				{
					url: "https://www.voathai.com/api/zgkyvl-vomx-tpe-put",
					source: "VOA"
				}
			]
		}
	},
	pt: {
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [
				{
					url: "https://feeds.bbci.co.uk/portuguese/rss.xml",
					source: "BBC Brasil"
				},
				{ url: "https://www.rfi.fr/br/rss", source: "RFI Brasil" }
			]
		},
		US: {
			gl: "US",
			label: "U.S.",
			icon: "🇺🇸",
			merge: [{ url: "https://www.rfi.fr/br/am%C3%A9ricas/rss", source: "RFI" }]
		},
		EUR: {
			gl: "EUR",
			label: "Europe",
			icon: "🇪🇺",
			merge: [{ url: "https://www.rfi.fr/br/europa/rss", source: "RFI" }]
		},
		GB: {
			gl: "GB",
			label: "U.K.",
			icon: "🇬🇧",
			merge: [
				{ url: "https://www.rfi.fr/br/tag/reino-unido/rss", source: "RFI" }
			]
		},
		AU: {
			gl: "AU",
			label: "Australia",
			icon: "🇦🇺",
			merge: [
				{ url: "https://www.rfi.fr/br/tag/austr%C3%A1lia/rss", source: "RFI" }
			]
		},
		LAT: {
			gl: "LAT",
			label: "Latin America",
			icon: "🌎",
			merge: [
				{
					url: "https://www.rfi.fr/br/tag/am%C3%A9rica-latina/rss",
					source: "RFI"
				}
			]
		},
		ASI: {
			gl: "ASI",
			label: "Asia",
			icon: "🌏",
			merge: [{ url: "https://www.rfi.fr/br/tag/%C3%A1sia/rss", source: "RFI" }]
		},
		CA: {
			gl: "CA",
			label: "Canada",
			icon: "🇨🇦",
			merge: [
				{ url: "https://www.rfi.fr/br/tag/canad%C3%A1/rss", source: "RFI" }
			]
		}
	},
	de: {
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [
				{
					url: "https://www.tagesschau.de/infoservices/alle-meldungen-100~rss2.xml",
					source: "tagesschau"
				}
			]
		}
	},
	zh: {
		// Google has no Chinese Singapore edition (zh + SG redirects to
		// English), so the chip reads the Chinese papers' Singapore
		// desks through a Google News search pinned to a zh-Hans edition.
		SG: {
			gl: "SG",
			label: "Singapore",
			merge: [
				{
					url: "https://news.google.com/rss/search?q=site:zaobao.com.sg/news/singapore+when:3d&hl=zh-CN&gl=CN&ceid=CN:zh-Hans",
					source: "联合早报"
				},
				{
					url: "https://news.google.com/rss/search?q=site:8world.com/singapore+when:3d&hl=zh-CN&gl=CN&ceid=CN:zh-Hans",
					source: "8world"
				}
			]
		},
		US: {
			gl: "US",
			label: "U.S.",
			icon: "🇺🇸",
			merge: [
				{ url: "https://www.rfi.fr/cn/%E7%BE%8E%E6%B4%B2/rss", source: "RFI" }
			]
		},
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [{ url: "https://www.rfi.fr/cn/rss", source: "RFI" }]
		},
		ASI: {
			gl: "ASI",
			label: "Asia",
			icon: "🌏",
			merge: [
				{ url: "https://www.rfi.fr/cn/%E4%BA%9A%E6%B4%B2/rss", source: "RFI" }
			]
		},
		GB: {
			gl: "GB",
			label: "U.K.",
			icon: "🇬🇧",
			merge: [
				{
					url: "https://www.rfi.fr/cn/%E5%85%B3%E9%94%AE%E8%AF%8D/%E8%8B%B1%E5%9B%BD/rss",
					source: "RFI"
				}
			]
		},
		AU: {
			gl: "AU",
			label: "Australia",
			icon: "🇦🇺",
			merge: [
				{
					url: "https://www.rfi.fr/cn/%E5%85%B3%E9%94%AE%E8%AF%8D/%E6%BE%B3%E5%A4%A7%E5%88%A9%E4%BA%9A/rss",
					source: "RFI"
				}
			]
		},
		EUR: {
			gl: "EUR",
			label: "Europe",
			icon: "🇪🇺",
			merge: [
				{
					url: "https://www.rfi.fr/cn/%E5%85%B3%E9%94%AE%E8%AF%8D/%E6%AC%A7%E6%B4%B2/rss",
					source: "RFI"
				}
			]
		},
		LAT: {
			gl: "LAT",
			label: "Latin America",
			icon: "🌎",
			merge: [
				{
					url: "https://www.rfi.fr/cn/%E5%85%B3%E9%94%AE%E8%AF%8D/%E6%8B%89%E4%B8%81%E7%BE%8E%E6%B4%B2/rss",
					source: "RFI"
				}
			]
		},
		CA: {
			gl: "CA",
			label: "Canada",
			icon: "🇨🇦",
			merge: [
				{
					url: "https://www.rfi.fr/cn/%E5%85%B3%E9%94%AE%E8%AF%8D/%E5%8A%A0%E6%8B%BF%E5%A4%A7/rss",
					source: "RFI"
				}
			]
		}
	},
	ja: {
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [
				{ url: "https://www3.nhk.or.jp/rss/news/cat6.xml", source: "NHK" },
				{
					url: "https://feeds.bbci.co.uk/japanese/rss.xml",
					source: "BBC Japanese"
				}
			]
		}
	},
	ko: {
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [
				{
					url: "https://www.yna.co.kr/rss/international.xml",
					source: "Yonhap"
				},
				{ url: "https://feeds.bbci.co.uk/korean/rss.xml", source: "BBC Korean" }
			]
		},
		US: {
			gl: "US",
			label: "U.S.",
			icon: "🇺🇸",
			merge: [
				{
					url: "https://www.voakorea.com/api/zkboq_l-vomx-tpejvmqv",
					source: "VOA"
				}
			]
		}
	},
	am: {
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [
				{
					url: "https://feeds.bbci.co.uk/amharic/rss.xml",
					source: "BBC Amharic"
				}
			]
		},
		US: {
			gl: "US",
			label: "U.S.",
			icon: "🇺🇸",
			merge: [
				{
					url: "https://amharic.voanews.com/api/zqbjqpl-vomx-tpeivro_",
					source: "VOA"
				}
			]
		}
	},
	tr: {
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [{ url: "https://www.voaturkce.com/api/", source: "VOA" }]
		}
	},
	it: {
		EUR: {
			gl: "EUR",
			label: "Europe",
			icon: "🇪🇺",
			merge: [{ url: "https://it.euronews.com/rss", source: "Euronews" }]
		},
		GBL: {
			gl: "GBL",
			label: "Global",
			icon: "🌐",
			merge: [
				{
					url: "https://www.ansa.it/sito/notizie/mondo/mondo_rss.xml",
					source: "ANSA"
				}
			]
		}
	}
};

/** A region's chip face: a world desk's `icon`, else its country's
flag from the two-letter `gl` (the label when `gl` is no country). */
export function regionFlag(region: NewsRegion): string {
	if (region.icon) return region.icon;
	if (!/^[A-Z]{2}$/.test(region.gl)) return region.label;
	return String.fromCodePoint(
		...[...region.gl].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)
	);
}

export function newsRegionsFor(code: string): NewsRegion[] | null {
	const feed = NEWS_FEEDS[code];
	if (!feed) return null;
	const have = new Set(feed.regions.map((r) => r.gl));
	return [
		// Fallback editions read English, so their headlines always
		// translate into the learner's language (never English) —
		// unless a native desk stands in for the home region.
		...feed.regions.map((r) => {
			const native = NATIVE_REGIONS[code]?.[r.gl];
			if (native) return native;
			return feed.fallback ? { ...r, translate: true as const } : r;
		}),
		...WORLD_REGIONS.filter((r) => !have.has(r.gl)).map((r) => {
			const region = NATIVE_REGIONS[code]?.[r.gl] ?? r;
			return region.merge
				? { ...region, merge: region.merge.filter((t) => t.lang !== code) }
				: region;
		})
	];
}

/** Raw Top Stories URL for one edition. */
function feedUrl(hl: string, gl: string): string {
	return `https://news.google.com/rss?hl=${hl}&gl=${gl}&ceid=${gl}:${hl}`;
}

/**
 * Google News RSS URL for a language + region. Null when the pair
 * is unknown (unsupported language, or a `gl` outside its list —
 * never let callers invent editions), or when the region is a
 * merge with no single URL (Global, Latin America, Europe,
 * Asia — the loader fans out).
 */
export function newsRssUrl(code: string, gl: string): string | null {
	const feed = NEWS_FEEDS[code];
	const region = newsRegionsFor(code)?.find((r) => r.gl === gl);
	if (!feed || !region || region.merge) return null;
	return feedUrl(region.hl ?? feed.hl, gl);
}

/** One story card: headline, outlet, link, snippet, image. */
export interface NewsStory {
	title: string;
	source: string;
	link: string;
	snippet: string;
	image?: string;
	/** A translated desk's headline still in its own language: it
	 * translates when its card scrolls into view. */
	pending?: true;
}

/** Tags out of feed descriptions (Google wraps links in HTML). Pure. */
export function stripTags(text: string): string {
	return text
		.replace(/<[^>]*>/g, " ")
		.replace(/&nbsp;/g, " ")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;|&apos;/g, "'")
		.replace(/\s+/g, " ")
		.trim();
}

/**
 * A feed item into a story card. Google titles read
 * "Headline - Outlet": the last dash segment is the outlet when
 * short, else the whole title stands sourceless. Linkless items
 * drop (a card that can't launch is a dead end). Pure.
 */
export function shapeStory(item: FeedItem): NewsStory | null {
	if (!item.link) return null;
	const title = item.title.trim();
	if (!title) return null;
	const dash = title.lastIndexOf(" - ");
	const tail = dash >= 0 ? title.slice(dash + 3).trim() : "";
	const source = tail && tail.length <= 48 ? tail : "";
	const image = (item.image ?? "").trim();
	return {
		title: source ? title.slice(0, dash).trim() : title,
		source,
		link: item.link.trim(),
		snippet: stripTags(item.description ?? "").trim(),
		...(image ? { image } : {})
	};
}

/**
 * Outlets that never open, matched against the normalized story
 * source (the only list-time signal — links decode lazily). NZZ
 * serves a teaser plus a paywall barrier to reader fetches
 * (verified 2026-10-02: ~140 static chars, the rest behind
 * `paywall_container`), so its cards always dead-end on "That
 * story wouldn't open" — they read as missing instead. One line
 * per outlet; WAF-walled-but-readable desks (Les Echos, Le Monde
 * free articles via the reader leg) stay listed on purpose.
 */
const UNOPENABLE_OUTLETS = ["nzz", "neue zurcher zeitung"];

/** True when a story source can never open (paywalled shut). Pure. */
export function isUnopenableOutlet(source: string): boolean {
	const norm = source
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/[^a-z0-9]+/g, " ")
		.trim();
	if (!norm) return false;
	// Whole-word hits only ("nzz" must not catch a hypothetical
	// "anzz-ledger"); multi-word outlets match as a phrase.
	return UNOPENABLE_OUTLETS.some(
		(outlet) =>
			norm === outlet ||
			norm.startsWith(`${outlet} `) ||
			norm.endsWith(` ${outlet}`) ||
			norm.includes(` ${outlet} `)
	);
}

/**
 * Stories out of raw feed markup (transport stays with the caller).
 * Never throws: malformed feeds yield no cards, not an error.
 * Unopenable outlets never take a card (see isUnopenableOutlet).
 */
export function newsStoriesFromXml(markup: string): NewsStory[] {
	let items: FeedItem[];
	try {
		items = parseFeedItems(markup);
	} catch {
		return [];
	}
	const stories: NewsStory[] = [];
	for (const item of items) {
		const story = shapeStory(item);
		if (!story || isUnopenableOutlet(story.source)) continue;
		stories.push(story);
	}
	return stories;
}

/** Session kind: 🗣️ conversation or 📰 summary. */
export type NewsKind = "talk" | "read";

/** News panel fetch state. */
export type NewsStatus =
	| "loading"
	| "translating"
	| "ready"
	| "error"
	| "unsupported"
	| "needs-shell"
	| "needs-login";

/** Everything the news panel renders (page-owned). */
export interface NewsPanelState {
	code: string;
	langName: string;
	regions: NewsRegion[];
	region: string;
	status: NewsStatus;
	stories: NewsStory[];
	error: string;
	/** True when the headlines come from an English fallback edition. */
	fallback: boolean;
}

/**
 * The story a learner picked: it sits in the chat as an article
 * card while the session choices (level, length, talk or read)
 * show under it. The article body fetches as soon as it lands, so
 * starting rarely waits.
 */
export interface NewsStaged {
	link: string;
	kind: NewsKind;
	level: CefrLevel;
	size: SummarySize;
	article: "loading" | "ready" | "error";
	/** Failure copy when `article` is "error". */
	error: string;
}

export { CEFR_LEVELS, type CefrLevel } from "./cefr";

/** Session lengths (target words guide the model, not a hard cap):
`words` for a summary, `talkWords` for a conversation's opener. */
export type SummarySize = "short" | "medium" | "long";

export const SUMMARY_SIZES: Array<{
	size: SummarySize;
	label: string;
	words: number;
	talkWords: number;
}> = [
	{ size: "short", label: "Short", words: 80, talkWords: 120 },
	{ size: "medium", label: "Medium", words: 200, talkWords: 250 },
	{ size: "long", label: "Long", words: 450, talkWords: 450 }
];

/** Target words for a session of this kind and length. */
export function sessionWords(kind: NewsKind, size: SummarySize): number {
	const row = SUMMARY_SIZES.find((s) => s.size === size) ?? SUMMARY_SIZES[1]!;
	return kind === "talk" ? row.talkWords : row.words;
}

/**
 * Visible session opener for a summary: one short instruction plus
 * the outlet line. The article itself rides as a pasted-text
 * attachment (spliced at send, folded back to a tag after), so the
 * chat shows this line — never a wall of article.
 */
export function newsSummaryInstruction(
	story: NewsStory,
	size: SummarySize,
	level: CefrLevel,
	langName: string
): string {
	const words = SUMMARY_SIZES.find((s) => s.size === size)?.words ?? 200;
	const tag = CEFR_LEVELS.find((l) => l.level === level)?.tag ?? "";
	const byline = story.source ? ` (${story.source})` : "";
	return (
		`📰 "${story.title}"${byline}\n` +
		`Summarize the pasted article in ${langName} at CEFR ${level} (${tag}), ` +
		`about ${words} words. Start with the summary itself: no intro line ` +
		`saying what it is.`
	);
}

/**
 * Visible session opener for a conversation: two named locals open
 * a substantial discussion of the story at the learner's level —
 * analysis over retelling — then go quiet as a pair; once the
 * learner barges in, one voice answers and corrects. Teaching
 * lives in the corrections only, never in unprompted lectures.
 * Same attachment ride as summaries.
 */
export function newsConversationInstruction(
	story: NewsStory,
	level: CefrLevel,
	langName: string,
	size: SummarySize = "medium"
): string {
	const tag = CEFR_LEVELS.find((l) => l.level === level)?.tag ?? "";
	const byline = story.source ? ` (${story.source})` : "";
	return (
		`🗣️ "${story.title}"${byline}\n` +
		`Two named locals open a substantial discussion of the pasted article in ${langName} ` +
		`at CEFR ${level} (${tag}): reactions, background, and analysis — why it matters, ` +
		`what follows — never a retelling. The opener runs about ${sessionWords("talk", size)} ` +
		`words. Varied structures and connectors, spoken texture, ` +
		`key vocabulary reused across turns. End the opener mid-thread: nothing concluded, ` +
		`nobody addressing me. Once I join, one voice answers; when I write in ${langName}, ` +
		`briefly correct my mistakes and continue. Never explain grammar or words unless I ` +
		`ask. Stay in ${langName}.`
	);
}

/** Article fetch failures, machine-readable for the notice copy. */
export class NewsArticleError extends Error {
	readonly code: "unreachable" | "unreadable";
	constructor(code: "unreachable" | "unreadable") {
		super(code);
		this.code = code;
	}
}

/** Shortest usable article body; consent walls and stubs fall below. */
export const MIN_ARTICLE_CHARS = 400;
/** Article text kept for the model (context-friendly head). */
export const MAX_ARTICLE_CHARS = 12000;

/** Jina Reader fetch of a URL (clean markdown, no outlet clutter). */
export function jinaUrl(url: string): string {
	return `https://r.jina.ai/${url}`;
}

/** Publisher-supplied pictures, in preference order. Keep the article's
 * lead figure as a backup for blocked or expired sharing images. */
function articleImages(doc: Document, baseUrl: string): string[] {
	const images = new Set<string>();
	function add(raw: string | null): void {
		if (!raw?.trim()) return;
		try {
			const url = new URL(raw, baseUrl);
			if (url.protocol === "https:" || url.protocol === "http:")
				images.add(url.href);
		} catch {
			// A malformed candidate needn't hide the next one.
		}
	}
	for (const key of [
		"og:image",
		"og:image:secure_url",
		"og:image:url",
		"twitter:image",
		"twitter:image:src"
	]) {
		for (const meta of doc.querySelectorAll(
			`meta[property="${key}" i], meta[name="${key}" i]`
		))
			add(meta.getAttribute("content"));
	}
	add(doc.querySelector('link[rel="image_src"]')?.getAttribute("href") ?? null);
	const scope = doc.querySelector("article") ?? doc.querySelector("main");
	const lead = scope?.querySelector("figure img, img[itemprop=image]");
	if (lead && !lead.closest(ARTICLE_DROP)) {
		for (const attr of ["data-src", "data-original", "src"]) {
			const src = lead.getAttribute(attr);
			if (
				src &&
				!CHROME_IMAGE_HINTS.some((hint) => src.toLowerCase().includes(hint))
			)
				add(src);
		}
	}
	return [...images];
}

export function articleImageFromHtml(
	html: string,
	baseUrl: string
): string | null {
	try {
		return (
			articleImages(
				new DOMParser().parseFromString(html, "text/html"),
				baseUrl
			)[0] ?? null
		);
	} catch {
		return null;
	}
}

const CHROME_IMAGE_HINTS = [
	"logo",
	"icon",
	"avatar",
	"sprite",
	"pixel",
	"spacer",
	"transparent",
	"placeholder",
	"tracking",
	"badge",
	"favicon"
];

/**
 * First content image out of reader markdown, skipping chrome
 * (logos, icons, pixels) by alt and URL. Pure.
 */
export function contentImageFromMarkdown(markdown: string): string | null {
	const pattern = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(markdown)) !== null) {
		const alt = (match[1] ?? "").toLowerCase();
		const url = match[2] ?? "";
		if (!url) continue;
		const hay = `${alt} ${url.toLowerCase()}`;
		if (CHROME_IMAGE_HINTS.some((hint) => hay.includes(hint))) continue;
		return url;
	}
	return null;
}

/**
 * Serializes reader calls `spacingMs` apart (the keyless quota is
 * 20/min — parallel workers would burn it in one region open).
 * Clock and sleep inject for tests. Pure-ish: one chain per gate.
 */
export function createRateGate(
	spacingMs: number,
	now: () => number = () => Date.now(),
	sleep: (ms: number) => Promise<void> = (ms) =>
		new Promise((r) => setTimeout(r, ms))
): () => Promise<void> {
	let ready: Promise<void> = Promise.resolve();
	let last = -spacingMs;
	return (): Promise<void> => {
		const wait = ready.then(async () => {
			const gap = now() - last;
			if (gap < spacingMs) await sleep(spacingMs - gap);
			last = now();
		});
		ready = wait.catch(() => {});
		return wait;
	};
}

/**
 * Opening a story should use the page we just downloaded for its photo.
 * Share in-flight requests too. Keep at most one feed of small pages in
 * memory for five minutes. Reading consumes the entry so Retry starts fresh.
 */
export function createStoryPages(fetchPage: (url: string) => Promise<string>) {
	const previews = new Map<string, { at: number; page: Promise<string> }>();
	function fresh(url: string): Promise<string> | undefined {
		const hit = previews.get(url);
		if (hit && Date.now() - hit.at < 5 * 60_000) return hit.page;
		previews.delete(url);
		return undefined;
	}
	return {
		preview: (url: string): Promise<string> => {
			if (url.startsWith("https://r.jina.ai/")) return fetchPage(url);
			const pending = fresh(url);
			if (pending) return pending;
			const page = fetchPage(url);
			previews.set(url, { at: Date.now(), page });
			if (previews.size > MAX_FEED_ITEMS)
				previews.delete(previews.keys().next().value!);
			const discard = () => {
				if (previews.get(url)?.page === page) previews.delete(url);
			};
			void page.then((html) => {
				if (html.length > 512_000 || html.length < MIN_ARTICLE_CHARS) discard();
			}, discard);
			return page;
		},
		read: (url: string): Promise<string> => {
			const page = fresh(url);
			previews.delete(url);
			return page ?? fetchPage(url);
		}
	};
}

export interface StoryImageDeps {
	decode: (link: string) => Promise<string>;
	fetchPage: (url: string) => Promise<string>;
	gateJina: () => Promise<void>;
	fresh: () => boolean;
	cachedUrl: (link: string) => string | null;
	storeUrl: (link: string, url: string) => void;
	/** Quota breaker: skip the reader leg while blown. */
	jinaQuotaBlown: () => boolean;
	flagJinaQuota: () => void;
	/** Hidden-browser share-image read (desktop shells). Absent on
	 * phones; `unsupported` errors skip the leg silently. */
	fetchWebview?: ((url: string) => Promise<string | null>) | undefined;
}

/** Cooldown after a Jina 429 before images try the reader leg again. */
export const JINA_QUOTA_COOLDOWN_MS = 90_000;

/** Tauri rejects with a string for Rust errors. The web throws Error. */
function newsFailure(error: unknown): string {
	return error instanceof Error
		? error.message
		: typeof error === "string"
			? error
			: "";
}

/** True when the failure is Jina quota (HTTP 429). Pure. */
function isJinaQuota(error: unknown): boolean {
	const message = newsFailure(error);
	return /bad-status:429/.test(message);
}

/**
 * Whether a reader-leg failure settles the story to a miss. Any
 * status settles (walls never clear; quota settles too — the
 * breaker stops the burn and next launch retries with fresh
 * quota); transport and encoding blips stay pending and retry
 * next open. Bare `bad-status` (old shells) reads transient. Pure.
 */
export function imageMissSettles(error: unknown): boolean {
	const message = newsFailure(error);
	return /bad-status:(\d{3})/.test(message);
}

/** True when the shell has no hidden-browser leg (mobile). Pure. */
export function isWebviewUnsupported(error: unknown): boolean {
	const message = newsFailure(error);
	return /unsupported/.test(message);
}

/**
 * One story's preview image: direct og:image first, the gated
 * reader leg second, the hidden browser last (direct failures
 * only — it exists to beat bot walls, not to re-read pages the
 * fetcher already saw). `complete` is false when a leg threw
 * transiently or the region went stale mid-flight — the caller
 * must not cache those as misses; walls, quota, and undecodable
 * links settle instead (see imageMissSettles).
 */
export async function resolveStoryImage(
	link: string,
	deps: StoryImageDeps
): Promise<{ found: string | null; complete: boolean }> {
	let url: string;
	try {
		url = deps.cachedUrl(link) ?? (await deps.decode(link));
	} catch {
		// Undecodable links can never resolve an image (no URL to
		// fetch): settle to the letter tile, don't skeleton forever.
		return { found: null, complete: true };
	}
	try {
		deps.storeUrl(link, url);
		let directFailed = false;
		let found: string | null = null;
		// A dry hidden read keeps the reader leg's own verdict; a
		// hit completes; anything else stays transient (retry next
		// open) unless the shell has no hidden leg at all.
		const webviewOr = async (fallback: {
			found: string | null;
			complete: boolean;
		}): Promise<{ found: string | null; complete: boolean }> => {
			if (!directFailed || !deps.fetchWebview || !deps.fresh()) return fallback;
			try {
				const hit = await deps.fetchWebview(url);
				if (hit) return { found: hit, complete: true };
				return fallback;
			} catch (error) {
				if (isWebviewUnsupported(error)) return fallback;
				return { found: null, complete: false };
			}
		};
		try {
			found = articleImageFromHtml(await deps.fetchPage(url), url);
		} catch {
			directFailed = true;
			found = null;
		}
		if (found) return { found, complete: true };
		if (!deps.fresh()) return { found: null, complete: false };
		// Blown quota: skip the doomed reader leg (no gate wait,
		// no burn) — the hidden leg still runs, it spends no quota.
		if (deps.jinaQuotaBlown())
			return webviewOr({ found: null, complete: true });
		await deps.gateJina();
		if (!deps.fresh()) return { found: null, complete: false };
		try {
			found = contentImageFromMarkdown(await deps.fetchPage(jinaUrl(url)));
		} catch (error) {
			if (isJinaQuota(error)) deps.flagJinaQuota();
			return webviewOr({ found: null, complete: imageMissSettles(error) });
		}
		return webviewOr({ found, complete: true });
	} catch {
		return { found: null, complete: false };
	}
}

export interface ImageBatchDeps {
	resolveOne: (link: string) => Promise<{
		found: string | null;
		complete: boolean;
	}>;
	fresh: () => boolean;
	/** Settled per link: complete hits/misses, then leftover
	 * transients as UI-only misses (the caller decides what
	 * persists — uncached misses retry next open). */
	onSettled: (link: string, found: string | null, complete: boolean) => void;
}

/**
 * Preview images for a link batch: `lanes` workers drain the
 * queue, transient misses re-queue for a second round, and
 * leftovers settle to the letter tile — skeletons never stick.
 * Stale runs settle nothing visible. Transport injected.
 */
export async function resolveImageBatch(
	links: string[],
	deps: ImageBatchDeps,
	rounds = 2,
	lanes = 6
): Promise<void> {
	let pending = [...links];
	for (let round = 0; round < rounds && pending.length > 0; round++) {
		if (!deps.fresh()) return;
		const queue = pending;
		pending = [];
		const runOne = async (): Promise<void> => {
			const next = queue.shift();
			if (!next) return;
			try {
				if (!deps.fresh()) return;
				const { found, complete } = await deps.resolveOne(next);
				if (complete) deps.onSettled(next, found, true);
				else pending.push(next);
			} catch {
				pending.push(next);
			}
			await runOne();
		};
		await Promise.all(Array.from({ length: lanes }, runOne));
	}
	if (!deps.fresh()) return;
	for (const link of pending) {
		try {
			deps.onSettled(link, null, false);
		} catch {
			// A UI-write surprise skips one tile, never the batch.
		}
	}
}

/**
 * Article body for a story link. Direct fetch plus HTML cleaning
 * first (static HTML beats reader chrome); reader-rendered
 * markdown second (JS shells and bot walls need it). Throws
 * NewsArticleError when both legs fail. Transport is injected;
 * cleaning decisions are pure below.
 */
const ARTICLE_DROP =
	"script, style, noscript, template, header, nav, footer, aside, form, dialog, menu, " +
	"[role='navigation'], [role='banner'], [role='contentinfo'], [role='complementary'], " +
	"[role='search'], [role='dialog'], " +
	"[id*='cookie' i], [class*='cookie' i], [id*='consent' i], [class*='consent' i], " +
	"[id*='cmp' i], [class*='cmp' i], [class*='gdpr' i], " +
	"[class*='newsletter' i], [class*='subscribe' i], [class*='paywall' i], " +
	"[class*='share' i], [class*='social' i], [class*='related' i], [class*='comment' i], " +
	"[class*='advert' i], [class*='popup' i], [class*='modal' i], [class*='overlay' i], " +
	// Québecor puts Discover, related stories and the comment sign-in inside <article>.
	".gdiscover-wrapper, .toreadalso-fromEMP, .espace_talk, .publication-info, " +
	"[class*='breadcrumb' i]";

/**
 * Notices a page shows instead of its video or behind a blocker
 * ("Une extension de votre navigateur semble bloquer le chargement du
 * lecteur vidéo…" on France 24): never article prose.
 */
const NOTICE_PATTERNS: readonly RegExp[] = [
	/extension (?:de|du) (?:votre|ton) navigateur/i,
	/(?:browser|your) extension.*block/i,
	/\bad[- ]?block(?:er|ing)?\b/i,
	/bloqueur(?:s)? de publicit/i,
	/d[ée]sactiver ou (?:la |le )?d[ée]sinstaller/i,
	/(?:enable|activate|turn on) javascript/i,
	/javascript (?:is )?(?:disabled|not enabled|deaktiviert)/i,
	/werbeblocker|adblocker deaktivieren/i,
	/bloqueador de anuncios/i
];

/** True when a paragraph is a player or blocker notice, not prose. */
export function isPageNotice(text: string): boolean {
	return NOTICE_PATTERNS.some((p) => p.test(text));
}

/**
 * Article prose out of raw page HTML: chrome stripped (nav, cookie
 * walls, share/related/comment blocks), then the article/main/body
 * scope read as paragraphs. Short crumbs and player or blocker
 * notices fall away. Pure (needs DOM).
 */
export function extractArticleText(
	html: string,
	onPage?: (doc: Document) => void
): string {
	let doc: Document;
	try {
		doc = new DOMParser().parseFromString(html, "text/html");
	} catch {
		return "";
	}
	onPage?.(doc);
	doc.querySelectorAll(ARTICLE_DROP).forEach((el) => el.remove());
	const scope =
		doc.querySelector("article") ?? doc.querySelector("main") ?? doc.body;
	if (!scope) return "";
	const blocks: string[] = [];
	scope.querySelectorAll("h1, h2, h3, p").forEach((el) => {
		const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
		if (text.length >= 40 && !isPageNotice(text)) blocks.push(text);
	});
	return blocks.join("\n\n").slice(0, MAX_ARTICLE_CHARS);
}

/**
 * Markdown down to its readable text: reader envelope dropped,
 * images shed to alt (or gone), links shed to their label,
 * reference definitions dropped. The model gets prose, not URLs.
 * Pure.
 */
export function stripMarkdownMedia(markdown: string): string {
	return markdown
		.split(/\n{2,}/)
		.filter((block) => !isPageNotice(block))
		.join("\n\n")
		.replace(/^(Title|URL Source|Published Time|Markdown Content):.*$/gm, "")
		.replace(/!\[([^\]]*)\]\([^)\s]*(?:\s+"[^"]*")?\)/g, "$1")
		.replace(/^\[[^\]]+\]:\s*\S+.*$/gm, "")
		.replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/<https?:\/\/[^>\s]+>/g, "")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

/**
 * Article prose, direct extraction first (static HTML beats reader
 * chrome), reader-rendered markdown second (JS shells need it).
 */
export async function fetchArticleText(
	link: string,
	fetchHtml: (url: string) => Promise<string>,
	onImages?: (urls: string[]) => void
): Promise<string> {
	let firstFailure: unknown = null;
	let threw = 0;
	for (const direct of [true, false]) {
		try {
			const raw = await fetchHtml(direct ? link : jinaUrl(link));
			// Reader can return a publisher denial as a successful HTTP
			// response. Even a long error page must never become a summary.
			if (!direct) {
				const refused =
					/^Warning: Target URL returned error ([45]\d{2})\b/m.exec(raw);
				if (refused) throw new Error(`bad-status:${refused[1]}`);
			}
			// Reuse the page we are reading. The headline grid may still be
			// working through earlier stories when this one is opened.
			const text = direct
				? extractArticleText(raw, (doc) => onImages?.(articleImages(doc, link)))
				: stripMarkdownMedia(raw);
			if (!direct && onImages) {
				const photo = contentImageFromMarkdown(raw);
				if (photo) onImages([photo]);
			}
			if (text.length >= MIN_ARTICLE_CHARS) {
				return text.slice(0, MAX_ARTICLE_CHARS);
			}
		} catch (error) {
			threw++;
			firstFailure ??= error;
		}
	}
	// Both legs erroring is transport (timeout, refused) — say so;
	// stubs back mean the page genuinely won't read.
	if (threw === 2) throw firstFailure;
	throw new NewsArticleError("unreadable");
}

/**
 * Raw page markup through the shell (RSS XML, outlet HTML). Without a
 * shell, the website's own functions fetch it (CORS keeps the page from
 * Google and the outlets); a dev server has neither and fails honest
 * (`news-needs-shell`). Errors carry machine-readable messages for
 * newsErrorCopy.
 */
export async function fetchRawPage(url: string): Promise<string> {
	if (!tauriBackendAvailable()) return webFetch("/api/fetch", { url });
	const out = await tauriInvoke<unknown>("fetch_page", { url });
	if (typeof out !== "string" || !out) throw new Error("news-empty");
	return out;
}

/** Share image through the hidden desktop browser (shell only,
 * null when the page holds none). Mobile answers `unsupported`. */
export async function fetchWebviewImage(url: string): Promise<string | null> {
	// The website has no hidden browser: the page's own image tags stand.
	if (!tauriBackendAvailable()) return null;
	const out = await tauriInvoke<unknown>("fetch_og_image", { url });
	if (out === null || out === undefined) return null;
	if (typeof out !== "string" || !out) throw new Error("news-empty");
	return out;
}

/**
 * True for direct desk links: fetchable http(s), never a Google
 * redirect. Garbage matches nothing and keeps the old path
 * (shell check, then the shell's bad-url). Pure.
 */
export function isDirectStoryLink(link: string): boolean {
	try {
		const url = new URL(link);
		return (
			(url.protocol === "http:" || url.protocol === "https:") &&
			url.hostname !== "news.google.com"
		);
	} catch {
		return false;
	}
}

/**
 * A story link into its publisher URL: Google redirect links
 * decode (shell only), direct desk links pass through (the
 * decode hop is skipped; fetching still needs the shell).
 */
export async function decodeNewsLink(link: string): Promise<string> {
	if (isDirectStoryLink(link)) return link;
	if (!tauriBackendAvailable()) return webFetch("/api/news-decode", { link });
	const out = await tauriInvoke<unknown>("news_decode_url", { link });
	if (typeof out !== "string" || !out.startsWith("http")) {
		throw new Error("news-decode-failed");
	}
	return out;
}

/** Stories for a language + region (transport injected). Pure flow. */
/**
 * Several feeds interleaved round-robin (BBC, Al Jazeera, …) so
 * no one desk's agenda leads, deduped by normalized headline,
 * capped at single-feed depth. Pure.
 */
function normTitle(title: string): string {
	return title.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

export function mergeNewsStories(
	feeds: NewsStory[][],
	cap = MAX_FEED_ITEMS
): NewsStory[] {
	const seen = new Set<string>();
	const merged: NewsStory[] = [];
	const depth = Math.max(0, ...feeds.map((feed) => feed.length));
	for (let i = 0; i < depth && merged.length < cap; i++) {
		for (const feed of feeds) {
			const story = feed[i];
			if (!story) continue;
			const key = normTitle(story.title);
			if (seen.has(key)) continue;
			seen.add(key);
			merged.push(story);
			if (merged.length >= cap) break;
		}
	}
	return merged;
}

/** Headlines translated before the cards show: a phone sees about
 * three, a desktop grid six; the rest wait for their card to scroll
 * into view (owner, 2026-11-08: "I generally only look at the first
 * two"). */
export function newsTranslateBatch(phone: boolean): number {
	return phone ? 3 : 6;
}

/**
 * One translated batch into the list: the stories at `links` take
 * `titles` in order and stop being pending. A translation repeating a
 * headline already shown drops (the same event told in two languages
 * keeps its first telling); a short reply keeps the original title
 * rather than blanking a card. Pure.
 */
export function mergeTranslatedTitles(
	stories: NewsStory[],
	links: string[],
	titles: string[]
): NewsStory[] {
	const batch = new Map(links.map((link, i) => [link, titles[i]]));
	const seen = new Set(
		stories
			.filter((s) => !s.pending && !batch.has(s.link))
			.map((s) => normTitle(s.title))
	);
	const out: NewsStory[] = [];
	for (const story of stories) {
		if (!batch.has(story.link)) {
			out.push(story);
			continue;
		}
		const title = batch.get(story.link) ?? story.title;
		const key = normTitle(title);
		if (seen.has(key)) continue;
		seen.add(key);
		const done: NewsStory = { ...story, title };
		delete done.pending;
		out.push(done);
	}
	return out;
}

export async function loadNewsStories(
	code: string,
	gl: string,
	fetchXml: (url: string) => Promise<string>
): Promise<NewsStory[]> {
	const region = newsRegionsFor(code)?.find((r) => r.gl === gl);
	if (!region) throw new Error("news-unsupported");
	if (region.merge) {
		const targets = region.merge;
		// One dead desk degrades the mix, never blanks the chip.
		const settled = await Promise.allSettled(
			targets.map((target) => fetchXml(target.url))
		);
		// Single-desk feeds carry no outlet suffix — stamp the desk.
		const feeds = settled.map((result, i) => {
			const desk = targets[i]?.source ?? "";
			const xml = result.status === "fulfilled" ? result.value : "";
			return newsStoriesFromXml(xml).map((story) =>
				story.source || !desk ? story : { ...story, source: desk }
			);
		});
		return mergeNewsStories(feeds);
	}
	const url = newsRssUrl(code, gl);
	if (!url) throw new Error("news-unsupported");
	return newsStoriesFromXml(await fetchXml(url));
}

/**
 * Numbered translation lines back into titles: strips "1. "/"1) ",
 * drops blanks, and demands the exact count (a model that merges
 * or splits lines fails loudly instead of mislabeling cards).
 * Pure.
 */
export function parseTranslatedLines(
	text: string,
	count: number
): string[] | null {
	const lines = text
		.split("\n")
		.map((line) => line.replace(/^\s*\d+[.)]\s*/, "").trim())
		.filter((line) => line.length > 0);
	return lines.length === count ? lines : null;
}

/**
 * U.S. headlines into the learner's language in one batched model
 * call (completion injected, like the feed transport). Throws
 * news-translate on a short reply — the feed errors retryably
 * rather than showing half-translated cards.
 */
export async function translateNewsTitles(
	titles: string[],
	langName: string,
	complete: (prompt: string) => Promise<string>
): Promise<string[]> {
	if (titles.length === 0) return [];
	const numbered = titles.map((t, i) => `${i + 1}. ${t}`).join("\n");
	const out = await complete(
		`Translate these ${titles.length} headlines into ${langName}. ` +
			`Reply with exactly ${titles.length} numbered lines ("1. …") and nothing else:\n${numbered}`
	);
	const lines = parseTranslatedLines(out, titles.length);
	if (!lines) throw new Error("news-translate");
	return lines;
}

/**
 * One machine-readable failure into its notice sentence. Covers the
 * news codes plus the shared fetch_page codes (timeout, bad-status,
 * too-large, bad-url, failed) and the article unreadable case.
 */
export function newsErrorCopy(error: unknown): string {
	const message = newsFailure(error);
	if (message.includes("news-needs-login"))
		return "Log in to read the news here.";
	if (message.includes("news-needs-shell")) {
		return "News needs the app shell — the browser preview can't reach it.";
	}
	if (message.includes("news-unsupported")) {
		return "Google News has no edition in this language yet.";
	}
	if (message.includes("news-translate")) {
		return "The headlines wouldn't translate — retry in a bit.";
	}
	if (message.includes("news-empty") || message.includes("unreadable")) {
		return "That story wouldn't open — try another one.";
	}
	if (
		message.includes("news-decode-failed") ||
		message.includes("no-decoded-url")
	) {
		return "Google wouldn't give up that link — try another story.";
	}
	if (message.includes("no-signature")) {
		return "Google changed its redirect page — this needs an app update.";
	}
	if (message.includes("timed out") || message.includes("timeout")) {
		return "The news fetch timed out — check your connection and retry.";
	}
	if (message.includes("bad-status")) {
		return "The news server refused — retry in a bit.";
	}
	if (message.includes("too-large")) {
		return "That page is too big to read — try another story.";
	}
	return "The news fetch failed — retry in a bit.";
}

/** Article cache record: body plus fetch time. */
export interface NewsCacheEntry {
	text: string;
	at: number;
}

const NEWS_CACHE_KEY = "ccez-news-cache-v1";
/** Article bodies keep a day; the list always refetches fresh. */
export const NEWS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
/** Cap the cache (12k bodies × entries stays localStorage-safe). */
const NEWS_CACHE_MAX = 20;

function readNewsCache(store: KeyValueStore): Record<string, NewsCacheEntry> {
	try {
		const raw = store.getItem(NEWS_CACHE_KEY);
		if (!raw) return {};
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== "object" || parsed === null) return {};
		return parsed as Record<string, NewsCacheEntry>;
	} catch {
		return {};
	}
}

/** Fresh cached body for a link, else null (stale entries evict on read). */
export function cachedArticle(
	store: KeyValueStore,
	link: string,
	now = Date.now()
): string | null {
	const cache = readNewsCache(store);
	const entry = cache[link];
	if (!entry || typeof entry.text !== "string") return null;
	if (now - entry.at > NEWS_CACHE_TTL_MS) {
		delete cache[link];
		try {
			store.setItem(NEWS_CACHE_KEY, JSON.stringify(cache));
		} catch {
			// Eviction is hygiene, never fatal.
		}
		return null;
	}
	return entry.text;
}

/** File an article body (oldest evicted past the cap). Never throws. */
export function storeArticle(
	store: KeyValueStore,
	link: string,
	text: string,
	now = Date.now()
): void {
	try {
		const cache = readNewsCache(store);
		cache[link] = { text, at: now };
		const keys = Object.keys(cache);
		if (keys.length > NEWS_CACHE_MAX) {
			keys
				.sort((a, b) => (cache[a]?.at ?? 0) - (cache[b]?.at ?? 0))
				.slice(0, keys.length - NEWS_CACHE_MAX)
				.forEach((k) => delete cache[k]);
		}
		store.setItem(NEWS_CACHE_KEY, JSON.stringify(cache));
	} catch {
		// A full or broken store must never break the session.
	}
}

const NEWS_URL_KEY = "ccez-news-urls-v1";
/** Decoded mappings keep (a Google link always unwraps the same). */
const NEWS_URL_MAX = 100;

function readNewsUrls(store: KeyValueStore): Record<string, string> {
	try {
		const raw = store.getItem(NEWS_URL_KEY);
		if (!raw) return {};
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== "object" || parsed === null) return {};
		return parsed as Record<string, string>;
	} catch {
		return {};
	}
}

/** Cached publisher URL for a Google link, else null. Never throws. */
export function cachedNewsUrl(
	store: KeyValueStore,
	link: string
): string | null {
	const found = readNewsUrls(store)[link];
	return typeof found === "string" && found.startsWith("http") ? found : null;
}

/** File a decoded mapping (oldest evicted past the cap). Never throws. */
export function storeNewsUrl(
	store: KeyValueStore,
	link: string,
	url: string
): void {
	try {
		const urls = readNewsUrls(store);
		delete urls[link];
		urls[link] = url;
		const keys = Object.keys(urls);
		for (const key of keys.slice(0, Math.max(0, keys.length - NEWS_URL_MAX))) {
			delete urls[key];
		}
		store.setItem(NEWS_URL_KEY, JSON.stringify(urls));
	} catch {
		// Mapping cache is a speedup, never load-bearing.
	}
}

const NEWS_IMAGE_KEY = "ccez-news-images-v1";
const NEWS_IMAGE_MAX = 100;

function readNewsImages(store: KeyValueStore): Record<string, string> {
	try {
		const raw = store.getItem(NEWS_IMAGE_KEY);
		if (!raw) return {};
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== "object" || parsed === null) return {};
		return parsed as Record<string, string>;
	} catch {
		return {};
	}
}

/** Cached preview image for a story link, else null. Never throws. */
export function cachedNewsImage(
	store: KeyValueStore,
	link: string
): string | null {
	const found = readNewsImages(store)[link];
	return typeof found === "string" && found.startsWith("http") ? found : null;
}

/** File a preview image (oldest evicted past the cap). Never throws. */
export function storeNewsImage(
	store: KeyValueStore,
	link: string,
	image: string
): void {
	try {
		const images = readNewsImages(store);
		delete images[link];
		images[link] = image;
		const keys = Object.keys(images);
		for (const key of keys.slice(
			0,
			Math.max(0, keys.length - NEWS_IMAGE_MAX)
		)) {
			delete images[key];
		}
		store.setItem(NEWS_IMAGE_KEY, JSON.stringify(images));
	} catch {
		// Image cache is a speedup, never load-bearing.
	}
}

/**
 * A story link into its publisher URL plus article body, both legs
 * cached (transport injected). Throws the decode/fetch errors for
 * newsErrorCopy — the caller stays in news mode to retry.
 */
export async function resolveArticleText(
	link: string,
	decode: (link: string) => Promise<string>,
	fetchHtml: (url: string) => Promise<string>,
	store: KeyValueStore,
	onImages?: (urls: string[]) => void
): Promise<{ url: string; text: string }> {
	const hit = cachedArticle(store, link);
	if (hit) return { url: cachedNewsUrl(store, link) ?? link, text: hit };
	const url = cachedNewsUrl(store, link) ?? (await decode(link));
	storeNewsUrl(store, link, url);
	const text = await fetchArticleText(url, fetchHtml, onImages);
	storeArticle(store, link, text);
	return { url, text };
}

/** Headline list cache record: the final (translated) stories. */
interface NewsFeedEntry {
	stories: NewsStory[];
	at: number;
}

const NEWS_FEED_KEY = "ccez-news-feeds-v1";
/** Headlines go stale fast; a reopen inside this window is instant. */
export const NEWS_FEED_TTL_MS = 20 * 60 * 1000;
const NEWS_FEED_MAX = 12;

function readNewsFeeds(store: KeyValueStore): Record<string, NewsFeedEntry> {
	try {
		const raw = store.getItem(NEWS_FEED_KEY);
		if (!raw) return {};
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== "object" || parsed === null) return {};
		return parsed as Record<string, NewsFeedEntry>;
	} catch {
		return {};
	}
}

/** Fresh cached headlines for a language + region, else null. */
export function cachedFeed(
	store: KeyValueStore,
	code: string,
	region: string,
	now = Date.now()
): NewsStory[] | null {
	const entry = readNewsFeeds(store)[`${code}|${region}`];
	if (!entry || !Array.isArray(entry.stories) || entry.stories.length === 0)
		return null;
	if (now - entry.at > NEWS_FEED_TTL_MS || now < entry.at) return null;
	return entry.stories;
}

/** File headlines (oldest evicted past the cap). Never throws. */
export function storeFeed(
	store: KeyValueStore,
	code: string,
	region: string,
	stories: NewsStory[],
	now = Date.now()
): void {
	try {
		const feeds = readNewsFeeds(store);
		feeds[`${code}|${region}`] = { stories, at: now };
		const keys = Object.keys(feeds);
		if (keys.length > NEWS_FEED_MAX) {
			keys
				.sort((a, b) => (feeds[a]?.at ?? 0) - (feeds[b]?.at ?? 0))
				.slice(0, keys.length - NEWS_FEED_MAX)
				.forEach((k) => delete feeds[k]);
		}
		store.setItem(NEWS_FEED_KEY, JSON.stringify(feeds));
	} catch {
		// Feed cache is a speedup, never load-bearing.
	}
}

const NEWS_PICKS_KEY = "ccez-news-picks-v1";

/** Session choices the learner last made. */
export interface NewsPicks {
	kind: NewsKind;
	level: CefrLevel;
	size: SummarySize;
}

/** Last session kind, level, and length the learner chose. */
export function loadNewsPicks(store: KeyValueStore): NewsPicks {
	const fallback: NewsPicks = { kind: "talk", level: "B2", size: "medium" };
	try {
		const raw = store.getItem(NEWS_PICKS_KEY);
		if (!raw) return fallback;
		const parsed = JSON.parse(raw) as {
			kind?: unknown;
			level?: unknown;
			size?: unknown;
		};
		const kind: NewsKind = parsed.kind === "read" ? "read" : "talk";
		const level =
			CEFR_LEVELS.find((l) => l.level === parsed.level)?.level ??
			fallback.level;
		const size =
			SUMMARY_SIZES.find((s) => s.size === parsed.size)?.size ?? fallback.size;
		return { kind, level, size };
	} catch {
		return fallback;
	}
}

export function storeNewsPicks(store: KeyValueStore, picks: NewsPicks): void {
	try {
		store.setItem(NEWS_PICKS_KEY, JSON.stringify(picks));
	} catch {
		// Remembered picks are a convenience only.
	}
}

/** What a sent news opener shows instead of its instructions. */
export interface NewsLaunchTag {
	kind: NewsKind;
	title: string;
	source: string;
	level: CefrLevel;
	/** Session length; null on conversation openers sent before
	the length choice. */
	size: SummarySize | null;
}

/**
 * Reads a sent news opener (newsConversationInstruction or
 * newsSummaryInstruction, article tag and all) back into its tag
 * fields, or null for any other message. Pure.
 */
export function parseNewsLaunch(content: string): NewsLaunchTag | null {
	const head = /^(🗣️|📰) "(.*)"(?: \(([^\n]*)\))?\n/u.exec(content);
	if (!head) return null;
	const kind: NewsKind = head[1] === "🗣️" ? "talk" : "read";
	const body = content.slice(head[0].length);
	const lead =
		kind === "talk"
			? body.startsWith(
					"Two named locals open a substantial discussion of the pasted article"
				)
			: body.startsWith("Summarize the pasted article");
	if (!lead) return null;
	const level = /CEFR (A1|A2|B1|B2|C1|C2)\b/.exec(body)?.[1] as
		CefrLevel | undefined;
	if (!level) return null;
	// Conversation openers from before the length choice name no
	// words: no length on their tag.
	const words = Number(/about (\d+) words/.exec(body)?.[1]);
	const size =
		kind === "read"
			? (SUMMARY_SIZES.find((s) => s.words === words)?.size ?? "medium")
			: (SUMMARY_SIZES.find((s) => s.talkWords === words)?.size ?? null);
	return { kind, title: head[2] ?? "", source: head[3] ?? "", level, size };
}

const NEWS_LAUNCH_IMAGE_KEY = "ccez-news-launch-images-v1";
const NEWS_LAUNCH_IMAGE_MAX = 300;

/** Picture a sent opener shows beside its headline (by headline). */
export function newsLaunchImage(
	store: KeyValueStore,
	title: string
): string | null {
	try {
		const raw = store.getItem(NEWS_LAUNCH_IMAGE_KEY);
		const found = raw
			? (JSON.parse(raw) as Record<string, unknown>)[title]
			: undefined;
		return typeof found === "string" && found.startsWith("http") ? found : null;
	} catch {
		return null;
	}
}

/** File a launched story's picture (oldest evicted past the cap). */
export function storeNewsLaunchImage(
	store: KeyValueStore,
	title: string,
	image: string
): void {
	try {
		const raw = store.getItem(NEWS_LAUNCH_IMAGE_KEY);
		const images = (raw ? JSON.parse(raw) : {}) as Record<string, string>;
		delete images[title];
		images[title] = image;
		const keys = Object.keys(images);
		for (const key of keys.slice(
			0,
			Math.max(0, keys.length - NEWS_LAUNCH_IMAGE_MAX)
		)) {
			delete images[key];
		}
		store.setItem(NEWS_LAUNCH_IMAGE_KEY, JSON.stringify(images));
	} catch {
		// The picture is a nicety; the tag falls back to its icon.
	}
}

/**
 * A sent news opener re-levelled: its "CEFR B2 (Upper intermediate)"
 * phrase swapped for the new level, and every paste fold after the
 * edit shifted by the length change so the folded article stays put.
 * Null when the content holds no level phrase. Pure.
 */
export function relevelNewsOpener(
	content: string,
	folds: Array<{ start: number; end: number; chars: number; open?: boolean }>,
	level: CefrLevel
): {
	content: string;
	pasteFolds: Array<{
		start: number;
		end: number;
		chars: number;
		open?: boolean;
	}>;
} | null {
	const m = /CEFR (A1|A2|B1|B2|C1|C2) \(([^)]*)\)/.exec(content);
	if (!m) return null;
	const tag = CEFR_LEVELS.find((l) => l.level === level)?.tag ?? "";
	const next = `CEFR ${level} (${tag})`;
	const at = m.index;
	const delta = next.length - m[0].length;
	return {
		content: content.slice(0, at) + next + content.slice(at + m[0].length),
		pasteFolds: folds.map((f) =>
			f.start >= at + m[0].length
				? { ...f, start: f.start + delta, end: f.end + delta }
				: f
		)
	};
}
